/**
 * Le calcul d'une pagination numérotée. Ni écran, ni base : ce que
 * `Pagination` affiche et ce que les listes lisent viennent d'ici.
 */

/** Les listes tournent leurs pages par vingt, sauf celle de l'accueil, par dix. */
export const PAR_PAGE = 20;

/** Une liste vide a une page, la première : l'écran a toujours où se poser. */
export function nombreDePages(total: number, parPage: number): number {
  return Math.max(1, Math.ceil(total / parPage));
}

/** Une page demandée hors des bornes ramène à la plus proche : au-delà, la dernière. */
export function pageExistante(page: number, total: number, parPage: number): number {
  return Math.min(Math.max(1, page), nombreDePages(total, parPage));
}

/**
 * Les numéros à montrer : la première, la dernière, la page courante et ses
 * voisines. `null` marque un saut. Un saut d'une seule page n'en est pas un :
 * elle s'affiche. Sept cases au plus, ce qui tient sur un téléphone.
 */
export function numerosDePage(page: number, derniere: number): (number | null)[] {
  const gardes = [1, page - 1, page, page + 1, derniere].filter((n) => n >= 1 && n <= derniere);
  const tries = [...new Set(gardes)].sort((a, b) => a - b);

  const numeros: (number | null)[] = [];
  let precedent = 0;
  for (const numero of tries) {
    if (numero - precedent === 2) numeros.push(numero - 1);
    else if (numero - precedent > 2) numeros.push(null);
    numeros.push(numero);
    precedent = numero;
  }
  return numeros;
}
