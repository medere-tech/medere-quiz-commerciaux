import 'server-only';

import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Query,
} from 'firebase-admin/firestore';

import { exigerSession, type Session } from '@/lib/auth/session-serveur';
import { firestoreAdmin } from '@/lib/firebase/admin';
import {
  echecDefinitif,
  estStatutEnvoi,
  type EtatMail,
  type StatutEnvoi,
  type TypeEnvoi,
} from '@/lib/questionnaires/envoi';
import { dateDuMail, identiteDuSalarie, pourcentageDuMail, rendreMail } from '@/lib/questionnaires/mail';
import {
  corriger,
  type ContenuEdition,
  type CorrectionQuestion,
  type QuestionQuestionnaire,
  type ResultatCorrection,
  type VariableMail,
} from '@/lib/questionnaires/modele';
import { blocsDuPlan, natureDuPlan, planRemisVerifie, type BlocPlan, type NaturePlan } from '@/lib/questionnaires/plan';
import {
  derniereTentative,
  echeanceRattrapage,
  etatSalarie,
  type EtatSalarie,
  type ReglagesRattrapage,
  type TentativeResumee,
} from '@/lib/questionnaires/rattrapage';
import {
  ErreurDejaTerminee,
  ErreurEnvoiResiduel,
  ErreurEtat,
  ErreurIntrouvable,
  ErreurReglagesRattrapage,
  ErreurRequete,
  ErreurValidation,
  MESSAGE_EDITION_INTROUVABLE,
} from '@/lib/serveur/erreurs-questionnaires';
import {
  contenuDu,
  identifiant,
  identifiantEnvoi,
  identifiantOuIntrouvable,
  identifiantTentative,
  millisecondes,
  numeroDu,
  questionnaireDu,
  reglagesDe,
  statutDe,
  type StatutEdition,
} from '@/lib/serveur/lecture-edition';

/**
 * La passation d'un questionnaire, côté serveur, pour **tout salarié du
 * domaine** : la liste de ce qui est ouvert, la lecture, le début, les
 * réponses, la fin.
 *
 * **Par le serveur, pas par les règles.** Les règles Firestore ferment
 * `editions/` et `envois/` à tout client ; ce module passe par le SDK Admin, qui
 * les ignore. Ses garanties sont celles de son code, et
 * `tests/serveur/passations-garde.test.ts` les vérifie :
 *
 * 1. **`server-only`** — les bonnes réponses ne partent jamais au navigateur
 *    par un import.
 * 2. **Toute fonction exportée commence par `await exigerSession()`**, avant le
 *    moindre accès à la base et avant de juger la requête.
 * 3. **L'uid vient de la session, jamais d'un paramètre.** Un salarié ne lit,
 *    ne commence et ne termine que ses propres tentatives,
 *    `editions/{editionId}/passations/{uid}_{numero}`.
 *
 * **Des tentatives numérotées, chacune définitive une fois terminée**
 * (conception, §13.1). `commencer` crée la tentative 1, puis une tentative n+1
 * seulement si la n est terminée **et échouée** ; une réussite clôt le parcours
 * du salarié dans l'édition. Pas de plafond. `repondre` et `terminer` n'agissent
 * que sur la tentative en cours, la plus récente : une tentative terminée — ou
 * interrompue par la clôture (§13.7) — ne change plus jamais. Les trois passent
 * par des transactions qui relisent l'édition et les tentatives du salarié : une
 * clôture, un second « Terminer » ou un double « Refaire » ne peut pas se
 * glisser entre la vérification et l'écriture.
 *
 * **Ce qui sort du serveur dépend de l'issue** (§13.2). Pendant une tentative,
 * l'écran ne reçoit que ce qu'il affiche — intitulé, mise en situation, énoncé —
 * et les options (`QuestionPosee`). Après un échec : le score, ce que le salarié
 * a lu des questions ratées, leur échéance et le plan de consolidation — ni bonnes réponses, ni explications, ni ce qui avait été choisi, ni ce qui
 * était juste : le but est de vérifier la maîtrise, pas le tâtonnement. Après
 * une réussite : la correction complète et le plan de réussite (§13.11). Une
 * tentative échouée relue plus tard reste au format de l'échec, avec son plan
 * de consolidation, même après une réussite.
 */

/**
 * `interrompue` : fermée par la clôture de l'édition (`cloreEdition`,
 * questionnaires.ts), sans score ni mail (§13.7). Terminale, comme `terminee`.
 */
export type StatutTentative = 'enCours' | 'terminee' | 'interrompue';

/**
 * Une question telle que le salarié la voit pendant la passation : son
 * intitulé et sa mise en situation s'il y en a, son énoncé, ses options.
 */
export type QuestionPosee = Pick<
  QuestionQuestionnaire,
  'id' | 'type' | 'intitule' | 'contexte' | 'enonce' | 'options'
>;

/** Une ligne de la correction d'une réussite : la question entière, et ce qui a été choisi. */
export type LigneResultat = QuestionQuestionnaire & { optionsChoisies: string[]; correcte: boolean };

