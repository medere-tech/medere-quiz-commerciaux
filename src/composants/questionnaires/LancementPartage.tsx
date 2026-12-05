'use client';

import { createContext, useContext, type ReactNode } from 'react';

import { useLancerTentative } from '@/composants/questionnaires/lancer-tentative';

type Lancement = ReturnType<typeof useLancerTentative> & { editionId: string };

const Contexte = createContext<Lancement | null>(null);

/**
 * Un seul lancement de tentative pour tout un écran : chaque bouton qui lance
 * la même tentative le lit ici, et partage donc **la même garde**.
 *
 * Deux appels de `useLancerTentative` feraient deux gardes : une tape sur
 * chacun des deux boutons enverrait deux `/commencer`. Le serveur n'y suffit
 * pas : le second, retardé par le conflit de transaction, peut arriver après
 * la fin du premier et ouvrir une seconde tentative (mesuré à la tâche 5).
 */
export function LancementPartage({ editionId, children }: { editionId: string; children: ReactNode }) {
  const lancement = useLancerTentative(editionId);
  return <Contexte.Provider value={{ ...lancement, editionId }}>{children}</Contexte.Provider>;
}

/** Le lancement partagé de l'écran. Hors d'un `LancementPartage`, c'est une erreur de montage. */
export function useLancementPartage(editionId: string): ReturnType<typeof useLancerTentative> {
  const lancement = useContext(Contexte);
  if (!lancement) throw new Error('« Refaire le quiz » doit être monté dans un LancementPartage.');
  if (lancement.editionId !== editionId) {
    throw new Error(`Lancement partagé pour l’édition ${lancement.editionId}, demandé pour ${editionId}.`);
  }
  return lancement;
}
