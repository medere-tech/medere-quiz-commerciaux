import { Squelettes } from '@/composants/ds/etats';
import { RetourQuestionnaires } from '@/composants/qualite/PageQuestionnaire';

/**
 * Le chargement de l'éditeur (B3) : le retour vers la liste, déjà utilisable,
 * puis les squelettes du système. Sans cette frontière, le clic sur
 * « Rédiger » resterait figé le temps de l'aller-retour serveur (CLAUDE.md,
 * « Navigation »).
 */
export default function ChargementEdition() {
  return (
    <div className="page-qualite" role="status" aria-label="Chargement du brouillon">
      <div className="qualite-q-entete">
        <RetourQuestionnaires />
      </div>
      <div className="qualite-liste">
        <Squelettes lignes={4} />
      </div>
    </div>
  );
}
