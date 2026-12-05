import type { ReactNode } from 'react';

import { Connexion } from '@/composants/parcours/Connexion';
import { lireSession } from '@/lib/auth/session-serveur';

/**
 * L'espace des questionnaires, ouvert à **tout compte connecté du domaine**
 * (décision du 25 novembre 2026) : un salarié, un commercial venu par le lien
 * de Justine, l'équipe qualité, la direction.
 *
 * **Cette disposition ne fait que la porte.** Sans session, la connexion — qui
 * parle alors du questionnaire, puisque le chemin commence par
 * `/questionnaires`. Avec une session, rien : l'accueil (`(accueil)`) porte la
 * coquille, l'écran d'une édition (`[edition]`) est en mode focus, sans elle.
 *
 * **Aucune garde de rôle ici, et c'est voulu.** Chaque lecture passe par
 * `passations.ts`, qui exige la session et ne lit que les tentatives de son
 * titulaire.
 */
export const dynamic = 'force-dynamic';

export default async function DispositionQuestionnaires({ children }: { children: ReactNode }) {
  const session = await lireSession();
  if (!session) return <Connexion motif="anonyme" />;
  return children;
}
