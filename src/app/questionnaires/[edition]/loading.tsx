import { Squelettes } from '@/composants/ds/etats';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';

/**
 * Le chargement d'une édition : l'en-tête du mode focus, puis les squelettes
 * du système. Sans cette frontière, le clic sur une carte de l'accueil
 * resterait figé le temps de l'aller-retour serveur (CLAUDE.md).
 */
export default function ChargementEdition() {
  return (
    <>
      <EnTeteFocus />
      <div className="focus-q-corps">
        <Squelettes lignes={4} />
      </div>
    </>
  );
}
