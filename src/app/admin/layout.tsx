import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

import { ConnexionAdmin, GardeNavigateur } from '@/composants/admin/acces';
import { CoquilleAdmin } from '@/composants/admin/CoquilleAdmin';
import { lireSession } from '@/lib/auth/session-serveur';
import { basculesDe } from '@/lib/navigation/espaces';

/**
 * Protection du back-office, côté serveur.
 *
 * Le contrôle porte sur le custom claim porté par le cookie de session, pas
 * sur un champ Firestore ni sur une redirection côté client. Une redirection
 * n'est pas une protection : elle se contourne en coupant le JavaScript.
 */
export const dynamic = 'force-dynamic';

export default async function DispositionAdmin({ children }: { children: ReactNode }) {
  const session = await lireSession();

  if (!session) return <ConnexionAdmin motif="anonyme" />;
  if (!session.admin) return <ConnexionAdmin motif="sans-droits" />;

  // Le repli de la barre latérale est lu ici plutôt que dans le navigateur :
  // la barre s'affiche déjà dans le bon état au premier rendu, sans battement.
  // Sans témoin, l'état reste « automatique » et c'est la largeur qui tranche.
  const temoins = await cookies();
  const choisi = temoins.get('medere-barre')?.value;
  const barreReduite = choisi === 'reduite' || choisi === 'etendue' ? choisi : 'auto';

  return (
    <CoquilleAdmin
      nom={session.nom || session.email}
      bascules={basculesDe(session, 'backOffice')}
      barreReduite={barreReduite}
    >
      <GardeNavigateur renouveler={session.renouvellementConseille}>{children}</GardeNavigateur>
    </CoquilleAdmin>
  );
}
