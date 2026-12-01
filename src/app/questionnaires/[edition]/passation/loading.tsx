import { Squelettes } from '@/composants/ds/etats';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';

/**
 * Le chargement de la passation : l'en-tête du mode focus et les squelettes.
 * Sans elle, « Commencer » resterait figé le temps de l'aller-retour serveur.
 */
export default function ChargementPassation() {
  return (
    <>
      <EnTeteFocus />
      <div className="focus-q-corps">
        <Squelettes lignes={4} />
      </div>
    </>
  );
}