/**
 * Une question ratée, telle qu'un échec la montre : ce que le salarié a lu, et
 * rien de ce qu'il a répondu. Son intitulé et sa mise en situation y sont,
 * parce que l'énoncé seul ne dit plus rien quand il se réduit à « Que
 * conclure ? » ; ni ses options, ni sa bonne réponse, ni son explication.
 */
export type QuestionRatee = Pick<QuestionQuestionnaire, 'id' | 'intitule' | 'contexte' | 'enonce'>;

/**
 * Le plan remis à la fin d'une tentative (§13.11), déjà découpé en blocs
 * (`blocsDuPlan`) : l'écran les dessine sans rien interpréter, et échappe
 * leur texte.
 */
export type PlanRemis<Nature extends NaturePlan = NaturePlan> = {
  nature: Nature;
  blocs: BlocPlan[];
};

type ResultatCommun = {
  /** Le numéro de la tentative, à partir de 1. */
  numero: number;
  bonnes: number;
  total: number;
  /**
   * **Tronqué** à l'entier inférieur, jamais arrondi (§13.11) : 26 sur 29 font
   * 89 %. Ainsi `pourcentage >= seuil` équivaut à `reussi` ; un arrondi
   * afficherait 90 % sur un échec au seuil 90.
   */
  pourcentage: number;
  seuil: number;
  termineLeMs: number;
};

/**
 * Le résultat d'une tentative échouée. **Aucune** bonne réponse, explication,
 * option choisie ni indication de ce qui était juste : la liste des questions
 * ratées, par leur énoncé, et le plan de consolidation.
 */
export type ResultatEchec = ResultatCommun & {
  reussi: false;
  questionsRatees: QuestionRatee[];
  /**
   * L'échéance du rattrapage, par `echeanceRattrapage` : la même règle, sur
   * les mêmes tentatives, que `VuePassation.echeanceMs`. **Rendue par
   * `terminer` elle-même**, au même instant que le résultat : l'écran de fin
   * ne relit rien pour la dire. `null` sur une édition close, où il n'y a plus
   * rien à rattraper.
   */
  echeanceMs: number | null;
  plan: PlanRemis<'consolidation'>;
};

/** Le résultat d'une tentative réussie : la correction complète, puis le plan de réussite. */
export type ResultatReussite = ResultatCommun & {
  reussi: true;
  correction: LigneResultat[];
  plan: PlanRemis<'reussite'>;
};

export type ResultatPassation = ResultatEchec | ResultatReussite;

export type { EtatMail, StatutEnvoi } from '@/lib/questionnaires/envoi';
export type { EtatSalarie } from '@/lib/questionnaires/rattrapage';

/** Une tentative terminée, dans l'historique : son score, sans aucun détail. */
/**
 * Une tentative terminée, dans l'historique : son score, sans aucun détail. **Le nombre de bonnes
 * réponses y est, pas seulement le pourcentage** : la règle se lit « 14 ou 15 bonnes réponses »,
 * et un salarié qui relit « 87 % » ne doit pas avoir à calculer de quel côté il était.
 */
export type HistoriqueTentative = {
  numero: number;
  bonnes: number;
  total: number;
  pourcentage: number;
  reussi: boolean;
  termineLeMs: number;
};

/**
 * La tentative la plus récente. En cours : ses réponses. Terminée : son
 * résultat et l'état de son mail — **pas** ses réponses, qui diraient, à côté
 * des questions ratées, ce qui était juste.
 */
export type TentativeCourante =
  | { numero: number; statut: 'enCours'; commenceLeMs: number | null; reponses: Record<string, string[]> }
  | {
      numero: number;
      statut: 'terminee';
      commenceLeMs: number | null;
      resultat: ResultatPassation;
      /** L'état du mail de fin de cette tentative ; `null` si l'envoi n'est pas préparé. */
      mail: EtatMail | null;
    }
  | {
      numero: number;
      /** Fermée par la clôture : ni score, ni correction, ni mail. Ses réponses ne sortent pas. */
      statut: 'interrompue';
      commenceLeMs: number | null;
      interrompueLeMs: number | null;
    };

export type VuePassation = {
  edition: {
    id: string;
    /** Le numéro de l'édition dans son questionnaire, à partir de 1 : « édition 2 ». */
    numero: number;
    titre: string;
    description: string;
    nombreQuestions: number;
    statut: Exclude<StatutEdition, 'brouillon'>;
    /** Le seuil de réussite, en pourcentage entier, figé à l'ouverture : la règle chiffrée de l'introduction. */
    seuil: number;
    /** Les jours laissés pour refaire le questionnaire après un échec (§13.10), figés à l'ouverture. */
    delaiRattrapageJours: number;
    /** Les jours avant l'échéance où part le rappel (§13.10), figés à l'ouverture. */
    rappelAvantEcheanceJours: number;
  };
  /** Sans `bonnesReponses` ni `explication`, toujours : la correction d'une réussite est dans son résultat. */
  questions: QuestionPosee[];
  /**
   * L'état du salarié dans l'édition (§13.3) ; `rattrapageClos` après un échec
   * sur une édition close, `interrompu` quand la clôture a coupé sa tentative
   * sans échec avant elle (§13.7).
   */
  etat: EtatSalarie;
  /** La fin (`termineLe`) de la tentative réussie ; `null` s'il n'y en a pas. */
  reussiLeMs: number | null;
  /**
   * Fin du dernier échec + le délai de l'édition (`delaiRattrapageJours`) ; `null` sans échec,
   * après une réussite, ou sur une édition close.
   */
  echeanceMs: number | null;
  /** Les tentatives terminées, par numéro croissant. */
  historique: HistoriqueTentative[];
  /** La plus récente, en cours ou terminée ; `null` avant la première. */
  tentative: TentativeCourante | null;
};

