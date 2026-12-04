import { PageQuestionnaire, QuestionnaireIntrouvable } from '@/composants/qualite/PageQuestionnaire';
import { envServeur } from '@/lib/env/serveur';
import {
  lignesEditions,
  lignesHistorique,
  phraseArchive,
  refusDArchivage,
  refusDeSuppression,
} from '@/lib/qualite/questionnaire';
import { accesQualite } from '@/lib/serveur/acces-qualite';
import { lireQuestionnaire } from '@/lib/serveur/questionnaires';

/**
 * B2 · Un questionnaire : ses éditions, et les destinataires de son rapport
 * d'état.
 *
 * **L'accès se juge ici aussi**, avant toute lecture, comme sur la liste : la
 * disposition ne retient pas la page (voir `../../layout.tsx`).
 *
 * Le navigateur ne reçoit que des phrases déjà écrites (`lignesEditions`,
 * `lignesHistorique`) et la liste des destinataires — ni contenu d'édition,
 * ni bonne réponse : `lireQuestionnaire` n'en lit aucun.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ questionnaireId: string }> };

export default async function PageQuestionnaireQualite({ params }: Parametres) {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return null;

  const { questionnaireId } = await params;
  const detail = await lireQuestionnaire(questionnaireId);
  if (!detail) return <QuestionnaireIntrouvable />;

  return (
    <PageQuestionnaire
      questionnaireId={detail.id}
      titre={detail.titre}
      editions={lignesEditions(detail)}
      refusDeSuppression={refusDeSuppression(detail)}
      refusDArchivage={refusDArchivage(detail)}
      archive={phraseArchive(detail.archive)}
      destinataires={detail.destinatairesRapport}
      historique={lignesHistorique(detail.historiqueDestinataires)}
      domaine={envServeur.domaineAutorise}
    />
  );
}
