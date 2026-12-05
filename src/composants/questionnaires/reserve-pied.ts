'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';

/** L'air laissé entre la fin du contenu et le haut du pied, comme la réserve fixe de `systeme.css`. */
const MARGE = 32;

/**
 * La réserve de bas de page d'un écran du mode focus, **à la hauteur réelle de
 * son pied fixe**.
 *
 * La réserve fixe de `.focus-q-avec-pied` (140 px, 150 au téléphone) vaut pour
 * un pied d'une rangée de boutons. Un avis — « Réessayer », un refus du serveur
 * — le fait monter à 214, puis 291 px à 375 : mesuré au navigateur le
 * 1er décembre 2026, les dernières options d'une question et la dernière ligne
 * du récapitulatif finissaient **sous** le pied, hors d'atteinte, au moment
 * même où l'écran demande d'agir. CLAUDE.md, « Une barre collante ne sort
 * jamais de son conteneur » : un `fixed` exige une réserve, et elle doit suivre
 * ce qu'elle réserve.
 *
 * La réserve CSS reste la valeur du premier rendu, avant toute mesure.
 */
export function useReservePied<T extends HTMLElement>(): {
  refPied: (element: T | null) => void;
  styleCorps: CSSProperties | undefined;
} {
  const [pied, setPied] = useState<T | null>(null);
  const [hauteur, setHauteur] = useState<number | null>(null);
  const observateur = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    if (!pied || typeof ResizeObserver === 'undefined') return;
    const mesurer = () => setHauteur(pied.getBoundingClientRect().height);
    mesurer();
    observateur.current = new ResizeObserver(mesurer);
    observateur.current.observe(pied);
    return () => observateur.current?.disconnect();
  }, [pied]);

  return {
    refPied: setPied,
    styleCorps: hauteur === null ? undefined : { paddingBottom: Math.ceil(hauteur) + MARGE },
  };
}
