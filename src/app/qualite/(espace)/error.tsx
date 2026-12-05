'use client';

import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * La liste des questionnaires n'a pas pu être lue : la coquille reste, la
 * panne est dite (maquette B1, « Erreur de lecture »).
 *
 * **Une panne n'est pas une liste vide.** Elle arrive ici, jamais dans un
 * `catch` de la page qui rendrait « Créez votre premier questionnaire » : la
 * qualité croirait ses questionnaires perdus.
 */
export default function ErreurQualite({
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
      titre="La liste n'a pas pu être chargée"
      texte="Rechargez la page. Si cela persiste, prévenez Déthié."
    />
  );
}
