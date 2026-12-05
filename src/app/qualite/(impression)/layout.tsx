import type { ReactNode } from 'react';

import { Connexion } from '@/composants/parcours/Connexion';
import { AccesQualiteRefuse } from '@/composants/qualite/AccesQualiteRefuse';
import { accesQualite } from '@/lib/serveur/acces-qualite';

/**
 * Les pièces à imprimer de l'espace qualité — l'attestation (B7) —, **sans la
 * coquille** : la maquette les veut sobres, lisibles en noir et blanc, et une
 * page imprimée n'a pas de navigation. Le groupe `(impression)` existe pour
 * cela seul ; les adresses ne changent pas (`/qualite/…`).
 *
 * La porte est celle de `(espace)/layout.tsx`, le même `accesQualite()`, et,
 * comme là-bas, **un écran et pas une barrière** : chaque page la rejoue avant
 * toute lecture.
 */
export const dynamic = 'force-dynamic';

export default async function DispositionImpression({ children }: { children: ReactNode }) {
  const acces = await accesQualite();
  if (acces.statut === 'anonyme') return <Connexion motif="anonyme" />;
  if (acces.statut === 'refuse') return <AccesQualiteRefuse />;
  return children;
}