export type EditionPourMoi = {
  editionId: string;
  titre: string;
  total: number;
  etat: EtatSalarie;
  /** La fin (`termineLe`) de la tentative réussie ; `null` s'il n'y en a pas. */
  reussiLeMs: number | null;
  echeanceMs: number | null;
  /** Le numéro de la tentative la plus récente ; `null` avant la première. */
  numero: number | null;
  /** Les questions répondues de la tentative en cours ; `null` hors `enCours`. */
  repondues: number | null;
  /** Le score de la dernière tentative terminée ; `null` s'il n'y en a aucune. */
  dernierPourcentage: number | null;
};

const MESSAGE_PAS_ENCORE_OUVERT = "Ce questionnaire n'est pas encore ouvert. Réessayez quand il aura été diffusé.";
const MESSAGE_CLOS_COMMENCER = "Ce questionnaire est clos : il ne peut plus être commencé.";
const MESSAGE_DEJA_REUSSI = 'Vous avez réussi ce questionnaire : il ne se refait pas.';
const MESSAGE_CLOS_REPONDRE =
  'Ce questionnaire est clos : vos réponses ne peuvent plus être modifiées. Votre tentative reste enregistrée comme commencée.';
const MESSAGE_CLOS_TERMINER =
  'Ce questionnaire est clos : votre tentative ne peut plus être terminée. Elle reste enregistrée comme commencée.';
const MESSAGE_PAS_COMMENCE = "Vous n'avez pas commencé ce questionnaire. Commencez-le d'abord.";
const MESSAGE_INTERROMPUE_REPONDRE =
  'Votre tentative a été interrompue par la clôture du questionnaire : ses réponses ne se modifient plus.';
const MESSAGE_INTERROMPUE_TERMINER =
  'Votre tentative a été interrompue par la clôture du questionnaire : elle ne peut plus être terminée.';
const MESSAGE_DEJA_TERMINE =
  'Votre tentative est terminée : ses réponses ne se modifient plus. Pour refaire le questionnaire, commencez-en une nouvelle.';

/** Une tentative relue et vérifiée, avec son document. */
type TentativeLue = TentativeResumee & { document: DocumentSnapshot<DocumentData> };

function editions(base: Firestore) {
  return base.collection('editions');
}

/**
 * Les tentatives de la session dans l'édition. Une égalité sur un seul champ,
 * servie par l'index par défaut : le tri sur `numero` se fait en mémoire, sur
 * une poignée de documents, sans index composite.
 */
function requeteTentatives(base: Firestore, editionId: string, session: Session): Query<DocumentData> {
  return editions(base).doc(editionId).collection('passations').where('uid', '==', session.uid);
}

function textes(valeur: unknown): valeur is string[] {
  return Array.isArray(valeur) && valeur.every((element) => typeof element === 'string');
}

function statutTentativeDe(document: DocumentSnapshot<DocumentData>): StatutTentative {
  const statut = document.get('statut');
  if (statut === 'enCours' || statut === 'terminee' || statut === 'interrompue') return statut;
  throw new Error(`Tentative ${document.ref.path} mal formée : statut ${String(statut)}.`);
}

/**
 * Les tentatives relues, par numéro croissant. Un numéro qui n'est pas un
 * entier positif, ou qui ne correspond pas à l'identifiant du document, est
 * une panne : seul ce module écrit ces documents.
 */
function tentativesLues(documents: DocumentSnapshot<DocumentData>[], uid: string): TentativeLue[] {
  return documents
    .map((document): TentativeLue => {
      const numero: unknown = document.get('numero');
      if (
        typeof numero !== 'number' ||
        !Number.isInteger(numero) ||
        numero < 1 ||
        document.id !== identifiantTentative(uid, numero)
      ) {
        throw new Error(`Tentative ${document.ref.path} mal formée : numéro ${String(numero)}.`);
      }
      const statut = statutTentativeDe(document);
      if (statut === 'enCours' || statut === 'interrompue') {
        return { document, numero, statut, reussi: null, termineLeMs: null };
      }
      const reussi: unknown = document.get('reussi');
      const termineLeMs = millisecondes(document.get('termineLe'));
      if (typeof reussi !== 'boolean' || termineLeMs === null) {
        throw new Error(`Tentative ${document.ref.path} terminée mais mal formée : résultat illisible.`);
      }
      return { document, numero, statut: 'terminee', reussi, termineLeMs };
    })
    .sort((a, b) => a.numero - b.numero);
}

