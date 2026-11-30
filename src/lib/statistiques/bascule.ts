import type { Formation } from '../formations/depot.ts';
import type { QuestionListee } from '../questions/lecture.ts';
import { etatsDesQuestions, type EtatComplet } from '../serie/etats.ts';
import { avancementParFormation } from '../serie/maitrise.ts';
import { agregerEtats } from './modele.ts';

/**
 * La comparaison des deux populations de commerciaux, avant et après la
 * bascule vers l'annuaire Airtable.
 *
 * **Ce module est importé par un script Node lancé sans résolveur d'alias**
 * (`node --env-file=.env.local scripts/bascule-commerciaux.ts`) : imports
 * relatifs avec extension, aucun `@/`. Il est pur : aucune lecture, aucune
 * écriture, aucune horloge.
 *
 * **Il calcule comme `maitrise-equipe.ts`, avec les mêmes fonctions** :
 * `etatsDesQuestions`, `avancementParFormation` (donc `maitrise`), `agregerEtats`, et
 * la même moyenne arrondie, commerciaux qui n'ont pas joué comptés à zéro. Un
 * chiffre annoncé ici doit être celui que Noémie lira ensuite.
 *
 * - **Avant** : les comptes qui ne sont pas dans `ADMIN_EMAILS`.
 * - **Après** : les comptes dont l'adresse figure dans l'annuaire, administrateur
 *   ou non.
 */

export type CompteObserve = {
  uid: string;
  email: string;
  nom: string;
  seriesTerminees: number;
};

export type EntreeBascule = {
  comptes: CompteObserve[];
  /** Adresses de `ADMIN_EMAILS`. */
  admins: string[];
  /** Adresses des commerciaux actifs de l'annuaire. */
  membres: string[];
  referentiel: { questions: QuestionListee[]; formations: Formation[] };
  /** Les états par compte, indexés par `uid` puis par question. */
  etats: Map<string, Map<string, EtatComplet>>;
};

export type ComparaisonBascule = {
  /** Sortent de la population, avec leur nombre d'états non vides (questions rencontrées). */
  sortants: { uid: string; email: string; nom: string; etats: number }[];
  /** Sortants qui ont déjà joué : ils perdraient leur parcours. */
  enAlerte: { uid: string; email: string; nom: string }[];
  /** Entrent : dans l'annuaire et dans `ADMIN_EMAILS` à la fois. */
  entrants: { uid: string; email: string }[];
  parFormation: { formationId: string; nom: string; avant: number; apres: number }[];
  /** Au plus dix, par écart de taux d'échec décroissant. Les taux sont des fractions de 0 à 1. */
  questionsQuiBougent: {
    questionId: string;
    enonce: string;
    avant: number | null;
    apres: number | null;
  }[];
};

const QUESTIONS_MAXIMUM = 10;

function normaliser(adresse: string): string {
  return adresse.trim().toLowerCase();
}

function parNom(a: { nom: string; email: string }, b: { nom: string; email: string }): number {
  return a.nom.localeCompare(b.nom, 'fr') || a.email.localeCompare(b.email, 'fr');
}

/** Le nombre de questions que ce compte a rencontrées au moins une fois. */
function etatsNonVides(etats: Map<string, EtatComplet> | undefined): number {
  if (!etats) return 0;
  return [...etats.values()].filter((etat) => etat.tentatives > 0).length;
}

