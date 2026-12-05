import 'server-only';

import { createHash } from 'node:crypto';

import { FieldValue, Timestamp, type DocumentData, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';

import { estAdresseSimple, estDuDomaine } from '@/lib/auth/domaine';
import { exigerQualite } from '@/lib/auth/session-serveur';
import { envServeur } from '@/lib/env/serveur';
import { firestoreAdmin } from '@/lib/firebase/admin';
import {
  enCsv,
  nomDeFichierCsv,
  type EchangeSalarie,
  type LignePassation,
  type EtatRappel,
  type SalarieCsv,
} from '@/lib/questionnaires/csv';
import {
  echecDefinitif,
  estNatureEchec,
  estStatutEnvoi,
  type DestinataireRefuse,
  type NatureEchec,
  type StatutEnvoi,
  type TypeEnvoi,
} from '@/lib/questionnaires/envoi';
import { empreinteDe, memeContenu } from '@/lib/questionnaires/empreinte';
import { formeContenu } from '@/lib/questionnaires/forme';
import { comptesTentatives } from '@/lib/questionnaires/comptes';
import {
  DELAI_RATTRAPAGE_PROPOSE,
  MODELE_RAPPORT_PAR_DEFAUT,
  MESSAGE_FAUTES_D_ECRITURE,
  problemesAvantOuverture,
  problemesDEcritureDuBrouillon,
  RAPPEL_AVANT_ECHEANCE_PROPOSE,
  SEUIL_PAR_DEFAUT,
  type ContenuEdition,
} from '@/lib/questionnaires/modele';
import { planRemisVerifie, type NaturePlan } from '@/lib/questionnaires/plan';
import {
  editionQuiEmpecheLArchivage,
  messageArchivageRefuse,
  messageSuppressionRefusee,
} from '@/lib/qualite/questionnaire';
import { pasCommence, tauxDesSalaries, type Taux } from '@/lib/questionnaires/rapport';
import {
  derniereTentative,
  echeanceRattrapage,
  etatSalarie,
  type EtatSalarie,
  type ReglagesRattrapage,
} from '@/lib/questionnaires/rattrapage';
import {
  ErreurConflit,
  ErreurEtat,
  ErreurIntrouvable,
  ErreurRequete,
  ErreurValidation,
  MESSAGE_EDITION_INTROUVABLE,
  MESSAGE_GRAINE_REFUSEE,
  MESSAGE_QUESTIONNAIRE_INTROUVABLE,
} from '@/lib/serveur/erreurs-questionnaires';
import {
  archiveDu,
  contenuDu,
  destinatairesDu,
  effectifDe,
  estArchive,
  identifiant,
  identifiantEnvoi,
  identifiantOuIntrouvable,
  identifiantRappel,
  identifiantRapportCloture,
  millisecondes,
  numeroDu,
  questionnaireDu,
  reglagesDe,
  statutDe,
  texteOuNull,
  type Archive,
  type StatutEdition,
} from '@/lib/serveur/lecture-edition';
import {
  copiesDe,
  effacerPerimees,
  supprimerCopies,
  trierCopies,
  type CopieDUnAutre,
  type MaCopie,
} from '@/lib/serveur/copies-de-travail';
import {
  envoiDuRapportDeCloture,
  MESSAGE_SANS_ADRESSE,
  MESSAGE_SANS_ADRESSE_RAPPORT_FINAL,
  RapportIllisible,
  requetesDuRapport,
  type MomentRapport,
} from '@/lib/serveur/rapports';

/**
 * L'éditeur de questionnaires, côté serveur : ce que l'équipe qualité crée,
 * modifie, ouvre, clôt et réédite.
 *
 * **Par le serveur, pas par les règles.** Les règles Firestore ferment
 * `questionnaires/`, `editions/` et `journalAudit/` à tout client, qualité
 * comprise ; ce module passe par le SDK Admin, qui les ignore. Ses garanties
 * sont donc celles de son code, et `tests/serveur/questionnaires-garde.test.ts`
 * les vérifie :
 *
 * 1. **`server-only`** — les bonnes réponses ne partent jamais au navigateur
 *    par un import.
 * 2. **Toute fonction exportée commence par `await exigerQualite()`**, avant le
 *    moindre accès à la base **et avant de juger la requête** : les entrées
 *    venues du réseau arrivent brutes (`unknown`), et leur forme ne se vérifie
 *    qu'une fois le rôle établi. Un appelant sans le rôle reçoit son 401 ou
 *    son 403, jamais un 400 qui lui décrirait ce que la route attend.
 * 3. **Seuls `src/app/qualite/` et `src/app/api/qualite/` l'importent.**
 *
 * **Les transitions passent par des transactions.** Le verrou optimiste du
 * brouillon (`version`), l'unicité de l'édition ouverte et le numéro de la
 * nouvelle édition se lisent et s'écrivent dans la même transaction : deux
 * gestes simultanés ne peuvent pas lire le même état et réussir tous les deux.
 * Tout refus est levé **dans** la transaction, qui n'écrit alors rien.
 *
 * **Le titre circule de l'édition vers le questionnaire, à l'ouverture
 * seulement.** Un brouillon renommé ne touche pas au questionnaire : celui-ci
 * porte le titre de ce qui a été diffusé en dernier.
 *
 * **Une fois ouverte, l'édition ne change plus**, sauf `statut`, `closeLe`,
 * `closePar`, `rapportClotureEnEchec` — posé si le rapport de clôture n'a pas
 * pu s'établir, retiré quand `produireRapportFinal` le produit — et
 * `effectifConcerne`, tant qu'elle est ouverte (`modifierEffectif`, journalisé)
 * (conception, section 5, §13.8 et §13.9) : l'empreinte posée à l'ouverture
 * doit rester celle du contenu, et l'effectif n'y entre pas.
 *
 * **Les destinataires du rapport d'état sont un réglage du questionnaire**,
 * pas de l'édition ni de l'environnement (`destinatairesRapport`,
 * `modifierDestinatairesRapport`, journalisé) : une décision de la qualité,
 * qui se règle dans son espace. Ils n'ouvrent aucun accès.
 *
 * **La clôture ferme les tentatives en cours** (§13.7) : chacune passe en
 * `interrompue`, dans la même transaction que le statut de l'édition. Une
 * tentative interrompue est terminale ; dans six mois, elle se distingue d'un
 * abandon. Elle crée aussi, dans la même transaction, le dernier rapport
 * d'état à la qualité (§13.8), sans aucun nom.
 */

export type { Archive, StatutEdition } from '@/lib/serveur/lecture-edition';
export type { EchangeSalarie, EtatRappel, LignePassation } from '@/lib/questionnaires/csv';
export type { EtatSalarie } from '@/lib/questionnaires/rattrapage';
export type { ComptesTentatives } from '@/lib/questionnaires/comptes';
export type { Taux } from '@/lib/questionnaires/rapport';

export type ResumeQuestionnaire = {
  id: string;
  /** Le titre du questionnaire : celui de sa dernière édition ouverte, ou de sa création. */
  titre: string;
  /**
   * L'édition ouverte s'il y en a une — c'est elle qui reçoit des passations —,
   * sinon la plus récente. `null` quand toutes ont été supprimées. Son `titre`
   * peut différer de celui du questionnaire : c'est celui du brouillon.
   */
  editionCourante: { id: string; numero: number; statut: StatutEdition; titre: string } | null;
  /**
   * **Des salariés, pas des tentatives** : ceux qui ont terminé au moins une
   * tentative de l'édition courante. Un salarié échoué puis réussi compte une
   * fois.
   */
  salariesAyantTermine: number;
  /**
   * Des envois, donc un par tentative terminée : un salarié qui a échoué puis
   * refait le questionnaire en a deux. Envois de l'édition courante en échec
   * **définitif** : trois tentatives ou
   * plus, la tâche planifiée ne les reprendra plus. C'est le chiffre qui
   * appelle « Relancer ».
   */
  envoisEnEchec: number;
  /** Envois en échec que la tâche planifiée reprendra d'elle-même. */
  envoisEnAttenteDeReprise: number;
  /**
   * À qui part le rapport d'état de ses éditions (§13.8), relu à chaque envoi.
   * Un questionnaire sans le champ se lit comme `QUALITE_EMAILS`. **`null` :
   * le champ est illisible en base** — le questionnaire reste dans la liste,
   * l'écran le signale, et `modifierDestinatairesRapport` le répare.
   */
  destinatairesRapport: string[] | null;
  /**
   * Les modifications de cette liste, de la plus ancienne à la plus récente,
   * relues dans `journalAudit`. Une entrée illisible est sautée et
   * journalisée : le reste de l'historique s'affiche.
   */
  historiqueDestinataires: ModificationDestinataires[];
  /** Qui l'a archivé, et quand (`archiverQuestionnaire`) ; `null` pour un questionnaire en cours. */
  archive: Archive | null;
};

/** Une modification des destinataires du rapport d'état, relue dans `journalAudit`. */
export type ModificationDestinataires = {
  /** L'adresse de la personne de la qualité qui l'a faite. */
  par: string;
  leMs: number | null;
  /** `null` : la liste en place était illisible, et cette modification l'a réparée. */
  ancien: string[] | null;
  nouveau: string[];
};

/** Une édition telle que l'éditeur la lit. Sérialisable : horodatages en millisecondes. */
export type EditionComplete = ContenuEdition & {
  id: string;
  questionnaireId: string;
  numero: number;
  statut: StatutEdition;
  empreinte: string | null;
  version: number;
  creeLeMs: number | null;
  modifieLeMs: number | null;
  /** Qui a fait la dernière modification : le conflit le nomme. `null` avant le premier enregistrement. */
  modifiePar: string | null;
  ouverteLeMs: number | null;
  closeLeMs: number | null;
  ouvertePar: string | null;
  closePar: string | null;
};

/**
 * Ce que l'éditeur reçoit (B3) : l'édition, la copie de travail de la personne
 * connectée, et **le nom et l'instant** des copies des autres — jamais leur
 * contenu (`copies-de-travail.ts`).
 */
export type EditeurBrouillon = {
  edition: EditionComplete;
  /** Le titre du questionnaire, pour le retour vers sa page ; vide s'il est illisible. */
  titreQuestionnaire: string;
  maCopie: MaCopie | null;
  autres: CopieDUnAutre[];
  /**
   * Les destinataires du rapport d'état, lus comme l'envoi les lira : la
   * confirmation d'ouverture dit à combien de personnes il partira chaque lundi.
   * `null` s'ils sont illisibles.
   */
  destinatairesRapport: string[] | null;
};

export type QuestionnaireCree = { questionnaireId: string; editionId: string };
export type BrouillonEnregistre = { version: number };
export type EditionOuverte = { empreinte: string };
export type EditionCreee = { editionId: string };
/**
 * L'envoi du rapport d'état de la clôture, que la route confie à `after()`, ou
 * `null` si l'édition ne permettait pas de l'établir (journalisé).
 */
export type ClotureFaite = { rapportCloture: string | null };
/** L'effectif de l'édition après le geste, qu'il ait écrit ou non. */
export type EffectifEnPlace = { effectifConcerne: number };
/** L'envoi du rapport final produit après coup, que la route confie à `after()`. */
export type RapportFinalProduit = { rapportCloture: string };
/** Les destinataires du rapport d'état après le geste, qu'il ait écrit ou non. */
export type DestinatairesEnPlace = { destinatairesRapport: string[] };

/** Une édition sur la page de son questionnaire (B2) : sans contenu, sans bonnes réponses. */
export type EditionDuQuestionnaire = {
  id: string;
  numero: number;
  statut: StatutEdition;
  ouverteLeMs: number | null;
  closeLeMs: number | null;
  /**
   * **Des salariés, pas des tentatives**, comme dans la liste : ceux qui ont
   * terminé au moins une tentative de cette édition. Zéro pour un brouillon,
   * sans lecture : personne n'a pu y répondre.
   */
  salariesAyantTermine: number;
};

/**
 * Un questionnaire tel que sa page le lit (B2) : ses éditions, de la plus
 * récente à la plus ancienne, et les destinataires de son rapport d'état avec
 * leur historique — la liste `null` quand elle est illisible en base, comme
 * dans `ResumeQuestionnaire` : l'écran le dit, sans tomber. Une entrée de
 * l'historique illisible est sautée et journalisée.
 */
export type DetailQuestionnaire = {
  id: string;
  titre: string;
  editions: EditionDuQuestionnaire[];
  destinatairesRapport: string[] | null;
  historiqueDestinataires: ModificationDestinataires[];
  archive: Archive | null;
};

const MESSAGE_EFFECTIF_INVALIDE =
  "L'effectif concerné est un nombre entier d'au moins 1 : celui des salariés à qui s'adresse le questionnaire.";

const MESSAGE_RAPPORT_FINAL_EXISTE =
  'Le rapport final existe déjà : il a été créé à la clôture, ou produit depuis. Son envoi se suit dans la ' +
  'liste des rapports de l’édition.';

function editions(base: Firestore) {
  return base.collection('editions');
}

function questionnaires(base: Firestore) {
  return base.collection('questionnaires');
}

function versionDeLaRequete(valeur: unknown): number {
  if (typeof valeur !== 'number' || !Number.isInteger(valeur)) throw new ErreurRequete();
  return valeur;
}

function versionDu(document: DocumentSnapshot<DocumentData>): number {
  const version = document.get('version');
  if (typeof version !== 'number') throw new Error(`Édition ${document.id} mal formée : version absente.`);
  return version;
}

/** Les tentatives d'un envoi ; un envoi qui n'en porte pas n'a pas encore été tenté. */
function tentativesDe(envoi: DocumentSnapshot<DocumentData>): number {
  const tentatives: unknown = envoi.get('tentatives');
  return typeof tentatives === 'number' ? tentatives : 0;
}

/** Les champs d'une édition neuve, en brouillon, autour d'un contenu. */
function editionNeuve(questionnaireId: string, numero: number, contenu: ContenuEdition) {
  const maintenant = FieldValue.serverTimestamp();
  return {
    questionnaireId,
    numero,
    statut: 'brouillon' satisfies StatutEdition,
    ...contenu,
    empreinte: null,
    version: 1,
    creeLe: maintenant,
    modifieLe: maintenant,
    ouverteLe: null,
    closeLe: null,
    ouvertePar: null,
    closePar: null,
  };
}

/**
 * Le contenu d'une édition n° 1 : le titre du questionnaire, et tout le reste à
 * écrire — le mail de fin, le rappel et le rapport d'état à la qualité, que
 * l'ouverture exige tous trois, l'effectif concerné, qu'elle exige aussi, et la
 * clôture prévue, facultative. Le rapport d'état part d'un exemple
 * (`MODELE_RAPPORT_PAR_DEFAUT`) : sans effectif, l'édition ne s'ouvre pas.
 * Le délai de rattrapage et le rappel sont **proposés** à 15 et 5 jours
 * (§13.10) : la qualité les change avant l'ouverture, qui les fige.
 */
function contenuVide(titre: string): ContenuEdition {
  return {
    titre,
    description: '',
    questions: [],
    seuil: SEUIL_PAR_DEFAUT,
    // Les deux plans (§13.11), à écrire : l'ouverture les exige.
    plansAction: { reussite: '', consolidation: '' },
    mail: { objet: '', corps: '' },
    mailRappel: { objet: '', corps: '' },
    // Un exemple, que la qualité remplace : il passe la validation (§13.8).
    mailRapport: { ...MODELE_RAPPORT_PAR_DEFAUT },
    effectifConcerne: null,
    cloturePrevueLe: null,
    delaiRattrapageJours: DELAI_RATTRAPAGE_PROPOSE,
    rappelAvantEcheanceJours: RAPPEL_AVANT_ECHEANCE_PROPOSE,
  };
}

/**
 * La liste de l'espace qualité : titre, édition courante, salariés qui l'ont
 * terminée et envois en échec.
 */
export async function listerQuestionnaires(): Promise<ResumeQuestionnaire[]> {
  await exigerQualite();
  const base = firestoreAdmin();

  // Une projection : la liste n'a pas besoin des questions, qui portent les
  // bonnes réponses et l'essentiel du poids. L'historique des destinataires,
  // tous questionnaires confondus, en une seule requête sur l'action, regroupé
  // en mémoire : il ne grossit qu'avec le nombre de modifications.
  const [lesQuestionnaires, lesEditions, lesDestinataires] = await Promise.all([
    questionnaires(base).orderBy('creeLe', 'desc').get(),
    editions(base).select('questionnaireId', 'numero', 'statut', 'titre').get(),
    base.collection('journalAudit').where('action', '==', 'destinatairesRapport').get(),
  ]);

  const historiques = historiquesParQuestionnaire(lesDestinataires.docs);

  type Courante = NonNullable<ResumeQuestionnaire['editionCourante']>;
  const parQuestionnaire = new Map<string, Courante[]>();
  for (const document of lesEditions.docs) {
    const questionnaireId = questionnaireDu(document);
    const liste = parQuestionnaire.get(questionnaireId) ?? [];
    liste.push({
      id: document.id,
      numero: numeroDu(document),
      statut: statutDe(document.get('statut')),
      titre: String(document.get('titre') ?? ''),
    });
    parQuestionnaire.set(questionnaireId, liste);
  }

  return Promise.all(
    lesQuestionnaires.docs.map(async (document): Promise<ResumeQuestionnaire> => {
      const siennes = parQuestionnaire.get(document.id) ?? [];
      const courante =
        siennes.find((edition) => edition.statut === 'ouverte') ??
        siennes.reduce<Courante | null>(
          (plusRecente, edition) => (!plusRecente || edition.numero > plusRecente.numero ? edition : plusRecente),
          null,
        );

      let salariesAyantTermine = 0;
      let envoisEnEchec = 0;
      let envoisEnAttenteDeReprise = 0;
      if (courante) {
        // Deux égalités : servies par les index d'un seul champ, sans index
        // composite. Les échecs sont lus, réduits à leurs tentatives, et
        // départagés en mémoire : filtrer sur `tentatives` exigerait un index
        // composite, pour une poignée de documents.
        const [terminees, enEchec] = await Promise.all([
          salariesAyantTermineDe(base, courante.id),
          base
            .collection('envois')
            .where('editionId', '==', courante.id)
            .where('statut', '==', 'echec')
            .select('tentatives')
            .get(),
        ]);
        salariesAyantTermine = terminees;
        for (const envoi of enEchec.docs) {
          if (echecDefinitif('echec', tentativesDe(envoi))) envoisEnEchec += 1;
          else envoisEnAttenteDeReprise += 1;
        }
      }

      return {
        id: document.id,
        titre: String(document.get('titre') ?? ''),
        editionCourante: courante ?? null,
        salariesAyantTermine,
        envoisEnEchec,
        envoisEnAttenteDeReprise,
        destinatairesRapport: destinatairesLisibles(document),
        historiqueDestinataires: historiqueTrie(historiques.get(document.id)),
        archive: archiveDu(document),
      };
    }),
  );
}

/**
 * Les salariés qui ont terminé au moins une tentative de l'édition. Les
 * tentatives terminées sont lues réduites à leur `uid` : un `count()`
 * compterait des tentatives, et le libellé parle de personnes.
 */
async function salariesAyantTermineDe(base: Firestore, editionId: string): Promise<number> {
  const terminees = await editions(base)
    .doc(editionId)
    .collection('passations')
    .where('statut', '==', 'terminee')
    .select('uid')
    .get();
  return new Set(terminees.docs.map((tentative) => texteRequis(tentative, 'uid'))).size;
}

/**
 * Les modifications des destinataires, regroupées par questionnaire, dans
 * l'ordre du journal lu. **Une entrée illisible se saute, journalisée** : elle
 * ne rend pas le reste illisible. Une seule entrée abîmée ne doit pas cacher
 * durablement toutes les autres, ni celles qui suivront.
 */
function historiquesParQuestionnaire(
  entrees: readonly DocumentSnapshot<DocumentData>[],
): Map<string, ModificationDestinataires[]> {
  const historiques = new Map<string, ModificationDestinataires[]>();
  for (const entree of entrees) {
    const questionnaireId = texteOuNull(entree.get('questionnaireId'));
    if (questionnaireId === null) {
      console.error(`Entrée de journal ${entree.id} sans questionnaire : modification des destinataires ignorée.`);
      continue;
    }
    const modification = modificationDestinatairesDe(entree);
    if (modification === null) {
      console.error(
        `Entrée de journal ${entree.id} illisible : sautée dans l'historique des destinataires de ${questionnaireId}.`,
      );
      continue;
    }
    historiques.set(questionnaireId, [...(historiques.get(questionnaireId) ?? []), modification]);
  }
  return historiques;
}

/**
 * B2 · Un questionnaire : ses éditions, de la plus récente à la plus
 * ancienne, et les destinataires de son rapport d'état avec leur historique.
 * `null` s'il n'existe pas — un identifiant qui ne peut pas en être un compris.
 *
 * **Rien du contenu des éditions** : une projection, comme la liste. Les
 * questions portent les bonnes réponses et l'essentiel du poids, et cette page
 * n'en montre rien.
 */
export async function lireQuestionnaire(questionnaireId: string): Promise<DetailQuestionnaire | null> {
  await exigerQualite();
  const id = identifiant(questionnaireId);
  if (!id) return null;
  const base = firestoreAdmin();

  // L'historique : deux égalités, servies par les index d'un seul champ.
  const [document, siennes, entrees] = await Promise.all([
    questionnaires(base).doc(id).get(),
    editions(base).where('questionnaireId', '==', id).select('numero', 'statut', 'ouverteLe', 'closeLe').get(),
    base
      .collection('journalAudit')
      .where('action', '==', 'destinatairesRapport')
      .where('questionnaireId', '==', id)
      .get(),
  ]);
  if (!document.exists) return null;

  const lesEditions = await Promise.all(
    siennes.docs.map(async (edition): Promise<EditionDuQuestionnaire> => {
      const statut = statutDe(edition.get('statut'));
      return {
        id: edition.id,
        numero: numeroDu(edition),
        statut,
        ouverteLeMs: millisecondes(edition.get('ouverteLe')),
        closeLeMs: millisecondes(edition.get('closeLe')),
        // Un brouillon n'a jamais été diffusé : rien à lire.
        salariesAyantTermine: statut === 'brouillon' ? 0 : await salariesAyantTermineDe(base, edition.id),
      };
    }),
  );
  lesEditions.sort((a, b) => b.numero - a.numero);

  return {
    id: document.id,
    titre: String(document.get('titre') ?? ''),
    editions: lesEditions,
    destinatairesRapport: destinatairesLisibles(document),
    historiqueDestinataires: historiqueTrie(historiquesParQuestionnaire(entrees.docs).get(id)),
    archive: archiveDu(document),
  };
}

const MESSAGE_ARCHIVE_NOUVELLE_EDITION =
  'Ce questionnaire est archivé : il ne reçoit plus de nouvelle édition. Désarchivez-le d’abord, depuis sa page.';
const MESSAGE_ARCHIVE_OUVERTURE =
  'Ce questionnaire est archivé : aucune de ses éditions ne s’ouvre. Désarchivez-le d’abord, depuis sa page.';

/** Les destinataires d'un questionnaire pour la liste, ou `null` (journalisé) s'ils sont illisibles. */
function destinatairesLisibles(document: DocumentSnapshot<DocumentData>): string[] | null {
  const lus = destinatairesDu(document, envServeur.adressesQualite);
  if (lus === null) console.error(`Questionnaire ${document.id} : destinatairesRapport illisible.`);
  return lus;
}

function historiqueTrie(historique: ModificationDestinataires[] | undefined): ModificationDestinataires[] {
  return [...(historique ?? [])].sort((a, b) => (a.leMs ?? 0) - (b.leMs ?? 0));
}

/**
 * Crée un questionnaire et son édition n° 1, en brouillon, au seuil par défaut.
 * Le titre est celui de l'édition aussi ; le reste du contenu est à écrire.
 * Le rapport d'état part d'abord à `QUALITE_EMAILS` : c'est la valeur initiale
 * de `destinatairesRapport`, que la qualité change ensuite dans son espace.
 * **Elle passe par la même normalisation et la même validation qu'une
 * modification** (`jugerDestinataires`) : une adresse de `QUALITE_EMAILS` qui
 * ne la passe pas fait échouer la création (`ErreurEtat`, 409), avant toute
 * écriture : un motif fixe à l'écran (`MESSAGE_GRAINE_REFUSEE`), le détail
 * dans les journaux.
 */
export async function creerQuestionnaire(titre: unknown): Promise<QuestionnaireCree> {
  const session = await exigerQualite();
  if (typeof titre !== 'string') throw new ErreurRequete();
  const titrePropre = titre.trim();
  if (!titrePropre) {
    throw new ErreurValidation('Le questionnaire ne peut pas être créé sans titre.', [
      { champ: 'titre', message: 'Le titre est obligatoire.' },
    ]);
  }

  const graine = jugerDestinataires(envServeur.adressesQualite);
  if ('refus' in graine) {
    // Le détail, pour qui corrige la configuration : les journaux, pas l'écran.
    console.error(
      `Création de questionnaire refusée : QUALITE_EMAILS, qui donne la liste initiale des destinataires du ` +
        `rapport d'état, est refusée. ${graine.refus} Corrigez QUALITE_EMAILS dans la configuration du serveur.`,
    );
    throw new ErreurEtat(MESSAGE_GRAINE_REFUSEE);
  }

  const base = firestoreAdmin();
  const questionnaire = questionnaires(base).doc();
  const edition = editions(base).doc();
  const maintenant = FieldValue.serverTimestamp();

  const lot = base.batch();
  lot.create(questionnaire, {
    titre: titrePropre,
    description: '',
    creeLe: maintenant,
    modifieLe: maintenant,
    creePar: session.email,
    destinatairesRapport: graine.adresses,
  });
  lot.create(edition, editionNeuve(questionnaire.id, 1, contenuVide(titrePropre)));
  await lot.commit();

  return { questionnaireId: questionnaire.id, editionId: edition.id };
}

/**
 * L'édition entière, bonnes réponses comprises, ou `null` si elle n'existe pas
 * — un identifiant qui ne peut pas en être un compris.
 */
export async function lireEdition(editionId: string): Promise<EditionComplete | null> {
  await exigerQualite();
  const id = identifiant(editionId);
  if (!id) return null;
  const document = await editions(firestoreAdmin()).doc(id).get();
  if (!document.exists) return null;
  return versEdition(document);
}

function versEdition(document: DocumentSnapshot<DocumentData>): EditionComplete {
  return {
    id: document.id,
    questionnaireId: questionnaireDu(document),
    numero: numeroDu(document),
    statut: statutDe(document.get('statut')),
    ...contenuDu(document),
    empreinte: texteOuNull(document.get('empreinte')),
    version: versionDu(document),
    creeLeMs: millisecondes(document.get('creeLe')),
    modifieLeMs: millisecondes(document.get('modifieLe')),
    modifiePar: texteOuNull(document.get('modifiePar')),
    ouverteLeMs: millisecondes(document.get('ouverteLe')),
    closeLeMs: millisecondes(document.get('closeLe')),
    ouvertePar: texteOuNull(document.get('ouvertePar')),
    closePar: texteOuNull(document.get('closePar')),
  };
}

/**
 * Enregistre le contenu d'un brouillon. `versionLue` est la version que
 * l'éditeur a chargée : si elle a bougé depuis, quelqu'un d'autre a enregistré
 * entre-temps, et l'enregistrement est refusé plutôt que d'écraser le sien.
 *
 * **Le refus ne demande pas de recharger** : recharger effacerait tout ce que
 * la personne a tapé. Il dit qui a enregistré ; l'éditeur garde le texte à
 * l'écran, relit la version de l'autre et laisse choisir (B3, « Conflit »).
 *
 * **Un enregistrement déjà passé n'est pas un conflit.** Si la réponse s'est
 * perdue en route, l'éditeur renvoie le même contenu avec l'ancienne version :
 * la version a bougé, mais par la même personne et vers le même contenu. Il
 * est rendu comme réussi, sans rien écrire. Deux onglets de la même personne
 * qui enregistrent le même texte tombent dans ce cas, sans dommage.
 *
 * Un enregistrement réussi efface la copie de travail de son auteur.
 *
 * **Un brouillon peut être incomplet, pas mal écrit** (décision du 2 décembre
 * 2026). Une variable qu'un mail n'a pas — `{echance}` pour `{echeance}`,
 * `{echeance}` dans le mail de fin —, une accolade isolée, ou toute variable ou
 * accolade dans un plan (3 décembre 2026) lève
 * `ErreurValidation`, avec les messages et les champs de l'ouverture
 * (`problemesDEcritureDuBrouillon`) : la faute se corrige quand elle est tapée,
 * pas quand elle arrive dans vingt-cinq boîtes. Un mail ou un plan vide, lui,
 * s'enregistre.
 * Le refus tombe avant toute lecture : rien n'est écrit, la copie de travail
 * reste.
 *
 * Le contenu et la version arrivent bruts : leur forme se juge ici, après la
 * garde, et une forme fausse lève `ErreurRequete`.
 */
export async function enregistrerBrouillon(
  editionId: string,
  contenu: unknown,
  versionLue: unknown,
): Promise<BrouillonEnregistre> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const propre = formeContenu(contenu);
  if (!propre) throw new ErreurRequete();
  const version = versionDeLaRequete(versionLue);
  const fautes = problemesDEcritureDuBrouillon(propre);
  if (fautes.length > 0) {
    throw new ErreurValidation(MESSAGE_FAUTES_D_ECRITURE, fautes);
  }

  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  return base.runTransaction(async (transaction) => {
    const document = await transaction.get(reference);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    if (statutDe(document.get('statut')) !== 'brouillon') {
      throw new ErreurEtat("Cette édition a été ouverte : elle ne se modifie plus. Créez une nouvelle édition.");
    }
    const actuelle = versionDu(document);
    if (actuelle !== version) {
      const par = texteOuNull(document.get('modifiePar'));
      if (par === session.email && memeContenu(contenuDu(document), propre)) return { version: actuelle };
      throw new ErreurConflit(messageConflit(par, session.email));
    }

    // Le questionnaire n'est pas touché : son titre ne suit l'édition qu'à l'ouverture.
    transaction.update(reference, {
      ...propre,
      version: actuelle + 1,
      modifieLe: FieldValue.serverTimestamp(),
      modifiePar: session.email,
    });
    transaction.delete(copiesDe(reference).doc(session.uid));
    return { version: actuelle + 1 };
  });
}

