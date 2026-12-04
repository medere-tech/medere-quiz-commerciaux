import 'server-only';

import { Timestamp, type DocumentData, type DocumentSnapshot } from 'firebase-admin/firestore';

import { formeContenu } from '@/lib/questionnaires/forme';
import { problemesReglages, type ContenuEdition } from '@/lib/questionnaires/modele';
import type { ReglagesRattrapage, TentativeResumee } from '@/lib/questionnaires/rattrapage';
import { ErreurIntrouvable, ErreurReglagesRattrapage } from '@/lib/serveur/erreurs-questionnaires';

/**
 * La lecture d'une édition, partagée par l'éditeur (`questionnaires.ts`,
 * derrière `exigerQualite`) et la passation (`passations.ts`, derrière
 * `exigerSession`).
 *
 * **Aucune garde ici, et aucun accès à la base** : ces aides jugent une valeur
 * ou un document déjà lu. Chaque appelant garde son propre rôle — les importer
 * ne tire pas `exigerQualite` dans la passation, ni l'inverse.
 */

export type StatutEdition = 'brouillon' | 'ouverte' | 'close';

const STATUTS: readonly StatutEdition[] = ['brouillon', 'ouverte', 'close'];

/** Au-delà, ce n'est pas un identifiant que Firestore nous a donné (il en fait vingt). */
const LONGUEUR_MAXIMALE_IDENTIFIANT = 128;

/**
 * Un identifiant de document venu de l'adresse, ou `null`. Une barre oblique
 * ferait sortir `doc()` du document visé — `x/passations/uid` désignerait une
 * passation —, et `.`, `..` ou `__…__` sont refusés par Firestore lui-même.
 */
export function identifiant(valeur: unknown): string | null {
  if (typeof valeur !== 'string') return null;
  if (valeur.length === 0 || valeur.length > LONGUEUR_MAXIMALE_IDENTIFIANT) return null;
  if (valeur.includes('/') || valeur === '.' || valeur === '..' || /^__.*__$/.test(valeur)) return null;
  return valeur;
}

/**
 * L'identifiant d'une tentative, `editions/{editionId}/passations/{uid}_{numero}`,
 * `numero` à partir de 1. Le document porte aussi `uid` et `numero` : c'est par
 * eux qu'on le retrouve, jamais en découpant cet identifiant.
 */
export function identifiantTentative(uid: string, numero: number): string {
  return `${uid}_${numero}`;
}

/**
 * L'identifiant du mail de fin d'une tentative, `envois/{editionId}_{uid}_{numero}` :
 * un mail par tentative. Un seul endroit l'écrit : la passation qui le crée
 * (`passations.ts`), la route qui le fait partir (`terminer`) et l'espace
 * qualité qui le relie à sa ligne ne peuvent pas diverger.
 *
 * **Le suffixe `_rappel` est réservé** au rappel à l'échéance d'une tentative
 * échouée (conception, §13.5, `identifiantRappel`), qui ne peut donc jamais se
 * confondre avec un mail de fin.
 */
export function identifiantEnvoi(editionId: string, uid: string, numero: number): string {
  return `${editionId}_${uid}_${numero}`;
}

/**
 * L'identifiant du rappel à l'échéance de la tentative échouée `numero`,
 * `envois/{editionId}_{uid}_{numero}_rappel`. Fixe : le créer par `create()`
 * le rend idempotent, un second passage le même jour tombe sur l'existant.
 */
export function identifiantRappel(editionId: string, uid: string, numero: number): string {
  return `${identifiantEnvoi(editionId, uid, numero)}_rappel`;
}

/**
 * L'identifiant du rapport d'état hebdomadaire à la qualité (§13.8),
 * `envois/{editionId}_rapport_{AAAA-MM-JJ}`, `jour` étant la date de Paris du
 * lundi où il est créé. Fixe : un second passage le même jour tombe sur
 * l'existant. Il ne peut se confondre ni avec un mail de fin ni avec un
 * rappel, qui commencent par `{editionId}_{uid}_{numero}` : aucun numéro de
 * tentative ne s'écrit `rapport`.
 */
export function identifiantRapport(editionId: string, jour: string): string {
  return `${editionId}_rapport_${jour}`;
}