function reponsesDe(document: DocumentSnapshot<DocumentData>): Record<string, string[]> {
  const reponses: unknown = document.get('reponses');
  if (typeof reponses !== 'object' || reponses === null || Array.isArray(reponses)) {
    throw new Error(`Tentative ${document.ref.path} mal formée : réponses illisibles.`);
  }
  const lues: Record<string, string[]> = {};
  for (const [questionId, options] of Object.entries(reponses)) {
    if (!textes(options)) throw new Error(`Tentative ${document.ref.path} mal formée : réponse ${questionId}.`);
    lues[questionId] = [...options];
  }
  return lues;
}

function nombre(document: DocumentSnapshot<DocumentData>, champ: string): number {
  const valeur = document.get(champ);
  if (typeof valeur !== 'number') throw new Error(`Tentative ${document.ref.path} mal formée : ${champ}.`);
  return valeur;
}

function posee(question: QuestionQuestionnaire): QuestionPosee {
  // Champ par champ : une propriété ajoutée plus tard au modèle ne sort pas
  // d'elle-même vers le navigateur.
  return {
    id: question.id,
    type: question.type,
    ...lu(question),
    enonce: question.enonce,
    options: question.options.map((option) => ({ id: option.id, libelle: option.libelle })),
  };
}

/**
 * L'intitulé et la mise en situation d'une question, quand elle en a : ce que
 * le salarié lit au-dessus de l'énoncé. Absents, la clé ne sort pas.
 */
function lu(question: QuestionQuestionnaire): Pick<QuestionQuestionnaire, 'intitule' | 'contexte'> {
  return {
    ...(question.intitule === undefined ? {} : { intitule: question.intitule }),
    ...(question.contexte === undefined ? {} : { contexte: question.contexte }),
  };
}

/**
 * L'édition lue pour une passation. Absente : 404. Un brouillon n'est pas
 * encore un questionnaire : `ErreurEtat`. Rend l'édition ouverte ou close.
 */
function editionDiffusee(document: DocumentSnapshot<DocumentData>): Exclude<StatutEdition, 'brouillon'> {
  if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
  const statut = statutDe(document.get('statut'));
  if (statut === 'brouillon') throw new ErreurEtat(MESSAGE_PAS_ENCORE_OUVERT);
  return statut;
}

function questionDe(parId: Map<string, QuestionQuestionnaire>, questionId: string): QuestionQuestionnaire {
  const question = parId.get(questionId);
  if (!question) throw new Error(`Correction d'une question absente de l'édition : ${questionId}.`);
  return question;
}

/**
 * Le résultat tel que l'écran le reçoit, à partir de la correction figée. **Le
 * seul endroit qui choisit ce qui sort** : un échec n'emporte des questions
 * ratées que ce que le salarié a lu — identifiant, intitulé, mise en situation,
 * énoncé —, construit champ par champ, et son échéance ; une réussite, la
 * question entière avec ce qui a été choisi.
 */
function resultatAffiche(
  contenu: ContenuEdition,
  numero: number,
  corrige: ResultatCorrection,
  termineLeMs: number,
  echeanceMs: number | null,
): ResultatPassation {
  const parId = new Map(contenu.questions.map((question) => [question.id, question]));
  const commun = {
    numero,
    bonnes: corrige.bonnes,
    total: corrige.total,
    pourcentage: corrige.pourcentage,
    seuil: contenu.seuil,
    termineLeMs,
  };
  if (!corrige.reussi) {
    return {
      ...commun,
      reussi: false,
      questionsRatees: corrige.correction
        .filter((ligne) => !ligne.correcte)
        .map((ligne) => {
          const question = questionDe(parId, ligne.questionId);
          return { id: question.id, ...lu(question), enonce: question.enonce };
        }),
      plan: { nature: 'consolidation', blocs: blocsDuPlan(contenu.plansAction.consolidation) },
      echeanceMs,
    };
  }
  return {
    ...commun,
    reussi: true,
    correction: corrige.correction.map((ligne) => ({
      ...questionDe(parId, ligne.questionId),
      optionsChoisies: [...ligne.optionsChoisies],
      correcte: ligne.correcte,
    })),
    plan: { nature: 'reussite', blocs: blocsDuPlan(contenu.plansAction.reussite) },
  };
}

/**
 * Le résultat d'une tentative terminée, tel qu'il a été figé à la fin, complété
 * des questions de l'édition — qui ne changent plus depuis l'ouverture — et de
 * l'échéance que l'appelant calcule sur toutes les tentatives.
 */