/**
 * Le refus d'un enregistrement venu après celui d'un autre. Il dit ce qui
 * s'est passé, pas quoi faire : l'éditeur, qui garde le texte, propose le choix.
 */
function messageConflit(par: string | null, moi: string): string {
  const qui =
    par === null
      ? 'par une autre personne'
      : par === moi
        ? 'depuis une autre fenêtre ouverte avec votre compte'
        : `par ${par}`;
  return (
    `Ce brouillon a été enregistré ${qui} pendant que vous le modifiiez. ` +
    "Votre enregistrement n'a pas été fait, pour ne pas écraser le sien."
  );
}

/**
 * B3 · Le brouillon tel que l'éditeur l'ouvre, ou `null` s'il n'existe pas.
 *
 * Les copies de travail y sont triées (`trierCopies`) : la sienne, avec son
 * contenu ; celles des autres, **réduites à un nom et un instant** ; les
 * périmées — écrites il y a plus de trente jours — effacées
 * au passage, et jamais proposées. Une édition qui n'est plus un brouillon
 * n'en propose aucune, et les siennes sont effacées de même.
 */
export async function lireEditeur(editionId: string): Promise<EditeurBrouillon | null> {
  const session = await exigerQualite();
  const id = identifiant(editionId);
  if (!id) return null;
  const reference = editions(firestoreAdmin()).doc(id);
  const [document, copies] = await Promise.all([reference.get(), copiesDe(reference).get()]);
  if (!document.exists) return null;

  const edition = versEdition(document);
  const questionnaire = await questionnaires(firestoreAdmin()).doc(edition.questionnaireId).get();
  const titreQuestionnaire = texteOuNull(questionnaire.get('titre')) ?? '';
  if (edition.statut !== 'brouillon') {
    await effacerPerimees(copies.docs);
    return { edition, titreQuestionnaire, maCopie: null, autres: [], destinatairesRapport: destinatairesLisibles(questionnaire) };
  }
  const { mienne, autres, perimees } = trierCopies(copies.docs, session.uid, Date.now());
  await effacerPerimees(perimees);
  return { edition, titreQuestionnaire, maCopie: mienne, autres, destinatairesRapport: destinatairesLisibles(questionnaire) };
}

