'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * « Relancer » un envoi en échec définitif : un rapport d'état, un mail de fin,
 * un rappel. Le bouton se désactive pendant la demande, un double clic n'en
 * part qu'une ; un refus du serveur s'affiche tel quel ; après la réponse, la
 * page se relit — l'écran ne se fie pas au message.
 *
 * La demande s'abandonne si l'écran part : une requête ne s'arrête pas parce
 * que son écran est parti (CLAUDE.md, « Une requête ne s'arrête pas… »).
 */
export function useRelance(envoiId: string, messageReseau: string) {
  const routeur = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  async function relancer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/envois/${encodeURIComponent(envoiId)}/relancer`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (!reponse.ok) {
        const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
        setRefus(typeof corps.erreur === 'string' ? corps.erreur : messageReseau);
      }
      routeur.refresh();
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Relance impossible', probleme);
      setRefus(messageReseau);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return { relancer, enCours, refus };
}
