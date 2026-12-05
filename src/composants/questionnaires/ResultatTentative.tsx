import { Icone } from '@/composants/ds/Icone';
import { BarreSeuil } from '@/composants/questionnaires/BarreSeuil';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { HistoriqueTentatives } from '@/composants/questionnaires/HistoriqueTentatives';
import { LancementPartage } from '@/composants/questionnaires/LancementPartage';
import { OptionQuestionnaire } from '@/composants/questionnaires/OptionQuestionnaire';
import { RefaireLeQuiz } from '@/composants/questionnaires/RefaireLeQuiz';
import { RenduPlan } from '@/composants/questionnaires/RenduPlan';
import {
  correctionAffichee,
  enTeteScore,
  ETIQUETTE_ISSUE,
  invitationARefaire,
  ligneMail,
  lignesHistorique,
  phraseIssue,
  pluriel,
  questionsARetravailler,
  type LigneHistorique,
  type QuestionARetravailler,
  type QuestionCorrigee,
} from '@/lib/questionnaires/presentation';
import type { PlanRemis } from '@/lib/questionnaires/resultat';
import type { VuePassation } from '@/lib/serveur/passations';

/**
 * A5, A6, A7, A8 · La fin d'une tentative : le score, puis — selon l'issue —
 * la correction complète ou les questions à retravailler, le plan remis, la
 * ligne du mail et l'historique.
 *
 * **Après une réussite (A5)**, le seul écran qui donne la correction : chaque
 * question dans l'ordre, ce qui a été choisi, ce qui manquait à un QCM
 * incomplet, la bonne réponse d'une question laissée vide, et l'explication.
 * Les questions fausses sont dépliées ; les justes se replient, et se déplient
 * d'un clic.
 *
 * **Après un échec (A6)**, rien de ce qui était juste : le serveur ne l'envoie
 * pas (`resultatAffiche`), et cet écran ne le saurait pas. Les questions ratées
 * par ce que le salarié avait lu, le plan de consolidation, l'échéance et
 * l'action — ou, sur une édition close (A9), la seule mention qu'elle ne se
 * refait plus.
 *
 * Un composant serveur : seul « Refaire le quiz » demande le navigateur.
 */

export type ProprietesResultat = {
  editionId: string;
  score: {
    tentative: string;
    fin: string;
    pourcentage: number;
    bonnes: number;
    total: number;
    seuil: number;
    reussi: boolean;
    phrase: string;
  };
  /** L'invitation à refaire le quiz ; `null` après une réussite ou sur une édition close. */
  refaire: { titre: string; detail: string; tentativeSuivante: number } | null;
  /** Après une réussite seulement. */
  correction: QuestionCorrigee[] | null;
  /** Après un échec seulement. */
  aRetravailler: QuestionARetravailler[] | null;
  plan: PlanRemis;
  mail: ReturnType<typeof ligneMail>;
  historique: LigneHistorique[];
};

type VueTerminee = VuePassation & { tentative: Extract<VuePassation['tentative'], { statut: 'terminee' }> };

/** La vue d'une édition dont la dernière tentative est terminée. */
export function estTerminee(vue: VuePassation | null): vue is VueTerminee {
  return vue?.tentative?.statut === 'terminee';
}

/**
 * Les propriétés de l'écran, depuis ce que `lirePassation` rend. Le résultat
 * est celui que le serveur a figé à la fin ; l'écran ne recalcule ni le score,
 * ni l'état, ni l'échéance : il les met en mots.
 */
