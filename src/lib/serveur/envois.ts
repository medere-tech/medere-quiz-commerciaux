import 'server-only';

import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';

import { estAdresseSimple, estDuDomaine } from '@/lib/auth/domaine';
import { exigerQualite } from '@/lib/auth/session-serveur';
import { envServeur } from '@/lib/env/serveur';
import { firestoreAdmin } from '@/lib/firebase/admin';
import { ErreurEnvoi, envoyerMail, type EnvoiFait } from '@/lib/mail/smtp';
import {
  estStatutEnvoi,
  TENTATIVES_AUTOMATIQUES,
  type NatureEchec,
  type StatutEnvoi,
  type TypeEnvoi,
} from '@/lib/questionnaires/envoi';
import { dateDuMail, identiteDuSalarie, pourcentageDuMail, rendreRappel } from '@/lib/questionnaires/mail';
import {
  estJourDeParis,
  etatSalarie,
  jourIsoParis,
  LUNDI,
  rappelDu,
  type EtatSalarie,
  type ReglagesRattrapage,
  type TentativeResumee,
} from '@/lib/questionnaires/rattrapage';
import { ErreurEtat, ErreurIntrouvable, ErreurReglagesRattrapage } from '@/lib/serveur/erreurs-questionnaires';
import {
  contenuDu,
  destinatairesDu,
  estArchive,
  identifiantOuIntrouvable,
  identifiantRappel,
  identifiantRapport,
  questionnaireDu,
  reglagesDe,
  statutDe as statutEditionDe,
  tentativeResumeeDu,
} from '@/lib/serveur/lecture-edition';
import { envoiDuRapport, requetesDuRapport } from '@/lib/serveur/rapports';

/**
 * La file des mails des questionnaires : trois types, un seul circuit.
 *
 * - **Le mail de fin** (`type: 'fin'`), `envois/{editionId}_{uid}_{numero}` :
 *   un par tentative (`identifiantEnvoi`, lecture-edition.ts), créé par
 *   `terminer` (passations.ts).
 * - **Le rappel à l'échéance** (`type: 'rappel'`, §13.5),
 *   `envois/{editionId}_{uid}_{numero}_rappel` : un au plus par tentative
 *   échouée, créé par `planifierRappels`, que la tâche planifiée appelle juste
 *   avant la reprise.
 * - **Le rapport d'état à la qualité** (`type: 'rapport'`, §13.8), sans aucun
 *   nom, adressé aux destinataires que porte le questionnaire
 *   (`destinatairesRapport`, réglés dans l'espace qualité) :
 *   `envois/{editionId}_rapport_{AAAA-MM-JJ}`
 *   chaque lundi, créé par `planifierRapports` juste après les rappels, et
 *   `envois/{editionId}_rapport_cloture`, créé par `cloreEdition`
 *   (questionnaires.ts) et confié à `after()` par la route de clôture.
 *
 * Chaque envoi est créé en `aEnvoyer`, le mail déjà rendu. Trois chemins le
 * font partir (conception, §6) :
 *
 * - **`envoyer`**, confié à `after()` par la route `terminer` : le mail part
 *   juste après la réponse ;
 * - **`reprendreEnvois`**, appelé par la tâche planifiée de 8 h UTC
 *   (`/api/airtable/sync`, GET), après les synchronisations : le filet ;
 * - **`relancerEnvoi`**, le bouton « Relancer » de l'espace qualité.
 *
 * **Un envoi se réserve avant de partir.** Une transaction le passe en
 * `enCours` avec un bail de cinq minutes ; seul celui qui a obtenu la
 * réservation appelle le serveur SMTP. L'envoi direct, le cron et la relance ne peuvent
 * donc pas envoyer deux fois le même mail **par une course**.
 *
 * **Un doublon reste possible, et il est accepté.** Le serveur SMTP peut avoir accepté le
 * message sans que nous le sachions : une instance qui meurt entre
 * l'acceptation et l'écriture d'`envoye` (le bail expire, la reprise renvoie),
 * ou un délai de 20 s dépassé, une coupure réseau **après** que le serveur a reçu
 * le message (l'envoi passe en `echec`, puis repart). Le salarié reçoit alors
 * deux fois le même texte. Pour un mail de confirmation, c'est le prix d'un
 * envoi qui n'est jamais perdu ; l'inverse — un mail jamais reçu — serait pire.
 *
 * Les heures du bail sont celles de ce serveur (`Date.now()`), jamais celles
 * d'un client : aucun client n'écrit ni ne lit ces documents.
 */

const BAIL_MS = 5 * 60_000;
/** Une vague d'envois en vol à la fois, cinq au plus (CLAUDE.md, « Une requête ne s'arrête pas… »). */
const ENVOIS_PAR_VAGUE = 5;
/**
 * Passé ce délai depuis le début de la reprise, aucune nouvelle vague ne part :
 * la tâche planifiée a déjà fait deux synchronisations, et chaque envoi peut
 * coûter jusqu'à deux appels de 20 s. Ce qui reste part le lendemain.
 */
export const BUDGET_REPRISE_MS = 30_000;
const LONGUEUR_ERREUR = 500;

const MESSAGE_ENVOI_INTROUVABLE = "Cet envoi n'existe pas.";
const MESSAGE_INTERROMPU =
  'Envoi interrompu à plusieurs reprises avant d’avoir pu écrire son sort : relancez-le, et si cela se reproduit, consultez les journaux du serveur.';

/**
 * Une adresse, ou la liste des destinataires relue au départ d'un rapport
 * d'état (`destinatairesDe`) ; `null` quand cette liste est illisible en base.
 */
type Reservation = {
  destinataires: string | string[] | null;
  objet: string;
  corps: string;
  /** Pourquoi l'envoi ne peut pas partir, jugé dans la transaction : un échec compté, sans connexion SMTP. */
  refus: string | null;
  /** Pour la ligne de journal d'un échec : le type de l'envoi, et ses tentatives avant celle-ci. */
  type: string;
  tentativesAvant: number;
};

