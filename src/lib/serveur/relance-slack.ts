import 'server-only';

import { FieldValue, type DocumentReference, type Firestore } from 'firebase-admin/firestore';

import type { MembreAnnuaire } from '@/lib/airtable/commerciaux';
import { adresseApplication } from '@/lib/env/adresse-application';
import { firestoreAdmin } from '@/lib/firebase/admin';
import type { NatureEchec } from '@/lib/questionnaires/envoi';
import { ajouterJoursParis, estJourDeParis, jourIsoParis, MARDI } from '@/lib/questionnaires/rattrapage';
import { aJoueRecemment, lireComptes } from '@/lib/relance/activite';
import { composerTexte, tirerTexte } from '@/lib/relance/textes';
import { ErreurAnnuaireAbsent, lireAnnuaire } from '@/lib/serveur/annuaire';
import {
  DELAI_APPEL_SLACK_MS,
  envoyerMessageSlack,
  ErreurSlack,
  estIdentifiantSlack,
  lireJetonSlack,
} from '@/lib/slack/client';

/**
 * La relance Slack du mardi : un message privé à chaque commercial qui n'a pas
 * joué depuis sept jours, et à eux seuls.
 *
 * **Deux conditions pour être relancé** : être membre de l'annuaire (donc
 * « Actif » dans Airtable) et avoir un identifiant Slack. Il n'y a pas de case
 * d'exclusion.
 *
 * **`relancesSlack/{AAAA-MM-JJ}_{identifiant Slack}`** : un document par mardi
 * et par personne, créé par `create()` juste avant l'envoi. Vercel peut lancer
 * deux fois le même passage, et Slack n'offre rien contre les doublons : c'est
 * ce document qui garantit un seul message. La clé porte l'identifiant Slack et
 * non l'uid, parce que quelqu'un qui ne s'est jamais connecté n'en a pas. Il ne
 * porte ni nom ni adresse. Jamais la collection `envois` : sa reprise prend
 * tout, et enverrait un mail.
 *
 * **Aucune reprise.** Un échec est définitif, une issue inconnue aussi : la
 * prochaine chance est le mardi suivant. Un passage manqué est perdu.
 *
 * Le journal ne porte ni nom ni adresse : l'identifiant de la ligne Airtable,
 * ou celui de la réservation.
 */

const COLLECTION = 'relancesSlack';

/**
 * **Le calcul du temps.** Vercel coupe la fonction à 60 s, et la reprise des
 * mails, qui passe après, peut en prendre 40 : restent 20 s pour les deux
 * synchronisations, les rappels, les rapports et la relance. Elle en prend 12
 * au plus, et en laisse 8 au reste.
 *
 * Une personne coûte au pire 5 s : créer la réservation (1 s), appeler Slack
 * (3 s), écrire l'issue (1 s). On n'entame donc plus personne quand il reste
 * moins de 5 s : le dernier départ a lieu à 7 s au plus tard, et le total ne
 * dépasse pas 12 s. Dix personnes tiennent dans ces 7 s tant que chacune
 * prend moins de 0,7 s environ.
 *
 * Les lectures sont bornées à 3 s chacune, en deux temps (l'annuaire et les
 * comptes, puis l'activité de tous à la fois).
 */
export const BUDGET_RELANCE_MS = 12_000;
const DELAI_LECTURE_MS = 3_000;
const DELAI_ECRITURE_MS = 1_000;
export const RESERVE_PAR_PERSONNE_MS = DELAI_ECRITURE_MS + DELAI_APPEL_SLACK_MS + DELAI_ECRITURE_MS;

/** Le code gRPC d'un `create()` sur un document qui existe. */
const DEJA_EXISTANT = 6;

export type IssueRelance = 'reservee' | 'envoyee' | 'echec' | 'inconnue';

/** Des comptes, jamais un nom ni une adresse : ce rapport sort dans la réponse du cron. */
export type RapportRelance = {
  /** Pourquoi la relance n'a pas eu lieu, ou s'est arrêtée ; `null` si elle est allée au bout. */
  arret: 'autreJour' | 'horsProduction' | 'reglages' | 'authentification' | null;
  envoyees: number;
  echecs: number;
  /** Délai dépassé : le message est peut-être parti. */
  inconnues: number;
  /** Un autre passage du même mardi les a prises. */
  dejaReservees: number;
  dejaJoue: number;
  sansIdentifiant: number;
  /** On ignore si la personne a joué : elle n'est pas relancée. */
  lecturesEnEchec: number;
  /** Budget épuisé, ou boucle arrêtée : rien n'a été réservé pour elles. */
  nonAtteints: number;
};