export function proprietesResultat(vue: VueTerminee, maintenantMs: number): ProprietesResultat {
  const { resultat, mail } = vue.tentative;
  /*
   * On refait un échec tant que l'état du salarié le permet, délai dépassé
   * compris. L'état vient du serveur (`etatSalarie`), qui tient déjà compte de
   * la clôture — `rattrapageClos` — : une seule source, pas une seconde règle
   * sur le statut de l'édition, qu'aucun test ne pourrait départager.
   */
  const refaisable = !resultat.reussi && (vue.etat === 'rattrapageAttendu' || vue.etat === 'delaiDepasse');
  const entete = enTeteScore(resultat.numero, resultat.termineLeMs, maintenantMs);
  return {
    editionId: vue.edition.id,
    score: {
      ...entete,
      pourcentage: resultat.pourcentage,
      bonnes: resultat.bonnes,
      total: resultat.total,
      seuil: resultat.seuil,
      reussi: resultat.reussi,
      phrase: phraseIssue(resultat.reussi, refaisable),
    },
    refaire:
      refaisable && !resultat.reussi
        ? {
            ...invitationARefaire(resultat.echeanceMs, maintenantMs, resultat.numero + 1, resultat.total),
            tentativeSuivante: resultat.numero + 1,
          }
        : null,
    correction: resultat.reussi ? correctionAffichee(resultat.correction) : null,
    aRetravailler: resultat.reussi ? null : questionsARetravailler(resultat.questionsRatees, vue.questions),
    plan: resultat.plan,
    mail: ligneMail(mail),
    historique: lignesHistorique(vue.historique, maintenantMs),
  };
}

export function ResultatTentative({
  editionId,
  score,
  refaire,
  correction,
  aRetravailler,
  plan,
  mail,
  historique,
}: ProprietesResultat) {
  const contenu = (
    <div className="focus-q-corps resultat-q">
      <h1 className="visuellement-cache">{score.reussi ? 'Questionnaire réussi' : 'Résultat de votre tentative'}</h1>
      <CarteScore {...score} />

      {refaire && (
        <div className="resultat-q-apres-score">
          <RefaireLeQuiz editionId={editionId} {...refaire} />
        </div>
      )}

      {correction && <Correction questions={correction} />}
      {aRetravailler && <ARetravailler questions={aRetravailler} />}

      <section className="resultat-q-section" aria-labelledby="resultat-plan">
        <div className="resultat-q-plan">
          <p className="resultat-q-meta">Rédigé par l’équipe qualité</p>
          <h2 id="resultat-plan" className="resultat-q-plan-titre">
            {plan.nature === 'reussite' ? 'Votre plan de réussite' : 'Votre plan de consolidation'}
          </h2>
          <div className="resultat-q-plan-corps">
            <RenduPlan blocs={plan.blocs} />
          </div>
        </div>
      </section>

      {refaire && (
        <div className="resultat-q-rappel">
          <RefaireLeQuiz editionId={editionId} {...refaire} rappel />
        </div>
      )}

      {mail && (
        <div className="resultat-q-mail" role="status">
          <Icone nom={mail.icone} taille={18} couleur="var(--neutral-80)" />
          <span>
            {mail.avant}
            {mail.destinataire && <strong className="resultat-q-mail-adresse">{mail.destinataire}</strong>}
            {mail.apres}
          </span>
        </div>
      )}

      {historique.length > 0 && (
        <div className="resultat-q-section">
          <HistoriqueTentatives lignes={historique} />
        </div>
      )}
    </div>
  );
  // Les deux « Refaire le quiz » — sous le score, et son rappel au téléphone —
  // partagent un seul lancement, donc une seule garde.
  return refaire ? <LancementPartage editionId={editionId}>{contenu}</LancementPartage> : contenu;
}

function CarteScore({
  tentative,
  fin,
  pourcentage,
  bonnes,
  total,
  seuil,
  phrase,
}: ProprietesResultat['score']) {
  return (
    <section className="resultat-q-score" aria-label="Votre score">
      <p className="resultat-q-score-entete">
        <span>{tentative}</span>
        <span>{fin}</span>
      </p>
      <p className="resultat-q-score-chiffres">
        <span className="resultat-q-score-pourcentage">{pourcentage} %</span>
        <span className="resultat-q-score-bonnes">
          {bonnes} sur {total}
        </span>
        <span className="resultat-q-score-seuil">seuil de réussite : {seuil} %</span>
      </p>
      <div className="resultat-q-score-barre">
        <BarreSeuil pourcentage={pourcentage} seuil={seuil} />
      </div>
      <p className="resultat-q-score-phrase">{phrase}</p>
    </section>
  );
}