/**
 * Ce que la relecture d'un rappel décide au moment de partir : `caduc`, il
 * n'est plus dû ; `refus`, on ne peut pas savoir s'il l'est encore ; `null`, il part.
 */
type VerdictRappel = { caduc: string } | { refus: string } | null;

const MESSAGE_REGLAGES_ILLISIBLES =
  'Le délai de rattrapage ou le rappel de l’édition sont illisibles : ce rappel n’est pas parti, faute de pouvoir ' +
  'vérifier qu’il est encore dû. Ces valeurs sont figées à l’ouverture : signalez-le, elles ont été modifiées ' +
  'hors de l’outil.';

function texte(document: DocumentSnapshot, champ: string): string {
  const valeur: unknown = document.get(champ);
  // Seul `terminer` écrit ces documents : une forme fausse est une panne.
  if (typeof valeur !== 'string') throw new Error(`Envoi ${document.id} mal formé : ${champ} absent.`);
  return valeur;
}

function statutDe(document: DocumentSnapshot): StatutEnvoi {
  const statut: unknown = document.get('statut');
  if (estStatutEnvoi(statut)) return statut;
  throw new Error(`Envoi ${document.id} au statut inconnu : ${String(statut)}.`);
}

function millisecondes(document: DocumentSnapshot, champ: string): number | null {
  const valeur: unknown = document.get(champ);
  return valeur instanceof Timestamp ? valeur.toMillis() : null;
}

function tentativesDe(document: DocumentSnapshot): number {
  const tentatives: unknown = document.get('tentatives');
  return typeof tentatives === 'number' ? tentatives : 0;
}

function bailTenu(document: DocumentSnapshot, maintenantMs: number): boolean {
  const fin = millisecondes(document, 'reserveJusquA');
  return fin !== null && fin > maintenantMs;
}

/**
 * Un `aEnvoyer` que la reprise prend. Un mail de fin et le rapport de clôture
 * attendent un bail : c'est le temps laissé à `after()`, qui les a peut-être en
 * main. Un rappel et un rapport hebdomadaire n'ont pas d'`after()` — la reprise
 * est leur seul envoi —, ils partent donc dès leur création, dans la même
 * exécution de la tâche planifiée que leur planification. La réservation, elle,
 * est la même pour tous.
 */
function aEnvoyerRetenu(document: DocumentSnapshot, maintenantMs: number): boolean {
  const type: unknown = document.get('type');
  if (type === ('rappel' satisfies TypeEnvoi)) return true;
  if (type === ('rapport' satisfies TypeEnvoi) && document.get('moment') !== 'cloture') return true;
  const creeLe = millisecondes(document, 'creeLe');
  return creeLe !== null && creeLe < maintenantMs - BAIL_MS;
}

/** Ce qu'un envoi automatique a le droit de prendre. */
function reservable(document: DocumentSnapshot, maintenantMs: number): boolean {
  switch (statutDe(document)) {
    case 'aEnvoyer':
      return true;
    case 'echec':
      return tentativesDe(document) < TENTATIVES_AUTOMATIQUES;
    case 'enCours':
      // Un bail expiré : une fonction coupée en plein envoi.
      return !bailTenu(document, maintenantMs);
    case 'envoye':
    case 'caduc':
      return false;
  }
}

/**
 * Pourquoi un rappel n'est plus dû, à l'instant `maintenantMs`, ou `null`
 * s'il l'est encore. **Relu au moment de partir**, dans la transaction qui le
 * réserve : entre sa planification et son envoi — un échec du serveur SMTP, trois
 * nuits de reprise, un « Relancer » des jours plus tard —, le salarié a pu
 * refaire le questionnaire, l'édition se clore, l'échéance passer. Un mail
 * de fin, lui, part toujours : il dit ce qui a eu lieu. Un rapport d'état à la
 * qualité aussi : c'est le constat du jour de sa création, figé avec ses
 * chiffres (§13.8), pas un état à revérifier.
 *
 * Toutes les lectures de la transaction passent avant ses écritures : celle-ci
 * se fait juste après la lecture de l'envoi.
 *
 * **Une édition aux réglages illisibles** (`ErreurReglagesRattrapage`, §13.10)
 * ne rend ni `caduc` ni une panne : un `refus`, que `fairePartir` change en
 * échec compté, avec un message qui le dit. Sans cela, la transaction lèverait
 * avant la réservation, le compteur de tentatives n'avancerait jamais, et la
 * reprise journaliserait la même panne chaque matin sans que l'espace qualité
 * voie un envoi en échec.
 */
async function motifCaducite(
  transaction: Transaction,
  base: Firestore,
  document: DocumentSnapshot,
  maintenantMs: number,
): Promise<VerdictRappel> {
  // Ni le mail de fin ni le rapport d'état ne se revérifient : seul un rappel peut devenir caduc.
  if (document.get('type') !== ('rappel' satisfies TypeEnvoi)) return null;
  const editionId = texte(document, 'editionId');
  const uid = texte(document, 'uid');
  const numero: unknown = document.get('numero');
  if (typeof numero !== 'number') throw new Error(`Envoi ${document.id} mal formé : numero absent.`);

  const refEdition = base.collection('editions').doc(editionId);
  const [edition, siennes] = await Promise.all([
    transaction.get(refEdition),
    transaction.get(refEdition.collection('passations').where('uid', '==', uid)),
  ]);
  if (!edition.exists) return { caduc: "L'édition n'existe plus." };
  const ouverte = statutEditionDe(edition.get('statut')) === 'ouverte';
  // Le délai et le rappel de l'édition, figés à son ouverture (§13.10) : ceux
  // avec lesquels le rappel a été planifié. Sans eux, un échec compté, jamais un retour à 15 et 5.
  let reglages: ReglagesRattrapage;
  try {
    reglages = reglagesDe(edition);
  } catch (erreur) {
    if (!(erreur instanceof ErreurReglagesRattrapage)) throw erreur;
    console.error(`Rappel ${document.id} non parti : réglages de l'édition illisibles`, erreur);
    return { refus: MESSAGE_REGLAGES_ILLISIBLES };
  }
  const tentatives = siennes.docs.map(tentativeDuRappel);
  if (rappelDu(tentatives, maintenantMs, ouverte, reglages)?.tentative.numero === numero) return null;
  const motif = motifDeLEtat(etatSalarie(tentatives, maintenantMs, ouverte, reglages));
  return { caduc: motif };
}

