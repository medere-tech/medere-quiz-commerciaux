import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { EtatEdition } from '@/composants/questionnaires/EtatEdition';
import { IntroductionEdition } from '@/composants/questionnaires/IntroductionEdition';
import { estTerminee, proprietesResultat, ResultatTentative } from '@/composants/questionnaires/ResultatTentative';
import { lireSession } from '@/lib/auth/session-serveur';
import {
  ecranEdition,
  instantParis,
  lignesHistorique,
  paragraphesDe,
  reglesIntroduction,
} from '@/lib/questionnaires/presentation';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A2 · L'écran qu'ouvre le lien du mail : une édition, en mode focus.
 *
 * Lu par le serveur, d'un seul appel (`lirePassation`) ; `ecranEdition` décide
 * quoi montrer. Une panne de lecture remonte à `error.tsx`.
 *
 * Le résultat d'une tentative terminée — réussite, rattrapage clos — est
 * l'écran de la tâche 7 (A5, A6) ; d'ici là, l'introduction s'affiche sans
 * action, avec l'historique.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

async function lireEcran(editionId: string) {
  const vue = await lirePassation(editionId);
  return { vue, maintenantMs: Date.now() };
}

export default async function PageEdition({ params }: Parametres) {
  // Sans session, la disposition rend la connexion : la page, rendue en parallèle, ne lit rien.
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const { vue, maintenantMs } = await lireEcran(edition);
  const ecran = ecranEdition(vue);

  if (!vue || ecran.sorte === 'introuvable') {
    return (
      <>
        <EnTeteFocus />
        <EtatEdition
          picto="question"
          titre="Questionnaire introuvable"
          texte="Ce questionnaire est introuvable. Vérifiez le lien reçu par mail, ou demandez-le à l’équipe qualité."
          versAccueil
        />
      </>
    );
  }

  const nomEdition = `${vue.edition.titre}, édition ${vue.edition.numero}`;
  const historique = lignesHistorique(vue.historique, maintenantMs);

  if (ecran.sorte === 'close') {
    return (
      <>
        <EnTeteFocus titre={vue.edition.titre} />
        <EtatEdition
          edition={nomEdition}
          picto="calendrier"
          titre="Questionnaire clos"
          texte="Ce questionnaire est clos : il ne peut plus être commencé."
          historique={historique}
        />
      </>
    );
  }

  if (ecran.sorte === 'interrompue') {
    return (
      <>
        <EnTeteFocus titre={vue.edition.titre} />
        <EtatEdition
          edition={nomEdition}
          picto="horloge"
          titre={`Tentative ${ecran.numero} interrompue`}
          // Le message du serveur, mot pour mot.
          texte="Votre tentative a été interrompue par la clôture du questionnaire : elle ne peut plus être terminée."
          precision={
            ecran.interrompueLeMs === null
              ? undefined
              : `Interrompue le ${instantParis(ecran.interrompueLeMs, maintenantMs)}.`
          }
          historique={historique}
        />
      </>
    );
  }

  const action = ecran.sorte === 'introduction' ? ecran.action : null;

  return (
    <>
      <EnTeteFocus titre={vue.edition.titre} />
      {action ? (
        <IntroductionEdition
          editionId={vue.edition.id}
          numero={vue.edition.numero}
          titre={vue.edition.titre}
          paragraphes={paragraphesDe(vue.edition.description)}
          nombreQuestions={vue.edition.nombreQuestions}
          seuil={vue.edition.seuil}
          regles={reglesIntroduction(vue, action, maintenantMs)}
          historique={historique}
          action={action}
          tentativeLancee={
            action === 'reprendre' ? (vue.tentative?.numero ?? 1) : (vue.tentative?.numero ?? 0) + 1
          }
        />
      ) : estTerminee(vue) ? (
        // Une réussite, ou un échec sur une édition close (A5, A9) : le résultat, à l'identique.
        <ResultatTentative {...proprietesResultat(vue, maintenantMs)} />
      ) : (
        <EtatEdition
          edition={nomEdition}
          picto="question"
          titre="Questionnaire terminé"
          texte="Ce questionnaire est clos : il ne peut plus être refait."
          historique={historique}
        />
      )}
    </>
  );
}
