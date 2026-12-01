import 'server-only';

import { FieldValue, type Timestamp } from 'firebase-admin/firestore';

import type { Session } from '@/lib/auth/session-serveur';
import { identiteDuSalarie } from '@/lib/questionnaires/mail';
import {
  corriger,
  type ContenuEdition,
  type CorrectionQuestion,
  type ResultatCorrection,
} from '@/lib/questionnaires/modele';
import { natureDuPlan, type NaturePlan } from '@/lib/questionnaires/plan';

/**
 * Les documents qu'écrivent `commencer` et `terminer` (passations.ts), et rien
 * d'autre : ce module ne lit ni n'écrit la base.
 *
 * **Pourquoi à part.** `passations.ts` n'exporte que des fonctions asynchrones
 * qui commencent par `exigerSession()`, et un test le vérifie dans le texte
 * (`passations-garde.test.ts`). Ces constructeurs-ci ne touchent pas la base,
 * mais les exporter de là affaiblirait la règle. Ils vivent donc ici, d'où
 * `passations.ts` les emploie et d'où les fixtures des tests les appellent :
 * CLAUDE.md, « une fixture qui imite un document écrit par le serveur est
 * construite par le code du serveur ».
 */

/**
 * Le document d'une tentative neuve, **tel que `commencer` le crée**. Les
 * fixtures des tests le construisent par cette fonction, et non par un objet
 * recopié à la main (CLAUDE.md, « une fixture qui imite un document écrit par
 * le serveur est construite par le code du serveur »). `commenceLe` vaut
 * l'horodatage du serveur ; une fixture le date.
 */
export function documentTentativeNeuve(
  session: Pick<Session, 'uid' | 'email' | 'nom'>,
  numero: number,
  commenceLe: FieldValue | Timestamp = FieldValue.serverTimestamp(),
) {
  return {
    uid: session.uid,
    numero,
    // Copiés de la session : la trace survit à la suppression du compte.
    email: session.email,
    nom: identiteDuSalarie(session.nom, session.email).nom,
    statut: 'enCours' as const,
    reponses: {},
    commenceLe,
  };
}

/**
 * Ce que `terminer` écrit sur la tentative qu'elle clôt, hors `majLe` : la
 * correction figée et le score en trois champs, le plan remis, l'empreinte de
 * l'édition et l'instant de fin — **dans la même écriture**. Comme
 * `documentTentativeNeuve`, c'est par elle que les fixtures fabriquent une
 * tentative terminée : un score ne s'y pose pas à la main, il se calcule sur
 * des réponses, par la correction même du serveur.
 */
export function finDeTentative(
  contenu: ContenuEdition,
  reponses: Record<string, string[]>,
  empreinte: string,
  fin: Timestamp,
): {
  corrige: ResultatCorrection;
  champs: {
    statut: 'terminee';
    correction: CorrectionQuestion[];
    bonnes: number;
    total: number;
    pourcentage: number;
    reussi: boolean;
    planRemis: NaturePlan;
    empreinteEdition: string;
    termineLe: Timestamp;
  };
} {
  const corrige = corriger(contenu.questions, reponses, contenu.seuil);
  return {
    corrige,
    champs: {
      statut: 'terminee',
      correction: corrige.correction,
      bonnes: corrige.bonnes,
      total: corrige.total,
      pourcentage: corrige.pourcentage,
      reussi: corrige.reussi,
      // Remis à l'écran, dans le résultat renvoyé : le mail n'en porte aucune trace (§13.11).
      planRemis: natureDuPlan(corrige.reussi),
      empreinteEdition: empreinte,
      termineLe: fin,
    },
  };
}
