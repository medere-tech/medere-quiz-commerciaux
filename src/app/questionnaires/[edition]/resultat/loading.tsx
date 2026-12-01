import { Squelettes } from '@/composants/ds/etats';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';

/**
 * Le chargement du résultat : l'en-tête du mode focus et les squelettes. C'est
 * l'écran qui suit « Terminer » : sans lui, la confirmation resterait figée le
 * temps de l'aller-retour serveur.
 */
export default function ChargementResultat() {
  return (
    <>
      <EnTeteFocus />
      <div className="focus-q-corps">
        <Squelettes lignes={5} />
      </div>
    </>
  );
}