function Correction({ questions }: { questions: readonly QuestionCorrigee[] }) {
  return (
    <section className="resultat-q-section" aria-labelledby="resultat-correction">
      <div className="resultat-q-titre-section">
        <h2 id="resultat-correction" className="resultat-q-h2">
          Correction
        </h2>
        <span className="resultat-q-meta">{pluriel(questions.length, 'question')}, dans l’ordre</span>
      </div>
      <ol className="resultat-q-correction">
        {questions.map((question) =>
          question.issue === 'juste' ? (
            <li key={question.numero}>
              <details className="correction-q-repliee">
                <summary className="correction-q-resume">
                  <span className="correction-q-resume-texte">
                    <strong>{question.numero}.</strong> {question.repere}
                  </span>
                  <EtiquetteQuestionnaire ton={ETIQUETTE_ISSUE.juste.ton}>
                    {ETIQUETTE_ISSUE.juste.texte}
                  </EtiquetteQuestionnaire>
                  <span className="correction-q-chevron" aria-hidden="true">
                    <Icone nom="chevronDown" taille={16} couleur="var(--neutral-60)" />
                  </span>
                </summary>
                <QuestionCorrigeeCarte question={question} />
              </details>
            </li>
          ) : (
            <li key={question.numero}>
              <QuestionCorrigeeCarte question={question} />
            </li>
          ),
        )}
      </ol>
    </section>
  );
}

function QuestionCorrigeeCarte({ question }: { question: QuestionCorrigee }) {
  const etiquette = ETIQUETTE_ISSUE[question.issue];
  return (
    <article className="correction-q-carte" aria-label={`Question ${question.numero}`}>
      <p className="correction-q-entete">
        <span className="correction-q-numero">Question {question.numero}</span>
        <span className="resultat-q-meta">{question.libelleType}</span>
        <span className="correction-q-etiquette">
          <EtiquetteQuestionnaire ton={etiquette.ton}>{etiquette.texte}</EtiquetteQuestionnaire>
        </span>
      </p>
      {question.intitule && <p className="correction-q-intitule">{question.intitule}</p>}
      {question.contexte && <p className="correction-q-contexte">{question.contexte}</p>}
      <p className="correction-q-enonce">{question.enonce}</p>
      <div className="correction-q-options">
        {question.options.map((option, rang) => (
          <OptionQuestionnaire
            key={option.id}
            marqueur={String.fromCharCode(65 + rang)}
            multiple={question.multiple}
            etat={option.etat}
            note={option.note ?? undefined}
            taille="sm"
          >
            {option.libelle}
          </OptionQuestionnaire>
        ))}
      </div>
      {question.explication && (
        <div className="correction-q-explication">
          <span className="correction-q-explication-titre">Explication</span>
          <span className="correction-q-explication-texte">{question.explication}</span>
        </div>
      )}
    </article>
  );
}

function ARetravailler({ questions }: { questions: readonly QuestionARetravailler[] }) {
  return (
    <section className="resultat-q-section" aria-labelledby="resultat-retravailler">
      <div className="resultat-q-titre-section">
        <h2 id="resultat-retravailler" className="resultat-q-h2">
          Les questions à retravailler
        </h2>
        <span className="resultat-q-meta">{pluriel(questions.length, 'question')}</span>
      </div>
      <ol className="resultat-q-retravailler">
        {questions.map((question) => (
          <li key={question.id} className="retravailler-q-ligne">
            <span className="retravailler-q-numero" aria-hidden="true">
              {question.numero}
            </span>
            <span className="retravailler-q-texte">
              <span className="visuellement-cache">Question {question.numero} : </span>
              {question.intitule && <span className="retravailler-q-intitule">{question.intitule}</span>}
              {question.contexte && <span className="retravailler-q-contexte">{question.contexte}</span>}
              <span className="retravailler-q-enonce">{question.enonce}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
