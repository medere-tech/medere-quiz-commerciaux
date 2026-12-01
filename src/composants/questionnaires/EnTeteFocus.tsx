import Link from 'next/link';

import { Icone } from '@/composants/ds/Icone';
import { Marque } from '@/composants/ds/Marque';

/**
 * L'en-tête du mode focus : la marque, le titre du questionnaire, et
 * « Quitter », qui ramène à l'accueil des questionnaires (A1). Rien d'autre :
 * pendant un questionnaire, la navigation n'a rien à faire à l'écran.
 *
 * Le titre complet, tronqué s'il ne tient pas (décision du 30 novembre 2026) ;
 * il disparaît à l'étroit, où il est déjà le titre de la page.
 */
export function EnTeteFocus({ titre }: { titre?: string }) {
  return (
    <header className="focus-q-entete">
      <Marque contexte="Questionnaires" />
      {titre && (
        <span className="focus-q-titre" title={titre}>
          {titre}
        </span>
      )}
      <Link href="/questionnaires" className="focus-q-quitter">
        <Icone nom="close" taille={16} />
        Quitter
      </Link>
    </header>
  );
}
