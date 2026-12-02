'use client';

import { useState } from 'react';

import { CaseACocher } from '@/composants/ds/CaseACocher';
import { ChoixSegmente } from '@/composants/ds/ChoixSegmente';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Icone, type NomIcone } from '@/composants/ds/Icone';
import { Bouton, Carte, Champ, ZoneDeTexte } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { TitreDeSection } from '@/composants/qualite/editeur/TitreDeSection';
import {
  ajouterOption,
  ancreDuChamp,
  ancreSection,
  avecTexteFacultatif,
  basculerBonneReponse,
  changerDeType,
  LIBELLES_TYPE,
  libelleErreurs,
  problemesDeLaQuestion,
  problemesDu,
  resumeQuestion,
  retirerOption,
  TYPES_DANS_L_ORDRE,
} from '@/lib/qualite/editeur';
import type { ProblemeEdition, QuestionQuestionnaire, TypeQuestionnaire } from '@/lib/questionnaires/modele';

/**
 * B3 · Section 2, les questions (maquette 10, `q-qual-editor.jsx`,
 * `QuestionsSection`) : **une seule question dépliée à la fois**, à toutes les
 * largeurs ; les autres en lignes repliées — numéro, type, début de
 * l'intitulé ou de l'énoncé, nombre d'erreurs.
 *
 * L'intitulé et la mise en situation, facultatifs, se placent **au-dessus de
 * l'énoncé**, dans l'ordre du document de Justine (brief, B3). La maquette ne
 * les dessine pas : ils reprennent le champ de l'énoncé.
 */

const AIDE_OPTIONS: Record<TypeQuestionnaire, string> = {
  vf: 'Cochez la bonne réponse. Un vrai ou faux a exactement deux options ; leurs libellés se modifient.',
  choixUnique: 'Cochez la bonne réponse : un choix unique n’en accepte qu’une.',
  choixMultiple: 'Cochez la ou les bonnes réponses. Un choix multiple en demande au moins une.',
};

function Commande({
  icone,
  libelle,
  onClick,
  disabled = false,
}: {
  icone: NomIcone;
  libelle: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="editeur-commande"
      aria-label={libelle}
      title={libelle}
      onClick={onClick}
      disabled={disabled}
    >
      <Icone nom={icone} taille={17} />
    </button>
  );
}

function QuestionRepliee({
  question,
  index,
  erreurs,
  onDeplier,
}: {
  question: QuestionQuestionnaire;
  index: number;
  erreurs: number;
  onDeplier: () => void;
}) {
  return (
    <li id={`question-${index}`}>
      <button
        type="button"
        className={`editeur-question-repliee${erreurs > 0 ? ' editeur-question-repliee-fautive' : ''}`}
        aria-expanded={false}
        onClick={onDeplier}
      >
        <span className="editeur-question-numero">{index + 1}</span>
        <span className="editeur-question-type">
          <EtiquetteQuestionnaire ton="neutre">{LIBELLES_TYPE[question.type]}</EtiquetteQuestionnaire>
        </span>
        <span className="editeur-question-resume">{resumeQuestion(question)}</span>
        {erreurs > 0 && (
          <span className="editeur-question-erreurs">
            <Icone nom="alert" taille={13} />
            {libelleErreurs(erreurs)}
          </span>
        )}
        <Icone nom="chevronDown" taille={16} couleur="var(--neutral-60)" />
      </button>
    </li>
  );
}

