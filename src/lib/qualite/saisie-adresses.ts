/**
 * La saisie des destinataires du rapport d'état (B2), telle qu'elle part au
 * serveur : une adresse par ligne, ou séparées par des virgules ou des
 * points-virgules, comme on les colle depuis une messagerie.
 *
 * **Les lignes blanches sont retirées, rien d'autre.** Un retour à la ligne
 * final n'est pas une « adresse vide » à refuser. Tout le reste part tel
 * quel : c'est le serveur qui normalise et qui juge (`jugerDestinataires`),
 * et son refus cite l'adresse comme elle a été tapée. Une liste vidée part
 * vide, et le serveur la refuse : le rapport n'aurait personne à qui partir.
 *
 * À part de `questionnaire.ts` : le formulaire est un composant client, et
 * n'a pas à embarquer les dates et le rendu des mails.
 */
export function adressesDeLaSaisie(saisie: string): string[] {
  return saisie
    .split(/[\n,;]+/)
    .map((adresse) => adresse.trim())
    .filter((adresse) => adresse.length > 0);
}

/** La liste en place, dans le champ : une adresse par ligne. */
export function saisieDesAdresses(adresses: readonly string[]): string {
  return adresses.join('\n');
}
