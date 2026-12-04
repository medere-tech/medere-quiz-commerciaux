import type { Route } from 'next';

import type { TonEtiquette } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import type { StatutEdition } from '@/lib/serveur/lecture-edition';

/**
 * B1 · La liste des questionnaires, telle que l'écran la dessine : chaque
 * phrase est écrite ici, une fois, et l'écran ne compose rien.
 *
 * **Ce module est pur** : ni Firestore, ni `server-only`. Il prend ce que
 * `listerQuestionnaires` rend — par sa forme, sans l'importer : seul
 * l'espace qualité importe l'éditeur (`questionnaires-garde.test.ts`).
 *
 * **Ce que la liste ne montre jamais : la cause d'un échec d'envoi.** Elle
 * compte des envois, elle ne les décrit pas. Le serveur ne lui en donne
 * d'ailleurs que le nombre — aucun code SMTP, aucun nom de variable, aucune
 * adresse —, et `tests/qualite/liste.test.ts` le vérifie sur la ligne entière.
 */

/** Ce que l'écran lit d'un questionnaire : la forme de `ResumeQuestionnaire`, réduite à la liste. */
export type ResumePourLaListe = {
  id: string;
  titre: string;
  editionCourante: { id: string; numero: number; statut: StatutEdition } | null;
  salariesAyantTermine: number;
  envoisEnEchec: number;
  envoisEnAttenteDeReprise: number;
  /** `null` pour un questionnaire en cours ; archivé, il quitte la liste courante. */
  archive: { leMs: number | null; par: string } | null;
};

export const LIBELLE_STATUT_EDITION: Record<StatutEdition, string> = {
  brouillon: 'Brouillon',
  ouverte: 'Ouverte',
  close: 'Close',
};

/**
 * Le ton de chaque statut, **côté qualité** (décision du 30 novembre 2026 : les
 * tons vivent à côté de l'écran). Ouverte en teal, close en encre — elle se lit
 * de loin —, brouillon neutre.
 */
export const TON_STATUT_EDITION: Record<StatutEdition, TonEtiquette> = {
  brouillon: 'neutre',
  ouverte: 'accent',
  close: 'encre',
};

export type LigneQuestionnaire = {
  id: string;
  titre: string;
  /** Le questionnaire, B2. */
  route: Route;
  /** `null` quand toutes ses éditions ont été supprimées. */
  edition: { numero: number; statut: StatutEdition; libelle: string; ton: TonEtiquette } | null;
  /** « 14 salariés ont terminé », « Pas encore ouverte ». */
  termines: string;
  /** `true` quand la phrase dit une absence : l'écran l'éteint. */
  terminesDiscret: boolean;
  /** « 1 envoi à relancer » : la qualité doit agir. `null` sans envoi en échec définitif. */
  aRelancer: string | null;
  /** « 2 envois seront retentés automatiquement » : rien à faire. */
  repriseAutomatique: string | null;
  /** Archivé : la ligne passe dans la section repliée « Questionnaires archivés », en bas de la liste. */
  archive: boolean;
};

/** Le questionnaire, B2 : la ligne de la liste y mène. */
export function cheminQuestionnaire(questionnaireId: string): Route {
  return `/qualite/questionnaires/${encodeURIComponent(questionnaireId)}` as Route;
}

/**
 * Une édition, dans l'espace qualité : le brouillon s'y rédige (B3), l'édition
 * ouverte ou close y montre ses résultats (B6). C'est l'adresse que le rapport
 * d'état met dans son lien (`lienDeLEdition`, rapports.ts).
 */
export function cheminEditionQualite(editionId: string): Route {
  return `/qualite/editions/${encodeURIComponent(editionId)}` as Route;
}

/** Pourquoi un questionnaire ne s'archive pas encore, et l'édition où aller (B2). */
export type RefusArchivage = {
  message: string;
  /** L'édition en cause : le refus y mène. */
  editionId: string;
  route: Route;
  /** « Voir l’édition n° 2 » */
  lien: string;
};

/**
 * Le refus d'archivage, mené vers l'édition en cause : annoncé par la page
 * (`refusDArchivage`), ou rebâti depuis la réponse du serveur, qui la nomme.
 */
export function refusVers(editionId: string, numero: number | null, message: string): RefusArchivage {
  return {
    message,
    editionId,
    route: cheminEditionQualite(editionId),
    lien: numero === null ? 'Voir l’édition' : `Voir l’édition n° ${numero}`,
  };
}

function termines(resume: ResumePourLaListe): { termines: string; terminesDiscret: boolean } {
  const edition = resume.editionCourante;
  if (!edition) return { termines: 'Aucune édition', terminesDiscret: true };
  // Un brouillon n'a jamais été diffusé : personne n'a pu terminer.
  if (edition.statut === 'brouillon') return { termines: 'Pas encore ouverte', terminesDiscret: true };
  const n = resume.salariesAyantTermine;
  if (n === 0) return { termines: 'Aucun salarié n’a terminé', terminesDiscret: true };
  return { termines: n === 1 ? '1 salarié a terminé' : `${n} salariés ont terminé`, terminesDiscret: false };
}

/**
 * Les envois en échec, séparés comme la qualité doit les lire : ceux qui
 * attendent « Relancer » (la reprise automatique ne les retentera plus), et
 * ceux qui repartiront seuls. **Des envois, pas des personnes** : un salarié
 * qui a refait le quiz en a un par tentative.
 */
export function phrasesEnvois(
  resume: Pick<ResumePourLaListe, 'envoisEnEchec' | 'envoisEnAttenteDeReprise'>,
): { aRelancer: string | null; repriseAutomatique: string | null } {
  const a = resume.envoisEnEchec;
  const r = resume.envoisEnAttenteDeReprise;
  return {
    aRelancer: a === 0 ? null : a === 1 ? '1 envoi à relancer' : `${a} envois à relancer`,
    repriseAutomatique:
      r === 0
        ? null
        : r === 1
          ? '1 envoi sera retenté automatiquement'
          : `${r} envois seront retentés automatiquement`,
  };
}

export function ligneQuestionnaire(resume: ResumePourLaListe): LigneQuestionnaire {
  const edition = resume.editionCourante;
  return {
    id: resume.id,
    titre: resume.titre,
    route: cheminQuestionnaire(resume.id),
    edition: edition
      ? {
          numero: edition.numero,
          statut: edition.statut,
          libelle: LIBELLE_STATUT_EDITION[edition.statut],
          ton: TON_STATUT_EDITION[edition.statut],
        }
      : null,
    ...termines(resume),
    ...phrasesEnvois(resume),
    archive: resume.archive !== null,
  };
}

/** « Questionnaires archivés (2) » : le résumé de la section repliée. */
export function titreArchives(nombre: number): string {
  return `Questionnaires archivés (${nombre})`;
}
