import { describe, expect, it } from 'vitest';

import { ancreDuChamp, changerDeType, champDeLAncre, problemesVisibles } from '@/lib/qualite/editeur';
import type { QuestionQuestionnaire } from '@/lib/questionnaires/modele';

/**
 * Le module pur de l'éditeur (B3) : ce qui ne se voit pas à l'écran mais
 * décide où mène un lien, et quand une erreur se montre.
 */

describe('Les ancres', () => {
  it('donnent à chaque champ d’une question un identifiant à lui, distinct de celui de la question', () => {
    // Trouvé à la recette du 2 décembre 2026 : l'intitulé et la mise en
    // situation recevaient `question-0`, l'identifiant de l'élément de liste.
    const ancres = ['intitule', 'contexte', 'enonce', 'options', 'explication'].map((suite) =>
      ancreDuChamp(`questions.0.${suite}`),
    );
    expect(ancres).toEqual([
      'champ-questions-0-intitule',
      'champ-questions-0-contexte',
      'champ-questions-0-enonce',
      'champ-questions-0-options',
      'champ-questions-0-explication',
    ]);
    expect(new Set([...ancres, 'question-0']).size).toBe(ancres.length + 1);
  });

  it('mènent les bonnes réponses aux options, l’identité et le type à la question, « aucune question » à la section', () => {
    expect(ancreDuChamp('questions.2.bonnesReponses')).toBe('champ-questions-2-options');
    expect(ancreDuChamp('questions.2.id')).toBe('question-2');
    expect(ancreDuChamp('questions.2.type')).toBe('question-2');
    expect(ancreDuChamp('questions')).toBe('section-questions');
    expect(ancreDuChamp('titre')).toBe('champ-titre');
  });

  it('se relisent en chemin de champ, aller et retour', () => {
    for (const champ of ['titre', 'seuil', 'questions.3.enonce', 'questions.3.intitule', 'questions.3.options']) {
      expect(champDeLAncre(ancreDuChamp(champ))).toBe(champ);
    }
    expect(champDeLAncre('question-3')).toBeNull();
  });
});

describe('Les problèmes visibles', () => {
  const problemes = [
    { champ: 'titre', message: 'Titre' },
    { champ: 'questions.0.bonnesReponses', message: 'Bonne réponse' },
    { champ: 'seuil', message: 'Seuil' },
  ];

  it('rien tant que rien n’est quitté ni tenté', () => {
    expect(problemesVisibles(problemes, new Set(), false)).toEqual([]);
  });

  it('un champ quitté montre les siens ; les options quittées montrent les bonnes réponses', () => {
    expect(problemesVisibles(problemes, new Set(['titre', 'questions.0.options']), false)).toEqual([
      problemes[0],
      problemes[1],
    ]);
  });

  it('tout, après une tentative', () => {
    expect(problemesVisibles(problemes, new Set(), true)).toEqual(problemes);
  });
});

describe('Le changement de type', () => {
  const question: QuestionQuestionnaire = {
    id: 'q',
    type: 'choixMultiple',
    enonce: 'Énoncé',
    options: [
      { id: 'a', libelle: 'D’accord' },
      { id: 'b', libelle: '' },
      { id: 'c', libelle: 'Autre' },
    ],
    bonnesReponses: ['a', 'c'],
    explication: '',
  };

  it('vers vrai ou faux : deux options, les libellés tapés gardés, un vide prérempli, la bonne retirée part avec', () => {
    expect(changerDeType(question, 'vf')).toMatchObject({
      type: 'vf',
      options: [
        { id: 'a', libelle: 'D’accord' },
        { id: 'b', libelle: 'Faux' },
      ],
      bonnesReponses: ['a'],
    });
  });

  it('vers un choix unique : rien n’est effacé, deux bonnes réponses restent deux', () => {
    expect(changerDeType(question, 'choixUnique')).toMatchObject({ options: question.options, bonnesReponses: ['a', 'c'] });
  });
});
