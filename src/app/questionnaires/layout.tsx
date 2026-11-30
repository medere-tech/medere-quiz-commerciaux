import type { ReactNode } from 'react';

import { Connexion } from '@/composants/parcours/Connexion';
import { CoquilleQuestionnaires, type EntreeQuestionnaires } from '@/composants/questionnaires/CoquilleQuestionnaires';
import { lireSession } from '@/lib/auth/session-serveur';
import { basculesDe } from '@/lib/navigation/espaces';

/**
 * L'espace des questionnaires, ouvert à **tout compte connecté du domaine**
 * (décision du 25 novembre 2026) : un salarié, un commercial venu par le lien
 * de Justine, l'équipe qualité, la direction.
 *
 * **Aucune garde de rôle ici, et c'est voulu.** Chaque lecture passe par
 * `passations.ts`, qui exige la session et ne lit que les tentatives de son
 * titulaire. La disposition ne décide que de l'écran : la coquille, ou la
 * connexion.
 *
 * **Pas de `GardeNavigateur`.** Il attend le SDK Firebase du navigateur pour
 * renouveler la session ; ici, rien n'est lu par le navigateur, tout vient du
 * serveur, et un salarié qui répond une fois par an n'a pas besoin qu'on
 * prolonge son cookie. Sans lui, l'accueil ne charge aucun SDK.
 */
export const dynamic = 'force-dynamic';

const ENTREES: EntreeQuestionnaires[] = [
  { libelle: 'Questionnaires', route: '/questionnaires', chemin: '/questionnaires' },
];

export default async function DispositionQuestionnaires({ children }: { children: ReactNode }) {
  const session = await lireSession();

  if (!session) return <Connexion motif="anonyme" />;

  return (
    <CoquilleQuestionnaires
      nom={session.nom || session.email}
      entrees={ENTREES}
      bascules={basculesDe(session, 'questionnaires')}
    >
      {children}
    </CoquilleQuestionnaires>
  );
}