/**
 * Ouvre la diffusion : valide, fige le contenu sous son empreinte, recopie son
 * titre et sa description sur le questionnaire, et l'inscrit au journal
 * d'audit, le tout dans une transaction.
 *
 * **`versionLue` : on n'ouvre que ce qu'on a relu.** Si le brouillon a été
 * enregistré depuis que l'auteur l'a chargé, l'ouverture figerait un contenu
 * qu'il n'a pas vu : elle est refusée.
 *
 * **Le questionnaire sert de verrou.** La transaction le lit puis l'écrit : deux
 * ouvertures simultanées de deux brouillons du même questionnaire se
 * sérialisent donc sur ce document, sans dépendre d'un verrou de plage sur la
 * requête des éditions ouvertes, et la seconde voit la première. Cette garantie
 * ne vaut que si **tout passage au statut `ouverte` passe par cette fonction**.
 */
export async function ouvrirEdition(editionId: string, versionLue: unknown): Promise<EditionOuverte> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const version = versionDeLaRequete(versionLue);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  return base.runTransaction(async (transaction) => {
    const document = await transaction.get(reference);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    if (statutDe(document.get('statut')) !== 'brouillon') {
      throw new ErreurEtat("Cette édition n'est plus un brouillon : elle a déjà été ouverte.");
    }
    const actuelle = versionDu(document);
    if (actuelle !== version) {
      throw new ErreurConflit("Ce brouillon a été modifié depuis que vous l'avez relu. Relisez-le avant de l'ouvrir.");
    }

    const questionnaireId = questionnaireDu(document);
    const questionnaire = questionnaires(base).doc(questionnaireId);

    const [verrou, ouvertes, effacerLesCopies] = await Promise.all([
      transaction.get(questionnaire),
      transaction.get(
        editions(base).where('questionnaireId', '==', questionnaireId).where('statut', '==', 'ouverte'),
      ),
      // Les copies de travail n'ont plus d'objet : l'édition ne se modifiera plus.
      supprimerCopies(transaction, reference),
    ]);
    if (!verrou.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);
    // Un archivé n'a plus de brouillon (`archiverQuestionnaire`) : défense en profondeur.
    if (estArchive(verrou)) throw new ErreurEtat(MESSAGE_ARCHIVE_OUVERTURE);

    const contenu = contenuDu(document);
    const problemes = problemesAvantOuverture(contenu);
    if (problemes.length > 0) {
      throw new ErreurValidation("L'édition ne peut pas être ouverte : corrigez d'abord ce qui manque.", problemes);
    }

    const dejaOuverte = ouvertes.docs[0];
    if (dejaOuverte) {
      throw new ErreurEtat(
        `L'édition n° ${String(dejaOuverte.get('numero'))} de ce questionnaire est encore ouverte. ` +
          "Clôturez-la avant d'en ouvrir une autre.",
      );
    }

    const empreinte = empreinteDe(contenu);
    const maintenant = FieldValue.serverTimestamp();
    effacerLesCopies();
    transaction.update(reference, {
      statut: 'ouverte' satisfies StatutEdition,
      // Recopié à côté du statut, hors de l'empreinte : c'est cette valeur que
      // lisent les rapports et les résultats, et que `modifierEffectif` change (§13.9).
      effectifConcerne: contenu.effectifConcerne,
      empreinte,
      ouverteLe: maintenant,
      ouvertePar: session.email,
      version: actuelle + 1,
      modifieLe: maintenant,
    });
    // L'écriture du verrou, et le titre de ce qui est désormais diffusé.
    transaction.update(questionnaire, {
      titre: contenu.titre.trim(),
      description: contenu.description,
      modifieLe: maintenant,
    });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'ouverture',
      questionnaireId,
      editionId: id,
      par: session.email,
      le: maintenant,
      empreinte,
      // L'effectif d'ouverture : le point de départ de sa chaîne de modifications (§13.9).
      details: { numero: numeroDu(document), effectifConcerne: contenu.effectifConcerne },
    });
    return { empreinte };
  });
}

/**
 * Modifie l'effectif concerné d'une édition **ouverte** (§13.9) : un
 * recrutement en cours de campagne le change, et il change tous les
 * pourcentages du rapport d'état.
 *
 * - Un entier d'au moins 1 (`ErreurValidation`) ; une valeur qui n'est pas un
 *   nombre est une requête mal formée (`ErreurRequete`), jugée après la garde.
 * - Une édition ouverte seulement (`ErreurEtat`) : un brouillon se modifie
 *   dans l'éditeur, et la clôture fige l'effectif, celui du rapport final.
 * - **Chaque modification s'inscrit dans `journalAudit`**, dans la même
 *   transaction que l'édition : `action: 'effectif'`, qui, quand, l'ancienne
 *   valeur et la nouvelle. Les résultats en tirent l'historique.
 * - Une valeur égale à celle en place n'écrit rien et ne journalise rien.
 * - **Rend l'effectif en place après le geste.**
 *
 * L'effectif n'entre pas dans l'empreinte : la modifier ne fait pas tomber sa
 * vérification. Chaque rapport porte celui de son instant.
 */