/** L'identifiant du rapport d'état de la clôture, `envois/{editionId}_rapport_cloture` : un seul par édition. */
export function identifiantRapportCloture(editionId: string): string {
  return `${editionId}_rapport_cloture`;
}

export function identifiantOuIntrouvable(valeur: unknown, message: string): string {
  const id = identifiant(valeur);
  if (!id) throw new ErreurIntrouvable(message);
  return id;
}

export function millisecondes(valeur: unknown): number | null {
  return valeur instanceof Timestamp ? valeur.toMillis() : null;
}

/**
 * L'archivage d'un questionnaire : le champ `archive` de son document, posé
 * par `archiverQuestionnaire` et remis à `null` par `desarchiverQuestionnaire`.
 */
export type Archive = { leMs: number | null; par: string };

/**
 * L'archivage d'un questionnaire, ou `null`. Seul `archiverQuestionnaire`
 * écrit ce champ : une forme fausse est une panne, et elle remonte — un
 * questionnaire qu'on croirait en cours ferait repartir des rapports.
 */
export function archiveDu(document: DocumentSnapshot<DocumentData>): Archive | null {
  const brut: unknown = document.get('archive');
  if (brut === undefined || brut === null) return null;
  const par: unknown = typeof brut === 'object' ? (brut as { par?: unknown }).par : undefined;
  if (typeof par !== 'string') throw new Error(`Questionnaire ${document.id} : archive mal formée.`);
  return { leMs: millisecondes((brut as { le?: unknown }).le), par };
}

/** Un questionnaire archivé : les gestes qui le feraient revivre le refusent, et il ne déclenche aucun rapport. */
export function estArchive(document: DocumentSnapshot<DocumentData>): boolean {
  return archiveDu(document) !== null;
}

export function texteOuNull(valeur: unknown): string | null {
  return typeof valeur === 'string' ? valeur : null;
}

export function statutDe(valeur: unknown): StatutEdition {
  const statut = STATUTS.find((candidat) => candidat === valeur);
  // Un statut inconnu n'est pas un refus : c'est un document que ce module n'a
  // pas écrit. Le taire le ferait passer pour un brouillon modifiable.
  if (!statut) throw new Error(`Édition au statut inconnu : ${String(valeur)}.`);
  return statut;
}

/**
 * Le contenu d'une édition relue. Une forme fausse est une panne — seul
 * l'éditeur écrit ces documents —, pas un brouillon vide.
 *
 * **Une édition ouverte ou close doit porter son délai de rattrapage et son
 * rappel** (`reglagesDe`, §13.10) : sans eux, c'est la panne nommée
 * `ErreurReglagesRattrapage`, avant celle, plus vague, d'un contenu illisible.
 * Un brouillon peut ne pas les avoir encore.
 */
export function contenuDu(document: DocumentSnapshot<DocumentData>): ContenuEdition {
  const statut: unknown = document.get('statut');
  if (statut === 'ouverte' || statut === 'close') reglagesDe(document);
  const contenu = formeContenu(document.data());
  if (!contenu) throw new Error(`Édition ${document.id} mal formée : contenu illisible.`);
  return contenu;
}

/**
 * Le délai de rattrapage et le rappel que porte une édition ouverte ou close
 * (§13.10), figés à son ouverture : c'est sur eux, et sur rien d'autre, que se
 * calculent l'échéance, le rappel, les résultats, le rapport d'état et la
 * clôture. Jugés par la règle même de l'ouverture (`problemesReglages`).
 *
 * **Absents ou invalides, c'est une panne nommée** (`ErreurReglagesRattrapage`),
 * jamais un retour silencieux aux valeurs que propose le brouillon neuf.
 */
export function reglagesDe(document: DocumentSnapshot<DocumentData>): ReglagesRattrapage {
  const delai: unknown = document.get('delaiRattrapageJours');
  const rappel: unknown = document.get('rappelAvantEcheanceJours');
  const problemes = problemesReglages(delai, rappel);
  if (problemes.length > 0 || typeof delai !== 'number' || typeof rappel !== 'number') {
    throw new ErreurReglagesRattrapage(document.id, problemes);
  }
  return { delaiRattrapageJours: delai, rappelAvantEcheanceJours: rappel };
}

