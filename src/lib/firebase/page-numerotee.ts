'use client';

import {
  endBefore,
  getDocs,
  limit,
  limitToLast,
  query,
  startAfter,
  startAt,
  type DocumentSnapshot,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';

import { planDePage } from '@/lib/questions/plan-de-page';

/** Un document de la liste filtrée et triée, et son rang compté depuis zéro. */
export type Repere = { rang: number; document: DocumentSnapshot };

export type DemandeDePage = {
  page: number;
  parPage: number;
  /** `null` : pas encore compté. */
  total: number | null;
  reperes: readonly Repere[];
};

/**
 * Une page numérotée d'une requête déjà filtrée et triée, lue depuis le repère
 * le plus proche (`plan-de-page.ts`). Rend aussi les repères de cette page, qui
 * rendront la suivante et la précédente aussi peu chères.
 *
 * `rebours` : la requête inversée a-t-elle son index ? `limitToLast` l'envoie,
 * et **l'émulateur accepte tout** — une erreur ici ne se verrait qu'en
 * production.
 */
export async function lirePageNumerotee(
  requete: Query,
  { page, parPage, total, reperes, rebours }: DemandeDePage & { rebours: boolean },
): Promise<{ documents: QueryDocumentSnapshot[]; reperes: Repere[] }> {
  const debut = (page - 1) * parPage;
  const plan = planDePage({ debut, parPage, total, reperes, rebours });
  const lire = async (...bornes: QueryConstraint[]) => (await getDocs(query(requete, ...bornes))).docs;

  let documents: QueryDocumentSnapshot[];
  if (plan.sens === 'avant') {
    const depart = plan.depuis
      ? [plan.inclus ? startAt(plan.depuis.document) : startAfter(plan.depuis.document)]
      : [];
    documents = (await lire(...depart, limit(plan.limite))).slice(plan.saut);
  } else if (plan.sens === 'arriere') {
    const arret = plan.depuis ? [endBefore(plan.depuis.document)] : [];
    documents = (await lire(...arret, limitToLast(plan.limite))).slice(0, parPage);
  } else {
    const [avant, apres] = await Promise.all([
      lire(endBefore(plan.depuis.document), limitToLast(plan.avant)),
      lire(startAt(plan.depuis.document), limit(plan.apres)),
    ]);
    documents = [...avant, ...apres];
  }

  const premier = documents[0];
  const dernier = documents.at(-1);
  return {
    documents,
    reperes:
      premier && dernier
        ? [
            { rang: debut, document: premier },
            { rang: debut + documents.length - 1, document: dernier },
          ]
        : [],
  };
}
