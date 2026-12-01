import type { ContenuEdition, QuestionQuestionnaire, ResultatCorrection } from '@/lib/questionnaires/modele';
import { blocsDuPlan, type BlocPlan, type NaturePlan } from '@/lib/questionnaires/plan';

/**
 * Ce que le salarié reçoit à la fin d'une tentative : **le seul endroit qui
 * choisit ce qui sort**, après un échec comme après une réussite.
 *
 * **Ce module est pur**, comme `modele.ts` : aucun accès à Firestore, aucun
 * `server-only`. Le serveur s'en sert à la fin d'une tentative (`terminer`) et
 * à sa relecture (`lirePassation`) ; l'aperçu de l'espace qualité s'en servira
 * pour montrer, à partir d'une correction calculée dans le navigateur, **le
 * même** résultat que le salarié verra. Deux règles écrites à deux endroits
 * finissent par donner deux chiffres contradictoires sur le même écran : c'est
 * ce qui est arrivé en octobre 2026 sur l'écran d'une question.
 *
 * La règle, §13.11 :
 * - **Après un échec**, aucune bonne réponse, explication, option, option
 *   choisie ni indication de ce qui était juste : les questions ratées par ce
 *   que le salarié a lu — identifiant, intitulé, mise en situation, énoncé —,
 *   construites champ par champ, le plan de consolidation et l'échéance.
 * - **Après une réussite**, la correction complète : chaque question entière,
 *   ce qui a été choisi, et si c'était juste. L'écran en déduit ce qui manquait
 *   à un QCM incomplet (`optionsManquees`).
 */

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

/**
 * L'intitulé et la mise en situation d'une question, quand elle en a : ce que
 * le salarié lit au-dessus de l'énoncé. Absents, la clé ne sort pas.
 */
export function intituleEtContexte(
  question: QuestionQuestionnaire,
): Pick<QuestionQuestionnaire, 'intitule' | 'contexte'> {
  return {
    ...(question.intitule === undefined ? {} : { intitule: question.intitule }),
    ...(question.contexte === undefined ? {} : { contexte: question.contexte }),
  };
}

function questionDe(parId: Map<string, QuestionQuestionnaire>, questionId: string): QuestionQuestionnaire {
  const question = parId.get(questionId);
  if (!question) throw new Error(`Correction d'une question absente de l'édition : ${questionId}.`);
  return question;
}

/**
 * Le résultat tel que l'écran le reçoit, à partir de la correction figée. Un
 * échec n'emporte des questions ratées que ce que le salarié a lu, construit
 * champ par champ — une propriété ajoutée plus tard au modèle ne sort pas
 * d'elle-même —, et son échéance ; une réussite, la question entière avec ce
 * qui a été choisi.
 */
export function resultatAffiche(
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
          return { id: question.id, ...intituleEtContexte(question), enonce: question.enonce };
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