function resultatDe(
  tentative: TentativeLue,
  contenu: ContenuEdition,
  echeanceMs: number | null,
): ResultatPassation {
  const document = tentative.document;
  const correction: unknown = document.get('correction');
  if (!Array.isArray(correction) || tentative.reussi === null || tentative.termineLeMs === null) {
    throw new Error(`Tentative ${document.ref.path} mal formée : résultat illisible.`);
  }
  // Le plan relu doit suivre l'issue, comme dans les résultats de la qualité.
  planRemisVerifie(document.ref.path, tentative.reussi, document.get('planRemis'));

  const lues = correction.map((brute: unknown): CorrectionQuestion => {
    const ligne = brute as Partial<Record<keyof CorrectionQuestion, unknown>> | null;
    if (typeof ligne?.questionId !== 'string' || !textes(ligne.optionsChoisies) || typeof ligne.correcte !== 'boolean') {
      throw new Error(`Tentative ${document.ref.path} mal formée : correction illisible.`);
    }
    return { questionId: ligne.questionId, optionsChoisies: [...ligne.optionsChoisies], correcte: ligne.correcte };
  });

  const corrige: ResultatCorrection = {
    correction: lues,
    bonnes: nombre(document, 'bonnes'),
    total: nombre(document, 'total'),
    pourcentage: nombre(document, 'pourcentage'),
    reussi: tentative.reussi,
  };
  return resultatAffiche(contenu, tentative.numero, corrige, tentative.termineLeMs, echeanceMs);
}

/**
 * L'état du mail de fin d'une tentative.
 *
 * **Un mail de fin `caduc` est une anomalie, journalisée comme telle.** Ce
 * statut ne vaut que pour un rappel, qui peut cesser d'être dû ; un mail de fin
 * est dû dès que la tentative est terminée, et le reste. L'écran n'en dit rien
 * (`phraseMail`), mais le journal le signale : c'est un défaut à voir, pas un
 * cas métier.
 */
function etatMailDe(envoi: DocumentSnapshot<DocumentData>): EtatMail | null {
  if (!envoi.exists) return null;
  const statut: unknown = envoi.get('statut');
  const destinataire: unknown = envoi.get('destinataire');
  const tentatives: unknown = envoi.get('tentatives');
  if (!estStatutEnvoi(statut) || typeof destinataire !== 'string') {
    throw new Error(`Envoi ${envoi.id} mal formé.`);
  }
  if (statut === 'caduc') {
    console.error(
      `Anomalie : le mail de fin ${envoi.ref.path} est caduc. Un mail de fin est dû dès que la tentative ` +
        'est terminée : ce statut ne vaut que pour un rappel.',
    );
  }
  return {
    statut,
    destinataire,
    envoyeLeMs: millisecondes(envoi.get('envoyeLe')),
    // Un envoi qui ne porte pas de compteur n'a pas encore été tenté.
    definitif: echecDefinitif(statut, typeof tentatives === 'number' ? tentatives : 0),
  };
}

function historiqueDe(tentatives: TentativeLue[]): HistoriqueTentative[] {
  return tentatives.flatMap((tentative) =>
    tentative.statut === 'terminee' && tentative.reussi !== null && tentative.termineLeMs !== null
      ? [
          {
            numero: tentative.numero,
            // Écrits par `terminer` avec le pourcentage, dans la même transaction.
            bonnes: nombre(tentative.document, 'bonnes'),
            total: nombre(tentative.document, 'total'),
            pourcentage: nombre(tentative.document, 'pourcentage'),
            reussi: tentative.reussi,
            termineLeMs: tentative.termineLeMs,
          },
        ]
      : [],
  );
}

/**
 * La fin de la tentative réussie, ou `null`. Une réussite ne se refait pas :
 * il n'y en a qu'une au plus.
 */
function reussiLeMsDe(tentatives: TentativeLue[]): number | null {
  const reussie = tentatives.find((tentative) => tentative.statut === 'terminee' && tentative.reussi === true);
  return reussie?.termineLeMs ?? null;
}

/**
 * Les éditions ouvertes, chacune avec l'état de la session (§13.3) et de quoi
 * le dire : échéance, numéro de la tentative la plus récente, questions
 * répondues de celle en cours, dernier score. La plus récemment ouverte
 * d'abord.
 */