/** Le motif d'un rappel caduc, selon l'état du salarié au moment de partir. */
function motifDeLEtat(etat: EtatSalarie): string {
  switch (etat) {
    case 'reussi':
      return 'Le salarié a réussi le questionnaire depuis.';
    case 'enCours':
      return 'Le salarié a commencé une nouvelle tentative depuis.';
    case 'delaiDepasse':
      return "L'échéance est passée.";
    case 'rattrapageClos':
    case 'interrompu':
      return "L'édition est close.";
    case 'rattrapageAttendu':
      // Un échec plus récent que celui de ce rappel : il a son propre rappel.
      return 'Une tentative plus récente a échoué depuis : son propre rappel la remplace.';
    case 'aFaire':
      return 'Le salarié n’a plus de tentative dans cette édition.';
  }
}

/** Sort un rappel caduc de la file : terminal, sans mail, avec son motif. */
function rendreCaduc(transaction: Transaction, document: DocumentSnapshot, motif: string): void {
  transaction.update(document.ref, {
    statut: 'caduc' satisfies StatutEnvoi,
    motifCaduc: motif,
    caducLe: FieldValue.serverTimestamp(),
    reserveJusquA: null,
  });
}

const MESSAGE_SANS_DESTINATAIRE =
  'Le questionnaire n’a aucun destinataire pour son rapport d’état. Corrigez la liste dans l’espace qualité, ' +
  'puis relancez-le.';

const MESSAGE_DESTINATAIRES_ILLISIBLES =
  'La liste des destinataires du rapport d’état est illisible : il n’est pas parti. Corrigez la liste dans ' +
  'l’espace qualité, puis relancez-le.';

const MESSAGE_DESTINATAIRE_HORS_DOMAINE =
  'La liste des destinataires du rapport d’état contient une adresse mal formée ou hors du domaine : il n’est ' +
  'pas parti. Corrigez la liste dans l’espace qualité, puis relancez-le.';

/**
 * Le destinataire d'un mail de fin ou d'un rappel (`destinataire`), fixé à sa
 * création. Pour un rapport d'état, la liste des destinataires **relue à chaque
 * départ** — premier envoi, reprise, « Relancer » — dans le questionnaire de
 * l'édition (`destinatairesRapport`) : une adresse retirée de la liste ne
 * reçoit plus rien ; seuls le texte et les chiffres sont figés.
 *
 * Un questionnaire sans le champ se lit comme `QUALITE_EMAILS`
 * (`destinatairesDu`) ; un champ illisible rend `null`, que `fairePartir`
 * transforme en échec compté. La liste ne donne aucun accès : le claim
 * `qualite` ne la lit jamais. Elle est jugée au départ
 * (`refusDesDestinataires`), pas ici.
 *
 * Deux lectures dans la transaction qui réserve, avant toute écriture.
 */
async function destinatairesDe(
  transaction: Transaction,
  base: Firestore,
  document: DocumentSnapshot,
): Promise<string | string[] | null> {
  if (document.get('type') !== ('rapport' satisfies TypeEnvoi)) return texte(document, 'destinataire');
  const edition = await transaction.get(base.collection('editions').doc(texte(document, 'editionId')));
  if (!edition.exists) throw new Error(`Envoi ${document.id} : son édition n'existe plus.`);
  const questionnaire = await transaction.get(base.collection('questionnaires').doc(questionnaireDu(edition)));
  if (!questionnaire.exists) throw new Error(`Envoi ${document.id} : son questionnaire n'existe plus.`);
  return destinatairesDu(questionnaire, envServeur.adressesQualite);
}

/**
 * Pourquoi une liste relue ne peut pas servir, ou `null`. Une défense en
 * profondeur : `modifierDestinatairesRapport` refuse déjà, à l'enregistrement,
 * une liste vide ou une adresse hors domaine. Une liste qui en porte une a été
 * écrite par un autre chemin : rien ne part, pas même aux autres adresses.
 */
function refusDesDestinataires(destinataires: readonly string[] | null): string | null {
  if (destinataires === null) return MESSAGE_DESTINATAIRES_ILLISIBLES;
  if (destinataires.length === 0) return MESSAGE_SANS_DESTINATAIRE;
  const valide = (adresse: string) => estAdresseSimple(adresse) && estDuDomaine(adresse, envServeur.domaineAutorise);
  return destinataires.every(valide) ? null : MESSAGE_DESTINATAIRE_HORS_DOMAINE;
}

async function reserver(
  transaction: Transaction,
  base: Firestore,
  document: DocumentSnapshot,
  maintenantMs: number,
  tentatives: number | undefined,
  refus: string | null,
): Promise<Reservation> {
  // La lecture d'abord : une transaction lit tout avant d'écrire.
  const destinataires = await destinatairesDe(transaction, base, document);
  transaction.update(document.ref, {
    statut: 'enCours' satisfies StatutEnvoi,
    reserveJusquA: Timestamp.fromMillis(maintenantMs + BAIL_MS),
    ...(tentatives === undefined ? {} : { tentatives }),
  });
  return {
    destinataires,
    objet: texte(document, 'objet'),
    corps: texte(document, 'corps'),
    refus,
    type: String(document.get('type') ?? '?'),
    tentativesAvant: tentatives ?? tentativesDe(document),
  };
}

