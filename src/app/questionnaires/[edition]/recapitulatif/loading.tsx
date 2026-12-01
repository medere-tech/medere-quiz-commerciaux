import { Squelettes } from '@/composants/ds/etats';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';

/** Le chargement du récapitulatif : l'en-tête du mode focus et les squelettes. */
export default function ChargementRecapitulatif() {
  return (
    <>
      <EnTeteFocus />
      <div className="focus-q-corps">
        <Squelettes lignes={6} />
      </div>
    </>
  );
}