export async function editionsOuvertesPourMoi(): Promise<EditionPourMoi[]> {
  const session = await exigerSession();
  const base = firestoreAdmin();
  const maintenantMs = Date.now();

  // Les questions ne servent qu'à compter : elles restent sur le serveur.
  const ouvertes = await editions(base)
    .where('statut', '==', 'ouverte')
    .select('titre', 'questions', 'ouverteLe', 'delaiRattrapageJours', 'rappelAvantEcheanceJours')
    .get();
  if (ouvertes.empty) return [];

  // Une requête par édition ouverte, et il n'y en a qu'une par questionnaire :
  // une seule vague, de quelques requêtes. La correction reste en base.
  const siennes = await Promise.all(
    ouvertes.docs.map((edition) =>
      requeteTentatives(base, edition.id, session)
        .select('uid', 'numero', 'statut', 'reussi', 'termineLe', 'bonnes', 'total', 'pourcentage', 'reponses')
        .get(),
    ),
  );

  const lignes = ouvertes.docs.flatMap((edition, index) => {
    // Le délai de cette édition, figé à son ouverture. Des réglages illisibles
    // (§13.10) écartent cette édition seule, journalisée : les autres
    // s'affichent. Jamais un retour à 15 et 5.
    let reglages: ReglagesRattrapage;
    try {
      reglages = reglagesDe(edition);
    } catch (erreur) {
      if (!(erreur instanceof ErreurReglagesRattrapage)) throw erreur;
      console.error(`Édition ${edition.id} écartée de la liste du salarié : réglages illisibles`, erreur);
      return [];
    }
    const questions: unknown = edition.get('questions');
    if (!Array.isArray(questions)) throw new Error(`Édition ${edition.id} mal formée : questions illisibles.`);
    const titre: unknown = edition.get('titre');
    if (typeof titre !== 'string') throw new Error(`Édition ${edition.id} mal formée : titre illisible.`);

    const tentatives = tentativesLues(siennes[index]?.docs ?? [], session.uid);
    const derniere = derniereTentative(tentatives);
    const historique = historiqueDe(tentatives);
    const ligne: EditionPourMoi = {
      editionId: edition.id,
      titre,
      total: questions.length,
      // Seules les éditions ouvertes sont listées ici.
      etat: etatSalarie(tentatives, maintenantMs, true, reglages),
      reussiLeMs: reussiLeMsDe(tentatives),
      echeanceMs: echeanceRattrapage(tentatives, true, reglages),
      numero: derniere?.numero ?? null,
      repondues:
        derniere?.statut === 'enCours' ? Object.keys(reponsesDe(derniere.document)).length : null,
      dernierPourcentage: historique.at(-1)?.pourcentage ?? null,
    };
    return [{ ligne, ouverteLeMs: millisecondes(edition.get('ouverteLe')) ?? 0 }];
  });

  return lignes.sort((a, b) => b.ouverteLeMs - a.ouverteLeMs).map(({ ligne }) => ligne);
}

/**
 * Les tentatives de la session pour cette édition, ou `null` si l'édition
 * n'existe pas ou n'est qu'un brouillon : un lien vers un brouillon ne révèle
 * rien. **Aucun uid en paramètre** : c'est celui de la session.
 */
export async function lirePassation(editionId: string): Promise<VuePassation | null> {
  const session = await exigerSession();
  const id = identifiant(editionId);
  if (!id) return null;
  const base = firestoreAdmin();
  const maintenantMs = Date.now();

  const [edition, lesTentatives] = await Promise.all([
    editions(base).doc(id).get(),
    requeteTentatives(base, id, session).get(),
  ]);
  if (!edition.exists) return null;
  const statutEdition = statutDe(edition.get('statut'));
  if (statutEdition === 'brouillon') return null;

  const contenu = contenuDu(edition);
  const reglages = reglagesDe(edition);
  const tentatives = tentativesLues(lesTentatives.docs, session.uid);
  const derniere = derniereTentative(tentatives);
  // Une seule fois : la vue et le résultat de la tentative la plus récente disent la même échéance.
  const echeanceMs = echeanceRattrapage(tentatives, statutEdition === 'ouverte', reglages);

  let tentative: TentativeCourante | null = null;
  if (derniere?.statut === 'enCours') {
    tentative = {
      numero: derniere.numero,
      statut: 'enCours',
      commenceLeMs: millisecondes(derniere.document.get('commenceLe')),
      reponses: reponsesDe(derniere.document),
    };
  } else if (derniere?.statut === 'interrompue') {
    tentative = {
      numero: derniere.numero,
      statut: 'interrompue',
      commenceLeMs: millisecondes(derniere.document.get('commenceLe')),
      interrompueLeMs: millisecondes(derniere.document.get('interrompueLe')),
    };
  } else if (derniere) {
    // L'envoi n'est connu qu'une fois le numéro lu. Il a été créé dans la même
    // transaction que la fin de la tentative : relu après elle, il est là.
    const envoi = await base.collection('envois').doc(identifiantEnvoi(id, session.uid, derniere.numero)).get();
    tentative = {
      numero: derniere.numero,
      statut: 'terminee',
      commenceLeMs: millisecondes(derniere.document.get('commenceLe')),
      resultat: resultatDe(derniere, contenu, echeanceMs),
      mail: etatMailDe(envoi),
    };
  }

  return {
    edition: {
      id,
      numero: numeroDu(edition),
      titre: contenu.titre,
      description: contenu.description,
      nombreQuestions: contenu.questions.length,
      statut: statutEdition,
      seuil: contenu.seuil,
      // Relus par `reglagesDe`, jugés par la règle de l'ouverture : jamais un retour à 15 et 5.
      delaiRattrapageJours: reglages.delaiRattrapageJours,
      rappelAvantEcheanceJours: reglages.rappelAvantEcheanceJours,
    },
    questions: contenu.questions.map(posee),
    // Clore coupe le rattrapage : sur une édition close, un échec n'a plus d'échéance.
    etat: etatSalarie(tentatives, maintenantMs, statutEdition === 'ouverte', reglages),
    reussiLeMs: reussiLeMsDe(tentatives),
    echeanceMs,
    historique: historiqueDe(tentatives),
    tentative,
  };
}

