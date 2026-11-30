/**
 * Domaine de messagerie autorisé.
 *
 * Cette valeur est dupliquée dans `firestore.rules` : les règles de sécurité
 * n'ont pas accès aux variables d'environnement. La validation de démarrage
 * (src/lib/env/serveur.ts) refuse toute divergence entre ALLOWED_EMAIL_DOMAIN
 * et cette constante, pour qu'un changement de domaine ne laisse pas les
 * règles en arrière.
 */
export const DOMAINE_DES_REGLES = 'medere.fr';

/**
 * Un caractère de contrôle (`\x00-\x1F`, `\x7F`) ou invisible : espaces et
 * liants de largeur nulle (`U+200B` à `U+200D`), gluon de mots (`U+2060`),
 * marque d'ordre des octets (`U+FEFF`). `harry\u200b@medere.fr` s'afficherait
 * comme `harry@medere.fr` dans une liste et ne desservirait personne.
 */
function estControleOuInvisible(caractere: string): boolean {
  const code = caractere.codePointAt(0) ?? 0;
  return code <= 0x1f || code === 0x7f || (code >= 0x200b && code <= 0x200d) || code === 0x2060 || code === 0xfeff;
}

/**
 * Une adresse simple, `local@domaine.tld`, sans espace, retour à la ligne ni
 * caractère qui puisse fermer un en-tête de mail ou en ouvrir un autre, et
 * **sans caractère de contrôle ni invisible** (`estControleOuInvisible`). Le
 * destinataire d'un mail (`src/lib/mail/smtp.ts`), l'expéditeur configuré
 * (`src/lib/env/serveur.ts`) et les destinataires du rapport d'état — à
 * l'enregistrement (`src/lib/serveur/questionnaires.ts`) comme au départ
 * (`src/lib/serveur/envois.ts`) — passent par la même règle.
 */
export function estAdresseSimple(adresse: string): boolean {
  if ([...adresse].some(estControleOuInvisible)) return false;
  return /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[^\s@<>()",;:\\[\]]+$/.test(adresse);
}

/** L'adresse appartient-elle au domaine autorisé ? */
export function estDuDomaine(email: string | undefined, domaine: string): boolean {
  if (!email) return false;
  const normalisee = email.trim().toLowerCase();
  const arobase = normalisee.lastIndexOf('@');
  if (arobase <= 0) return false;
  return normalisee.slice(arobase + 1) === domaine.trim().toLowerCase();
}
