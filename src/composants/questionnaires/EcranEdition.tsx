import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { EtatEdition } from '@/composants/questionnaires/EtatEdition';
import { IntroductionEdition } from '@/composants/questionnaires/IntroductionEdition';
import { estTerminee, proprietesResultat, ResultatTentative } from '@/composants/questionnaires/ResultatTentative';
import {
  ecranEdition,
  instantParis,
  lignesHistorique,
  paragraphesDe,
  reglesIntroduction,
} from '@/lib/questionnaires/presentation';
import type { VuePassation } from '@/lib/serveur/passations';

/**
 * A2 · L'écran qu'ouvre le lien du mail, d'après la vue d'une passation :
 * `ecranEdition` décide quoi montrer — introduction, résultat, édition close,
 * tentative interrompue, introuvable.
 *
 * Rendu par la page (`/questionnaires/[edition]`), sur la vue que lit le
 * serveur, et par l'aperçu de la qualité (B4), sur une vue construite en
 * mémoire avec les mêmes règles : **un seul écran**, pour que l'aperçu montre
 * ce que le salarié verra.
 */
export function EcranEdition({ vue, maintenantMs }: { vue: VuePassation | null; maintenantMs: number }) {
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