function QuestionDepliee({
  question,
  index,
  total,
  problemes,
  onChange,
  onReplier,
  onDeplacer,
  onSupprimer,
}: {
  question: QuestionQuestionnaire;
  index: number;
  total: number;
  problemes: readonly ProblemeEdition[];
  onChange: (question: QuestionQuestionnaire) => void;
  onReplier: () => void;
  onDeplacer: (vers: number) => void;
  onSupprimer: () => void;
}) {
  const numero = index + 1;
  const prefixe = `questions.${index}`;
  const erreursOptions = [
    ...problemesDu(problemes, `${prefixe}.options`),
    ...problemesDu(problemes, `${prefixe}.bonnesReponses`),
  ];
  const erreursQuestion = [...problemesDu(problemes, `${prefixe}.id`), ...problemesDu(problemes, `${prefixe}.type`)];
  const vf = question.type === 'vf';

  return (
    <li id={`question-${index}`} tabIndex={-1} className="editeur-question-cible">
      <Carte className="editeur-question" rayon="var(--radius-xl)" rembourrage="var(--editeur-question-rembourrage)">
        <div className="editeur-question-entete">
          <button type="button" className="editeur-question-titre" aria-expanded onClick={onReplier}>
            <h3>Question {numero}</h3>
            <Icone nom="up" taille={16} couleur="var(--neutral-60)" />
          </button>
          <span className="editeur-question-commandes">
            <Commande
              icone="up"
              libelle={`Monter la question ${numero}`}
              onClick={() => onDeplacer(index - 1)}
              disabled={index === 0}
            />
            <Commande
              icone="down"
              libelle={`Descendre la question ${numero}`}
              onClick={() => onDeplacer(index + 1)}
              disabled={index === total - 1}
            />
            <Commande icone="trash" libelle={`Supprimer la question ${numero}`} onClick={onSupprimer} />
          </span>
        </div>
        {erreursQuestion.map((message) => (
          <p key={message} className="editeur-question-defaut">
            <Icone nom="alert" taille={14} />
            {message}
          </p>
        ))}

        <div className="editeur-champ">
          <span className="editeur-libelle">Type</span>
          <ChoixSegmente
            libelle={`Type de la question ${numero}`}
            items={TYPES_DANS_L_ORDRE.map((type) => ({ valeur: type, libelle: LIBELLES_TYPE[type] }))}
            valeur={question.type}
            onChange={(type) => onChange(changerDeType(question, type))}
          />
        </div>

        <Champ
          id={ancreDuChamp(`${prefixe}.intitule`)}
          style={{ marginTop: 18 }}
          label="Intitulé"
          aide="Facultatif. Un texte court : le libellé de la question dans le récapitulatif, et son repère dans la correction."
          erreurs={[]}
          value={question.intitule ?? ''}
          onChange={(texte) => onChange(avecTexteFacultatif(question, 'intitule', texte))}
        />
        <ZoneDeTexte
          id={ancreDuChamp(`${prefixe}.contexte`)}
          style={{ marginTop: 18 }}
          label="Mise en situation"
          aide="Facultative. Quelques phrases, affichées au-dessus de l’énoncé."
          erreurs={[]}
          lignes={3}
          value={question.contexte ?? ''}
          onChange={(texte) => onChange(avecTexteFacultatif(question, 'contexte', texte))}
        />
        <ZoneDeTexte
          id={ancreDuChamp(`${prefixe}.enonce`)}
          style={{ marginTop: 18 }}
          label="Énoncé"
          aide="La question elle-même."
          erreurs={problemesDu(problemes, `${prefixe}.enonce`)}
          lignes={2}
          value={question.enonce}
          onChange={(enonce) => onChange({ ...question, enonce })}
        />

        <fieldset
          id={ancreDuChamp(`${prefixe}.options`)}
          tabIndex={-1}
          className="editeur-options"
          aria-describedby={`${ancreDuChamp(`${prefixe}.options`)}-aide`}
        >
          <legend className="editeur-libelle">Options</legend>
          <ul className="editeur-options-liste">
            {question.options.map((option, rang) => {
              const nom = option.libelle.trim() || `option ${rang + 1}`;
              return (
                <li key={option.id} className="editeur-option">
                  <CaseACocher
                    ton="accent"
                    coche={question.bonnesReponses.includes(option.id)}
                    libelleAccessible={`Bonne réponse : ${nom}`}
                    onChange={(coche) => onChange(basculerBonneReponse(question, option.id, coche))}
                  />
                  <Champ
                    style={{ flex: 1, minWidth: 0 }}
                    aria-label={`Option ${rang + 1}`}
                    value={option.libelle}
                    placeholder={vf ? undefined : `Option ${rang + 1}`}
                    onChange={(libelle) =>
                      onChange({
                        ...question,
                        options: question.options.map((autre) => (autre.id === option.id ? { ...autre, libelle } : autre)),
                      })
                    }
                  />
                  {!vf && (
                    <Commande
                      icone="close"
                      libelle={`Retirer l’option ${rang + 1}`}
                      onClick={() => onChange(retirerOption(question, option.id))}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <span id={`${ancreDuChamp(`${prefixe}.options`)}-aide`} className="editeur-aide">
            {AIDE_OPTIONS[question.type]}
          </span>
          {erreursOptions.map((message) => (
            <span key={message} className="editeur-erreur">
              <Icone nom="alert" taille={14} />
              {message}
            </span>
          ))}
          {!vf && (
            <button type="button" className="editeur-lien" onClick={() => onChange(ajouterOption(question))}>
              <Icone nom="plus" taille={16} />
              Ajouter une option
            </button>
          )}
        </fieldset>

        <ZoneDeTexte
          id={ancreDuChamp(`${prefixe}.explication`)}
          style={{ marginTop: 18 }}
          label="Explication"
          aide="Montrée à la correction d’une réussite."
          erreurs={problemesDu(problemes, `${prefixe}.explication`)}
          placeholder="Pourquoi la bonne réponse est la bonne, en deux ou trois phrases."
          lignes={3}
          value={question.explication}
          onChange={(explication) => onChange({ ...question, explication })}
        />
      </Carte>
    </li>
  );
}

export function SectionQuestions({
  questions,
  problemes,
  ouverte,
  onOuvrir,
  onChange,
  onAjouter,
}: {
  questions: readonly QuestionQuestionnaire[];
  problemes: readonly ProblemeEdition[];
  /** L'index de la question dépliée, ou `null`. */
  ouverte: number | null;
  onOuvrir: (index: number | null) => void;
  onChange: (questions: QuestionQuestionnaire[]) => void;
  onAjouter: () => void;
}) {
  const [aSupprimer, setASupprimer] = useState<number | null>(null);
  const erreursGenerales = problemesDu(problemes, 'questions');

  function remplacer(index: number, question: QuestionQuestionnaire) {
    onChange(questions.map((autre, rang) => (rang === index ? question : autre)));
  }

  function deplacer(depuis: number, vers: number) {
    if (vers < 0 || vers >= questions.length) return;
    const copie = [...questions];
    const [element] = copie.splice(depuis, 1);
    if (element) copie.splice(vers, 0, element);
    onChange(copie);
    onOuvrir(vers);
  }

  function supprimer(index: number) {
    onChange(questions.filter((_, rang) => rang !== index));
    onOuvrir(null);
    setASupprimer(null);
  }

  const nombre = questions.length;

  return (
    <section id={ancreSection('questions')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-questions">
      <TitreDeSection
        id="titre-questions"
        numero={2}
        indice={nombre === 0 ? 'aucune question' : nombre === 1 ? '1 question' : `${nombre} questions`}
        action={
          <Bouton taille="sm" variante="secondaire" iconeGauche={<Icone nom="plus" taille={15} />} onClick={onAjouter}>
            Ajouter une question
          </Bouton>
        }
      >
        Questions
      </TitreDeSection>
      {erreursGenerales.map((message) => (
        <p key={message} className="editeur-erreur editeur-erreur-section">
          <Icone nom="alert" taille={14} />
          {message}
        </p>
      ))}

      {nombre > 0 && (
        <ol className="editeur-questions" aria-label="Questions">
          {questions.map((question, index) =>
            index === ouverte ? (
              <QuestionDepliee
                key={question.id}
                question={question}
                index={index}
                total={nombre}
                problemes={problemes}
                onChange={(modifiee) => remplacer(index, modifiee)}
                onReplier={() => onOuvrir(null)}
                onDeplacer={(vers) => deplacer(index, vers)}
                onSupprimer={() => setASupprimer(index)}
              />
            ) : (
              <QuestionRepliee
                key={question.id}
                question={question}
                index={index}
                erreurs={problemesDeLaQuestion(problemes, index).length}
                onDeplier={() => onOuvrir(index)}
              />
            ),
          )}
        </ol>
      )}

      <div className="editeur-ajouter">
        <Bouton taille="md" variante="secondaire" iconeGauche={<Icone nom="plus" taille={15} />} onClick={onAjouter}>
          Ajouter une question
        </Bouton>
      </div>

      <Dialogue
        ouvert={aSupprimer !== null}
        onFermer={() => setASupprimer(null)}
        titre={`Supprimer la question ${(aSupprimer ?? 0) + 1} ?`}
        sousTitre="Son énoncé, ses options et son explication sont retirés du brouillon. Tant que vous n’avez pas enregistré, la version enregistrée les garde."
        actions={
          <>
            <Bouton taille="md" variante="secondaire" onClick={() => setASupprimer(null)}>
              Annuler
            </Bouton>
            <Bouton taille="md" onClick={() => aSupprimer !== null && supprimer(aSupprimer)}>
              Supprimer la question
            </Bouton>
          </>
        }
      />
    </section>
  );
}
