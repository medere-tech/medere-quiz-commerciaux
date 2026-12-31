/**
 * Les textes de la relance Slack du mardi, et leur tirage.
 *
 * **Ce sont les textes de Déthié, au mot près** : ils tutoient et portent des
 * emojis, là où CLAUDE.md demande le vouvoiement et aucun emoji. C'est voulu,
 * pour ces messages-là et pour eux seuls : ils se lisent dans Slack, pas dans
 * l'application. Ne pas les « corriger ».
 *
 * **Ils vivent dans le code par dérogation datée du 30 décembre 2026** (README,
 * « La relance hebdomadaire de l'entraînement ») : un texte se règle d'ordinaire
 * dans l'interface. L'écran de réglage part au lot suivant.
 *
 * Module pur, partagé avec `scripts/controler-relance.ts`, que Node lance sans
 * résolveur d'alias : ni `@/`, ni `server-only`.
 */

/**
 * `{mention}` devient `<@identifiant>`, que Slack affiche comme le nom de la
 * personne ; `{lien}`, l'adresse de l'application. Le numéro d'un texte, écrit
 * dans sa réservation, est son rang à partir de 1 : **on n'insère pas un texte
 * au milieu de la liste**, le numéro de la semaine passée en désignerait un autre.
 */
export const TEXTES_RELANCE: readonly string[] = [
  "👋 Salut {mention}, un professionnel de santé peut te demander cette semaine si une formation est éligible au DPC, à quel public elle s'adresse et ce qu'elle lui apporte concrètement. Dix questions pour lui répondre avec assurance.\n➡️ {lien}",
  "🔥 Salut {mention}, notre catalogue évolue, et bien le connaître change une conversation. Un passage par le quiz avant tes prochains appels t'aidera à rester à jour.\n➡️ {lien}",
  "🤓 Salut {mention}, ce qui fait la différence au téléphone, c'est de connaître la formation mieux que la page qui la décrit. Dix questions cette semaine pour y arriver.\n➡️ {lien}",
  "🗓️ Salut {mention}, ton quiz de la semaine t'attend. Il donne la priorité aux questions à retravailler, pour que ton temps serve là où il est le plus utile.\n➡️ {lien}",
  "👀 Salut {mention}, dix questions tirées des argumentaires de Noémie t'attendent, pour aborder tes prochains appels avec les bons arguments.\n➡️ {lien}",
];

/** Le texte `numero` (à partir de 1), prêt à partir à cette personne. */
export function composerTexte(numero: number, { slack, lien }: { slack: string; lien: string }): string {
  const modele = TEXTES_RELANCE[numero - 1];
  if (modele === undefined) throw new Error(`Aucun texte de relance ne porte le numéro ${numero}.`);
  // Des fonctions : dans une chaîne de remplacement, `$` aurait un sens.
  return modele.replace('{mention}', () => `<@${slack}>`).replace('{lien}', () => lien);
}

/**
 * Le numéro d'un texte au hasard, sauf `precedent` : celui que la même personne
 * a reçu le mardi d'avant, `null` si elle n'en a pas reçu.
 */
export function tirerTexte(precedent: number | null, hasard: () => number = Math.random): number {
  const numeros = TEXTES_RELANCE.map((_, rang) => rang + 1).filter((numero) => numero !== precedent);
  return numeros[Math.floor(hasard() * numeros.length)]!;
}
