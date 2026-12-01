import { Squelettes } from '@/composants/ds/etats';
import { RetourQuestionnaires } from '@/composants/qualite/PageQuestionnaire';

/**
 * Le chargement d'un questionnaire (B2) : le retour vers la liste, déjà
 * utilisable, puis les squelettes du système. Le titre n'est pas encore connu.
 *
 * Sans cette frontière, le clic sur une ligne de la liste resterait figé le
 * temps de l'aller-retour serveur (CLAUDE.md, « Navigation »).
 */
export default function ChargementQuestionnaire() {
  return (
    <div className="page-qualite" role="status" aria-label="Chargement du questionnaire">
      <div className="qualite-q-entete">
        <RetourQuestionnaires />
      </div>
      <div className="qualite-liste">
        <Squelettes lignes={3} />
      </div>
    </div>
  );
}