/** Le SDK n'accepte pas de signal : on cesse d'attendre, l'opération finit ou non de son côté. */
async function avecDelai<T>(operation: Promise<T>, delaiMs: number, quoi: string): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined;
  const echeance = new Promise<never>((_, rejeter) => {
    minuterie = setTimeout(() => rejeter(new Error(`${quoi} : aucune réponse de Firestore en ${delaiMs} ms.`)), delaiMs);
  });
  try {
    return await Promise.race([operation, echeance]);
  } finally {
    clearTimeout(minuterie);
  }
}

type Destinataire = { membre: MembreAnnuaire; slack: string };

/** Le texte reçu le mardi précédent, `null` si la personne n'en a pas reçu. */
async function textePrecedent(base: Firestore, mardiPrecedent: string, slack: string): Promise<number | null> {
  const texte: unknown = (await base.collection(COLLECTION).doc(`${mardiPrecedent}_${slack}`).get()).get('texte');
  return typeof texte === 'number' ? texte : null;
}

/** `false` si un autre passage du même mardi a déjà pris cette personne. Toute autre panne remonte. */
async function reserver(ref: DocumentReference, donnees: { mardi: string; slack: string; texte: number }): Promise<boolean> {
  try {
    await avecDelai(
      ref.create({
        ...donnees,
        issue: 'reservee' satisfies IssueRelance,
        nature: null,
        code: null,
        reserveeLe: FieldValue.serverTimestamp(),
        termineeLe: null,
      }),
      DELAI_ECRITURE_MS,
      'Réservation',
    );
    return true;
  } catch (erreur) {
    if ((erreur as { code?: unknown }).code === DEJA_EXISTANT) return false;
    throw erreur;
  }
}

/** Un échec définitif : la même forme que les envois de mail (`journaliserEchec`), sans tentative à compter. */
function journaliserEchec(reservation: string, nature: NatureEchec, motif: string): void {
  console.error(`Relance Slack ${reservation} en échec, définitif : aucune reprise. Nature : ${nature}. Motif : ${motif}`);
}

/**
 * Relance les commerciaux qui n'ont pas joué depuis sept jours. Ne fait rien
 * hors du mardi de Paris, ni ailleurs qu'en production (`VERCEL_ENV`) : une
 * prévisualisation, un poste local et la recette n'écrivent jamais à personne.
 *
 * Sans session : seule la tâche planifiée l'appelle, authentifiée par
 * `CRON_SECRET`. Le bouton « Synchroniser » du back-office ne l'appelle pas.
 */