/**
 * La trace d'un échec hors de la base : **une ligne au journal du serveur**
 * (les journaux de Vercel), avec le motif technique entier — le code SMTP et
 * la réponse du serveur, masqués de tout secret par `smtp.ts`. L'écran de la
 * qualité n'en montre qu'une phrase (`phraseEchec`) ; le détail est ici.
 *
 * **Chaque échec s'écrit, pas seulement le dernier** : un mot de passe révoqué
 * n'atteint l'échec définitif qu'après trois passages de la tâche
 * quotidienne, soit trois jours. Le premier échec est donc un avertissement
 * (`console.warn`), le définitif une erreur (`console.error`), qui dit que
 * plus rien ne repartira seul.
 *
 * Aucune adresse n'y est écrite par ce module : l'identifiant de l'envoi porte
 * un uid, pas un courriel. Seul le motif « adresse inutilisable » de
 * `smtp.ts` cite l'adresse refusée, tronquée.
 */
function journaliserEchec(envoiId: string, type: string, tentative: number, nature: NatureEchec, motif: string): void {
  const definitif = tentative >= TENTATIVES_AUTOMATIQUES;
  const ligne =
    `Envoi ${envoiId} (${type}) en échec, tentative ${tentative}/${TENTATIVES_AUTOMATIQUES}` +
    `${definitif ? ', définitif : plus aucune reprise automatique, seul « Relancer » le fera repartir' : ''}. ` +
    `Nature : ${nature}. Motif : ${motif}`;
  if (definitif) console.error(ligne);
  else console.warn(ligne);
}

/**
 * Fait partir un envoi réservé, et écrit son sort. Seule `ErreurEnvoi` — un
 * refus du serveur SMTP, le serveur injoignable — devient un `echec` compté. Toute autre
 * exception est une panne : elle remonte, l'envoi reste `enCours`, et la
 * reprise le reprendra à l'expiration du bail.
 */
async function fairePartir(ref: DocumentReference, reservation: Reservation): Promise<'envoye' | 'echec'> {
  let fait: EnvoiFait;
  // Une liste relue illisible, vide, ou qui porte une adresse mal formée ou
  // hors domaine (rapport d'état) : un échec compté, sans connexion SMTP, avec
  // un message qui dit quoi faire.
  const { destinataires } = reservation;
  // Un rapport d'état part à une liste ; un mail de fin ou un rappel, à une adresse.
  const enListe = typeof destinataires !== 'string';
  try {
    // Un rappel dont l'édition a perdu ses réglages (`motifCaducite`), puis la liste relue d'un rapport.
    if (reservation.refus !== null) throw new ErreurEnvoi(reservation.refus, 'reglages');
    const refus = typeof destinataires === 'string' ? null : refusDesDestinataires(destinataires);
    if (refus !== null || destinataires === null) {
      throw new ErreurEnvoi(refus ?? MESSAGE_DESTINATAIRES_ILLISIBLES, 'destinataires');
    }
    fait = await envoyerMail({
      a: destinataires,
      objet: reservation.objet,
      corps: reservation.corps,
    });
  } catch (erreur) {
    if (!(erreur instanceof ErreurEnvoi)) throw erreur;
    await ref.update({
      statut: 'echec' satisfies StatutEnvoi,
      tentatives: FieldValue.increment(1),
      derniereErreur: erreur.message.slice(0, LONGUEUR_ERREUR),
      natureErreur: erreur.nature,
      reserveJusquA: null,
    });
    journaliserEchec(ref.id, reservation.type, reservation.tentativesAvant + 1, erreur.nature, erreur.message);
    return 'echec';
  }

  await ref.update({
    statut: 'envoye' satisfies StatutEnvoi,
    idMessage: fait.id,
    envoyeLe: FieldValue.serverTimestamp(),
    derniereErreur: null,
    natureErreur: null,
    reserveJusquA: null,
    // La trace d'un envoi à une liste : les adresses que le serveur a
    // acceptées, et celles qu'il a refusées avec leur code SMTP. Un refus
    // partiel reste `envoye` — le refaire renverrait le mail aux acceptés —,
    // mais il se voit : les résultats le montrent (`RapportEdition`).
    ...(enListe ? { destinatairesServis: fait.acceptes, destinatairesRefuses: fait.refuses } : {}),
  });
  return 'envoye';
}

function reference(base: Firestore, envoiId: string): DocumentReference {
  return base.collection('envois').doc(identifiantOuIntrouvable(envoiId, MESSAGE_ENVOI_INTROUVABLE));
}

/**
 * Tente l'envoi : `envoye` ou `echec` selon le serveur SMTP, `dejaPris` quand il n'y a
 * rien à faire pour cet appel — déjà parti, en cours ailleurs sous un bail
 * valide, ou à bout de tentatives automatiques —, `caduc` pour un rappel qui
 * n'est plus dû (`motifCaducite`) : il passe en `caduc`, sans mail.
 *
 * Sans garde de rôle : il n'est appelé que par le serveur (la route `terminer`
 * pour l'envoi de sa propre session, la tâche planifiée authentifiée par
 * `CRON_SECRET`, et `relancerEnvoi` derrière `exigerQualite`), et ne fait
 * partir qu'un texte déjà rendu, vers le destinataire déjà fixé.
 */
