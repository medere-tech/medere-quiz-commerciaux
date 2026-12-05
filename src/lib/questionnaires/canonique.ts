/**
 * Sérialisation canonique : clés d'objet triées récursivement, tableaux dans
 * leur ordre. L'ordre des questions et des options fait partie du contenu ; celui
 * des clés d'un objet n'en fait pas partie. Une clé `undefined` est omise.
 *
 * **Module pur** : l'empreinte la hache côté serveur (`empreinte.ts`), et
 * l'éditeur s'en sert dans le navigateur pour savoir si un contenu a changé.
 * Les deux comparent donc avec la même règle.
 *
 * **Toute modification change toutes les empreintes déjà posées** : le test de
 * l'empreinte garde une valeur fixe pour que cela ne passe pas inaperçu.
 */
export function canonique(valeur: unknown): string {
  if (Array.isArray(valeur)) return `[${valeur.map(canonique).join(',')}]`;
  if (valeur !== null && typeof valeur === 'object') {
    const entrees = Object.entries(valeur as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([cle, v]) => `${JSON.stringify(cle)}:${canonique(v)}`);
    return `{${entrees.join(',')}}`;
  }
  return JSON.stringify(valeur);
}
