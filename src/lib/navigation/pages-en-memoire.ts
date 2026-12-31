'use client';

import { useEffect, useRef, type RefObject } from 'react';

import { PAR_PAGE, pageExistante } from '@/lib/pagination';

/**
 * Une page tournée se lit depuis son début, et le focus suit : resté sur
 * « Suivant », il laisserait le clavier au bas de la liste. `region` se pose
 * sur la liste, avec `tabIndex={-1}`.
 */
export function useDebutDeListe(
  page: number,
  /** La page demandée n'est pas encore à l'écran : on attend qu'elle y soit. */
  enTransit = false,
): { region: RefObject<HTMLDivElement | null>; remonter: () => void } {
  const region = useRef<HTMLDivElement>(null);
  const demandee = useRef(false);

  useEffect(() => {
    const debut = region.current;
    if (!demandee.current || enTransit || !debut) return;
    demandee.current = false;
    debut.focus({ preventScroll: true });
    debut.scrollTop = 0;
    debut.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [page, enTransit]);

  return {
    region,
    remonter: () => {
      demandee.current = true;
    },
  };
}

/**
 * Les pages d'une liste déjà en mémoire : tourner une page ne lit rien.
 *
 * La page affichée se déduit de la page demandée à chaque rendu. Une page qui
 * n'existe plus — une adresse ancienne, une question sortie de la liste — montre
 * donc la dernière, sans attendre qu'un effet corrige l'adresse.
 */
export function usePagesEnMemoire<T>(
  lignes: readonly T[],
  demandee: number,
  allerA: (page: number) => void,
  parPage = PAR_PAGE,
) {
  const page = pageExistante(demandee, lignes.length, parPage);
  const { region, remonter } = useDebutDeListe(page);

  return {
    page,
    region,
    visibles: lignes.slice((page - 1) * parPage, page * parPage),
    tourner: (suivante: number) => {
      remonter();
      allerA(suivante);
    },
  };
}
