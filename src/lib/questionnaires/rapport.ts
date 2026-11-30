/**
 * Les chiffres du rapport d'état à la qualité (§13.8), **pur** : ni base, ni
 * horloge. Ils se tirent des mêmes règles que les résultats de l'édition
 * (`resultatsEdition`) — `etatSalarie`, `echeanceRattrapage` et les deux taux —,
 * jamais d'un calcul à côté.
 *
 * **Aucun nom, aucune adresse, aucun identifiant de salarié** n'en sort : des
 * comptes, et rien d'autre. Le rapport part par mail, où il s'archive et se
 * transfère ; les noms restent dans l'espace qualité.
 */

import { dateDuJour, dateDuMail, dateSansAnneeDuMail, pourcentageDuMail } from '@/lib/questionnaires/mail';
import type { VariableRapport } from '@/lib/questionnaires/modele';
import {
  derniereTentative,
  echeanceRattrapage,
  etatSalarie,
  type ReglagesRattrapage,
  type TentativeResumee,
} from '@/lib/questionnaires/rattrapage';

/** Un taux et ce sur quoi il porte : l'écran écrit « 8 sur 10 ». */
export type Taux = {
  reussis: number;
  sur: number;
  /** Arrondi à l'entier, comme les scores ; `null` quand `sur` vaut 0. */
  pourcentage: number | null;
};

export function taux(reussis: number, sur: number): Taux {
  return { reussis, sur, pourcentage: sur === 0 ? null : Math.round((100 * reussis) / sur) };
}

/**
 * Les deux taux de §13.3, sur les salariés qui ont terminé au moins une
 * tentative : la réussite au premier passage (la tentative 1 réussie), et la
 * réussite finale (la dernière tentative terminée réussie). Une entrée par
 * salarié, ses tentatives dans n'importe quel ordre.
 */
export function tauxDesSalaries(groupes: Iterable<readonly TentativeResumee[]>): {
  premierPassage: Taux;
  final: Taux;
} {
  let terminesUneFois = 0;
  let reussisAuPremier = 0;
  let reussisAuFinal = 0;
  for (const siennes of groupes) {
    const terminees = siennes.filter((tentative) => tentative.statut === 'terminee');
    const derniereTerminee = derniereTentative(terminees);
    if (!derniereTerminee) continue;
    terminesUneFois += 1;
    if (terminees.some((tentative) => tentative.numero === 1 && tentative.reussi === true)) reussisAuPremier += 1;
    if (derniereTerminee.reussi === true) reussisAuFinal += 1;
  }
  return {
    premierPassage: taux(reussisAuPremier, terminesUneFois),
    final: taux(reussisAuFinal, terminesUneFois),
  };
}

/**
 * Les salariés qui n'ont pas commencé : l'effectif déclaré moins ceux qui ont
 * au moins une tentative, **borné à zéro** — un effectif déclaré trop bas ne
 * donne pas de nombre négatif. La règle du rapport d'état, que les résultats
 * de l'édition reprennent telle quelle.
 */
export function pasCommence(effectifConcerne: number, avecUneTentative: number): number {
  return Math.max(0, effectifConcerne - avecUneTentative);
}

/** Des nombres, et seulement des nombres. */
export type ChiffresRapport = {
  /** L'effectif concerné, déclaré par la qualité sur l'édition. */
  concernes: number;
  /** Salariés qui ont au moins une tentative terminée, réussie ou non. */
  termines: number;
  /** `termines` sur `concernes`, arrondi à l'entier (la règle des taux). */
  pourcentageTermines: number;
  /** Salariés dont la tentative 1 est réussie : au-dessus du seuil au premier passage. */
  reussisPremierPassage: number;
  /**
   * Salariés dont la dernière tentative terminée est un échec, sans réussite
   * depuis, **qu'une tentative soit en cours ou non** : ceux dont l'échéance
   * court encore ou a couru (`echeanceRattrapage`).
   */
  enRattrapage: number;
  /**
   * Ceux d'entre eux dont l'échéance est passée, **rattrapage abandonné
   * compris** : un salarié qui a rouvert une tentative après son délai sans la
   * finir compte ici, alors que `etatSalarie` le dit `enCours`.
   */
  delaiDepasse: number;
  /**
   * `max(0, concernes − salariés ayant au moins une tentative)` : borné à zéro,
   * un effectif déclaré trop bas ne donne pas de nombre négatif.
   */
  pasCommence: number;
};

/**
 * Les chiffres du rapport, à l'instant `maintenantMs`, **comme sur une édition
 * ouverte** : le rapport hebdomadaire ne part que d'une édition ouverte, et
 * celui de la clôture se calcule sur les tentatives relues juste avant la
 * fermeture — celles que la clôture va interrompre comprises, l'échéance de
 * chacun jugée comme avant la fermeture.
 *
 * `groupes` : une entrée par salarié qui a au moins une tentative. Une
 * tentative terminée sans résultat lisible lève, comme dans les résultats.
 * `reglages` : le délai et le rappel de l'édition, figés à son ouverture
 * (§13.10), sur lesquels se juge l'échéance de chacun.
 */
