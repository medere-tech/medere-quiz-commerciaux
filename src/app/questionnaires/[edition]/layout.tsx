import type { ReactNode } from 'react';

/**
 * Le mode focus d'une édition : ni coquille, ni navigation — l'en-tête de la
 * page porte la marque, le titre et « Quitter ». Cette disposition ne pose que
 * le fond et la colonne, pour que le chargement et la page partagent le même cadre.
 */
export default function DispositionEdition({ children }: { children: ReactNode }) {
  return <div className="focus-q">{children}</div>;
}
