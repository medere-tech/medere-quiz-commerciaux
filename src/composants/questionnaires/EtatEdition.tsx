import type { ReactNode } from 'react';

import { EtatVide } from '@/composants/ds/etats';
import type { NomPicto } from '@/composants/ds/Picto';
import { Bouton } from '@/composants/ds/primitives';
import { HistoriqueTentatives } from '@/composants/questionnaires/HistoriqueTentatives';
import type { LigneHistorique } from '@/lib/questionnaires/presentation';

/**
 * A9 · Les cas où l'écran d'une édition n'a rien à proposer : introuvable,
 * close sans avoir été commencée, tentative interrompue par la clôture.
 *
 * **Ton neutre, toujours.** Aucun de ces cas n'est une faute du salarié : ni
 * rouge, ni icône d'erreur. L'écran dit ce qui est, et ce qui reste possible.
 */
export function EtatEdition({
  edition,
  picto,
  titre,
  texte,
  precision,
  historique = [],
  versAccueil = false,
}: {
  /** « Comportements… , édition 2 » : de quel questionnaire on parle, quand on le sait. */
  edition?: string;
  picto: NomPicto;
  titre: string;
  texte: string;
  /** Une ligne sous la carte : l'instant d'une interruption. */
  precision?: ReactNode;
  historique?: readonly LigneHistorique[];
  /** Un lien vers l'accueil des questionnaires, quand le salarié peut n'avoir rien d'autre en main. */
  versAccueil?: boolean;
}) {
  return (
    <div className="focus-q-corps">
      {edition && <p className="intro-q-edition">{edition}</p>}
      <div className={edition ? 'etat-q-carte' : undefined}>
        <EtatVide
          picto={picto}
          titre={titre}
          texte={texte}
          actions={
            versAccueil ? (
              <Bouton variante="secondaire" href="/questionnaires">
                Voir vos questionnaires
              </Bouton>
            ) : undefined
          }
        />
      </div>
      {precision && <p className="etat-q-precision">{precision}</p>}
      <div className="intro-q-historique">
        <HistoriqueTentatives lignes={historique} />
      </div>
    </div>
  );
}
