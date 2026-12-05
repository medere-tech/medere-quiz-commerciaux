/**
 * Les comptes de tentatives d'un salarié, **dits en clair** (§13.8). Pur :
 * l'espace qualité, l'export et le serveur lisent la même règle.
 *
 * Une tentative terminée en échec se compte à part de celle restée en l'air :
 * « 1 échec, 1 tentative non terminée », jamais « 2 tentatives ». Un compte
 * global se lit « il a raté deux fois » alors qu'il a raté une fois et
 * abandonné une fois, et ces deux situations n'appellent pas la même action.
 */

import type { TentativeResumee } from '@/lib/questionnaires/rattrapage';

export type ComptesTentatives = {
  /** Tentatives terminées sous le seuil. */
  echecs: number;
  /** Tentatives terminées au seuil ou au-dessus : une au plus, elle clôt le parcours. */
  reussites: number;
  /** Tentatives en cours, ou interrompues par la clôture : jamais terminées. */
  nonTerminees: number;
};

/** Les trois comptes d'un salarié, à partir de ses tentatives. */
export function comptesTentatives(tentatives: readonly TentativeResumee[]): ComptesTentatives {
  const comptes: ComptesTentatives = { echecs: 0, reussites: 0, nonTerminees: 0 };
  for (const tentative of tentatives) {
    if (tentative.statut !== 'terminee') comptes.nonTerminees += 1;
    else if (tentative.reussi === true) comptes.reussites += 1;
    else comptes.echecs += 1;
  }
  return comptes;
}

/** « 1 échec », « 2 échecs » : le pluriel écrit en entier, jamais « (s) ». */
function compte(nombre: number, singulier: string, pluriel: string): string {
  return `${nombre} ${nombre > 1 ? pluriel : singulier}`;
}

/**
 * Les comptes en une phrase, pour l'écran qualité : « 2 échecs »,
 * « 1 échec, 1 tentative non terminée », « 1 réussite après 1 échec ». Un
 * compte nul est omis ; sans aucune tentative, « aucune tentative ».
 */
export function decrireTentatives({ echecs, reussites, nonTerminees }: ComptesTentatives): string {
  const parties: string[] = [];
  const lesEchecs = compte(echecs, 'échec', 'échecs');
  if (reussites > 0) {
    const lesReussites = compte(reussites, 'réussite', 'réussites');
    parties.push(echecs > 0 ? `${lesReussites} après ${lesEchecs}` : lesReussites);
  } else if (echecs > 0) {
    parties.push(lesEchecs);
  }
  if (nonTerminees > 0) {
    parties.push(compte(nonTerminees, 'tentative non terminée', 'tentatives non terminées'));
  }
  return parties.length === 0 ? 'aucune tentative' : parties.join(', ');
}
