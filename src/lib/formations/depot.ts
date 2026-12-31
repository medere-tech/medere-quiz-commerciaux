'use client';

import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  orderBy,
  query,
  where,
  type QueryConstraint,
  type Timestamp,
} from 'firebase/firestore';

import { baseDeDonnees } from '@/lib/firebase/firestore';
import { lirePageNumerotee, type DemandeDePage, type Repere } from '@/lib/firebase/page-numerotee';
import { enFormation, type Formation } from '@/lib/formations/lecture';
import { SYNCHRONISATION_FORMATIONS } from '@/lib/formations/chemins';

export type { Formation } from '@/lib/formations/lecture';

/**
 * Lecture du référentiel des formations, depuis le navigateur.
 *
 * **Lecture seule côté application.** La collection est tenue par la
 * synchronisation Airtable ; rien ici n'écrit. Une formation ne se crée ni ne
 * se corrige dans ce back-office, elle se corrige dans Airtable.
 *
 * **Deux lectures, deux usages.** `chargerFormations` rapatrie le référentiel
 * entier : les écrans qui rattachent une question à sa formation ont besoin de
 * toutes les entrées, actives ou non, pour nommer celle qui est déjà liée.
 * `chargerPageFormations` sert la liste du back-office, filtrée et
 * lue par pages numérotées.
 */

/** Ce que l'onglet du back-office demande au serveur. */
export type FiltreFormations = 'actives' | 'inactives' | 'toutes';

function contraintesFormations(filtre: FiltreFormations): QueryConstraint[] {
  const liste: QueryConstraint[] = [];
  if (filtre === 'actives') liste.push(where('actif', '==', true));
  if (filtre === 'inactives') liste.push(where('actif', '==', false));
  liste.push(orderBy('nom'));
  return liste;
}

/**
 * Une page numérotée de la liste, lue depuis le repère le plus proche.
 *
 * Sous un filtre, la liste ne se lit qu'en avant : l'index déclaré est
 * (actif, nom croissant), et l'autre sens en voudrait un second. La dernière
 * page ouverte d'un coup relit donc ce qui la précède ; les pages voisines, non.
 */
export async function chargerPageFormations(
  filtre: FiltreFormations,
  demande: DemandeDePage,
): Promise<{ formations: Formation[]; reperes: Repere[] }> {
  const { documents, reperes } = await lirePageNumerotee(
    query(collection(baseDeDonnees(), 'formations'), ...contraintesFormations(filtre)),
    { ...demande, rebours: filtre === 'toutes' },
  );
  return {
    formations: documents.map((document) => enFormation(document.id, document.data())),
    reperes,
  };
}

/** Un filtre `in` prend trente valeurs au plus. */
const NOMS_PAR_REQUETE = 30;

/** Le nom des formations demandées. Celles que la base n'a pas manquent. */
export async function chargerNomsDeFormations(ids: readonly string[]): Promise<Map<string, string>> {
  const lots: string[][] = [];
  for (let debut = 0; debut < ids.length; debut += NOMS_PAR_REQUETE) {
    lots.push(ids.slice(debut, debut + NOMS_PAR_REQUETE));
  }
  const lus = await Promise.all(
    lots.map((lot) =>
      getDocs(query(collection(baseDeDonnees(), 'formations'), where(documentId(), 'in', lot))),
    ),
  );
  return new Map(
    lus.flatMap(({ docs }) => docs.map((document) => [document.id, enFormation(document.id, document.data()).nom])),
  );
}

/**
 * L'ensemble filtré, pour la recherche plein texte. Firestore ne sait chercher
 * ni dans un nom, ni dans une liste de cibles : la recherche s'applique donc à
 * ce que le filtre serveur a déjà réduit. Le référentiel tient en quelques
 * centaines d'entrées, il n'y a pas de plafond à poser.
 */