export async function envoyerRelances({
  maintenantMs,
  env = process.env,
  hasard = Math.random,
  horloge = Date.now,
}: {
  maintenantMs: number;
  env?: Readonly<Record<string, string | undefined>>;
  hasard?: () => number;
  /** Mesure le budget seulement ; le jour et la fenêtre viennent de `maintenantMs`. */
  horloge?: () => number;
}): Promise<RapportRelance> {
  const debut = horloge();
  const rapport: RapportRelance = {
    arret: null,
    envoyees: 0,
    echecs: 0,
    inconnues: 0,
    dejaReservees: 0,
    dejaJoue: 0,
    sansIdentifiant: 0,
    lecturesEnEchec: 0,
    nonAtteints: 0,
  };

  if (!estJourDeParis(maintenantMs, MARDI)) return { ...rapport, arret: 'autreJour' };
  if (env.VERCEL_ENV !== 'production') return { ...rapport, arret: 'horsProduction' };

  const mardi = jourIsoParis(maintenantMs);
  let jeton: string;
  let lien: string;
  try {
    jeton = lireJetonSlack(env);
    lien = adresseApplication(env);
  } catch (erreur) {
    // Ces deux lectures ne lèvent que des phrases fixes, sans la valeur en cause.
    journaliserEchec(`du ${mardi}`, 'reglages', (erreur as Error).message);
    return { ...rapport, arret: 'reglages' };
  }

  const base = firestoreAdmin();
  const [annuaire, comptesDe] = await avecDelai(
    Promise.all([lireAnnuaire(), lireComptes(base)]),
    DELAI_LECTURE_MS,
    'Lecture de l’annuaire et des comptes',
  );
  if (annuaire === null) throw new ErreurAnnuaireAbsent();

  const joignables: Destinataire[] = [];
  for (const membre of annuaire.membres) {
    if (membre.slack && estIdentifiantSlack(membre.slack)) {
      joignables.push({ membre, slack: membre.slack });
      continue;
    }
    rapport.sansIdentifiant += 1;
    console.warn(
      `Relance Slack du ${mardi} : ligne Airtable ${membre.airtableId} non joignable, identifiant Slack ` +
        `${membre.slack ? 'mal formé' : 'absent'}.`,
    );
  }

  const mardiPrecedent = jourIsoParis(ajouterJoursParis(maintenantMs, -7));
  const lectures = await Promise.allSettled(
    joignables.map(({ membre, slack }) =>
      avecDelai(
        Promise.all([
          aJoueRecemment(base, comptesDe(membre.email), maintenantMs),
          textePrecedent(base, mardiPrecedent, slack),
        ]),
        DELAI_LECTURE_MS,
        'Lecture de l’activité',
      ),
    ),
  );

  const aRelancer: { slack: string; precedent: number | null }[] = [];
  lectures.forEach((lecture, rang) => {
    const { membre, slack } = joignables[rang]!;
    if (lecture.status === 'rejected') {
      rapport.lecturesEnEchec += 1;
      console.error(
        `Relance Slack du ${mardi} : activité illisible pour la ligne Airtable ${membre.airtableId}, personne non relancée.`,
        lecture.reason,
      );
      return;
    }
    const [aJoue, precedent] = lecture.value;
    if (aJoue) rapport.dejaJoue += 1;
    else aRelancer.push({ slack, precedent });
  });

  // L'une après l'autre : un refus d'authentification doit arrêter tout le reste.
  for (const [rang, { slack, precedent }] of aRelancer.entries()) {
    if (horloge() - debut > BUDGET_RELANCE_MS - RESERVE_PAR_PERSONNE_MS) {
      rapport.nonAtteints = aRelancer.length - rang;
      console.error(
        `Relance Slack du ${mardi} : budget de ${BUDGET_RELANCE_MS} ms épuisé, ${rapport.nonAtteints} destinataire(s) non atteint(s).`,
      );
      break;
    }

    const texte = tirerTexte(precedent, hasard);
    const ref = base.collection(COLLECTION).doc(`${mardi}_${slack}`);
    try {
      if (!(await reserver(ref, { mardi, slack, texte }))) {
        rapport.dejaReservees += 1;
        continue;
      }
    } catch (erreur) {
      // Sans réservation certaine, pas de message.
      rapport.echecs += 1;
      journaliserEchec(ref.id, 'interrompu', `réservation impossible, rien n’est parti (${(erreur as Error).message})`);
      continue;
    }

    let issue: IssueRelance = 'envoyee';
    let refus: ErreurSlack | null = null;
    try {
      await envoyerMessageSlack({ jeton, slack, texte: composerTexte(texte, { slack, lien }) });
      rapport.envoyees += 1;
    } catch (erreur) {
      if (!(erreur instanceof ErreurSlack)) throw erreur;
      refus = erreur;
      issue = erreur.issueInconnue ? 'inconnue' : 'echec';
      if (erreur.issueInconnue) rapport.inconnues += 1;
      else rapport.echecs += 1;
      journaliserEchec(ref.id, erreur.nature, erreur.message);
    }

    try {
      await avecDelai(
        ref.update({
          issue,
          nature: refus?.nature ?? null,
          code: refus?.code ?? null,
          termineeLe: FieldValue.serverTimestamp(),
        }),
        DELAI_ECRITURE_MS,
        'Écriture de l’issue',
      );
    } catch (erreur) {
      // La réservation tient : la personne ne sera pas relancée deux fois.
      console.error(`Relance Slack ${ref.id} : issue « ${issue} » non écrite, la réservation reste en l'état.`, erreur);
    }

    if (refus?.nature === 'authentification') {
      rapport.arret = 'authentification';
      rapport.nonAtteints = aRelancer.length - rang - 1;
      break;
    }
  }
  return rapport;
}
