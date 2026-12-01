import { Squelettes } from '@/composants/ds/etats';
import { EnTeteAccueil } from '@/composants/questionnaires/AccueilQuestionnaires';

/**
 * Le chargement de l'accueil : le titre, puis les squelettes du système.
 *
 * **Une frontière de chargement, pas un confort.** Sans elle, Next ne
 * précharge pas une route dynamique, et le clic reste figé le temps de
 * l'aller-retour serveur (CLAUDE.md, « Navigation »).
 */
export default function ChargementQuestionnaires() {
  return (
    <div className="page-questionnaires">
      <EnTeteAccueil />
      <div className="accueil-q-liste">
        <Squelettes lignes={3} />
      </div>
    </div>
  );
}