/**
 * Commence une tentative, si l'édition est ouverte :
 *
 * - la tentative 1, s'il n'y en a aucune ;
 * - la tentative n+1, si la n est terminée et échouée ;
 * - **rien**, si la plus récente est en cours — on la reprend, `commenceLe`
 *   reste celui de son début, même sur une édition close depuis ;
 * - un refus (`ErreurEtat`), si la plus récente est réussie ;
 * - un refus (`ErreurEtat`, « clos »), si la plus récente a été interrompue
 *   par la clôture : l'édition est close.
 *
 * Dans une transaction qui relit l'édition et les tentatives : deux débuts
 * simultanés (double clic sur « Refaire », deux onglets) se sérialisent, le
 * second voit la tentative du premier et ne fait rien. `create()` sur
 * `{uid}_{numero}` est le dernier rempart : si deux transactions passaient
 * malgré tout la lecture, la seconde échouerait sur le document existant, et
 * aucune tentative n+1 ne serait écrite deux fois. **Mais ce rempart n'est pas
 * silencieux** : le SDK ne rejoue pas une transaction sur `ALREADY_EXISTS`
 * (seulement sur `ABORTED` et les erreurs passagères), l'erreur remonterait
 * telle quelle et la route répondrait 500. C'est la sérialisation, pas
 * `create()`, qui rend le double clic inoffensif.
 */
