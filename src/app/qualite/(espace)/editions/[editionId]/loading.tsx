import { Squelettes } from '@/composants/ds/etats';
import { RetourQuestionnaires } from '@/composants/qualite/PageQuestionnaire';

/**
 * Le chargement d'une édition, l'éditeur (B3) ou ses résultats (B6) : le
 * retour vers la liste, déjà utilisable, puis les squelettes du système. Sans
 * cette frontière, le clic sur « Rédiger » ou « Résultats » resterait figé le temps de l'aller-retour serveur (CLAUDE.md,
 * « Navigation »).
 */
export default function ChargementEdition() {
  return (
    <div className="page-qualite" role="status" aria-label="Chargement de l’édition">
      <div className="qualite-q-entete">
        <RetourQuestionnaires />
      </div>
      <div className="qualite-liste">
        <Squelettes lignes={4} />
      </div>
    </div>
  );
}
