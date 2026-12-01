import type { ReactNode } from 'react';

import { CoquilleQuestionnaires, type EntreeQuestionnaires } from '@/composants/questionnaires/CoquilleQuestionnaires';
import { lireSession } from '@/lib/auth/session-serveur';
import { basculesDe } from '@/lib/navigation/espaces';

/**
 * L'accueil des questionnaires, dans sa coquille horizontale.
 *
 * **Pas de `GardeNavigateur`.** Il attend le SDK Firebase du navigateur pour
 * renouveler la session ; ici, rien n'est lu par le navigateur, tout vient du
 * serveur, et un salarié qui répond une fois par an n'a pas besoin qu'on
 * prolonge son cookie. Sans lui, l'accueil ne charge aucun SDK.
 *
 * La session a déjà été vérifiée par la disposition du dessus ; `lireSession`
 * est mise en cache pour la requête, la relire ici ne coûte rien.
 */
export const dynamic = 'force-dynamic';

const ENTREES: EntreeQuestionnaires[] = [
  { libelle: 'Questionnaires', route: '/questionnaires', chemin: '/questionnaires' },
];

export default async function DispositionAccueil({ children }: { children: ReactNode }) {
  const session = await lireSession();
  if (!session) return null;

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