export async function commencer(editionId: string): Promise<void> {
  const session = await exigerSession();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const [edition, lesTentatives] = await Promise.all([
      transaction.get(reference),
      transaction.get(requeteTentatives(base, id, session)),
    ]);
    const statut = editionDiffusee(edition);
    const derniere = derniereTentative(tentativesLues(lesTentatives.docs, session.uid));
    if (derniere?.statut === 'enCours') return;
    if (derniere?.reussi === true) throw new ErreurEtat(MESSAGE_DEJA_REUSSI);
    if (statut !== 'ouverte') throw new ErreurEtat(MESSAGE_CLOS_COMMENCER);

    const numero = (derniere?.numero ?? 0) + 1;
    // Copiés de la session : la trace survit à la suppression du compte.
    transaction.create(reference.collection('passations').doc(identifiantTentative(session.uid, numero)), {
      uid: session.uid,
      numero,
      email: session.email,
      nom: identiteDuSalarie(session.nom, session.email).nom,
      statut: 'enCours',
      reponses: {},
      commenceLe: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Enregistre la réponse de la session à une question de sa tentative en
 * cours : la liste des options choisies, dédupliquée. Une liste vide efface la
 * réponse. Aucune correction n'est rendue.
 *
 * `questionId` et `options` arrivent bruts : leur forme se juge ici, après la
 * garde (`ErreurRequete`), leur appartenance à l'édition ensuite
 * (`ErreurValidation`).
 */
export async function repondre(editionId: string, questionId: unknown, options: unknown): Promise<void> {
  const session = await exigerSession();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  if (typeof questionId !== 'string' || !textes(options)) throw new ErreurRequete();
  const choisies = [...new Set(options)];
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  await base.runTransaction(async (transaction) => {
    const [edition, lesTentatives] = await Promise.all([
      transaction.get(reference),
      transaction.get(requeteTentatives(base, id, session)),
    ]);
    const statut = editionDiffusee(edition);
    const derniere = derniereTentative(tentativesLues(lesTentatives.docs, session.uid));
    if (!derniere) throw new ErreurEtat(MESSAGE_PAS_COMMENCE);
    if (derniere.statut === 'terminee') throw new ErreurEtat(MESSAGE_DEJA_TERMINE);
    if (derniere.statut === 'interrompue') throw new ErreurEtat(MESSAGE_INTERROMPUE_REPONDRE);
    if (statut !== 'ouverte') throw new ErreurEtat(MESSAGE_CLOS_REPONDRE);

    const question = contenuDu(edition).questions.find((candidate) => candidate.id === questionId);
    if (!question) {
      throw new ErreurValidation("Cette question ne fait pas partie du questionnaire. Rechargez la page.", [
        { champ: 'questionId', message: "Cette question ne fait pas partie du questionnaire." },
      ]);
    }
    const connues = new Set(question.options.map((option) => option.id));
    if (choisies.some((option) => !connues.has(option))) {
      throw new ErreurValidation("Cette réponse ne fait pas partie des options de la question. Rechargez la page.", [
        { champ: 'options', message: "Une option choisie n'appartient pas à cette question." },
      ]);
    }
    if (question.type !== 'choixMultiple' && choisies.length > 1) {
      throw new ErreurValidation("Cette question n'accepte qu'une seule réponse.", [
        { champ: 'options', message: 'Une seule option peut être choisie.' },
      ]);
    }

    // Par un chemin de champ : un identifiant de question qui contiendrait un
    // point ne doit pas devenir un chemin imbriqué.
    transaction.update(
      derniere.document.ref,
      new FieldPath('reponses', questionId),
      choisies.length > 0 ? choisies : FieldValue.delete(),
      'majLe',
      FieldValue.serverTimestamp(),
    );
  });
}

/**
 * Termine la tentative en cours de la session : la corrige, la fige, et
 * prépare son mail dans `envois/{editionId}_{uid}_{numero}`, **dans la même
 * transaction**. L'envoi lui-même n'a pas lieu ici. Un mail par tentative, le
 * même texte quelle qu'en soit l'issue.
 *
 * La transaction relit l'édition et les tentatives : une clôture passée entre
 * la dernière réponse et la fin est vue (`ErreurEtat` : la clôture a fermé la
 * tentative, `interrompue`, dans sa propre transaction), et un second
 * « Terminer » — double clic, second onglet — voit la tentative terminée par le
 * premier et reçoit son résultat (`ErreurDejaTerminee`) : une tentative, un
 * mail.
 *
 * **L'instant de fin est pris ici, pas posé par le serveur Firestore.** Le
 * `{date}` du mail se rend dans la transaction, avant l'écriture ; un
 * horodatage serveur ne serait connu qu'après. Prendre `Timestamp.now()` et
 * l'écrire tel quel en `termineLe` garantit que le mail et la tentative disent
 * le même jour, sans relecture.
 */
export async function terminer(editionId: string): Promise<ResultatPassation> {
  const session = await exigerSession();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  const reference = editions(base).doc(id);

  return base.runTransaction(async (transaction) => {
    const [edition, lesTentatives] = await Promise.all([
      transaction.get(reference),
      transaction.get(requeteTentatives(base, id, session)),
    ]);
    const statut = editionDiffusee(edition);
    const tentatives = tentativesLues(lesTentatives.docs, session.uid);
    const derniere = derniereTentative(tentatives);
    if (!derniere) throw new ErreurEtat(MESSAGE_PAS_COMMENCE);

    const contenu = contenuDu(edition);
    if (derniere.statut === 'terminee') {
      // Un second « Terminer » reçoit le résultat du premier, échéance comprise.
      const echeanceMs = derniere.reussi
        ? null
        : echeanceRattrapage(tentatives, statut === 'ouverte', reglagesDe(edition));
      throw new ErreurDejaTerminee(resultatDe(derniere, contenu, echeanceMs));
    }
    // Une clôture passée avant : la tentative est fermée, sans résultat à rendre.
    if (derniere.statut === 'interrompue') throw new ErreurEtat(MESSAGE_INTERROMPUE_TERMINER);
    if (statut !== 'ouverte') throw new ErreurEtat(MESSAGE_CLOS_TERMINER);

    // Le numéro n'est connu qu'ici : l'envoi se lit après les tentatives, dans
    // la même transaction. Un envoi sans tentative terminée ne vient pas de ce
    // module. Le créer échouerait au commit en 500 opaque ; l'écraser
    // effacerait une trace.
    const refEnvoi = base.collection('envois').doc(identifiantEnvoi(id, session.uid, derniere.numero));
    const envoi = await transaction.get(refEnvoi);
    if (envoi.exists) throw new ErreurEnvoiResiduel(envoi.ref.path);

    const empreinte: unknown = edition.get('empreinte');
    if (typeof empreinte !== 'string') throw new Error(`Édition ${edition.id} ouverte sans empreinte.`);

    const corrige = corriger(contenu.questions, reponsesDe(derniere.document), contenu.seuil);
    const fin = Timestamp.now();
    // L'échéance par la règle même de la lecture, sur les tentatives telles
    // qu'elles seront au sortir de cette transaction : celle-ci terminée, à
    // l'instant `fin`. Une réussite n'en a pas : ses réglages ne sont pas relus.
    const echeanceMs = corrige.reussi
      ? null
      : echeanceRattrapage(
          tentatives.map((tentative) =>
            tentative.numero === derniere.numero
              ? { ...tentative, statut: 'terminee' as const, reussi: false, termineLeMs: fin.toMillis() }
              : tentative,
          ),
          true,
          reglagesDe(edition),
        );

    const identite = identiteDuSalarie(session.nom, session.email);
    const variables: Record<VariableMail, string> = {
      prenom: identite.prenom,
      nom: identite.nom,
      // Le titre de l'édition, figé à l'ouverture : celui que le salarié a vu.
      questionnaire: contenu.titre,
      score: pourcentageDuMail(corrige.pourcentage),
      seuil: pourcentageDuMail(contenu.seuil),
      date: dateDuMail(fin.toDate()),
    };
    const mail = rendreMail(contenu.mail, variables);

    transaction.update(derniere.document.ref, {
      statut: 'terminee',
      correction: corrige.correction,
      bonnes: corrige.bonnes,
      total: corrige.total,
      pourcentage: corrige.pourcentage,
      reussi: corrige.reussi,
      // Remis à l'écran, dans le résultat renvoyé : le mail n'en porte aucune trace (§13.11).
      planRemis: natureDuPlan(corrige.reussi),
      empreinteEdition: empreinte,
      termineLe: fin,
      majLe: FieldValue.serverTimestamp(),
    });
    transaction.create(refEnvoi, {
      questionnaireId: questionnaireDu(edition),
      editionId: id,
      uid: session.uid,
      numero: derniere.numero,
      type: 'fin' satisfies TypeEnvoi,
      destinataire: session.email,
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

    return resultatAffiche(contenu, derniere.numero, corrige, fin.toMillis(), echeanceMs);
  });
}