export async function envoyer(envoiId: string): Promise<'envoye' | 'echec' | 'dejaPris' | 'caduc'> {
  const base = firestoreAdmin();
  const ref = reference(base, envoiId);
  // Posé par la transaction quand elle clôt un envoi interrompu ; journalisé
  // après elle seulement, une fois l'écriture acquise.
  const clos: { interrompu: { type: string; tentatives: number } | null } = { interrompu: null };

  const reservation = await base.runTransaction(async (transaction) => {
    // Une transaction se rejoue : chaque essai repart de rien.
    clos.interrompu = null;
    const document = await transaction.get(ref);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_ENVOI_INTROUVABLE);
    const maintenant = Date.now();
    if (!reservable(document, maintenant)) return null;
    const verdict = await motifCaducite(transaction, base, document, maintenant);
    if (verdict !== null && 'caduc' in verdict) {
      rendreCaduc(transaction, document, verdict.caduc);
      return 'caduc' as const;
    }
    const refus = verdict?.refus ?? null;
    if (statutDe(document) !== 'enCours') return reserver(transaction, base, document, maintenant, undefined, refus);

    // Un bail expiré est une tentative qui n'a pas écrit son sort : elle compte.
    // Sans cela, une panne qui se reproduit à chaque essai serait retentée
    // chaque jour, sans fin et sans que l'espace qualité la voie.
    const tentatives = tentativesDe(document) + 1;
    if (tentatives >= TENTATIVES_AUTOMATIQUES) {
      transaction.update(ref, {
        statut: 'echec' satisfies StatutEnvoi,
        tentatives,
        derniereErreur: MESSAGE_INTERROMPU,
        natureErreur: 'interrompu' satisfies NatureEchec,
        reserveJusquA: null,
      });
      clos.interrompu = { type: String(document.get('type') ?? '?'), tentatives };
      return null;
    }
    return reserver(transaction, base, document, maintenant, tentatives, refus);
  });

  if (clos.interrompu) {
    const { type, tentatives } = clos.interrompu;
    journaliserEchec(ref.id, type, tentatives, 'interrompu', MESSAGE_INTERROMPU);
  }
  if (!reservation) return 'dejaPris';
  if (reservation === 'caduc') return 'caduc';
  return fairePartir(ref, reservation);
}

export type RapportReprise = {
  /** Envois retenus et tentés pendant ce passage. */
  repris: number;
  envoyes: number;
  echecs: number;
  /** Envois tentés dont l'essai a levé autre chose qu'un refus du serveur SMTP : journalisés. */
  pannes: number;
  /** Envois retenus mais laissés au passage suivant, le budget de temps épuisé. */
  restants: number;
  /** Rappels retenus qui n'étaient plus dus au moment de partir : passés en `caduc`, sans mail. */
  caducs: number;
};

/**
 * La file que reprend la tâche planifiée, tous types confondus : les `echec` à
 * moins de trois tentatives, les `enCours` au bail expiré, les mails de fin et
 * les rapports de clôture en `aEnvoyer` que l'envoi direct n'a jamais pris —
 * créés il y a plus d'un bail, ce qui laisse à `after()` le temps de faire son
 * travail —, et tous les rappels et rapports hebdomadaires en `aEnvoyer`
 * (`aEnvoyerRetenu`).
 *
 * Une requête par statut, sur l'index simple que Firestore pose de lui-même ;
 * le reste se filtre en mémoire. Les envois partent par vagues de cinq au
 * plus, l'une après l'autre, et aucune vague ne part une fois `budgetMs`
 * écoulé : le reste est compté dans `restants`.
 *
 * **Un envoi en panne n'arrête pas la file.** Document supprimé entre la
 * requête et la réservation, document mal formé, transaction en échec : la
 * panne est journalisée avec l'identifiant, comptée dans `pannes`, et les
 * autres partent. Un envoi pris entre-temps par un autre chemin (`dejaPris`)
 * n'est compté ni dans `envoyes`, ni dans `echecs`, ni dans `pannes`.
 */
export async function reprendreEnvois({ budgetMs = BUDGET_REPRISE_MS }: { budgetMs?: number } = {}): Promise<RapportReprise> {
  const base = firestoreAdmin();
  const maintenant = Date.now();

  const [echecs, enCours, aEnvoyer] = await Promise.all(
    (['echec', 'enCours', 'aEnvoyer'] satisfies StatutEnvoi[]).map((statut) =>
      base.collection('envois').where('statut', '==', statut).get(),
    ),
  );

  const retenus = [
    ...echecs!.docs.filter((document) => reservable(document, maintenant)),
    ...enCours!.docs.filter((document) => reservable(document, maintenant)),
    ...aEnvoyer!.docs.filter((document) => aEnvoyerRetenu(document, maintenant)),
  ].map((document) => document.id);

  const rapport: RapportReprise = { repris: 0, envoyes: 0, echecs: 0, pannes: 0, restants: 0, caducs: 0 };
  for (let debut = 0; debut < retenus.length; debut += ENVOIS_PAR_VAGUE) {
    if (Date.now() - maintenant >= budgetMs) {
      rapport.restants = retenus.length - debut;
      break;
    }
    const vague = retenus.slice(debut, debut + ENVOIS_PAR_VAGUE);
    rapport.repris += vague.length;
    const issues = await Promise.allSettled(vague.map((id) => envoyer(id)));
    issues.forEach((issue, index) => {
      if (issue.status === 'rejected') {
        console.error(`Envoi ${vague[index]} en panne pendant la reprise`, issue.reason);
        rapport.pannes += 1;
      } else if (issue.value === 'envoye') {
        rapport.envoyes += 1;
      } else if (issue.value === 'echec') {
        rapport.echecs += 1;
      } else if (issue.value === 'caduc') {
        rapport.caducs += 1;
      }
    });
  }
  return rapport;
}

/**
 * « Relancer », dans l'espace qualité : remet le compteur de tentatives à zéro
 * et tente aussitôt, dans la même réservation. Refuse (`ErreurEtat`) un mail
 * déjà parti, un envoi en cours ailleurs sous un bail valide, et un rappel qui
 * n'est plus dû (`motifCaducite`) ou déjà sorti de la file : il dirait « avant
 * le … » d'une date passée, ou relancerait un salarié qui a fait le nécessaire.
 * Un rappel trouvé sans objet passe en `caduc` avant le refus : il sort ainsi
 * des envois en échec que l'espace qualité compte.
 *
 * **Chaque relance acceptée s'inscrit dans `journalAudit`** — qui, quand,
 * quel envoi, rien de plus —, dans la transaction même qui réserve l'envoi :
 * pas de relance sans trace, pas de trace sans relance. Le jour où un salarié
 * dit n'avoir jamais reçu un rappel, la qualité montre qu'elle l'a relancé, et
 * quand. Une relance refusée n'a rien fait partir : elle ne s'inscrit pas.
 */
