import Link from 'next/link';
import type { Route } from 'next';
import type { ReactNode } from 'react';

import { EtatVide } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { DestinatairesRapport } from '@/composants/qualite/DestinatairesRapport';
import { EditionsQuestionnaire } from '@/composants/qualite/EditionsQuestionnaire';
import { SupprimerQuestionnaire } from '@/composants/qualite/SupprimerQuestionnaire';
import type { LigneEdition, LigneHistorique } from '@/lib/qualite/questionnaire';

/**
 * B2 · Un questionnaire (maquette 10, `q-qual-list.jsx`, `B2Page`).
 *
 * À 1280, les éditions à gauche et les destinataires à droite ; en dessous,
 * une seule colonne, les destinataires après les éditions. Aucune phrase n'est
 * composée ici : elles viennent de `src/lib/qualite/questionnaire.ts`.
 *
 * **« Supprimer le questionnaire » n'est pas dessiné par la maquette** : elle
 * ne dessine que la suppression d'un brouillon d'édition. Il est posé en tête,
 * en bouton fantôme comme ce « Supprimer »-là, et son dialogue reprend celui du
 * brouillon (décision de Déthié du 1er décembre 2026, à faire valider au
 * dessin).
 */

/** Le retour vers la liste, au-dessus du titre : `BackTo` de la maquette. */
export function RetourQuestionnaires() {
  return (
    <Link href={'/qualite' as Route} className="retour-statistiques qualite-retour">
      <Icone nom="chevronRight" taille={16} style={{ transform: 'rotate(180deg)' }} />
      Questionnaires
    </Link>
  );
}

export function EnTeteQuestionnaire({ titre, action }: { titre: ReactNode; action?: ReactNode }) {
  return (
    <div className="qualite-q-entete">
      <RetourQuestionnaires />
      <div className="qualite-entete">
        <div className="qualite-entete-texte">
          <h1 className="qualite-titre">{titre}</h1>
        </div>
        {action && <div className="qualite-entete-action">{action}</div>}
      </div>
    </div>
  );
}

export function QuestionnaireIntrouvable() {
  return (
    <div className="page-qualite">
      <EnTeteQuestionnaire titre="Questionnaire introuvable" />
      <div className="qualite-liste">
        <EtatVide
          picto="question"
          titre="Ce questionnaire n’existe pas"
          texte="Il a peut-être été supprimé, ou le lien est incomplet. La liste des questionnaires montre ceux qui existent."
          actions={
            <Bouton taille="lg" variante="secondaire" href={'/qualite' as Route}>
              Voir les questionnaires
            </Bouton>
          }
        />
      </div>
    </div>
  );
}

export function PageQuestionnaire({
  questionnaireId,
  titre,
  editions,
  refusDeSuppression,
  destinataires,
  historique,
  domaine,
}: {
  questionnaireId: string;
  titre: string;
  editions: readonly LigneEdition[];
  /** `null` : le questionnaire se supprime. Sinon, pourquoi pas. */
  refusDeSuppression: string | null;
  /** `null` : la liste est illisible en base. */
  destinataires: readonly string[] | null;
  /** `null` : l'historique est illisible. */
  historique: readonly LigneHistorique[] | null;
  domaine: string;
}) {
  return (
    <div className="page-qualite">
      <EnTeteQuestionnaire
        titre={titre}
        action={<SupprimerQuestionnaire questionnaireId={questionnaireId} titre={titre} refus={refusDeSuppression} />}
      />
      <div className="qualite-q-colonnes">
        <EditionsQuestionnaire questionnaireId={questionnaireId} editions={editions} />
        <DestinatairesRapport
          questionnaireId={questionnaireId}
          destinataires={destinataires}
          historique={historique}
          domaine={domaine}
        />
      </div>
    </div>
  );
}