export async function modifierEffectif(editionId: string, effectif: unknown): Promise<EffectifEnPlace> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  if (typeof effectif !== 'number') throw new ErreurRequete();
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  return base.runTransaction(async (transaction) => {
    const document = await transaction.get(reference);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    const statut = statutDe(document.get('statut'));
    if (statut !== 'ouverte') {
      throw new ErreurEtat(
        statut === 'close'
          ? "Cette édition est close : son effectif est figé, c'est celui de son rapport final."
          : "Cette édition est un brouillon : son effectif se modifie dans l'éditeur, avec le reste du contenu.",
      );
    }
    if (!Number.isInteger(effectif) || effectif < 1) {
      throw new ErreurValidation("L'effectif n'a pas été modifié.", [
        { champ: 'effectifConcerne', message: MESSAGE_EFFECTIF_INVALIDE },
      ]);
    }

    const ancien = effectifDe(document);
    if (ancien === effectif) return { effectifConcerne: ancien };

    const maintenant = FieldValue.serverTimestamp();
    transaction.update(reference, { effectifConcerne: effectif });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'effectif',
      questionnaireId: questionnaireDu(document),
      editionId: id,
      par: session.email,
      le: maintenant,
      empreinte: texteOuNull(document.get('empreinte')),
      details: { ancien, nouveau: effectif },
    });
    return { effectifConcerne: effectif };
  });
}

/**
 * Juge une liste d'adresses, **fail-closed** : une seule adresse vide, mal
 * formée (`estAdresseSimple`, qui refuse aussi les caractères de contrôle et
 * invisibles) ou hors du domaine fait refuser la liste entière, et le refus la
 * nomme. Une liste vide aussi : le rapport d'état n'aurait personne à qui
 * partir. Normalise : espaces autour, casse, doublons (le premier gardé, dans
 * l'ordre).
 *
 * Une seule règle pour les deux chemins qui écrivent `destinatairesRapport` :
 * une modification (`destinatairesDeLaRequete`) et la graine d'une création,
 * tirée de `QUALITE_EMAILS` (`creerQuestionnaire`).
 */
function jugerDestinataires(adresses: readonly string[]): { adresses: string[] } | { refus: string } {
  const domaine = envServeur.domaineAutorise;
  const normalisees: string[] = [];
  for (const brute of adresses) {
    const adresse = brute.trim().toLowerCase();
    if (adresse.length === 0) {
      return { refus: `Une adresse est vide. Seules les adresses du domaine ${domaine} sont acceptées.` };
    }
    if (!estAdresseSimple(adresse) || !estDuDomaine(adresse, domaine)) {
      return {
        refus: `L'adresse « ${brute.trim()} » est refusée : seules les adresses du domaine ${domaine} sont acceptées.`,
      };
    }
    if (!normalisees.includes(adresse)) normalisees.push(adresse);
  }
  if (normalisees.length === 0) {
    return { refus: `Le rapport d'état doit partir à au moins une adresse du domaine ${domaine}.` };
  }
  return { adresses: normalisees };
}

/**
 * Une liste de destinataires venue du réseau : ce qui n'est pas une liste de
 * textes est une requête mal formée (`ErreurRequete`) ; un refus de
 * `jugerDestinataires` est une `ErreurValidation` (422).
 */
function destinatairesDeLaRequete(adresses: unknown): string[] {
  if (!Array.isArray(adresses) || !adresses.every((adresse) => typeof adresse === 'string')) {
    throw new ErreurRequete();
  }
  const juges = jugerDestinataires(adresses as string[]);
  if ('refus' in juges) {
    throw new ErreurValidation("Les destinataires du rapport d'état n'ont pas été modifiés.", [
      { champ: 'destinatairesRapport', message: juges.refus },
    ]);
  }
  return juges.adresses;
}

/**
 * Les deux listes désignent-elles les mêmes adresses ? **Comme des ensembles,
 * dans les deux sens** : ni l'ordre ni un doublon n'y changent rien, et une
 * adresse ajoutée en face d'un doublon retiré n'est pas « la même liste ».
 */
function memesAdresses(a: readonly string[], b: readonly string[]): boolean {
  const ensembleA = new Set(a);
  const ensembleB = new Set(b);
  return ensembleA.size === ensembleB.size && [...ensembleA].every((adresse) => ensembleB.has(adresse));
}

/**
 * Modifie les destinataires du rapport d'état d'un questionnaire (§13.8) :
 * **une décision de la qualité, qui se règle dans son espace**, et non une
 * variable d'environnement. Le rapport de chaque édition les relit à chaque
 * départ (`destinatairesDe`, envois.ts).
 *
 * - Validation fail-closed à l'enregistrement (`destinatairesDeLaRequete`) :
 *   une liste non vide d'adresses simples **du domaine seulement**. Une seule
 *   adresse refusée, et rien n'est écrit.
 * - **Chaque modification s'inscrit dans `journalAudit`**, dans la même
 *   transaction que le questionnaire : `action: 'destinatairesRapport'`, qui,
 *   quand, l'ancienne liste et la nouvelle.
 * - La même liste — mêmes adresses une fois normalisées, dans n'importe quel
 *   ordre — n'écrit rien et ne journalise rien.
 * - **Rend la liste en place après le geste.**
 *
 * **Elle n'ouvre aucun accès** : le claim `qualite` ne lit que
 * `QUALITE_EMAILS`. Y ajouter une adresse ne lui donne pas l'espace qualité,
 * l'en retirer ne le lui retire pas.
 */
export async function modifierDestinatairesRapport(
  questionnaireId: string,
  adresses: unknown,
): Promise<DestinatairesEnPlace> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(questionnaireId, MESSAGE_QUESTIONNAIRE_INTROUVABLE);
  const nouveau = destinatairesDeLaRequete(adresses);
  const base = firestoreAdmin();
  const reference = questionnaires(base).doc(id);

  return base.runTransaction(async (transaction) => {
    const document = await transaction.get(reference);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);

    // Illisible en base (`null`) : la modification la répare, journalisée avec `ancien: null`.
    const ancien = destinatairesDu(document, envServeur.adressesQualite);
    if (ancien !== null && memesAdresses(ancien, nouveau)) return { destinatairesRapport: ancien };

    const maintenant = FieldValue.serverTimestamp();
    transaction.update(reference, { destinatairesRapport: nouveau, modifieLe: maintenant });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'destinatairesRapport',
      questionnaireId: id,
      par: session.email,
      le: maintenant,
      details: { ancien, nouveau },
    });
    return { destinatairesRapport: nouveau };
  });
}

/**
 * Clôt une édition ouverte, et **ferme chaque tentative en cours dans la même
 * transaction** (§13.7) : `statut: 'interrompue'`, `motifInterruption:
 * 'cloture'`, `interrompueLe`. Ni score, ni correction, ni mail ; les réponses
 * déjà données restent telles quelles. L'entrée de journal compte les
 * tentatives interrompues.
 *
 * **Le dernier rapport d'état à la qualité naît dans la même transaction**
 * (§13.8) : `envois/{editionId}_rapport_cloture`, `type: 'rapport'`, en
 * `aEnvoyer`. Ses chiffres sont ceux de l'instant de la clôture, calculés sur
 * les tentatives relues **avant** leur fermeture : les tentatives que la
 * clôture interrompt comptent, et le rattrapage et le délai dépassé se jugent
 * comme juste avant la fermeture. La route le fait partir par `after()` ; la
 * reprise de la tâche planifiée est le filet, après le bail de cinq minutes,
 * comme pour un mail de fin. Une édition dont le rapport ne s'établit pas
 * (`RapportIllisible`) se clôt quand même : `rapportCloture` vaut `null`, la
 * panne est journalisée, et **l'édition porte `rapportClotureEnEchec: { motif,
 * le }`**, écrit dans la même transaction, que les résultats exposent : sans
 * lui, la perte ne se verrait que dans les journaux. Le motif est une phrase
 * fixe, sans aucune donnée nominative (`RapportIllisible.motif`). Une fois la
 * donnée réparée, `produireRapportFinal` produit le rapport avec les chiffres
 * qu'il aurait eus (§13.9).
 *
 * **La clôture n'est jamais bloquée**, quel que soit le nombre de tentatives
 * ouvertes : un salarié qui laisse une tentative ouverte bloquerait l'audit pour
 * toujours. L'avertissement est à l'écran (`cloture`, `resultatsEdition`).
 *
 * Toutes les lectures — l'édition et ses tentatives — passent avant les
 * écritures, dans la transaction : un `terminer` concurrent lit l'édition que
 * celle-ci écrit, et l'un des deux se rejoue après l'autre. Une tentative
 * n'est donc jamais à la fois terminée et interrompue, et le rapport compte ce
 * que la clôture a vu.
 *
 * **Taille de la transaction.** Firestore ne borne plus le nombre d'écritures
 * d'une transaction ; la limite est la taille de la requête, 10 Mio (quotas de
 * Firestore, relus le 26 novembre 2026). Une mise à jour de trois champs pèse
 * quelques centaines d'octets : une centaine de comptes, une tentative en cours
 * chacun au plus, en reste très loin.
 */
export async function cloreEdition(editionId: string): Promise<ClotureFaite> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);
  const refRapport = base.collection('envois').doc(identifiantRapportCloture(id));
  const requetes = requetesDuRapport(base, id);

  const { rapportCloture, illisible } = await base.runTransaction(async (transaction) => {
    // Toutes les tentatives : le rapport les compte, et la clôture ferme celles en cours.
    // Avec elles, le journal de l'effectif et les rapports précédents, dont le
    // rapport tire les changements d'effectif à annoncer.
    const [document, lesTentatives, modificationsEffectif, rapports] = await Promise.all([
      transaction.get(reference),
      transaction.get(reference.collection('passations')),
      transaction.get(requetes.modificationsEffectif),
      transaction.get(requetes.rapports),
    ]);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    const statut = statutDe(document.get('statut'));
    if (statut !== 'ouverte') {
      throw new ErreurEtat(
        statut === 'close'
          ? 'Cette édition est déjà close.'
          : "Cette édition est un brouillon : elle n'a jamais été ouverte, il n'y a rien à clore.",
      );
    }

    // **Un seul instant de clôture**, pris une fois par passage de la transaction :
    // le rapport se calcule à cet instant, et `closeLe`, `interrompueLe` et le
    // journal le portent. `produireRapportFinal` relit `closeLe` et retrouve donc,
    // à la milliseconde, l'instant du calcul. Comme `termineLe`, il vient de
    // l'horloge du serveur applicatif ; le passage validé écrit le sien.
    const clotureMs = Date.now();
    const instant = Timestamp.fromMillis(clotureMs);

    // Les chiffres de l'instant de la clôture, avant toute écriture, par la
    // fonction même que `produireRapportFinal` reprend après coup.
    let rapport: ReturnType<typeof envoiDuRapportDeCloture> | null = null;
    let illisible: RapportIllisible | null = null;
    try {
      rapport = envoiDuRapportDeCloture({
        edition: document,
        tentatives: lesTentatives.docs,
        lectures: { modificationsEffectif: modificationsEffectif.docs, rapports: rapports.docs },
        clotureMs,
      });
    } catch (erreur) {
      if (!(erreur instanceof RapportIllisible)) throw erreur;
      illisible = erreur;
    }

    const enCours = lesTentatives.docs.filter((tentative) => tentative.get('statut') === 'enCours');
    for (const tentative of enCours) {
      // Ses réponses restent : seuls ces trois champs bougent.
      transaction.update(tentative.ref, {
        statut: 'interrompue',
        motifInterruption: 'cloture',
        interrompueLe: instant,
      });
    }
    // Rien d'autre ne change : le contenu et son empreinte restent ceux de l'ouverture.
    // `rapportClotureEnEchec` n'est pas du contenu : il n'entre pas dans l'empreinte.
    transaction.update(reference, {
      statut: 'close' satisfies StatutEdition,
      closeLe: instant,
      closePar: session.email,
      ...(illisible ? { rapportClotureEnEchec: { motif: illisible.motif, le: instant } } : {}),
    });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'cloture',
      questionnaireId: questionnaireDu(document),
      editionId: id,
      par: session.email,
      le: instant,
      empreinte: document.get('empreinte'),
      details: {
        numero: numeroDu(document),
        tentativesInterrompues: enCours.length,
        // L'effectif figé par la clôture, celui de son rapport.
        effectifConcerne: effectifDe(document),
      },
    });
    if (rapport) transaction.create(refRapport, rapport);
    return { rapportCloture: rapport ? refRapport.id : null, illisible };
  });

  // Journalisé après la transaction, qui a pu passer plusieurs fois.
  if (illisible) console.error(`Rapport d'état de clôture de l'édition ${id} non créé`, illisible);
  return { rapportCloture };
}