export async function relancerEnvoi(envoiId: string): Promise<'envoye' | 'echec'> {
  const session = await exigerQualite();
  const base = firestoreAdmin();
  const ref = reference(base, envoiId);

  const reservation = await base.runTransaction(async (transaction) => {
    const document = await transaction.get(ref);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_ENVOI_INTROUVABLE);
    const maintenant = Date.now();
    const statut = statutDe(document);
    if (statut === 'envoye') {
      throw new ErreurEtat('Ce mail est déjà parti : il n’y a rien à relancer.');
    }
    if (statut === 'enCours' && bailTenu(document, maintenant)) {
      throw new ErreurEtat('Ce mail est en cours d’envoi. Rechargez la page dans quelques minutes pour voir son sort.');
    }
    if (statut === 'caduc') {
      throw new ErreurEtat(
        `Ce rappel n’a plus d’objet : ${String(document.get('motifCaduc') ?? 'il n’était plus dû.')} Il ne se relance pas.`,
      );
    }
    const verdict = await motifCaducite(transaction, base, document, maintenant);
    if (verdict !== null && 'caduc' in verdict) {
      // Écrit, puis refusé après la transaction : lever ici l'annulerait, et un
      // rappel à bout de tentatives resterait « en échec » pour toujours, compté
      // dans les envois à relancer. Un second clic tombe sur `caduc` ci-dessus.
      rendreCaduc(transaction, document, verdict.caduc);
      return { caduc: verdict.caduc };
    }
    // Des réglages illisibles : la relance se solde par un échec compté qui le dit.
    const reservee = await reserver(transaction, base, document, maintenant, 0, verdict?.refus ?? null);
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'relance',
      envoiId: ref.id,
      par: session.email,
      le: FieldValue.serverTimestamp(),
    });
    return reservee;
  });

  if ('caduc' in reservation) {
    throw new ErreurEtat(`Ce rappel n’a plus d’objet : ${reservation.caduc} Il ne se relance pas.`);
  }
  return fairePartir(ref, reservation);
}

/* ------------------------------------------------- le rappel à l'échéance */

export type RapportRappels = {
  /** Rappels créés pendant ce passage, en `aEnvoyer` : la reprise qui suit les fait partir. */
  planifies: number;
  /** Rappels dus qui existaient déjà : un passage précédent les a créés. */
  dejaLa: number;
  /**
   * Éditions illisibles, tentatives illisibles (leur salarié est écarté) et
   * rappels dont la création a échoué : journalisés.
   */
  erreurs: number;
};

/** Le code gRPC d'une création sur un document existant (`ALREADY_EXISTS`). */
const CODE_DEJA_EXISTANT = 6;

function dejaExistant(erreur: unknown): boolean {
  return typeof erreur === 'object' && erreur !== null && (erreur as { code?: unknown }).code === CODE_DEJA_EXISTANT;
}

type TentativeDuRappel = TentativeResumee & { document: QueryDocumentSnapshot<DocumentData> };

function texteDeTentative(document: DocumentSnapshot, champ: string): string {
  const valeur: unknown = document.get(champ);
  if (typeof valeur !== 'string') throw new Error(`Tentative ${document.ref.path} mal formée : ${champ}.`);
  return valeur;
}

/**
 * Une tentative relue pour le rappel, avec son document. La lecture est celle
 * de `tentativeResumeeDu` : une forme fausse est une panne.
 */
function tentativeDuRappel(document: QueryDocumentSnapshot<DocumentData>): TentativeDuRappel {
  return { document, ...tentativeResumeeDu(document) };
}

/**
 * Les tentatives d'une édition, regroupées par salarié. Une tentative
 * illisible est rendue dans `illisibles`, et son salarié est écarté **en
 * entier** : sans elle, une tentative plus récente pourrait manquer, et un
 * mail partir à tort. Les autres salariés de l'édition passent.
 */
function parSalarieLisible(documents: readonly QueryDocumentSnapshot<DocumentData>[]): {
  parSalarie: Map<string, TentativeDuRappel[]>;
  illisibles: { chemin: string; erreur: unknown }[];
} {
  const parSalarie = new Map<string, TentativeDuRappel[]>();
  const illisibles: { chemin: string; erreur: unknown }[] = [];
  const ecartes = new Set<string>();
  for (const document of documents) {
    const uid: unknown = document.get('uid');
    try {
      const lue = tentativeDuRappel(document);
      if (typeof uid !== 'string') throw new Error(`Tentative ${document.ref.path} mal formée : uid.`);
      const siennes = parSalarie.get(uid) ?? [];
      siennes.push(lue);
      parSalarie.set(uid, siennes);
    } catch (erreur) {
      illisibles.push({ chemin: document.ref.path, erreur });
      if (typeof uid === 'string') ecartes.add(uid);
    }
  }
  for (const uid of ecartes) parSalarie.delete(uid);
  return { parSalarie, illisibles };
}

/**
 * Les rappels dus d'une édition ouverte, créés un par un. Une création en
 * panne est journalisée et comptée ; les autres salariés passent quand même.
 */