/** Maîtrise d'équipe par formation : la moyenne arrondie, zéro pour qui n'a pas joué. */
function maitriseEquipe(
  population: CompteObserve[],
  entree: EntreeBascule,
): Map<string, { nom: string; pourcentage: number }> {
  const { referentiel, etats } = entree;
  const servies = referentiel.questions.map((question) => question.id);

  const parCompte = population.map((compte) => {
    const etatsDuCompte = etatsDesQuestions(servies, etats.get(compte.uid) ?? new Map());
    return avancementParFormation(referentiel.formations, referentiel.questions, etatsDuCompte);
  });

  const resultat = new Map<string, { nom: string; pourcentage: number }>();
  for (const formation of referentiel.formations) {
    if (!referentiel.questions.some((question) => question.formationIds.includes(formation.id))) continue;

    const pourcentages = parCompte.map(
      (avancements) =>
        avancements.find((avancement) => avancement.formation.id === formation.id)?.maitrise.pourcentage ?? 0,
    );
    resultat.set(formation.id, {
      nom: formation.nom,
      pourcentage:
        pourcentages.length === 0
          ? 0
          : Math.round(pourcentages.reduce((somme, valeur) => somme + valeur, 0) / pourcentages.length),
    });
  }
  return resultat;
}

function tauxEchecs(population: CompteObserve[], etats: EntreeBascule['etats']): Map<string, number> {
  const stats = agregerEtats(population.map((compte) => etats.get(compte.uid) ?? new Map()));
  return new Map(stats.map((ligne) => [ligne.questionId, ligne.echecs / ligne.tentatives]));
}

export function comparerPopulations(entree: EntreeBascule): ComparaisonBascule {
  const admins = new Set(entree.admins.map(normaliser));
  const membres = new Set(entree.membres.map(normaliser));
  const comptes = entree.comptes
    .map((compte) => ({ ...compte, email: normaliser(compte.email) }))
    .filter((compte) => compte.email !== '');

  const avant = comptes.filter((compte) => !admins.has(compte.email));
  const apres = comptes.filter((compte) => membres.has(compte.email));

  const sortantsBruts = avant.filter((compte) => !membres.has(compte.email)).sort(parNom);
  const sortants = sortantsBruts.map((compte) => ({
    uid: compte.uid,
    email: compte.email,
    nom: compte.nom,
    etats: etatsNonVides(entree.etats.get(compte.uid)),
  }));

  const enAlerte = sortants
    .filter((sortant, index) => sortant.etats > 0 || sortantsBruts[index]!.seriesTerminees > 0)
    .map(({ uid, email, nom }) => ({ uid, email, nom }));

  const entrants = apres
    .filter((compte) => admins.has(compte.email))
    .sort(parNom)
    .map(({ uid, email }) => ({ uid, email }));

  const maitriseAvant = maitriseEquipe(avant, entree);
  const maitriseApres = maitriseEquipe(apres, entree);
  const parFormation = [...maitriseAvant].map(([formationId, ligne]) => ({
    formationId,
    nom: ligne.nom,
    avant: ligne.pourcentage,
    apres: maitriseApres.get(formationId)?.pourcentage ?? 0,
  }));

  const tauxAvant = tauxEchecs(avant, entree.etats);
  const tauxApres = tauxEchecs(apres, entree.etats);
  const enonces = new Map(entree.referentiel.questions.map((question) => [question.id, question.enonce]));

  const questionsQuiBougent = [...new Set([...tauxAvant.keys(), ...tauxApres.keys()])]
    .map((questionId) => ({
      questionId,
      enonce: enonces.get(questionId) ?? questionId,
      avant: tauxAvant.get(questionId) ?? null,
      apres: tauxApres.get(questionId) ?? null,
    }))
    .filter((ligne) => ligne.avant !== ligne.apres)
    // Une question qui apparaît ou disparaît compte pour son taux entier : sans
    // réponse, elle sort de la liste de Noémie, ce qui bouge autant qu'un taux
    // qui passe de ce niveau à zéro.
    .map((ligne) => ({ ligne, ecart: Math.abs((ligne.avant ?? 0) - (ligne.apres ?? 0)) }))
    .sort((a, b) => b.ecart - a.ecart || a.ligne.questionId.localeCompare(b.ligne.questionId))
    .slice(0, QUESTIONS_MAXIMUM)
    .map(({ ligne }) => ligne);

  return { sortants, enAlerte, entrants, parFormation, questionsQuiBougent };
}
