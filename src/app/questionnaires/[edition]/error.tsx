'use client';

import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * L'édition n'a pas pu être lue. **Une panne n'est pas un questionnaire
 * introuvable** : elle se dit comme une panne, et l'on peut réessayer.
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
      titre="Le questionnaire n’a pas pu être chargé"
      texte="Le questionnaire n’a pas pu être chargé. Vos réponses déjà données sont enregistrées. Réessayez ; si cela persiste, prévenez l’équipe qualité."
      retour={{ route: '/questionnaires', libelle: 'Voir vos questionnaires' }}
    />
  );
}