async function planifierEdition(
  base: Firestore,
  edition: QueryDocumentSnapshot<DocumentData>,
  maintenantMs: number,
): Promise<RapportRappels> {
  const contenu = contenuDu(edition);
  const reglages = reglagesDe(edition);
  const questionnaireId = questionnaireDu(edition);
  // La correction et les réponses restent en base : le rappel n'en a pas besoin.
  const lesTentatives = await edition.ref
    .collection('passations')
    .select('uid', 'numero', 'statut', 'reussi', 'termineLe', 'pourcentage', 'nom', 'email')
    .get();

  const rapport: RapportRappels = { planifies: 0, dejaLa: 0, erreurs: 0 };

  const { parSalarie, illisibles } = parSalarieLisible(lesTentatives.docs);
  for (const { chemin, erreur } of illisibles) {
    console.error(`Tentative ${chemin} illisible : rappel non planifié`, erreur);
    rapport.erreurs += 1;
  }

  // Un salarié après l'autre : une écriture en vol à la fois, sur une poignée de rappels.
  for (const [uid, siennes] of parSalarie) {
    const du = rappelDu(siennes, maintenantMs, true, reglages);
    if (!du) continue;
    const ref = base.collection('envois').doc(identifiantRappel(edition.id, uid, du.tentative.numero));
    try {
      const tentative = du.tentative.document;
      const email = texteDeTentative(tentative, 'email');
      const nom = texteDeTentative(tentative, 'nom');
      const pourcentage: unknown = tentative.get('pourcentage');
      if (typeof pourcentage !== 'number') {
        throw new Error(`Tentative ${tentative.ref.path} mal formée : pourcentage.`);
      }
      // La passation copie l'adresse en guise de nom quand le compte Google
      // n'en a pas : le prénom se retrouve alors comme le mail de fin l'a trouvé.
      const identite = identiteDuSalarie(nom === email ? '' : nom, email);
      const mail = rendreRappel(contenu.mailRappel, {
        prenom: identite.prenom,
        nom: identite.nom,
        questionnaire: contenu.titre,
        score: pourcentageDuMail(pourcentage),
        seuil: pourcentageDuMail(contenu.seuil),
        // Le jour de la tentative échouée, comme dans son mail de fin.
        date: dateDuMail(new Date(du.tentative.termineLeMs)),
        echeance: dateDuMail(new Date(du.echeanceMs)),
      });
      await ref.create({
        questionnaireId,
        editionId: edition.id,
        uid,
        numero: du.tentative.numero,
        type: 'rappel' satisfies TypeEnvoi,
        destinataire: email,
        objet: mail.objet,
        corps: mail.corps,
        statut: 'aEnvoyer' satisfies StatutEnvoi,
        tentatives: 0,
        derniereErreur: null,
        reserveJusquA: null,
        idMessage: null,
        creeLe: FieldValue.serverTimestamp(),
        envoyeLe: null,
      });
      rapport.planifies += 1;
    } catch (erreur) {
      if (dejaExistant(erreur)) {
        // L'identifiant est fixe : un second passage le même jour, ou le
        // lendemain d'un rappel déjà parti, tombe sur l'existant.
        rapport.dejaLa += 1;
        continue;
      }
      console.error(`Rappel ${ref.id} non planifié`, erreur);
      rapport.erreurs += 1;
    }
  }
  return rapport;
}

/**
 * Planifie les rappels à l'échéance dus à `maintenantMs` (§13.5). Pour chaque
 * édition **ouverte**, chaque salarié en `rattrapageAttendu` dont l'échéance
 * est à `rappelAvantEcheanceJours` jours ou moins, réglage de l'édition
 * (`rappelDu`, rattrapage.ts, §13.10), reçoit un envoi
 * `envois/{editionId}_{uid}_{numero}_rappel`, `type: 'rappel'`, en
 * `aEnvoyer`, le mail déjà rendu. Il ne part pas ici : la reprise qui suit,
 * dans la même tâche, le prend.
 *
 * - **Idempotent** : `create()` sur un identifiant fixe. Une collision veut dire
 *   que le rappel existe déjà ; elle se compte dans `dejaLa`, pas en erreur.
 * - **Un seul rappel par échec, et jamais après l'échéance** : un salarié passé
 *   en `delaiDepasse` sans l'avoir reçu n'en reçoit pas.
 * - **Une édition illisible n'arrête pas les autres** (`allSettled`, comme
 *   `reprendreEnvois`) : elle est journalisée et comptée dans `erreurs`.
 *
 * Sans session : seule la tâche planifiée l'appelle, authentifiée par
 * `CRON_SECRET`. Le bouton « Synchroniser » du back-office ne l'appelle pas.
 */
export async function planifierRappels({ maintenantMs }: { maintenantMs: number }): Promise<RapportRappels> {
  const base = firestoreAdmin();
  const ouvertes = await base.collection('editions').where('statut', '==', 'ouverte').get();

  const rapport: RapportRappels = { planifies: 0, dejaLa: 0, erreurs: 0 };
  // Une édition ouverte par questionnaire : une seule vague, de quelques éditions.
  const issues = await Promise.allSettled(
    ouvertes.docs.map((edition) => planifierEdition(base, edition, maintenantMs)),
  );
  issues.forEach((issue, index) => {
    if (issue.status === 'rejected') {
      console.error(`Rappels de l'édition ${ouvertes.docs[index]?.id ?? '?'} non planifiés`, issue.reason);
      rapport.erreurs += 1;
      return;
    }
    rapport.planifies += issue.value.planifies;
    rapport.dejaLa += issue.value.dejaLa;
    rapport.erreurs += issue.value.erreurs;
  });
  return rapport;
}

/* ------------------------------------------- le rapport d'état à la qualité */

export type RapportRapports = {
  /** Rapports hebdomadaires créés pendant ce passage, un par édition ouverte, en `aEnvoyer`. */
  planifies: number;
  /** Éditions dont le rapport du jour existait déjà : un passage précédent l'a créé. */
  dejaLa: number;
  /** Éditions illisibles, ou dont la création a échoué : journalisées. */
  erreurs: number;
};

/** Les champs d'une tentative dont les chiffres ont besoin : ni réponses, ni correction, ni identité. */
const CHAMPS_DU_RAPPORT = ['uid', 'numero', 'statut', 'reussi', 'termineLe'] as const;

