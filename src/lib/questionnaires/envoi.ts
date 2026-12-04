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
 * Pourquoi un envoi est en échec, rangé au moment même où il échoue
 * (`ErreurEnvoi`, `fairePartir`) et écrit dans `envois/…/natureErreur`, à
 * côté du texte technique (`derniereErreur`) :
 *
 * - `authentification` : le serveur SMTP refuse l'identité de l'outil — un
 *   mot de passe d'application révoqué, une adresse expéditrice changée ;
 * - `injoignable` : le serveur SMTP n'a pas répondu, ou pas jusqu'au bout ;
 * - `refusServeur` : il a répondu, et refusé le destinataire ou le message ;
 * - `adresse` : le destinataire est inutilisable avant toute connexion ;
 * - `destinataires` : la liste des destinataires du rapport d'état ne peut
 *   pas servir — vide, illisible, ou une adresse hors domaine ;
 * - `reglages` : les réglages de l'édition sont illisibles (un rappel) ;
 * - `interrompu` : l'envoi s'est arrêté trois fois sans écrire son sort.
 *
 * **Le texte technique va au journal du serveur, la nature à l'écran**
 * (`phraseEchec`) : la qualité lit ce qui ne va pas et qui prévenir, jamais un
 * code SMTP.
 */
export const NATURES_ECHEC = [
  'authentification',
  'injoignable',
  'refusServeur',
  'adresse',
  'destinataires',
  'reglages',
  'interrompu',
] as const;
export type NatureEchec = (typeof NATURES_ECHEC)[number];

export function estNatureEchec(valeur: unknown): valeur is NatureEchec {
  return NATURES_ECHEC.some((nature) => nature === valeur);
}

/**
 * Qui prévenir, sans nom : celui qui tient la configuration de l'outil change,
 * et un nom écrit ici serait faux le jour où il change (CLAUDE.md, « Chaque
 * réglage a sa place »).
 */
const PREVENIR = 'prévenez l’administrateur technique';

const PHRASES_ECHEC: Readonly<Record<NatureEchec, string>> = {
  authentification:
    `Le serveur de messagerie refuse la connexion de l’outil : son mot de passe d’envoi a sans doute été ` +
    `révoqué. Aucun mail ne part tant qu’il n’est pas remplacé : ${PREVENIR}, puis relancez.`,
  injoignable:
    `Le serveur de messagerie n’a pas répondu. C’est souvent passager : si l’échec se reproduit, ${PREVENIR}.`,
  refusServeur:
    `Le serveur de messagerie a refusé ce mail, le plus souvent parce que l’adresse du destinataire n’existe ` +
    `plus. Vérifiez-la ; si elle est juste, ${PREVENIR}.`,
  adresse: `L’adresse du destinataire est inutilisable : le mail n’a pas pu partir. ${majuscule(PREVENIR)}.`,
  destinataires:
    'La liste des destinataires du rapport est vide ou contient une adresse refusée. Corrigez-la sur la page ' +
    'du questionnaire, puis relancez.',
  reglages: `Les réglages de l’édition ont été modifiés hors de l’outil : ce rappel ne peut pas partir. ${majuscule(PREVENIR)}.`,
  interrompu: `L’envoi s’est interrompu plusieurs fois sans aboutir. Relancez-le ; si cela se reproduit, ${PREVENIR}.`,
};

/** Un échec écrit avant que sa nature soit enregistrée (avant le 5 décembre 2026). */
const PHRASE_SANS_NATURE = `Le motif de cet échec n’a pas été enregistré. Relancez ; si l’échec se reproduit, ${PREVENIR}.`;

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Ce qui ne va pas et qui prévenir, en mots de la qualité ; `null` hors d'un échec. */
export function phraseEchec(statut: StatutEnvoi, nature: NatureEchec | null): string | null {
  if (statut !== 'echec') return null;
  return nature === null ? PHRASE_SANS_NATURE : PHRASES_ECHEC[nature];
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
