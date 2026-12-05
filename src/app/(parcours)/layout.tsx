import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

import { Connexion } from '@/composants/parcours/Connexion';
import { Coquille } from '@/composants/ds/Coquille';
import { GardeNavigateur } from '@/composants/admin/acces';
import { lireSession } from '@/lib/auth/session-serveur';
import { basculesDe, NAVIGATION_COMMERCIAL } from '@/lib/navigation/espaces';

/**
 * Espace du commercial : accueil et questions à revoir.
 *
 * La série vit hors de cette coquille, sur sa propre route : pendant dix
 * questions, la navigation latérale n'a rien à faire à l'écran. C'est le mode
 * focus décrit par les maquettes.
 *
 * **Plus aucune entrée inerte.** « Session du jeudi » s'est activée au lot 7 ;
 * la navigation ne mène plus qu'à des écrans qui existent. Les entrées et les
 * passages vers les autres espaces sont dans `@/lib/navigation/espaces`.
 */
export const dynamic = 'force-dynamic';

export default async function DispositionParcours({ children }: { children: ReactNode }) {
  const session = await lireSession();

  if (!session) return <Connexion motif="anonyme" />;

  const temoins = await cookies();
  const choisi = temoins.get('medere-barre')?.value;
  const barreReduite = choisi === 'reduite' || choisi === 'etendue' ? choisi : 'auto';

  return (
    <Coquille
      nom={session.nom || session.email}
      // Noémie parcourt les mêmes écrans que les commerciaux, mais elle n'en
      // est pas une : la pastille dit qui l'on est, pas où l'on se trouve.
      role={session.admin ? 'Responsable pédagogique' : 'Commercial'}
      contexte="Quiz Médéré"
      entrees={NAVIGATION_COMMERCIAL}
      bascules={basculesDe(session, 'entrainement')}
      barreReduite={barreReduite}
    >
      <GardeNavigateur renouveler={session.renouvellementConseille} surLaFoiDuCookie>
        {children}
      </GardeNavigateur>
    </Coquille>
  );
}
