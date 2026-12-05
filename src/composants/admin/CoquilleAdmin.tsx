'use client';

import type { ReactNode } from 'react';

import { Coquille, NAVIGATION_ADMIN } from '@/composants/ds/Coquille';
import type { Bascule } from '@/lib/navigation/espaces';

/**
 * Coquille du back-office : la coquille commune, avec la navigation
 * pédagogique. Le repli, le tiroir et le piège de focus vivent une seule fois,
 * dans `Coquille` — le parcours commercial s'appuie sur la même.
 *
 * Les passages vers les autres espaces viennent du layout, qui connaît la
 * session (`basculesDe(session, 'backOffice')`). Pour Noémie, c'est « Voir le
 * parcours », et rien d'autre.
 */
export function CoquilleAdmin({
  nom,
  bascules,
  barreReduite,
  children,
}: {
  nom: string;
  bascules: readonly Bascule[];
  barreReduite?: 'auto' | 'reduite' | 'etendue';
  children: ReactNode;
}) {
  return (
    <Coquille
      nom={nom}
      role="Responsable pédagogique"
      contexte="Back-office"
      entrees={NAVIGATION_ADMIN}
      bascules={bascules}
      barreReduite={barreReduite}
    >
      {children}
    </Coquille>
  );
}
