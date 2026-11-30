/**
 * Le statut d'un envoi — mail de fin (`envois/{editionId}_{uid}_{numero}`),
 * rappel (`…_rappel`) ou rapport d'état à la qualité —, et ce qu'il dit de sa
 * reprise.
 *
 * **Ce module est pur** : la passation qui crée l'envoi, la file qui le fait
 * partir, l'éditeur qui en rend compte et l'export CSV lisent la même liste.
 * Elle était recopiée quatre fois ; une cinquième valeur ajoutée à l'une
 * seulement serait passée pour une panne ailleurs.
 */

/**
 * `caduc` est terminal, et ne vaut que pour un rappel : au moment de partir, il
 * n'était plus dû (une tentative plus récente, l'édition close, l'échéance
 * passée). Il sort de la file sans mail, et « Relancer » le refuse.
 */
export const STATUTS_ENVOI = ['aEnvoyer', 'enCours', 'envoye', 'echec', 'caduc'] as const;
export type StatutEnvoi = (typeof STATUTS_ENVOI)[number];

export function estStatutEnvoi(valeur: unknown): valeur is StatutEnvoi {
  return STATUTS_ENVOI.some((statut) => statut === valeur);
}

/**
 * Ce qu'un envoi porte : le mail de fin d'une tentative
 * (`envois/{editionId}_{uid}_{numero}`), le rappel à l'échéance d'une
 * tentative échouée (`envois/{editionId}_{uid}_{numero}_rappel`, §13.5), ou le
 * rapport d'état à la qualité, sans aucun nom (`envois/{editionId}_rapport_{AAAA-MM-JJ}`
 * chaque lundi, `envois/{editionId}_rapport_cloture` à la clôture, §13.8). Les
 * trois suivent le même circuit : réservation, trois tentatives automatiques,
 * puis « Relancer ».
 */
export const TYPES_ENVOI = ['fin', 'rappel', 'rapport'] as const;
export type TypeEnvoi = (typeof TYPES_ENVOI)[number];

/**
 * Un destinataire que le serveur SMTP a refusé lors d'un envoi parti aux
 * autres, et le code SMTP de son refus (`550`…) — jamais le texte du serveur.
 * Écrit dans `envois/…/destinatairesRefuses`, montré dans les résultats.
 */
export type DestinataireRefuse = { adresse: string; codeSmtp: number | null };

/** Au-delà, plus de reprise automatique : l'espace qualité relance à la main. */
export const TENTATIVES_AUTOMATIQUES = 3;

/**
 * Un échec que la tâche planifiée ne reprendra plus : c'est là, et là
 * seulement, que « Relancer » est nécessaire. Un échec en deçà repartira de
 * lui-même au prochain passage.
 */
export function echecDefinitif(statut: StatutEnvoi, tentatives: number): boolean {
  return statut === 'echec' && tentatives >= TENTATIVES_AUTOMATIQUES;
}

/**
 * Le mail de fin d'une tentative, tel que le salarié le voit sous son
 * résultat (A7). Ici, et non dans la passation qui le produit, pour que
 * l'écran le lise sans importer de module serveur.
 */
export type EtatMail = {
  statut: StatutEnvoi;
  destinataire: string;
  envoyeLeMs: number | null;
  /**
   * `true` pour un échec que la reprise automatique ne retentera plus
   * (`echecDefinitif`) : l'écran ne peut pas promettre une reprise qui
   * n'aura pas lieu. Seul « Relancer », dans l'espace qualité, le fera partir.
   */
  definitif: boolean;
};
