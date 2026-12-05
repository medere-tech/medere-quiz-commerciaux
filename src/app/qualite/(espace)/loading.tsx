import { Squelettes } from '@/composants/ds/etats';
import { EnTeteListe } from '@/composants/qualite/ListeQuestionnaires';

/**
 * Le chargement de la liste : le titre, puis les squelettes du système.
 *
 * Sans cette frontière, Next ne précharge pas une route dynamique, et le clic
 * reste figé le temps de l'aller-retour serveur (CLAUDE.md, « Navigation »).
 * Le bouton « Nouveau questionnaire » n'y figure pas : il n'agirait sur rien.
 */
export default function ChargementQualite() {
  return (
    <div className="page-qualite" role="status" aria-label="Chargement des questionnaires">
      <EnTeteListe />
      <div className="qualite-liste">
        <Squelettes lignes={3} />
      </div>
    </div>
  );
}
