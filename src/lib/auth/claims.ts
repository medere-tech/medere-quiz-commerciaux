/**
 * Les trois custom claims de Médéré, et la façon de les calculer.
 *
 * | Claim        | Source                         | Ouvre                          |
 * |--------------|--------------------------------|--------------------------------|
 * | `admin`      | `ADMIN_EMAILS`                 | `/admin`, `/animer`, `estAdmin()` |
 * | `qualite`    | `QUALITE_EMAILS`               | `/qualite`                     |
 * | `commercial` | l'annuaire `annuaire/commerciaux` | le parcours commercial      |
 *
 * **Un rôle est un claim, jamais un champ Firestore.** Ce module ne lit rien et
 * n'écrit rien : la route de connexion lui passe les listes, il rend ce que le
 * jeton doit porter, et c'est elle qui le pose.
 *
 * **`admin` et `qualite` ne valent jamais `false` : absents, ils refusent.**
 * C'est la forme qu'avait `admin` avant ce module, et celle que lisent les
 * règles (`request.auth.token.get('admin', false) == true`).
 *
 * **`commercial`, lui, a trois états.** `true` et `false` quand l'annuaire a été
 * synchronisé ; **absent** tant qu'il ne l'a jamais été. Le confondre avec
 * `false` sortirait les dix commerciaux de leur parcours le jour où l'annuaire
 * manque — c'est précisément ce que la transition doit éviter.
 *
 * Pur : aucune dépendance, testable sans serveur.
 */

export type ClaimsMedere = { admin?: true; qualite?: true; commercial?: boolean };

/** Les seules clés que la connexion pose et compare. Le reste du jeton ne la regarde pas. */
export const NOMS_DES_CLAIMS = ['admin', 'qualite', 'commercial'] as const;

const normaliser = (adresse: string) => adresse.trim().toLowerCase();

export function calculerClaims(entree: {
  email: string;
  admins: readonly string[];
  qualite: readonly string[];
  /** Les adresses de l'annuaire, ou `null` s'il n'a jamais été synchronisé. */
  membres: readonly string[] | null;
}): ClaimsMedere {
  const adresse = normaliser(entree.email);
  const figure = (liste: readonly string[]) => liste.some((autre) => normaliser(autre) === adresse);

  const claims: ClaimsMedere = {};
  if (figure(entree.admins)) claims.admin = true;
  if (figure(entree.qualite)) claims.qualite = true;
  if (entree.membres !== null) claims.commercial = figure(entree.membres);
  return claims;
}

/**
 * Le jeton porte-t-il exactement les claims attendus ?
 *
 * **Les trois, et pas seulement `admin`.** `setCustomUserClaims` remplace tous
 * les claims d'un coup : comparer un seul d'entre eux laisserait sceller un
 * cookie dont les deux autres sont périmés, pour quatorze jours.
 *
 * Comparaison stricte, clé par clé : un claim de trop — `commercial` resté sur
 * le jeton alors que l'annuaire a disparu — est un écart au même titre qu'un
 * claim manquant.
 */
export function memesClaims(jeton: Record<string, unknown>, attendus: ClaimsMedere): boolean {
  return NOMS_DES_CLAIMS.every((nom) => jeton[nom] === attendus[nom]);
}