/**
 * Produit après coup le rapport de clôture d'une édition close qui ne l'a pas
 * (§13.9) : c'est la pièce que la qualité montre à l'auditeur, et elle ne doit
 * pas pouvoir se perdre parce qu'une donnée était illisible à la clôture.
 *
 * - Une édition **close** (`ErreurEtat`), **sans** `envois/{editionId}_rapport_cloture`
 *   (`ErreurEtat`, 409 : « Le rapport final existe déjà »).
 * - **Les chiffres sont ceux de la clôture** : la même fonction
 *   (`envoiDuRapportDeCloture`), à l'instant `closeLe`, avec l'effectif figé
 *   par la clôture et les tentatives qu'elle a interrompues, lues comme elles
 *   étaient alors. Les données n'ont pas bougé depuis : une édition close ne
 *   reçoit plus de tentative.
 * - Dans une transaction, toutes les lectures avant les écritures : l'envoi
 *   est créé par `create()`, `rapportClotureEnEchec` retiré, et le geste
 *   inscrit au journal (`action: 'rapportFinal'`, qui et quand). La route le
 *   fait partir par `after()`.
 * - **Si le rapport ne s'établit toujours pas**, rien n'est écrit :
 *   `rapportClotureEnEchec` reste, l'action reste offerte, et le refus
 *   (`ErreurEtat`) porte le motif fixe de `RapportIllisible`, sans aucune
 *   donnée nominative. La cause, qui peut porter un uid, va aux journaux.
 *
 * Plusieurs causes donnent le même 409 (édition non close, rapport déjà là,
 * données encore illisibles). **Après un 409, l'écran relit les résultats** :
 * `rapportFinal.aProduire` et `rapportClotureEnEchec` disent s'il faut garder
 * le bouton et quel motif afficher, sans lire le message.
 */
export async function produireRapportFinal(editionId: string): Promise<RapportFinalProduit> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);
  const refRapport = base.collection('envois').doc(identifiantRapportCloture(id));
  const requetes = requetesDuRapport(base, id);

  try {
    await base.runTransaction(async (transaction) => {
      const [document, lesTentatives, existant, modificationsEffectif, rapports] = await Promise.all([
        transaction.get(reference),
        transaction.get(reference.collection('passations')),
        transaction.get(refRapport),
        transaction.get(requetes.modificationsEffectif),
        transaction.get(requetes.rapports),
      ]);
      if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
      const statut = statutDe(document.get('statut'));
      if (statut !== 'close') {
        throw new ErreurEtat(
          statut === 'ouverte'
            ? "Cette édition est encore ouverte : son rapport final naîtra à la clôture."
            : "Cette édition est un brouillon : elle n'a jamais été ouverte, elle n'a pas de rapport final.",
        );
      }
      if (existant.exists) throw new ErreurEtat(MESSAGE_RAPPORT_FINAL_EXISTE);
      const clotureMs = millisecondes(document.get('closeLe'));
      if (clotureMs === null) throw new Error(`Édition ${id} close sans date de clôture.`);

      // Lève `RapportIllisible` avant toute écriture : la transaction n'écrit rien.
      // Les changements d'effectif se jugent à `closeLe`, comme à la clôture : même ligne.
      const rapport = envoiDuRapportDeCloture({
        edition: document,
        tentatives: lesTentatives.docs,
        lectures: { modificationsEffectif: modificationsEffectif.docs, rapports: rapports.docs },
        clotureMs,
      });
      const maintenant = FieldValue.serverTimestamp();
      transaction.create(refRapport, rapport);
      transaction.update(reference, { rapportClotureEnEchec: FieldValue.delete() });
      transaction.create(base.collection('journalAudit').doc(), {
        action: 'rapportFinal',
        questionnaireId: questionnaireDu(document),
        editionId: id,
        par: session.email,
        le: maintenant,
        empreinte: texteOuNull(document.get('empreinte')),
        details: { envoiId: refRapport.id },
      });
    });
  } catch (erreur) {
    if (!(erreur instanceof RapportIllisible)) throw erreur;
    console.error(`Rapport final de l'édition ${id} non produit`, erreur);
    throw new ErreurEtat(
      erreur.motif === MESSAGE_SANS_ADRESSE
        ? MESSAGE_SANS_ADRESSE_RAPPORT_FINAL
        : `Le rapport final ne peut toujours pas être établi. ${erreur.motif}`,
    );
  }
  return { rapportCloture: refRapport.id };
}

/**
 * Une nouvelle édition : la copie du contenu de la plus récente, en brouillon,
 * au numéro suivant. Sans édition restante, une n° 1 vide au titre du
 * questionnaire.
 */
export async function nouvelleEdition(questionnaireId: string): Promise<EditionCreee> {
  await exigerQualite();
  const id = identifiantOuIntrouvable(questionnaireId, MESSAGE_QUESTIONNAIRE_INTROUVABLE);
  const base = firestoreAdmin();
  const questionnaire = questionnaires(base).doc(id);

  return base.runTransaction(async (transaction) => {
    // Le questionnaire, lu puis écrit, sérialise deux créations simultanées :
    // elles ne peuvent pas prendre le même numéro.
    const [verrou, siennes] = await Promise.all([
      transaction.get(questionnaire),
      transaction.get(editions(base).where('questionnaireId', '==', id)),
    ]);
    if (!verrou.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);
    if (estArchive(verrou)) throw new ErreurEtat(MESSAGE_ARCHIVE_NOUVELLE_EDITION);

    let derniere: DocumentSnapshot<DocumentData> | undefined;
    for (const document of siennes.docs) {
      if (!derniere || numeroDu(document) > numeroDu(derniere)) derniere = document;
    }

    const numero = derniere ? numeroDu(derniere) + 1 : 1;
    const contenu = derniere ? contenuDu(derniere) : contenuVide(String(verrou.get('titre') ?? ''));
    const reference = editions(base).doc();
    transaction.create(reference, editionNeuve(id, numero, contenu));
    transaction.update(questionnaire, { modifieLe: FieldValue.serverTimestamp() });
    return { editionId: reference.id };
  });
}

/**
 * Supprime un brouillon jamais ouvert. Une édition ouverte ou close est la
 * trace de ce qui a été diffusé : elle ne se supprime pas.
 */
export async function supprimerBrouillon(editionId: string): Promise<void> {
  await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const [document, effacerLesCopies] = await Promise.all([
      transaction.get(reference),
      supprimerCopies(transaction, reference),
    ]);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    if (statutDe(document.get('statut')) !== 'brouillon') {
      throw new ErreurEtat(
        'Une édition ouverte ou close ne se supprime pas : elle est la trace de ce qui a été diffusé.',
      );
    }
    // Une sous-collection survit à son document : ses copies partent avec lui.
    effacerLesCopies();
    transaction.delete(reference);
  });
}

/**
 * Une édition a-t-elle jamais été ouverte ? Le statut le dit, et l'ouverture
 * laisse deux autres traces, `ouverteLe` et `empreinte`, qu'aucun geste ne
 * retire : **une seule suffit**. Un brouillon qui en porterait une a été
 * touché hors de l'outil, et on ne parie pas qu'il n'a rien diffusé. Un statut
 * illisible lève (`statutDe`) : la suppression tombe en panne, elle ne passe
 * pas.
 */
function aEteOuverte(edition: DocumentSnapshot<DocumentData>): boolean {
  return (
    statutDe(edition.get('statut')) !== 'brouillon' ||
    edition.get('ouverteLe') != null ||
    edition.get('empreinte') != null
  );
}

/**
 * Supprime un questionnaire **qu'aucune de ses éditions n'a jamais été
 * ouverte**, avec ses brouillons : le seul geste irréversible de sa page (B2).
 *
 * Une édition ouverte, même close, porte les résultats de salariés réels — le
 * plan remis, le score, l'échange avec Vanessa — et elle est la trace de ce
 * qui a été diffusé. Dès qu'une seule l'a été, le refus (`ErreurEtat`, 409)
 * dit pourquoi et compte les éditions en cause, **sans proposer de
 * contournement** (`messageSuppressionRefusee`) : il n'y en a pas.
 *
 * **Dans une transaction**, le questionnaire et toutes ses éditions lus avant
 * toute écriture : une ouverture concurrente écrit une édition que celle-ci a
 * lue, et l'une des deux se rejoue après l'autre. Rien ne s'ouvre donc entre
 * le jugement et la suppression. La suppression s'inscrit au journal, avec le
 * titre et le nombre de brouillons emportés.
 *
 * Les modifications des destinataires restent au journal : c'est un journal.
 */
export async function supprimerQuestionnaire(questionnaireId: string): Promise<void> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(questionnaireId, MESSAGE_QUESTIONNAIRE_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = questionnaires(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const [document, siennes] = await Promise.all([
      transaction.get(reference),
      transaction.get(editions(base).where('questionnaireId', '==', id)),
    ]);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);

    const ouvertes = siennes.docs.filter(aEteOuverte).length;
    if (ouvertes > 0) throw new ErreurEtat(messageSuppressionRefusee(ouvertes));

    // Les copies de travail des brouillons, lues avant toute écriture.
    const effacements = await Promise.all(
      siennes.docs.map((brouillon) => supprimerCopies(transaction, brouillon.ref)),
    );
    for (const effacer of effacements) effacer();
    for (const brouillon of siennes.docs) transaction.delete(brouillon.ref);
    transaction.delete(reference);
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'suppressionQuestionnaire',
      questionnaireId: id,
      par: session.email,
      le: FieldValue.serverTimestamp(),
      details: { titre: String(document.get('titre') ?? ''), brouillonsSupprimes: siennes.size },
    });
  });
}

/**
 * Archive un questionnaire : il sort de la liste courante (B1), ne reçoit plus
 * de nouvelle édition et ne déclenche plus aucun rapport d'état. **Rien n'est
 * effacé** — éditions, résultats, envois, journal — : c'est le point de ce
 * geste, et il se défait (`desarchiverQuestionnaire`).
 *
 * **Toutes ses éditions doivent être closes** : une édition ouverte reçoit des
 * passations et part chaque lundi en rapport, un brouillon pourrait encore
 * s'ouvrir. Le refus (`ErreurEtat`, 409) nomme l'édition en cause et la porte,
 * pour que l'écran y mène (`messageArchivageRefuse`). Aucun troisième état
 * d'édition : clore existe déjà.
 *
 * **Dans une transaction**, le questionnaire et toutes ses éditions lus avant
 * l'écriture : `ouvrirEdition` et `nouvelleEdition` écrivent le questionnaire
 * qu'elles ont lu, et l'une des deux se rejoue après l'autre. Inscrit au
 * journal : qui, quand. Archiver un questionnaire déjà archivé est refusé,
 * sans rien écrire : le premier archivage reste celui qui fait foi.
 */
export async function archiverQuestionnaire(questionnaireId: string): Promise<Archive> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(questionnaireId, MESSAGE_QUESTIONNAIRE_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = questionnaires(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const [document, siennes] = await Promise.all([
      transaction.get(reference),
      transaction.get(editions(base).where('questionnaireId', '==', id)),
    ]);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);
    if (estArchive(document)) throw new ErreurEtat('Ce questionnaire est déjà archivé.');

    const lues = siennes.docs.map((edition) => ({
      id: edition.id,
      numero: numeroDu(edition),
      statut: statutDe(edition.get('statut')),
    }));
    const enCause = editionQuiEmpecheLArchivage(lues);
    if (enCause) {
      throw new ErreurEtat(messageArchivageRefuse(enCause), { id: enCause.id, numero: enCause.numero });
    }

    const maintenant = FieldValue.serverTimestamp();
    transaction.update(reference, { archive: { le: maintenant, par: session.email }, modifieLe: maintenant });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'archivage',
      questionnaireId: id,
      par: session.email,
      le: maintenant,
    });
  });

  // Relu après l'écriture : l'instant est celui que Firestore a posé.
  const archive = archiveDu(await reference.get());
  if (!archive) throw new Error(`Questionnaire ${id} : archivé, mais relu sans archive.`);
  return archive;
}

/**
 * Désarchive un questionnaire : il revient dans la liste courante, et peut de
 * nouveau recevoir une édition. Inscrit au journal : qui, quand. Un
 * questionnaire en cours est refusé, sans rien écrire.
 */
export async function desarchiverQuestionnaire(questionnaireId: string): Promise<void> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(questionnaireId, MESSAGE_QUESTIONNAIRE_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = questionnaires(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const document = await transaction.get(reference);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_QUESTIONNAIRE_INTROUVABLE);
    if (!estArchive(document)) throw new ErreurEtat('Ce questionnaire n’est pas archivé.');
    const maintenant = FieldValue.serverTimestamp();
    transaction.update(reference, { archive: null, modifieLe: maintenant });
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'desarchivage',
      questionnaireId: id,
      par: session.email,
      le: maintenant,
    });
  });
}

/* ------------------------------------------------- résultats, export, attestation */

/**
 * Un salarié dans une édition (§13.3, §13.4) : ce qui vaut pour lui entier, à
 * côté de ses lignes de tentatives.
 */
export type ResumeSalarie = SalarieCsv & {
  uid: string;
  /** L'identité copiée sur sa tentative la plus récente. */
  nom: string;
  email: string;
  /**
   * La case « échange fait » ne s'offre qu'à un salarié qui a au moins une
   * tentative échouée (§13.4) ; `marquerEchange` refuse les autres.
   */
  echangeOffert: boolean;
  /**
   * Le rappel de sa tentative échouée la plus récente (§13.5), le seul qui
   * puisse encore partir. Ceux des échecs plus anciens restent sur leur ligne.
   */
  rappel: EtatRappel | null;
};

