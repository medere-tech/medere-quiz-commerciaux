import type { Route } from 'next';

import type { TonEtiquette } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { cheminEditionQualite, LIBELLE_STATUT_EDITION, TON_STATUT_EDITION } from '@/lib/qualite/liste';
import { dateDuMail } from '@/lib/questionnaires/mail';
import { heureParis } from '@/lib/questionnaires/presentation';
import type { StatutEdition } from '@/lib/serveur/lecture-edition';

/**
 * B2 · Un questionnaire, tel que sa page le dessine : chaque phrase est écrite
 * ici, une fois, et l'écran ne compose rien.
 *
 * **Ce module est pur** : ni Firestore, ni `server-only`. Il prend ce que
 * `lireQuestionnaire` rend — par sa forme, sans l'importer : seul l'espace
 * qualité importe l'éditeur (`questionnaires-garde.test.ts`). L'éditeur, lui,
 * l'importe : le refus de suppression s'écrit ici, et la page l'annonce avec
 * les mêmes mots que le serveur.
 *
 * **Les dates portent l'année** : une page de questionnaire se relit pour un
 * audit, des mois plus tard. « Ouverte le 2 juin 2026 », comme la maquette.
 */

/* ------------------------------------------------------------- suppression */

/**
 * Pourquoi un questionnaire ne se supprime pas, le nombre d'éditions en cause
 * compris. **Aucun contournement** : ni « clore », ni « supprimer d'abord » —
 * il n'y en a pas, et en suggérer un inviterait à le chercher.
 */
export function raisonSuppressionRefusee(ouvertes: number): string {
  const combien =
    ouvertes === 1 ? '1 de ses éditions a été ouverte' : `${ouvertes} de ses éditions ont été ouvertes`;
  return (
    `${combien}. Une édition ouverte est la trace de ce qui a été diffusé, et elle porte les résultats ` +
    `des salariés qui y ont répondu : elle ne s’efface pas.`
  );
}

/** Le refus entier, tel que le serveur le lève (`supprimerQuestionnaire`, 409). */
export function messageSuppressionRefusee(ouvertes: number): string {
  return `Ce questionnaire ne peut pas être supprimé : ${raisonSuppressionRefusee(ouvertes)}`;
}

/* ------------------------------------------------------------- éditions */

/** Ce que l'écran lit d'un questionnaire : la forme de `DetailQuestionnaire`. */
export type DetailPourLaPage = {
  id: string;
  titre: string;
  editions: readonly {
    id: string;
    numero: number;
    statut: StatutEdition;
    ouverteLeMs: number | null;
    closeLeMs: number | null;
    salariesAyantTermine: number;
  }[];
  destinatairesRapport: readonly string[] | null;
  historiqueDestinataires:
    | readonly { par: string; leMs: number | null; ancien: readonly string[] | null; nouveau: readonly string[] }[]
    | null;
};

export type LigneEdition = {
  id: string;
  numero: number;
  /** « Édition n° 3 » : le nom du dialogue de suppression aussi. */
  nom: string;
  libelle: string;
  ton: TonEtiquette;
  /** « Jamais ouverte », « Ouverte le 1er décembre 2026, toujours ouverte », « Ouverte le …, close le … ». */
  dates: string;
  /** « 14 salariés ont terminé » ; `null` pour un brouillon, que personne n'a pu passer. */
  termines: string | null;
  /** « Rédiger » mène à l'éditeur (B3), « Résultats » aux résultats (B6) : la même adresse. */
  action: { libelle: 'Rédiger' | 'Résultats'; route: Route };
  /** Seul un brouillon se supprime. */
  supprimable: boolean;
};

function jour(ms: number | null): string {
  return ms === null ? 'date inconnue' : dateDuMail(new Date(ms));
}

function dates(edition: DetailPourLaPage['editions'][number]): string {
  if (edition.statut === 'brouillon') return 'Jamais ouverte';
  const ouverte = `Ouverte le ${jour(edition.ouverteLeMs)}`;
  return edition.statut === 'ouverte' ? `${ouverte}, toujours ouverte` : `${ouverte}, close le ${jour(edition.closeLeMs)}`;
}

function termines(edition: DetailPourLaPage['editions'][number]): string | null {
  if (edition.statut === 'brouillon') return null;
  const n = edition.salariesAyantTermine;
  if (n === 0) return 'Aucun salarié n’a terminé';
  return n === 1 ? '1 salarié a terminé' : `${n} salariés ont terminé`;
}

/** Les éditions, dans l'ordre où `lireQuestionnaire` les rend : de la plus récente à la plus ancienne. */
export function lignesEditions(detail: Pick<DetailPourLaPage, 'editions'>): LigneEdition[] {
  return detail.editions.map((edition) => {
    const brouillon = edition.statut === 'brouillon';
    return {
      id: edition.id,
      numero: edition.numero,
      nom: `Édition n° ${edition.numero}`,
      libelle: LIBELLE_STATUT_EDITION[edition.statut],
      ton: TON_STATUT_EDITION[edition.statut],
      dates: dates(edition),
      termines: termines(edition),
      action: { libelle: brouillon ? 'Rédiger' : 'Résultats', route: cheminEditionQualite(edition.id) },
      supprimable: brouillon,
    };
  });
}

/**
 * Le refus que la page annonce avant même qu'on le demande au serveur, ou
 * `null` si le questionnaire se supprime. Le serveur rejuge à la suppression,
 * avec ses propres traces de l'ouverture (`aEteOuverte`) : celui-ci n'est
 * qu'une annonce.
 */
export function refusDeSuppression(detail: Pick<DetailPourLaPage, 'editions'>): string | null {
  const ouvertes = detail.editions.filter((edition) => edition.statut !== 'brouillon').length;
  return ouvertes === 0 ? null : raisonSuppressionRefusee(ouvertes);
}

/* ------------------------------------------------------------- destinataires */

export type LigneHistorique = {
  /** « 3 juin 2026 à 10 h 12, par justine@medere.fr » */
  entete: string;
  avant: string;
  apres: string;
};

function liste(adresses: readonly string[] | null): string {
  if (adresses === null) return 'liste illisible';
  return adresses.length === 0 ? 'aucune adresse' : adresses.join(', ');
}

/**
 * L'historique, du plus ancien au plus récent, comme le serveur le trie.
 * `null` : illisible, l'écran le dit.
 */
export function lignesHistorique(
  historique: DetailPourLaPage['historiqueDestinataires'],
): LigneHistorique[] | null {
  if (historique === null) return null;
  return historique.map((modification) => {
    const quand =
      modification.leMs === null
        ? 'Date inconnue'
        : `${dateDuMail(new Date(modification.leMs))} à ${heureParis(modification.leMs)}`;
    return {
      entete: `${quand}, par ${modification.par}`,
      avant: `Avant : ${liste(modification.ancien)}`,
      apres: `Après : ${liste(modification.nouveau)}`,
    };
  });
}
