'use client';

import type { Route } from 'next';
import { useEffect } from 'react';

import { EcranDePanne } from '@/composants/ds/ecrans-limites';
import { signalerPanne } from '@/lib/journal/client';

/**
 * L'attestation n'a pas pu être établie : la panne est dite, avec un retour
 * vers la liste. Une panne n'est pas une édition introuvable, que la page
 * traite elle-même.
 */
export default function ErreurAttestation({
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
      titre="L’attestation n’a pas pu être établie"
      texte="Rechargez la page. Si cela persiste, prévenez Déthié."
      retour={{ route: '/qualite' as Route, libelle: 'Voir les questionnaires' }}
    />
  );
}