/**
 * Un rapport d'état à la qualité (§13.8), tel que l'espace qualité le suit :
 * sa date et son sort d'envoi. Sans aucune donnée nominative.
 */
export type RapportEdition = {
  /** L'identifiant du document `envois/…`, celui que « Relancer » attend. */
  envoiId: string;
  /** Hebdomadaire (un lundi) ou de clôture. */
  moment: MomentRapport;
  /** Le jour du constat, date de Paris, `AAAA-MM-JJ`. */
  jour: string;
  statut: StatutEnvoi;
  envoyeLeMs: number | null;
  /** Échec à bout de reprises automatiques : seul « Relancer » le fera repartir. */
  definitif: boolean;
  /** Ce qui ne va pas, sur un échec (`phraseEchec`) ; `null` sinon. */
  natureErreur: NatureEchec | null;
  /**
   * Les adresses que le serveur SMTP a refusées lors d'un envoi parti aux
   * autres, avec le code de chaque refus (`550`…). Vide si tout est passé, ou
   * si rien n'est encore parti.
   */
  destinatairesRefuses: DestinataireRefuse[];
};

/**
 * Une modification de l'effectif concerné (§13.9), relue dans `journalAudit` :
 * qui, quand, de combien à combien. Aucune donnée de salarié.
 */
export type ModificationEffectif = {
  /** L'adresse de la personne de la qualité qui l'a modifié. */
  par: string;
  leMs: number | null;
  /** `null` si l'édition n'en portait pas de lisible. */
  ancien: number | null;
  nouveau: number;
};

/**
 * Le rapport de clôture, dit « rapport final » (§13.9) : présent ou non, et son
 * sort d'envoi. L'écran offre « Produire le rapport final » quand `aProduire`.
 */
export type RapportFinal = {
  /** `envois/{editionId}_rapport_cloture`, présent ou non. */
  envoiId: string;
  existe: boolean;
  /** `null` tant qu'il n'existe pas. */
  statut: StatutEnvoi | null;
  envoyeLeMs: number | null;
  definitif: boolean;
  /** Une édition close sans rapport final : `produireRapportFinal` le créera. */
  aProduire: boolean;
};

export type ResultatsEdition = {
  edition: EditionComplete;
  /**
   * L'effectif concerné que porte l'édition, celui que lisent les rapports, et
   * sa chaîne depuis l'ouverture : la valeur journalisée à l'ouverture, puis
   * les modifications, de la plus ancienne à la plus récente.
   *
   * `incoherent` : la chaîne ne se tient pas — pas de valeur d'ouverture
   * journalisée, un `ancien` qui n'est pas la valeur précédente, ou une valeur
   * courante qui n'est pas la dernière. L'effectif a alors été écrit hors de
   * `modifierEffectif`. C'est un signal, symétrique d'`empreinteVerifiee`, pas
   * une panne : les résultats se lisent quand même.
   */
  effectif: {
    courant: number | null;
    ouverture: number | null;
    historique: ModificationEffectif[];
    incoherent: boolean;
  };
  /** Ce qui parle de personnes compte des salariés ; ce qui parle de tentatives, des tentatives. */
  compteurs: {
    /** Salariés qui ont au moins une tentative. */
    salaries: number;
    /**
     * Salariés qui n'ont pas commencé : l'effectif courant moins `salaries`,
     * borné à zéro, la règle du rapport d'état (`pasCommence`, rapport.ts).
     * `null` quand l'effectif courant est illisible.
     */
    pasCommence: number | null;
    /**
     * Salariés par état (§13.3). `aFaire` reste à 0 : sans la liste des salariés
     * concernés (conception, §8), seuls ceux qui ont commencé sont connus.
     */
    parEtat: Record<EtatSalarie, number>;
    tentativesTerminees: number;
    tentativesEnCours: number;
    /** Tentatives fermées par la clôture (§13.7). */
    tentativesInterrompues: number;
    /**
     * Les plans remis, un par tentative terminée (§13.11) : celui de la
     * réussite au seuil ou au-dessus, celui de la consolidation sous lui.
     */
    plansRemis: Record<NaturePlan, number>;
  };
  /** Les deux taux de §13.3, sur les salariés qui ont terminé au moins une tentative. */
  taux: {
    /** La tentative 1 réussie. */
    premierPassage: Taux;
    /** La dernière tentative terminée réussie. */
    final: Taux;
  };
  /**
   * De quoi avertir avant de clore (§13.7) : « 3 salariés en rattrapage
   * attendu, dont 1 en cours de passation ». Sur une édition close, il n'y a
   * plus rien : des zéros et `null`. L'avertissement ne bloque jamais la clôture.
   */
  cloture: {
    /**
     * Salariés que la clôture coupe dans leur rattrapage : un échec, aucune
     * réussite, et soit l'échéance pas dépassée, soit une tentative en cours
     * depuis l'échec — **quelle que soit alors l'échéance**, l'échéance n'étant
     * pas imposée (§13.3). En `parEtat`, ces derniers restent `enCours`.
     *
     * Sur une édition ouverte, `dontEnCours + enCoursSansEchec` vaut
     * `compteurs.tentativesEnCours` : chaque tentative que la clôture fermera
     * est comptée une fois et une seule.
     */
    rattrapageAttendu: number;
    /** Ceux d'entre eux qui ont une tentative en cours après leur échec : la clôture la fermera. */
    dontEnCours: number;
    /** Tentatives en cours sans échec antérieur, que la clôture fermera aussi. */
    enCoursSansEchec: number;
    /**
     * La plus tardive des échéances **à venir** de `rattrapageAttendu`, en
     * millisecondes ; `null` s'il n'y en a aucune. Une échéance passée,
     * celle d'un salarié en cours après son délai, n'avertit de rien.
     */
    derniereEcheance: number | null;
  };
  /**
   * Une ligne par tentative. Terminées par fin croissante, puis les « en cours »
   * et les interrompues à la fin ; à égalité, par nom.
   */
  passations: LignePassation[];
  /** Un résumé par salarié, par nom. */
  salaries: ResumeSalarie[];
  /**
   * Les rapports d'état adressés à la qualité pour cette édition (§13.8), du
   * plus ancien au plus récent, celui de la clôture en dernier : l'espace
   * qualité voit qu'ils sont partis.
   */
  rapports: RapportEdition[];
  /**
   * Le rapport de clôture qui n'a pas pu s'établir (§13.8), avec son motif,
   * sans aucune donnée nominative ; `null` sinon. Aucun envoi n'existe alors à
   * relancer : « Produire le rapport final » (`produireRapportFinal`) le crée,
   * et retire ce marqueur.
   */
  rapportClotureEnEchec: { motif: string; leMs: number | null } | null;
  /** Le rapport de clôture : s'il existe, son sort d'envoi ; sinon, s'il est à produire. */
  rapportFinal: RapportFinal;
  /**
   * `true` si le contenu de l'édition, recalculé, donne l'empreinte posée à
   * l'ouverture **et** si chaque passation terminée porte cette empreinte.
   */
  empreinteVerifiee: boolean;
  /** Passations terminées dont l'empreinte diffère de celle de l'édition. */
  passationsEmpreinteDifferente: number;
};

export type DonneesAttestation = ResultatsEdition & {
  genereLeMs: number;
  generePar: string;
  /** Ce que l'attestation doit dire d'elle-même, pour qu'un auditeur ne le devine pas. */
  notes: string[];
};

const NOTE_HORLOGE =
  "L'heure de fin de chaque passation (« Terminé le ») est prise par l'horloge du serveur applicatif, " +
  "dans la transaction qui la termine, au même instant que la date du mail. L'horodatage de dernière écriture " +
  "(« Horodatage Firestore »), posé par Firestore dans la même opération, en est le témoin indépendant.";

const NOTE_TENTATIVES =
  "Chaque ligne est une tentative, numérotée à partir de 1. Un salarié qui échoue peut refaire le " +
  "questionnaire tant que l'édition est ouverte : il a alors plusieurs lignes, et chacune reste telle " +
  "qu'elle a été terminée. Une tentative interrompue par la clôture de l'édition n'a jamais été terminée : " +
  "elle n'a ni score ni mail, l'instant de l'interruption est dans « Interrompue le », et ses réponses " +
  'restent en base.';

const MESSAGE_RIEN_A_MONTRER =
  "Cette édition est un brouillon : elle n'a jamais été ouverte, elle n'a ni passations ni résultats.";

// Un identifiant qui ne peut pas en être un (`a/b`, vide) : un uid bien formé
// sans tentative reçoit, lui, le refus `MESSAGE_SANS_ECHEC` (409).
const MESSAGE_SALARIE_INTROUVABLE = 'Ce salarié est introuvable : son identifiant ne correspond à aucun compte.';

const MESSAGE_SANS_ECHEC =
  "Ce salarié n'a échoué à aucune tentative de cette édition : l'échange avec Vanessa ne se coche " +
  "qu'après un échec.";

function texteRequis(document: DocumentSnapshot<DocumentData>, champ: string): string {
  const valeur: unknown = document.get(champ);
  if (typeof valeur !== 'string') throw new Error(`Passation ${document.ref.path} mal formée : ${champ}.`);
  return valeur;
}

function nombreOuNull(document: DocumentSnapshot<DocumentData>, champ: string): number | null {
  const valeur: unknown = document.get(champ);
  return typeof valeur === 'number' ? valeur : null;
}

function booleenOuNull(document: DocumentSnapshot<DocumentData>, champ: string): boolean | null {
  const valeur: unknown = document.get(champ);
  return typeof valeur === 'boolean' ? valeur : null;
}

type MailDeLigne = NonNullable<LignePassation['mail']>;

function mailDe(envoi: DocumentSnapshot<DocumentData> | undefined): MailDeLigne | null {
  return envoi ? mailDuDocument(envoi) : null;
}

/** L'état d'envoi d'un document `envois/…` présent. */
function mailDuDocument(envoi: DocumentSnapshot<DocumentData>): MailDeLigne {
  const statut: unknown = envoi.get('statut');
  if (!estStatutEnvoi(statut)) throw new Error(`Envoi ${envoi.id} au statut inconnu : ${String(statut)}.`);
  const tentatives = tentativesDe(envoi);
  return {
    envoiId: envoi.id,
    statut,
    envoyeLeMs: millisecondes(envoi.get('envoyeLe')),
    tentatives,
    derniereErreur: texteOuNull(envoi.get('derniereErreur')),
    definitif: echecDefinitif(statut, tentatives),
    natureErreur: natureErreurDe(envoi, statut),
  };
}

/**
 * La nature d'un échec, lue sur un envoi `echec` seulement : un envoi reparti
 * depuis la remet à `null`, et une valeur restée sur un autre statut ne dirait
 * rien de vrai. Absente sur un échec écrit avant le champ, ou inconnue : `null`,
 * et l'écran dit que le motif n'a pas été enregistré — pas une panne, ce
 * champ ne commande rien.
 */
function natureErreurDe(envoi: DocumentSnapshot<DocumentData>, statut: StatutEnvoi): NatureEchec | null {
  if (statut !== 'echec') return null;
  const nature: unknown = envoi.get('natureErreur');
  return estNatureEchec(nature) ? nature : null;
}

/** Un rapport d'état relu. Seuls `planifierRapports` et `cloreEdition` les écrivent : une forme fausse est une panne. */
function rapportDe(envoi: DocumentSnapshot<DocumentData>): RapportEdition {
  const mail = mailDuDocument(envoi);
  const jour: unknown = envoi.get('jour');
  const moment: unknown = envoi.get('moment');
  if (typeof jour !== 'string' || (moment !== 'hebdomadaire' && moment !== 'cloture')) {
    throw new Error(`Rapport d'état ${envoi.id} mal formé : jour ou moment.`);
  }
  return {
    envoiId: mail.envoiId,
    moment,
    jour,
    statut: mail.statut,
    envoyeLeMs: mail.envoyeLeMs,
    definitif: mail.definitif,
    natureErreur: mail.natureErreur,
    destinatairesRefuses: destinatairesRefusesDe(envoi),
  };
}

/** `destinatairesRefuses`, posé par `fairePartir` seul : absent, c'est vide ; une forme fausse est une panne. */
function destinatairesRefusesDe(envoi: DocumentSnapshot<DocumentData>): DestinataireRefuse[] {
  const brut: unknown = envoi.get('destinatairesRefuses');
  if (brut === undefined) return [];
  const lisible =
    Array.isArray(brut) &&
    brut.every(
      (refus: unknown) =>
        typeof refus === 'object' &&
        refus !== null &&
        typeof (refus as { adresse?: unknown }).adresse === 'string' &&
        (typeof (refus as { codeSmtp?: unknown }).codeSmtp === 'number' ||
          (refus as { codeSmtp?: unknown }).codeSmtp === null),
    );
  if (!lisible) throw new Error(`Rapport d'état ${envoi.id} mal formé : destinatairesRefuses.`);
  return (brut as DestinataireRefuse[]).map(({ adresse, codeSmtp }) => ({ adresse, codeSmtp }));
}

