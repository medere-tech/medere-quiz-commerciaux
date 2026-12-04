'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Bouton } from '@/composants/ds/primitives';

export const TITRE_MARQUEUR = 'Le rapport final n’a pas pu être établi à la clôture';

export const MESSAGE_RAPPORT_FINAL_RESEAU =
  'Le rapport final n’a pas été produit : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

/**
 * Une édition close sans rapport final (B6) : le marqueur dit ce qui s'est
 * passé — l'instant de la clôture et le motif du serveur, sans aucun nom — et
 * offre « Produire le rapport final ».
 *
 * Pendant la demande, le bouton est désactivé : un double clic n'en crée qu'un.
 * **Après la réponse, la page se relit toujours**, succès comme refus. Si le
 * rapport existe désormais, le marqueur disparaît et le rapport rejoint la
 * liste ; s'il ne peut toujours pas s'établir, le refus du serveur s'affiche
 * ici, mot pour mot.
 */
export function MarqueurRapportFinal({
  editionId,
  texte,
  produire,
}: {
  editionId: string;
  texte: string;
  produire: boolean;
}) {
  const routeur = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  async function produireLeRapport() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}/rapport-final`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (!reponse.ok) {
        const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
        setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_RAPPORT_FINAL_RESEAU);
      }
      routeur.refresh();
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Production du rapport final impossible', probleme);
      setRefus(MESSAGE_RAPPORT_FINAL_RESEAU);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <div className="resultats-marqueur">
      <Avis
        titre={TITRE_MARQUEUR}
        action={
          produire ? (
            <Bouton taille="md" onClick={() => void produireLeRapport()} disabled={enCours}>
              {enCours ? 'Production…' : 'Produire le rapport final'}
            </Bouton>
          ) : undefined
        }
      >
        {texte}
      </Avis>
      {refus && (
        <div className="resultats-marqueur-refus">
          <Avis compact>{refus}</Avis>
        </div>
      )}
    </div>
  );
}
