'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useApercu } from '@/composants/questionnaires/canal';

/** La passation (A3). */
export function cheminPassation(editionId: string): Route {
  return `/questionnaires/${editionId}/passation` as Route;
}

export const MESSAGE_LANCEMENT_RESEAU = 'La tentative n’a pas pu être lancée. Vérifiez votre connexion, puis réessayez.';

/**
 * Lancer une tentative — « Commencer », « Refaire le quiz » —, d'où qu'on la
 * lance : l'introduction (A2) ou la fin d'un échec (A6). Un seul code pour les
 * deux, parce que ses deux leçons valent pour les deux :
 *
 * - **La garde est tenue hors du rendu.** `disabled` ne suffit pas : deux clics
 *   dans la même tâche du navigateur passent tous deux avant que le bouton soit
 *   redessiné. Mesuré en recette (tâche 5) : le second `/commencer`, retardé
 *   par le conflit de transaction, arrivait après la fin de la première
 *   tentative et en ouvrait une seconde.
 * - **Un refus du serveur fige l'action** : réessayer obtiendrait le même refus.
 *   Une panne de réseau, elle, laisse réessayer.
 *
 * Une demande en vol est abandonnée quand l'écran part (CLAUDE.md).
 *
 * **Une garde par écran, pas par bouton.** Quand un écran porte deux boutons
 * qui lancent la même tentative — A6 au téléphone —, ils partagent un seul
 * appel de ce crochet (`LancementPartage`) : deux gardes laisseraient passer
 * une tape sur chacun, et c'est la course de la tâche 5.
 *
 * `origine` dit d'où vient le lancement en cours, pour que l'état et l'avis
 * s'affichent sous le bouton touché, et sous lui seul.
 *
 * **Dans l'aperçu de la qualité** (`useApercu`), la tentative se crée en
 * mémoire, sans requête, et la passation s'affiche sans navigation.
 */
export function useLancerTentative(editionId: string): {
  lancer: (origine?: string) => Promise<void>;
  origine: string | null;
  enCours: boolean;
  /** Le refus du serveur, mot pour mot ; `null` sans refus. */
  refus: string | null;
  panneReseau: boolean;
} {
  const routeur = useRouter();
  const canal = useApercu();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [panneReseau, setPanneReseau] = useState(false);
  const [origine, setOrigine] = useState<string | null>(null);
  const abandon = useRef<AbortController | null>(null);
  const demandee = useRef(false);

  useEffect(() => () => abandon.current?.abort(), []);

  async function lancer(depuis?: string) {
    if (demandee.current) return;
    if (canal) {
      canal.commencer();
      canal.aller({ ecran: 'passation' });
      return;
    }
    demandee.current = true;
    setOrigine(depuis ?? null);
    setEnCours(true);
    setRefus(null);
    setPanneReseau(false);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/questionnaires/${encodeURIComponent(editionId)}/commencer`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        // L'action reste désactivée : la navigation est partie.
        routeur.push(cheminPassation(editionId));
        return;
      }
      const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
      // Un refus fige l'action : la garde reste levée.
      setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_LANCEMENT_RESEAU);
      setEnCours(false);
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Lancement de la tentative impossible', probleme);
      setPanneReseau(true);
      setEnCours(false);
      demandee.current = false;
    }
  }

  return { lancer, origine, enCours, refus, panneReseau };
}