/** Le rapport de clôture en échec posé par `cloreEdition`, ou `null`. Une forme fausse est une panne. */
function rapportClotureEnEchecDe(edition: DocumentSnapshot<DocumentData>): ResultatsEdition['rapportClotureEnEchec'] {
  const brut: unknown = edition.get('rapportClotureEnEchec');
  if (brut === undefined || brut === null) return null;
  const motif = texteOuNull((brut as { motif?: unknown }).motif);
  if (typeof brut !== 'object' || motif === null) {
    throw new Error(`Édition ${edition.id} mal formée : rapportClotureEnEchec.`);
  }
  return { motif, leMs: millisecondes((brut as { le?: unknown }).le) };
}

/** Une entrée `action: 'effectif'` du journal. Seul `modifierEffectif` les écrit : une forme fausse est une panne. */
function modificationEffectifDe(entree: DocumentSnapshot<DocumentData>): ModificationEffectif {
  const par = texteOuNull(entree.get('par'));
  const ancien: unknown = entree.get('details.ancien');
  const nouveau: unknown = entree.get('details.nouveau');
  if (par === null || (ancien !== null && typeof ancien !== 'number') || typeof nouveau !== 'number') {
    throw new Error(`Entrée de journal ${entree.id} mal formée : modification de l'effectif.`);
  }
  return { par, leMs: millisecondes(entree.get('le')), ancien, nouveau };
}

/**
 * Une entrée `action: 'destinatairesRapport'` du journal, ou `null` si elle
 * est illisible : la liste de l'espace qualité le signale au lieu de tomber.
 * `ancien: null` est lisible — la réparation d'une liste illisible.
 */
function modificationDestinatairesDe(entree: DocumentSnapshot<DocumentData>): ModificationDestinataires | null {
  const par = texteOuNull(entree.get('par'));
  const ancien: unknown = entree.get('details.ancien');
  const nouveau: unknown = entree.get('details.nouveau');
  const estListe = (valeur: unknown): valeur is string[] =>
    Array.isArray(valeur) && valeur.every((adresse) => typeof adresse === 'string');
  if (par === null || (ancien !== null && !estListe(ancien)) || !estListe(nouveau)) return null;
  return { par, leMs: millisecondes(entree.get('le')), ancien, nouveau };
}

/**
 * L'effectif d'ouverture journalisé (`details.effectifConcerne` de l'entrée
 * `ouverture`), ou `null` s'il n'y en a pas exactement une, ou qu'elle ne le
 * porte pas lisible : la chaîne est alors incohérente, sans panne.
 */
function effectifDOuverture(entrees: readonly DocumentSnapshot<DocumentData>[]): number | null {
  if (entrees.length !== 1) return null;
  const valeur: unknown = entrees[0]!.get('details.effectifConcerne');
  return typeof valeur === 'number' && Number.isInteger(valeur) && valeur >= 1 ? valeur : null;
}

/** `true` si l'ouverture, chaque modification et la valeur courante ne s'enchaînent pas. */
function chaineIncoherente(
  ouverture: number | null,
  historique: readonly ModificationEffectif[],
  courant: number | null,
): boolean {
  if (ouverture === null) return true;
  let precedent: number = ouverture;
  for (const modification of historique) {
    if (modification.ancien !== precedent) return true;
    precedent = modification.nouveau;
  }
  return precedent !== courant;
}

/** Le rapport final d'une édition, d'après son envoi s'il existe. */
function rapportFinalDe(
  editionId: string,
  statut: StatutEdition,
  envoi: DocumentSnapshot<DocumentData> | undefined,
): RapportFinal {
  const envoiId = identifiantRapportCloture(editionId);
  if (!envoi) {
    return { envoiId, existe: false, statut: null, envoyeLeMs: null, definitif: false, aProduire: statut === 'close' };
  }
  const mail = mailDuDocument(envoi);
  return {
    envoiId,
    existe: true,
    statut: mail.statut,
    envoyeLeMs: mail.envoyeLeMs,
    definitif: mail.definitif,
    aProduire: false,
  };
}

/** Le rappel à l'échéance d'une tentative (§13.5) ; `null` tant qu'il n'a pas été planifié, ou jamais dû. */
function rappelDe(envoi: DocumentSnapshot<DocumentData> | undefined): EtatRappel | null {
  if (!envoi) return null;
  const mail = mailDuDocument(envoi);
  // Posé par `rendreCaduc` (envois.ts) avec le statut, et lui seul : une phrase fixe, sans nom.
  const motifCaduc = mail.statut === 'caduc' ? texteOuNull(envoi.get('motifCaduc')) : null;
  return {
    envoiId: mail.envoiId,
    statut: mail.statut,
    envoyeLeMs: mail.envoyeLeMs,
    definitif: mail.definitif,
    natureErreur: mail.natureErreur,
    motifCaduc,
  };
}

function lignePassation(
  document: DocumentSnapshot<DocumentData>,
  envoiDe: (uid: string, numero: number) => DocumentSnapshot<DocumentData> | undefined,
  rappelDeTentative: (uid: string, numero: number) => DocumentSnapshot<DocumentData> | undefined,
): LignePassation {
  const statut: unknown = document.get('statut');
  if (statut !== 'enCours' && statut !== 'terminee' && statut !== 'interrompue') {
    throw new Error(`Passation ${document.ref.path} mal formée : statut ${String(statut)}.`);
  }
  const commenceLeMs = millisecondes(document.get('commenceLe'));
  if (commenceLeMs === null) throw new Error(`Passation ${document.ref.path} mal formée : commenceLe.`);
  const numero: unknown = document.get('numero');
  if (typeof numero !== 'number' || !Number.isInteger(numero) || numero < 1) {
    throw new Error(`Passation ${document.ref.path} mal formée : numéro ${String(numero)}.`);
  }
  const identite = {
    uid: texteRequis(document, 'uid'),
    numero,
    nom: texteRequis(document, 'nom'),
    email: texteRequis(document, 'email'),
    commenceLeMs,
    majLeMs: millisecondes(document.get('majLe')),
  };

  if (statut === 'enCours') {
    // Une passation en cours n'a ni score ni mail.
    return {
      ...identite,
      statut,
      termineLeMs: null,
      pourcentage: null,
      reussi: null,
      planRemis: null,
      mail: null,
      rappel: null,
      interrompueLeMs: null,
    };
  }

  if (statut === 'interrompue') {
    // Seule la clôture interrompt : un autre motif, ou pas d'instant, est un
    // document que ce module n'a pas écrit.
    const interrompueLeMs = millisecondes(document.get('interrompueLe'));
    if (document.get('motifInterruption') !== 'cloture' || interrompueLeMs === null) {
      throw new Error(`Passation ${document.ref.path} interrompue mais mal formée : motif ou instant.`);
    }
    return {
      ...identite,
      statut,
      termineLeMs: null,
      pourcentage: null,
      reussi: null,
      planRemis: null,
      mail: null,
      rappel: null,
      interrompueLeMs,
    };
  }

  const termineLeMs = millisecondes(document.get('termineLe'));
  const pourcentage = nombreOuNull(document, 'pourcentage');
  const reussi = booleenOuNull(document, 'reussi');
  const planRemisLu: unknown = document.get('planRemis');
  if (termineLeMs === null || pourcentage === null || reussi === null) {
    throw new Error(`Passation ${document.ref.path} terminée mais mal formée : résultat incomplet.`);
  }
  // Le plan suit l'issue (§13.11) : un autre, ou aucun, est un document que `terminer` n'a pas écrit.
  const planRemis = planRemisVerifie(document.ref.path, reussi, planRemisLu);
  const mail = mailDe(envoiDe(identite.uid, identite.numero));
  const rappel = rappelDe(rappelDeTentative(identite.uid, identite.numero));
  return {
    ...identite,
    statut,
    termineLeMs,
    pourcentage,
    reussi,
    planRemis,
    mail,
    rappel,
    interrompueLeMs: null,
  };
}

function comparerLignes(a: LignePassation, b: LignePassation): number {
  // Les « en cours » et les interrompues après toutes les terminées.
  if ((a.termineLeMs === null) !== (b.termineLeMs === null)) return a.termineLeMs === null ? 1 : -1;
  if (a.termineLeMs !== null && b.termineLeMs !== null && a.termineLeMs !== b.termineLeMs) {
    return a.termineLeMs - b.termineLeMs;
  }
  return a.nom.localeCompare(b.nom, 'fr') || a.uid.localeCompare(b.uid) || a.numero - b.numero;
}

/**
 * L'échange coché d'un suivi, ou `null` s'il a été décoché. Les deux champs
 * vont ensemble : l'un sans l'autre est un document que `marquerEchange` n'a
 * pas écrit, donc une panne.
 */
function echangeDu(suivi: DocumentSnapshot<DocumentData>): EchangeSalarie | null {
  const faitLe: unknown = suivi.get('echangeFaitLe');
  const parBrut: unknown = suivi.get('echangePar');
  if (faitLe === null && parBrut === null) return null;
  const faitLeMs = millisecondes(faitLe);
  const par = texteOuNull(parBrut);
  if (faitLeMs === null || par === null) throw new Error(`Suivi ${suivi.ref.path} mal formé.`);
  return { faitLeMs, par };
}

/**
 * Regroupe les lignes par salarié et en tire ce que §13.3 et §13.4 demandent :
 * état, échéance, échange, les deux taux, et l'avertissement de clôture.
 */
function parSalarie(
  passations: readonly LignePassation[],
  echanges: ReadonlyMap<string, EchangeSalarie | null>,
  editionOuverte: boolean,
  maintenantMs: number,
  reglages: ReglagesRattrapage,
): Pick<ResultatsEdition, 'salaries' | 'taux' | 'cloture'> & { parEtat: Record<EtatSalarie, number> } {
  const groupes = new Map<string, LignePassation[]>();
  for (const ligne of passations) {
    const siennes = groupes.get(ligne.uid) ?? [];
    siennes.push(ligne);
    groupes.set(ligne.uid, siennes);
  }
  for (const uid of echanges.keys()) {
    // Un suivi ne s'écrit qu'après un échec, et une tentative ne se supprime pas.
    if (!groupes.has(uid)) throw new Error(`Suivi de ${uid} sans aucune tentative dans l'édition.`);
  }

  const parEtat: Record<EtatSalarie, number> = {
    aFaire: 0,
    enCours: 0,
    reussi: 0,
    rattrapageAttendu: 0,
    delaiDepasse: 0,
    rattrapageClos: 0,
    interrompu: 0,
  };
  let rattrapageAttendu = 0;
  let dontEnCours = 0;
  let enCoursSansEchec = 0;
  let derniereEcheance: number | null = null;

  const salaries = [...groupes.entries()].map(([uid, siennes]): ResumeSalarie => {
    const etat = etatSalarie(siennes, maintenantMs, editionOuverte, reglages);
    const echeanceMs = echeanceRattrapage(siennes, editionOuverte, reglages);
    parEtat[etat] += 1;

    const terminees = siennes.filter((ligne) => ligne.statut === 'terminee');
    const plusRecente = derniereTentative(siennes);
    if (!plusRecente) throw new Error(`Salarié ${uid} sans tentative.`);
    const aEchoue = terminees.some((ligne) => ligne.reussi === false);
    // L'avertissement de clôture (§13.7). `echeanceMs` n'est posée que sur une
    // édition ouverte, après un échec sans réussite. Un salarié qui a commencé
    // une nouvelle tentative depuis est en train de rattraper, échéance passée
    // ou non : la clôture le lui coupe comme aux autres.
    const enCoursApresEchec = echeanceMs !== null && plusRecente.statut === 'enCours';
    if (echeanceMs !== null && (maintenantMs <= echeanceMs || enCoursApresEchec)) {
      rattrapageAttendu += 1;
      if (enCoursApresEchec) dontEnCours += 1;
      // La plus tardive des échéances qui courent encore : une échéance passée n'avertit de rien.
      if (maintenantMs <= echeanceMs) {
        derniereEcheance = derniereEcheance === null ? echeanceMs : Math.max(derniereEcheance, echeanceMs);
      }
    }
    if (editionOuverte && plusRecente.statut === 'enCours' && !aEchoue) enCoursSansEchec += 1;
    const dernierEchec = derniereTentative(terminees.filter((ligne) => ligne.reussi === false));
    return {
      uid,
      nom: plusRecente.nom,
      email: plusRecente.email,
      // En clair : échecs, réussites, non terminées — jamais un total (§13.8).
      ...comptesTentatives(siennes),
      etat,
      echeanceMs,
      echange: echanges.get(uid) ?? null,
      rappel: dernierEchec?.rappel ?? null,
      echangeOffert: aEchoue,
    };
  });
  salaries.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.uid.localeCompare(b.uid));

  return {
    salaries,
    parEtat,
    // La même règle que les chiffres du rapport d'état (`tauxDesSalaries`).
    taux: tauxDesSalaries(groupes.values()),
    cloture: { rattrapageAttendu, dontEnCours, enCoursSansEchec, derniereEcheance },
  };
}

