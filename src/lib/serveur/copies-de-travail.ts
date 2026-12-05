import 'server-only';

import {
  FieldValue,
  type DocumentData,
  type DocumentReference,
  type QueryDocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';

import { exigerQualite } from '@/lib/auth/session-serveur';
import { firestoreAdmin } from '@/lib/firebase/admin';
import { formeContenu } from '@/lib/questionnaires/forme';
import type { ContenuEdition } from '@/lib/questionnaires/modele';
import {
  ErreurEtat,
  ErreurIntrouvable,
  ErreurRequete,
  MESSAGE_EDITION_INTROUVABLE,
} from '@/lib/serveur/erreurs-questionnaires';
import { identifiantOuIntrouvable, millisecondes, statutDe, texteOuNull } from '@/lib/serveur/lecture-edition';

/**
 * La copie de travail d'un brouillon (décision du 1er décembre 2026) : ce que
 * la personne a tapé dans l'éditeur et pas encore enregistré, écrit par le
 * serveur quelques secondes après sa dernière frappe.
 *
 * **Le stockage local est interdit** (CLAUDE.md) : c'est ici, et nulle part
 * ailleurs, qu'une heure de rédaction survit à un onglet fermé ou à un
 * enregistrement refusé.
 *
 * - **Une par personne et par édition** : `editions/{editionId}/copiesDeTravail/{uid}`.
 *   Elle ne touche ni au brouillon ni à sa `version` : elle n'entre jamais en
 *   conflit avec un autre rédacteur, et personne ne lit comme brouillon une
 *   phrase à moitié tapée.
 * - **Le contenu d'une copie ne sort que vers son auteur.** Les copies des
 *   autres ne rendent que leur adresse et l'instant de leur dernière écriture
 *   (`CopieDUnAutre`) : un questionnaire sur les violences sexistes en cours
 *   de rédaction est un texte que son auteur n'a pas encore relu.
 * - **Une copie de plus de trente jours est périmée** (décision du
 *   1er décembre 2026) : elle n'est plus proposée, et elle est effacée au
 *   passage (`trierCopies`). **Plus jeune, elle est proposée, même si le
 *   brouillon a été enregistré depuis** : Justine ferme l'onglet à 14 h 19,
 *   Harry enregistre à 14 h 30 — sa copie est son travail, et la règle « plus
 *   ancienne que le dernier enregistrement » l'aurait effacé. Elle la reprend,
 *   ce qui la mène au choix entre les deux versions ; le dialogue donne la
 *   date, qu'elle juge elle-même.
 * - Un enregistrement réussi efface celle de son auteur ; l'ouverture et la
 *   suppression d'un brouillon les effacent toutes (`supprimerCopies`).
 *
 * Les règles Firestore ferment déjà `editions/{document=**}` à tout client :
 * tout passe par ce module, derrière `exigerQualite`.
 */

export const COLLECTION_COPIES = 'copiesDeTravail';

/** L'âge au-delà duquel une copie n'est plus proposée, et s'efface. */
export const AGE_MAXIMUM_COPIE_MS = 30 * 24 * 60 * 60 * 1000;

/** Le refus d'écrire la copie d'une édition qui n'est plus un brouillon. */
export const MESSAGE_COPIE_HORS_BROUILLON =
  "Cette édition a été ouverte : elle ne se modifie plus. Créez une nouvelle édition.";

export function copiesDe(edition: DocumentReference<DocumentData>) {
  return edition.collection(COLLECTION_COPIES);
}

/** Sa propre copie : le contenu, pour la reprendre. */
export type MaCopie = {
  contenu: ContenuEdition;
  /** La version du brouillon sur laquelle elle a été commencée. */
  versionDeBase: number;
  ecriteLeMs: number;
};

/**
 * La copie de quelqu'un d'autre : **son nom et son instant, rien d'autre.**
 * Ce type est la frontière : aucun champ de contenu ne s'y ajoute.
 */
export type CopieDUnAutre = { par: string; ecriteLeMs: number };

/**
 * Écrit la copie de travail de la personne connectée. Le contenu arrive brut :
 * sa forme se juge ici, après la garde, comme pour `enregistrerBrouillon`.
 *
 * Dans une transaction qui relit l'édition : une copie ne s'écrit que sur un
 * brouillon, jamais sur une édition ouverte entre-temps, où elle resterait
 * sans que rien ne l'efface.
 */
export async function ecrireCopieDeTravail(
  editionId: string,
  contenu: unknown,
  versionDeBase: unknown,
): Promise<void> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const propre = formeContenu(contenu);
  if (!propre) throw new ErreurRequete();
  if (typeof versionDeBase !== 'number' || !Number.isInteger(versionDeBase)) throw new ErreurRequete();

  const base = firestoreAdmin();
  const edition = base.collection('editions').doc(id);
  await base.runTransaction(async (transaction) => {
    const document = await transaction.get(edition);
    if (!document.exists) throw new ErreurIntrouvable(MESSAGE_EDITION_INTROUVABLE);
    if (statutDe(document.get('statut')) !== 'brouillon') throw new ErreurEtat(MESSAGE_COPIE_HORS_BROUILLON);
    transaction.set(copiesDe(edition).doc(session.uid), {
      par: session.email,
      contenu: propre,
      versionDeBase,
      ecriteLe: FieldValue.serverTimestamp(),
    });
  });
}