/**
 * Le rapport du jour d'une édition ouverte : `cree`, `dejaLa` s'il existait, ou
 * `close` si l'édition a été close entre la requête et la création.
 *
 * Les tentatives sont lues hors transaction, puis **une transaction relit le
 * seul document de l'édition** et ne crée le rapport que si elle est encore
 * ouverte. `cloreEdition` écrit ce document : les deux se sérialisent, et un
 * rapport hebdomadaire ne peut plus partir après celui de la clôture. Le
 * rapport se calcule sur cette relecture : il porte l'effectif de l'instant
 * (`modifierEffectif` écrit le même document, §13.9). Rien d'autre n'est
 * verrouillé : un `terminer` concurrent ne l'attend pas.
 */
async function rapporterEdition(
  base: Firestore,
  edition: QueryDocumentSnapshot<DocumentData>,
  maintenantMs: number,
): Promise<'cree' | 'dejaLa' | 'close' | 'archive'> {
  const lesTentatives = await edition.ref.collection('passations').select(...CHAMPS_DU_RAPPORT).get();
  const refEnvoi = base.collection('envois').doc(identifiantRapport(edition.id, jourIsoParis(maintenantMs)));
  const requetes = requetesDuRapport(base, edition.id);
  return base.runTransaction(async (transaction) => {
    // L'identifiant est celui du jour : un second passage le même lundi tombe sur l'existant.
    // Le journal de l'effectif et les rapports précédents se lisent avec l'édition :
    // l'effectif du rapport et les changements qu'il annonce viennent de la même lecture.
    const [relue, envoi, modificationsEffectif, rapports] = await Promise.all([
      transaction.get(edition.ref),
      transaction.get(refEnvoi),
      transaction.get(requetes.modificationsEffectif),
      transaction.get(requetes.rapports),
    ]);
    if (!relue.exists || statutEditionDe(relue.get('statut')) !== 'ouverte') return 'close';
    // Un questionnaire archivé ne déclenche plus aucun rapport d'état. L'archivage
    // exige toutes ses éditions closes : une édition ouverte ici a été écrite hors
    // de l'outil. Lu après l'édition : une transaction lit tout avant d'écrire.
    const questionnaire = await transaction.get(base.collection('questionnaires').doc(questionnaireDu(relue)));
    if (questionnaire.exists && estArchive(questionnaire)) return 'archive';
    if (envoi.exists) return 'dejaLa';
    // Sur l'édition relue : l'effectif est celui de l'instant de la planification,
    // même modifié depuis la requête (`modifierEffectif` écrit ce document).
    transaction.create(
      refEnvoi,
      envoiDuRapport({
        edition: relue,
        tentatives: lesTentatives.docs,
        lectures: { modificationsEffectif: modificationsEffectif.docs, rapports: rapports.docs },
        maintenantMs,
      }),
    );
    return 'cree';
  });
}

/**
 * Le rapport d'état hebdomadaire à la qualité (§13.8). **Le lundi seulement**
 * (date de Paris), chaque édition **ouverte** reçoit un envoi
 * `envois/{editionId}_rapport_{AAAA-MM-JJ}`, `type: 'rapport'`, en
 * `aEnvoyer`, l'objet et le corps rendus et les chiffres figés : la reprise
 * qui suit, dans la même tâche, le fait partir à la qualité, liste relue au
 * départ (`destinatairesDe`). Les autres jours, rien.
 *
 * - **Aucun nom, aucune adresse, aucun uid** dans le rapport (`envoiDuRapport`).
 * - **Idempotent** : `create()` sur l'identifiant du jour ; une collision se
 *   compte dans `dejaLa`.
 * - Une édition close ne reçoit plus de rapport hebdomadaire : son dernier
 *   rapport est celui de la clôture (`cloreEdition`).
 * - **Un questionnaire archivé n'en déclenche aucun** : l'archivage exige
 *   toutes ses éditions closes, et une édition ouverte sous un questionnaire
 *   archivé — écrite hors de l'outil — est comptée en erreur, journalisée.
 *   Ses rappels aux salariés suivent leur édition : close, ils sont caducs.
 * - **Une édition illisible n'arrête pas les autres** (`allSettled`) : elle est
 *   journalisée et comptée dans `erreurs`.
 *
 * Une édition close entre la requête et la création ne reçoit rien
 * (`rapporterEdition` la relit dans sa transaction) : ni planifiée, ni déjà là,
 * ni en erreur.
 *
 * Sans session : seule la tâche planifiée l'appelle, authentifiée par
 * `CRON_SECRET`. Le bouton « Synchroniser » du back-office ne l'appelle pas.
 */
export async function planifierRapports({ maintenantMs }: { maintenantMs: number }): Promise<RapportRapports> {
  const rapport: RapportRapports = { planifies: 0, dejaLa: 0, erreurs: 0 };
  if (!estJourDeParis(maintenantMs, LUNDI)) return rapport;

  const base = firestoreAdmin();
  const ouvertes = await base.collection('editions').where('statut', '==', 'ouverte').get();
  // Une édition ouverte par questionnaire : une seule vague, de quelques éditions.
  const issues = await Promise.allSettled(
    ouvertes.docs.map((edition) => rapporterEdition(base, edition, maintenantMs)),
  );
  issues.forEach((issue, index) => {
    if (issue.status === 'rejected') {
      console.error(`Rapport d'état de l'édition ${ouvertes.docs[index]?.id ?? '?'} non créé`, issue.reason);
      rapport.erreurs += 1;
    } else if (issue.value === 'cree') {
      rapport.planifies += 1;
    } else if (issue.value === 'dejaLa') {
      rapport.dejaLa += 1;
    } else if (issue.value === 'archive') {
      // Un état que l'outil ne produit pas : compté et journalisé, sans rapport.
      console.error(
        `Rapport d'état de l'édition ${ouvertes.docs[index]?.id ?? '?'} non créé : elle est ouverte, ` +
          'mais son questionnaire est archivé. L’édition a été rouverte hors de l’outil.',
      );
      rapport.erreurs += 1;
    }
  });
  return rapport;
}