/**
 * Lit l'édition, ses tentatives, ses envois et ses suivis, sans garde : les
 * appelants l'ont posée. Un brouillon n'a rien à montrer.
 *
 * **Les lectures se font dans un même instantané**, une transaction en lecture
 * seule : `terminer` écrit la fin d'une tentative et son envoi ensemble, et des
 * lectures séparées pourraient tomber de part et d'autre — une ligne terminée
 * sans mail, dans un export qui fait foi. Une transaction en lecture seule ne
 * pose aucun verrou : elle ne retient aucune tentative.
 *
 * `maintenantMs` est l'instant auquel se juge l'échéance de chaque salarié.
 */
async function calculerResultats(id: string, maintenantMs: number): Promise<ResultatsEdition> {
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  const { document, lesPassations, lesEnvois, lesSuivis, lesEffectifs, lOuverture } = await base.runTransaction(
    async (transaction) => {
      const document = await transaction.get(reference);
      if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
      if (versEdition(document).statut === 'brouillon') throw new ErreurEtat(MESSAGE_RIEN_A_MONTRER);
      const [lesPassations, lesEnvois, lesSuivis, lesEffectifs, lOuverture] = await Promise.all([
        transaction.get(reference.collection('passations')),
        transaction.get(base.collection('envois').where('editionId', '==', id)),
        transaction.get(reference.collection('suivis')),
        // Deux égalités : servies par les index d'un seul champ, sans index composite.
        transaction.get(
          base.collection('journalAudit').where('editionId', '==', id).where('action', '==', 'effectif'),
        ),
        transaction.get(
          base.collection('journalAudit').where('editionId', '==', id).where('action', '==', 'ouverture'),
        ),
      ]);
      return { document, lesPassations, lesEnvois, lesSuivis, lesEffectifs, lOuverture };
    },
    { readOnly: true },
  );
  const edition = versEdition(document);

  // Par l'identifiant du document, celui que `terminer` lui a donné et que
  // « Relancer » attend.
  const envoisParId = new Map(lesEnvois.docs.map((envoi) => [envoi.id, envoi]));

  // Une ligne par tentative, jointe au mail de cette tentative.
  const passations = lesPassations.docs
    .map((passation) =>
      lignePassation(
        passation,
        (uid, numero) => envoisParId.get(identifiantEnvoi(id, uid, numero)),
        // La même requête sur `editionId` ramène les rappels : ils portent le même champ.
        (uid, numero) => envoisParId.get(identifiantRappel(id, uid, numero)),
      ),
    )
    .sort(comparerLignes);

  // La même requête ramène les rapports d'état : ils portent aussi `editionId`.
  // Les hebdomadaires par jour, puis celui de la clôture, toujours le dernier.
  const rapports = lesEnvois.docs
    .filter((envoi) => envoi.get('type') === ('rapport' satisfies TypeEnvoi))
    .map(rapportDe)
    .sort(
      (a, b) =>
        Number(a.moment === 'cloture') - Number(b.moment === 'cloture') ||
        (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0),
    );

  const historique = lesEffectifs.docs
    .map(modificationEffectifDe)
    .sort((a, b) => (a.leMs ?? 0) - (b.leMs ?? 0));
  const effectifOuverture = effectifDOuverture(lOuverture.docs);
  const effectifCourant = effectifDe(document);

  const echanges = new Map(lesSuivis.docs.map((suivi) => [suivi.id, echangeDu(suivi)]));
  const { salaries, parEtat, taux: lesTaux, cloture } = parSalarie(
    passations,
    echanges,
    edition.statut === 'ouverte',
    maintenantMs,
    // Le délai et le rappel figés à l'ouverture (§13.10) : sans eux, une panne nommée.
    reglagesDe(document),
  );

  const terminees = lesPassations.docs.filter((passation) => passation.get('statut') === 'terminee');
  const passationsEmpreinteDifferente = terminees.filter(
    (passation) => passation.get('empreinteEdition') !== edition.empreinte,
  ).length;
  // Le contenu relu en base, recalculé : c'est lui qui dit si l'édition a bougé depuis l'ouverture.
  const empreinteVerifiee =
    edition.empreinte !== null &&
    empreinteDe(contenuDu(document)) === edition.empreinte &&
    passationsEmpreinteDifferente === 0;

  return {
    edition,
    effectif: {
      courant: effectifCourant,
      ouverture: effectifOuverture,
      historique,
      incoherent: chaineIncoherente(effectifOuverture, historique, effectifCourant),
    },
    compteurs: {
      salaries: salaries.length,
      pasCommence: effectifCourant === null ? null : pasCommence(effectifCourant, salaries.length),
      parEtat,
      tentativesTerminees: terminees.length,
      tentativesEnCours: passations.filter((ligne) => ligne.statut === 'enCours').length,
      tentativesInterrompues: passations.filter((ligne) => ligne.statut === 'interrompue').length,
      plansRemis: {
        reussite: passations.filter((ligne) => ligne.planRemis === 'reussite').length,
        consolidation: passations.filter((ligne) => ligne.planRemis === 'consolidation').length,
      },
    },
    taux: lesTaux,
    cloture,
    passations,
    salaries,
    rapports,
    rapportClotureEnEchec: rapportClotureEnEchecDe(document),
    rapportFinal: rapportFinalDe(id, edition.statut, envoisParId.get(identifiantRapportCloture(id))),
    empreinteVerifiee,
    passationsEmpreinteDifferente,
  };
}

/**
 * Inscrit un export au journal. **Appelé avant de rendre le fichier ou la
 * page** : un export non journalisé n'existe pas, et si l'écriture échoue,
 * rien n'est rendu.
 */
async function journaliserExport(
  par: string,
  resultats: ResultatsEdition,
  format: 'csv' | 'attestation',
  complements: { empreinteFichier?: string } = {},
): Promise<void> {
  await firestoreAdmin()
    .collection('journalAudit')
    .add({
      action: 'export',
      questionnaireId: resultats.edition.questionnaireId,
      editionId: resultats.edition.id,
      par,
      le: FieldValue.serverTimestamp(),
      empreinte: resultats.edition.empreinte,
      details: {
        format,
        lignes: resultats.passations.length,
        salaries: resultats.salaries.length,
        empreinteVerifiee: resultats.empreinteVerifiee,
        ...complements,
      },
    });
}

/**
 * Les résultats d'une édition ouverte ou close : compteurs, taux, une ligne par
 * tentative, un résumé par salarié, l'avertissement de clôture, l'empreinte.
 */
export async function resultatsEdition(editionId: string): Promise<ResultatsEdition> {
  await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  return calculerResultats(id, Date.now());
}

export type ExportCsv = {
  /** Le fichier exact, BOM compris : la route le rend tel quel. */
  contenu: string;
  /**
   * SHA-256 hexadécimal des octets UTF-8 de `contenu`, inscrit au journal et
   * annoncé par la route (`X-Empreinte-Fichier`). Un fichier rouvert puis
   * réenregistré par un tableur n'a plus la même : le journal dit lequel est
   * sorti d'ici.
   */
  empreinteFichier: string;
  /**
   * `respect-et-egalite-edition-2-2026-12-04.csv` : titre, édition et jour du
   * même instant que la ligne de provenance. Calculé ici, avant le journal.
   */
  nomFichier: string;
};

/**
 * Le CSV des tentatives de l'édition, journalisé avec son empreinte avant d'être
 * rendu. Sa première ligne dit ce qu'il contient, de quelle édition, quand et
 * par qui il a été exporté, et à qui il est destiné (`enCsv`).
 */
export async function exporterCsv(editionId: string): Promise<ExportCsv> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const exporteLeMs = Date.now();
  const resultats = await calculerResultats(id, exporteLeMs);
  const { titre, numero } = resultats.edition;
  const contenu = enCsv(resultats.passations, new Map(resultats.salaries.map((salarie) => [salarie.uid, salarie])), {
    titre,
    numero,
    exporteLeMs,
    par: session.email,
  });
  const nomFichier = nomDeFichierCsv(titre, numero, exporteLeMs);
  const empreinteFichier = createHash('sha256').update(contenu, 'utf8').digest('hex');
  await journaliserExport(session.email, resultats, 'csv', { empreinteFichier });
  return { contenu, empreinteFichier, nomFichier };
}

/**
 * Ce que la page imprimable de l'attestation affiche, journalisé : chaque
 * impression d'attestation s'inscrit, comme chaque export. Une ligne par
 * tentative, avec son numéro.
 */
export async function donneesAttestation(editionId: string): Promise<DonneesAttestation> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const genereLeMs = Date.now();
  const resultats = await calculerResultats(id, genereLeMs);
  await journaliserExport(session.email, resultats, 'attestation');
  return { ...resultats, genereLeMs, generePar: session.email, notes: [NOTE_HORLOGE, NOTE_TENTATIVES] };
}

/* ------------------------------------------------- l'échange avec Vanessa */

/**
 * La case telle qu'elle est en base après un geste : coché le (millisecondes)
 * et par qui, ou les deux à `null`. Sérialisable : la route le rend tel quel.
 */
export type EtatEchange = { echangeFaitLe: number | null; echangePar: string | null };

function etatEchangeDe(echange: EchangeSalarie | null): EtatEchange {
  return echange === null
    ? { echangeFaitLe: null, echangePar: null }
    : { echangeFaitLe: echange.faitLeMs, echangePar: echange.par };
}

/**
 * Coche (`fait: true`) ou décoche (`fait: false`) l'échange avec Vanessa d'un
 * salarié, dans une édition ouverte ou close (§13.4). Vanessa n'a pas accès à
 * l'outil : c'est l'équipe qualité qui coche, sur son information.
 *
 * - Refus (`ErreurEtat`) si le salarié n'a aucune tentative échouée dans cette
 *   édition : la case ne lui est pas offerte.
 * - Cocher pose `{ echangeFaitLe, echangePar }` ; **décocher remet les deux à
 *   `null`**, sans effacer le document : l'historique est au journal.
 * - **Chaque geste s'inscrit dans `journalAudit`**, cocher comme décocher, dans
 *   la même transaction que le suivi : qui, quand, l'édition et l'uid.
 * - Redemander l'état déjà en place (deux onglets) n'écrit rien et ne
 *   journalise rien : ce n'est pas un geste, la case ne bouge pas.
 * - **Rend l'état en place après le geste**, qu'il ait écrit ou non : l'écran
 *   voit ainsi qui a coché, et quand — y compris quand une collègue l'avait
 *   fait avant, depuis un onglet plus récent.
 *
 * `uid` vient de l'adresse et `fait` du corps, bruts : ils se jugent après la
 * garde.
 */
export async function marquerEchange(editionId: string, uid: string, fait: unknown): Promise<EtatEchange> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const salarie = identifiantOuIntrouvable(uid, MESSAGE_SALARIE_INTROUVABLE);
  if (typeof fait !== 'boolean') throw new ErreurRequete();

  const base = firestoreAdmin();
  const reference = editions(base).doc(id);
  const suivi = reference.collection('suivis').doc(salarie);

  const enPlace = await base.runTransaction(async (transaction): Promise<EtatEchange | null> => {
    const [edition, sesTentatives, actuel] = await Promise.all([
      transaction.get(reference),
      transaction.get(reference.collection('passations').where('uid', '==', salarie)),
      transaction.get(suivi),
    ]);
    if (!edition.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    const aEchoue = sesTentatives.docs.some(
      (tentative) => tentative.get('statut') === 'terminee' && tentative.get('reussi') === false,
    );
    if (!aEchoue) throw new ErreurEtat(MESSAGE_SANS_ECHEC);

    const echange = actuel.exists ? echangeDu(actuel) : null;
    if ((echange !== null) === fait) return etatEchangeDe(echange);

    const maintenant = FieldValue.serverTimestamp();
    transaction.set(
      suivi,
      fait ? { echangeFaitLe: maintenant, echangePar: session.email } : { echangeFaitLe: null, echangePar: null },
    );
    transaction.create(base.collection('journalAudit').doc(), {
      action: 'echange',
      questionnaireId: questionnaireDu(edition),
      editionId: id,
      par: session.email,
      le: maintenant,
      empreinte: texteOuNull(edition.get('empreinte')),
      details: { uid: salarie, fait },
    });
    // L'horodatage du serveur n'est connu qu'après l'écriture : relu ensuite.
    return null;
  });
  if (enPlace) return enPlace;

  const relu = await suivi.get();
  return etatEchangeDe(relu.exists ? echangeDu(relu) : null);
}