export function chiffresDuRapport(
  groupes: readonly (readonly TentativeResumee[])[],
  effectifConcerne: number,
  maintenantMs: number,
  reglages: ReglagesRattrapage,
): ChiffresRapport {
  if (!Number.isInteger(effectifConcerne) || effectifConcerne < 1) {
    throw new Error(`Effectif concerné invalide : ${String(effectifConcerne)}.`);
  }
  const lesTaux = tauxDesSalaries(groupes);
  let enRattrapage = 0;
  let delaiDepasse = 0;
  let avecUneTentative = 0;
  for (const siennes of groupes) {
    if (siennes.length === 0) continue;
    avecUneTentative += 1;
    const etat = etatSalarie(siennes, maintenantMs, true, reglages);
    const echeanceMs = echeanceRattrapage(siennes, true, reglages);
    // En rattrapage : attendu, dépassé, ou une nouvelle tentative en cours depuis l'échec.
    const rattrape =
      etat === 'rattrapageAttendu' || etat === 'delaiDepasse' || (etat === 'enCours' && echeanceMs !== null);
    if (!rattrape || echeanceMs === null) continue;
    enRattrapage += 1;
    if (maintenantMs > echeanceMs) delaiDepasse += 1;
  }
  const termines = lesTaux.premierPassage.sur;
  return {
    concernes: effectifConcerne,
    termines,
    // `concernes` vaut au moins 1 : le pourcentage n'est jamais `null`.
    pourcentageTermines: taux(termines, effectifConcerne).pourcentage ?? 0,
    reussisPremierPassage: lesTaux.premierPassage.reussis,
    enRattrapage,
    delaiDepasse,
    pasCommence: pasCommence(effectifConcerne, avecUneTentative),
  };
}

/**
 * Les variables du rapport : les chiffres en nombres nus,
 * `{pourcentageTermines}` au format de `{score}`, les dates au format de
 * `{date}`, « non fixée » pour une clôture prévue absente.
 */
export function variablesDuRapport({
  titre,
  ouverteLeMs,
  cloturePrevueLe,
  chiffres,
  lien,
}: {
  titre: string;
  ouverteLeMs: number;
  cloturePrevueLe: string | null;
  chiffres: ChiffresRapport;
  lien: string;
}): Record<VariableRapport, string> {
  return {
    questionnaire: titre,
    ouverteLe: dateDuMail(new Date(ouverteLeMs)),
    cloturePrevue: cloturePrevueLe === null ? 'non fixée' : dateDuJour(cloturePrevueLe),
    concernes: String(chiffres.concernes),
    termines: String(chiffres.termines),
    pourcentageTermines: pourcentageDuMail(chiffres.pourcentageTermines),
    reussisPremierPassage: String(chiffres.reussisPremierPassage),
    enRattrapage: String(chiffres.enRattrapage),
    delaiDepasse: String(chiffres.delaiDepasse),
    pasCommence: String(chiffres.pasCommence),
    lien,
  };
}

/** Une modification de l'effectif, telle que le journal la porte (`action: 'effectif'`). Ni qui, ni rien d'autre. */
export type ChangementEffectif = {
  /** `null` : une réparation, sur une édition dont l'effectif n'était pas lisible. */
  ancien: number | null;
  nouveau: number;
  leMs: number;
};

/**
 * Les lignes que le rapport d'état ajoute après le corps du modèle, une par
 * changement d'effectif de sa fenêtre : « Effectif porté de 24 à 26 le
 * 8 décembre. » La qualité ne doit pas voir la couverture bouger sans savoir
 * pourquoi.
 *
 * - **La fenêtre** : après `depuisMs` (exclu), l'instant du rapport précédent
 *   de la même édition, **sans borne haute** : tout ce que le rapport a lu
 *   dans sa transaction, même validé après l'instant de ses chiffres (un
 *   changement fait pendant le passage du cron a sa ligne dans ce rapport-là).
 *   `depuisMs` vaut `null` sans rapport précédent : la fenêtre part de
 *   l'ouverture, et toute modification lui est postérieure.
 * - **Dans l'ordre chronologique**, chacune telle qu'elle a eu lieu, même
 *   quand elle revient à la valeur d'avant.
 * - **La date de Paris, au format de `{date}` sans l'année.** Aucun nom :
 *   l'auteur de la modification n'entre pas ici.
 *
 * Aucun changement dans la fenêtre : aucune ligne.
 */
export function lignesDeLEffectif(
  changements: readonly ChangementEffectif[],
  depuisMs: number | null,
): string[] {
  return changements
    .filter((changement) => depuisMs === null || changement.leMs > depuisMs)
    .sort((a, b) => a.leMs - b.leMs)
    .map((changement) => {
      const le = dateSansAnneeDuMail(new Date(changement.leMs));
      return changement.ancien === null
        ? `Effectif porté à ${changement.nouveau} le ${le}.`
        : `Effectif porté de ${changement.ancien} à ${changement.nouveau} le ${le}.`;
    });
}