export async function chargerToutesLesFormations(
  filtre: FiltreFormations,
): Promise<Formation[]> {
  const instantane = await getDocs(
    query(collection(baseDeDonnees(), 'formations'), ...contraintesFormations(filtre)),
  );

  return instantane.docs.map((document) => enFormation(document.id, document.data()));
}

export async function compterFormations(filtre: FiltreFormations): Promise<number> {
  const liste: QueryConstraint[] = [];
  if (filtre === 'actives') liste.push(where('actif', '==', true));
  if (filtre === 'inactives') liste.push(where('actif', '==', false));

  const agregat = await getCountFromServer(
    query(collection(baseDeDonnees(), 'formations'), ...liste),
  );

  return agregat.data().count;
}

export async function chargerFormations(): Promise<Formation[]> {
  const instantane = await getDocs(
    query(collection(baseDeDonnees(), 'formations'), orderBy('nom')),
  );

  return instantane.docs.map((document) => enFormation(document.id, document.data()));
}

/* Déplacée dans un module pur : voir `identite.ts`. Réexportée ici pour que
 * les écrans existants ne changent pas d'import. */
export { identiteVisuelle } from '@/lib/formations/identite';

/**
 * Compte rendu de la dernière synchronisation Airtable.
 *
 * Écrit par la route serveur (SDK Admin), relu ici. Sans cette lecture, le
 * détail des rejets ne s'afficherait que dans les secondes qui suivent un
 * clic sur « Synchroniser » — alors que la tâche planifiée ne passe qu'une
 * fois par jour et qu'un enregistrement écarté le reste jusqu'à correction
 * dans Airtable. Un problème qui disparaît au rechargement de la page n'est
 * pas un problème signalé.
 *
 * Les listes sont bornées à l'écriture : `rejetees` et `statutsAbsentsNombre`
 * portent le compte réel, `rejets` et `statutsAbsents` au plus 20 et 50
 * éléments. L'écran doit lire les compteurs, jamais la taille des listes.
 */
export type RapportSynchronisation = {
  lanceeLe: Date | null;
  luesAirtable: number;
  creees: number;
  misesAJour: number;
  desactivees: number;
  rejetees: number;
  rejets: { airtableId: string; nom: string; raisons: string[] }[];
  statutsInconnus: string[];
  statutsAbsentsNombre: number;
  statutsAbsents: string[];
};

function nombre(valeur: unknown): number {
  return typeof valeur === 'number' && Number.isFinite(valeur) ? valeur : 0;
}

function textes(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.filter((e): e is string => typeof e === 'string') : [];
}

export function enRapport(donnees: Record<string, unknown>): RapportSynchronisation {
  const rejets = Array.isArray(donnees.rejets) ? donnees.rejets : [];

  return {
    lanceeLe:
      donnees.lanceeLe && typeof (donnees.lanceeLe as Timestamp).toDate === 'function'
        ? (donnees.lanceeLe as Timestamp).toDate()
        : null,
    luesAirtable: nombre(donnees.luesAirtable),
    creees: nombre(donnees.creees),
    misesAJour: nombre(donnees.misesAJour),
    desactivees: nombre(donnees.desactivees),
    rejetees: nombre(donnees.rejetees),
    rejets: rejets.map((rejet) => {
      const brut = (rejet ?? {}) as Record<string, unknown>;
      return {
        airtableId: typeof brut.airtableId === 'string' ? brut.airtableId : '',
        nom: typeof brut.nom === 'string' ? brut.nom : '',
        raisons: textes(brut.raisons),
      };
    }),
    statutsInconnus: textes(donnees.statutsInconnus),
    statutsAbsentsNombre: nombre(donnees.statutsAbsentsNombre),
    statutsAbsents: textes(donnees.statutsAbsents),
  };
}

export async function chargerDernierRapport(): Promise<RapportSynchronisation | null> {
  const document = await getDoc(
    doc(
      baseDeDonnees(),
      SYNCHRONISATION_FORMATIONS.collection,
      SYNCHRONISATION_FORMATIONS.document,
    ),
  );
  return document.exists() ? enRapport(document.data()) : null;
}
