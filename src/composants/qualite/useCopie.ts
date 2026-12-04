'use client';

import { useEffect, useRef, useState } from 'react';

export type EtatCopie = 'aucune' | 'faite' | 'refusee';

/**
 * Copier un texte dans le presse-papiers : le lien d'une édition (B5, B6),
 * l'empreinte (B6).
 *
 * Si le navigateur refuse (permission, contexte non sécurisé), le texte de la
 * `cible` est sélectionné pour une copie au clavier, et l'état le dit. La
 * confirmation d'une copie faite s'efface d'elle-même après six secondes.
 */
export function useCopie<T extends HTMLElement>() {
  const [etat, setEtat] = useState<EtatCopie>('aucune');
  const cible = useRef<T | null>(null);

  useEffect(() => {
    if (etat !== 'faite') return;
    const minuteur = window.setTimeout(() => setEtat('aucune'), 6000);
    return () => window.clearTimeout(minuteur);
  }, [etat]);

  function selectionner() {
    const element = cible.current;
    if (!element) return;
    const plage = document.createRange();
    plage.selectNodeContents(element);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(plage);
  }

  async function copier(texte: string) {
    try {
      await navigator.clipboard.writeText(texte);
      setEtat('faite');
    } catch {
      selectionner();
      setEtat('refusee');
    }
  }

  return { etat, cible, copier, selectionner };
}
