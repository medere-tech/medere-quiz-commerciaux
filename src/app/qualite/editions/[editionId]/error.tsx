'use client';

import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * L'édition — brouillon ou résultats — n'a pas pu être lue : la coquille reste,
 * la panne est dite.
 * Une panne n'est pas une édition introuvable, qui ferait croire à une
 * suppression.
 */
export default function ErreurEdition({
  // Les noms sont imposés par Next : `error` et `retry` (voir `src/app/error.tsx`).
  error: erreur,
  retry: reessayer,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    signalerPanne('frontiere', erreur, erreur.digest);
  }, [erreur]);

  return (
    <EcranDePanne
      reessayer={reessayer}
      digest={erreur.digest}
      titre="L’édition n’a pas pu être chargée"
      texte="Rechargez la page. Si cela persiste, prévenez Déthié."
    />
  );
}