/**
 * L'effectif concerné que porte l'édition (§13.9), ou `null` s'il manque ou
 * n'est pas un entier d'au moins 1. Exigé à l'ouverture, qui le recopie du
 * brouillon ; modifiable ensuite tant qu'elle est ouverte (`modifierEffectif`,
 * journalisé) ; figé par la clôture. **Il n'entre pas dans l'empreinte** :
 * c'est lui, et non le contenu figé, que lisent les rapports et les résultats.
 */
export function effectifDe(document: DocumentSnapshot<DocumentData>): number | null {
  const valeur: unknown = document.get('effectifConcerne');
  return typeof valeur === 'number' && Number.isInteger(valeur) && valeur >= 1 ? valeur : null;
}

/**
 * Le numéro de l'édition dans son questionnaire, à partir de 1. Absent ou non
 * entier, c'est une panne : seul l'éditeur écrit ces documents.
 */
export function numeroDu(document: DocumentSnapshot<DocumentData>): number {
  const numero = document.get('numero');
  if (typeof numero !== 'number' || !Number.isInteger(numero)) {
    throw new Error(`Édition ${document.id} mal formée : numéro absent ou non entier.`);
  }
  return numero;
}

export function questionnaireDu(document: DocumentSnapshot<DocumentData>): string {
  const questionnaireId = document.get('questionnaireId');
  if (typeof questionnaireId !== 'string') {
    throw new Error(`Édition ${document.id} mal formée : questionnaire absent.`);
  }
  return questionnaireId;
}

/**
 * Les destinataires du rapport d'état que porte un questionnaire
 * (`destinatairesRapport`, §13.8), tels qu'en base : une décision de la
 * qualité, réglée dans son espace (`modifierDestinatairesRapport`), et
 * **jamais une source du claim `qualite`**, qui ne lit que `QUALITE_EMAILS`.
 *
 * **Un questionnaire sans ce champ se lit comme `QUALITE_EMAILS`**
 * (`parDefaut`) : c'est la valeur que `creerQuestionnaire` lui aurait donnée.
 * Il n'en existe aucun en production — le moteur n'y a jamais été déployé
 * sans ce champ —, la règle ne sert qu'à ne pas tomber sur un document
 * antérieur.
 *
 * Les adresses sont rendues telles qu'écrites, sans les juger : celui qui les
 * emploie les vérifie (l'envoi, `destinatairesDe`, refuse une liste vide ou
 * une adresse hors domaine). **Un champ qui n'est pas une liste de textes rend
 * `null`, et non une panne** : l'envoi en fait un échec compté qui dit de
 * corriger la liste, la liste de l'espace qualité le signale sans tomber, et
 * `modifierDestinatairesRapport` le répare.
 */
export function destinatairesDu(
  document: DocumentSnapshot<DocumentData>,
  parDefaut: readonly string[],
): string[] | null {
  const valeur: unknown = document.get('destinatairesRapport');
  if (valeur === undefined) return [...parDefaut];
  if (!Array.isArray(valeur) || !valeur.every((adresse) => typeof adresse === 'string')) return null;
  return [...(valeur as string[])];
}

/**
 * Ce que la règle du rattrapage lit d'une tentative relue (`TentativeResumee`).
 * Seule la passation écrit ces documents : une forme fausse est une panne. Une
 * tentative en cours ou interrompue par la clôture (§13.7) n'a ni résultat ni
 * fin.
 */
export function tentativeResumeeDu(document: DocumentSnapshot<DocumentData>): TentativeResumee {
  const numero: unknown = document.get('numero');
  const statut: unknown = document.get('statut');
  if (typeof numero !== 'number' || !Number.isInteger(numero) || numero < 1) {
    throw new Error(`Tentative ${document.ref.path} mal formée : numéro ${String(numero)}.`);
  }
  if (statut === 'enCours' || statut === 'interrompue') {
    return { numero, statut, reussi: null, termineLeMs: null };
  }
  const reussi: unknown = document.get('reussi');
  const termineLeMs = millisecondes(document.get('termineLe'));
  if (statut !== 'terminee' || typeof reussi !== 'boolean' || termineLeMs === null) {
    throw new Error(`Tentative ${document.ref.path} mal formée : statut ou résultat illisible.`);
  }
  return { numero, statut, reussi, termineLeMs };
}
