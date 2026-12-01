'use client';

import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * Le questionnaire n'a pas pu être lu : la coquille reste, la panne est dite.
 * Sans cette frontière, celle de la liste prendrait le relais, et dirait « La
 * liste n'a pas pu être chargée » sur la page d'un questionnaire.
 *
 * **Une panne n'est pas un questionnaire introuvable** : elle arrive ici,
 * jamais dans l'état « Ce questionnaire n'existe pas », qui ferait croire à
 * une suppression.
 */
export default function ErreurQuestionnaire({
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
      titre="Le questionnaire n'a pas pu être chargé"
      texte="Rechargez la page. Si cela persiste, prévenez Déthié."
    />
  );
}
