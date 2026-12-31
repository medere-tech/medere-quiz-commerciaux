/**
 * Comment lire une page numérotée sans relire la banque.
 *
 * **Firestore ne sait pas aller à la page 5.** Il sait partir d'un document
 * connu, dans un sens ou dans l'autre. Le SDK du navigateur n'a pas de
 * décalage, et celui du serveur facture les documents qu'il saute. On part
 * donc du plus proche **repère** — un document dont on connaît le rang : la
 * page qu'on quitte, la question qu'on vient d'éditer — ou, à défaut, du début
 * ou de la fin de la liste.
 *
 * Une page voisine, la première et la dernière coûtent ainsi une page. Le pire
 * cas, une page du milieu ouverte par une adresse, coûte la moitié de la liste
 * filtrée — jamais toute la liste, sauf quand elle ne se lit pas à rebours.
 */

export type PlanDePage<R> =
  /** En avant : lire `limite` documents après `depuis`, en sauter `saut`. */
  | { sens: 'avant'; depuis: R | null; inclus: boolean; saut: number; limite: number }
  /** À rebours : lire les `limite` documents qui précèdent `depuis`, garder les premiers. */
  | { sens: 'arriere'; depuis: R | null; limite: number }
  /** Le repère est dans la page : `avant` documents d'un côté, `apres` de l'autre, lui compris. */
  | { sens: 'autour'; depuis: R; avant: number; apres: number };

export function planDePage<R extends { rang: number }>({
  debut,
  parPage,
  total,
  reperes,
  rebours,
}: {
  /** Rang, compté depuis zéro, de la première ligne de la page. */
  debut: number;
  parPage: number;
  /** `null` : pas encore compté. La fin de la liste ne sert alors pas de départ. */
  total: number | null;
  reperes: readonly R[];
  /**
   * La requête existe-t-elle dans l'autre sens ? Un index composite ne se
   * parcourt que dans un sens, et l'émulateur ne le dit pas : voir
   * `seLitARebours`, `depot.ts`.
   */
  rebours: boolean;
}): PlanDePage<R> {
  const fin = total === null ? debut + parPage : Math.min(debut + parPage, total);

  let meilleur: PlanDePage<R> = { sens: 'avant', depuis: null, inclus: false, saut: debut, limite: debut + parPage };
  let cout = debut + parPage;
  const proposer = (plan: PlanDePage<R>, lus: number) => {
    if (lus < cout) {
      meilleur = plan;
      cout = lus;
    }
  };

  for (const repere of reperes) {
    if (repere.rang === debut) {
      proposer({ sens: 'avant', depuis: repere, inclus: true, saut: 0, limite: parPage }, parPage);
    } else if (repere.rang < debut) {
      const saut = debut - repere.rang - 1;
      proposer({ sens: 'avant', depuis: repere, inclus: false, saut, limite: saut + parPage }, saut + parPage);
    } else if (!rebours) {
      continue;
    } else if (repere.rang < fin) {
      const avant = repere.rang - debut;
      proposer({ sens: 'autour', depuis: repere, avant, apres: parPage - avant }, parPage);
    } else {
      proposer({ sens: 'arriere', depuis: repere, limite: repere.rang - debut }, repere.rang - debut);
    }
  }

  if (rebours && total !== null && total > debut) {
    proposer({ sens: 'arriere', depuis: null, limite: total - debut }, total - debut);
  }

  return meilleur;
}