/** Abandonne sa propre copie : « Les abandonner », ou « Prendre la sienne » après un conflit. */
export async function abandonnerCopieDeTravail(editionId: string): Promise<void> {
  const session = await exigerQualite();
  const id = identifiantOuIntrouvable(editionId, MESSAGE_EDITION_INTROUVABLE);
  const base = firestoreAdmin();
  await copiesDe(base.collection('editions').doc(id)).doc(session.uid).delete();
}

/**
 * Efface toutes les copies d'une édition, dans la transaction qui l'ouvre ou
 * la supprime. **À appeler avant toute écriture de la transaction** : elle lit.
 * Rend la fonction qui écrit les suppressions.
 */
export async function supprimerCopies(
  transaction: Transaction,
  edition: DocumentReference<DocumentData>,
): Promise<() => void> {
  const copies = await transaction.get(copiesDe(edition));
  return () => {
    for (const copie of copies.docs) transaction.delete(copie.ref);
  };
}

/**
 * Le partage des copies d'un brouillon relues pour l'éditeur : la sienne, les
 * autres — leur nom et leur instant seulement —, et les périmées, à effacer.
 *
 * `maintenantMs` est l'instant de la lecture. Une copie écrite **strictement
 * plus de trente jours avant** est périmée ; à trente jours tout juste, elle
 * ne l'est pas. La date du dernier enregistrement du brouillon n'y entre pas.
 *
 * Une copie illisible — contenu mal formé, sans auteur ou sans date — est
 * sautée et journalisée, jamais effacée : on ne détruit pas ce qu'on n'a pas
 * su lire. Elle se périme à trente jours, comme les autres.
 */
export function trierCopies(
  copies: readonly QueryDocumentSnapshot<DocumentData>[],
  uid: string,
  maintenantMs: number,
): { mienne: MaCopie | null; autres: CopieDUnAutre[]; perimees: QueryDocumentSnapshot<DocumentData>[] } {
  let mienne: MaCopie | null = null;
  const autres: CopieDUnAutre[] = [];
  const perimees: QueryDocumentSnapshot<DocumentData>[] = [];

  for (const copie of copies) {
    const ecriteLeMs = millisecondes(copie.get('ecriteLe'));
    const par = texteOuNull(copie.get('par'));
    if (ecriteLeMs === null || par === null) {
      console.error(`Copie de travail ${copie.ref.path} illisible : sans auteur ou sans date, ignorée.`);
      continue;
    }
    if (ecriteLeMs < maintenantMs - AGE_MAXIMUM_COPIE_MS) {
      perimees.push(copie);
      continue;
    }
    if (copie.id !== uid) {
      // Le nom et l'instant : le contenu n'est jamais lu ici.
      autres.push({ par, ecriteLeMs });
      continue;
    }
    const contenu = formeContenu(copie.get('contenu'));
    const versionDeBase: unknown = copie.get('versionDeBase');
    if (!contenu || typeof versionDeBase !== 'number') {
      console.error(`Copie de travail ${copie.ref.path} illisible : contenu mal formé, ignorée.`);
      continue;
    }
    mienne = { contenu, versionDeBase, ecriteLeMs };
  }

  autres.sort((a, b) => b.ecriteLeMs - a.ecriteLeMs);
  return { mienne, autres, perimees };
}

/** Le code gRPC d'une précondition refusée : la copie a été réécrite depuis sa lecture. */
const PRECONDITION_REFUSEE = 9;

/**
 * Efface les copies périmées, chacune **à condition qu'elle n'ait pas été
 * réécrite depuis sa lecture** : une copie que son auteur vient de réécrire
 * n'est plus périmée, et l'effacer perdrait son travail.
 *
 * Le `catch` n'absorbe que ce refus-là, qu'il sait nommer ; toute autre panne
 * remonte.
 */
export async function effacerPerimees(perimees: readonly QueryDocumentSnapshot<DocumentData>[]): Promise<void> {
  await Promise.all(
    perimees.map(async (copie) => {
      try {
        await copie.ref.delete({ lastUpdateTime: copie.updateTime });
      } catch (erreur) {
        if ((erreur as { code?: unknown }).code === PRECONDITION_REFUSEE) return;
        throw erreur;
      }
    }),
  );
}
