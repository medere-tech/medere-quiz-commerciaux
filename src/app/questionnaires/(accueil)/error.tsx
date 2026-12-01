'use client';

import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * La liste des questionnaires n'a pas pu être lue : la coquille reste, la
 * panne est dite.
 *
 * **Une panne n'est pas une liste vide.** C'est ici qu'elle arrive, et non dans
 * un `catch` de la page qui rendrait « aucun questionnaire » : le salarié
 * croirait n'avoir rien à faire.
 */
export default function ErreurQuestionnaires({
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
      texte="La liste des questionnaires n'a pas pu être chargée. Rechargez la page ; si cela persiste, prévenez l'équipe qualité."
    />
  );
}
