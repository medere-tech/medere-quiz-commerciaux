import { describe, expect, it } from 'vitest';

import { corriger, type ContenuEdition, type QuestionQuestionnaire } from '@/lib/questionnaires/modele';
import { resultatAffiche } from '@/lib/questionnaires/resultat';

/**
 * Ce qui sort à la fin d'une tentative : la règle de §13.11, dans le module
 * pur que le serveur et l'aperçu de l'espace qualité partagent.
 *
 * **Après un échec, aucune bonne réponse ne sort — vérifié sur la réponse
 * entière, pas sur un champ.** Le test sérialise le résultat et y cherche
 * chaque texte qui trahirait la correction : les libellés des options, les
 * explications, les identifiants des bonnes réponses, et les noms des champs
 * qui les portent. Un champ ajouté plus tard au modèle et oublié dans le tri
 * tomberait ici, pas sur un écran.
 */

const QUESTIONS: QuestionQuestionnaire[] = [
  {
    id: 'q1',
    type: 'vf',
    intitule: 'Consentement',
    contexte: 'Lors d’un salon, une personne ne répond pas à des avances insistantes.',
    enonce: 'Le silence vaut accord.',
    options: [
      { id: 'opt-vrai-q1', libelle: 'Libellé VRAI de q1' },
      { id: 'opt-faux-q1', libelle: 'Libellé FAUX de q1' },
    ],
    bonnesReponses: ['opt-faux-q1'],
    explication: 'EXPLICATION-Q1 : le silence n’est jamais un accord.',
  },
  {
    id: 'q2',
    type: 'choixMultiple',
    enonce: 'Auprès de qui signaler ?',
    options: [
      { id: 'opt-referent-q2', libelle: 'Libellé RÉFÉRENT de q2' },
      { id: 'opt-rh-q2', libelle: 'Libellé RH de q2' },
      { id: 'opt-personne-q2', libelle: 'Libellé PERSONNE de q2' },
    ],
    bonnesReponses: ['opt-referent-q2', 'opt-rh-q2'],
    explication: 'EXPLICATION-Q2 : le référent et les ressources humaines.',
  },
  {
    id: 'q3',
    type: 'choixUnique',
    enonce: 'Qui saisir en premier ?',
    options: [
      { id: 'opt-a-q3', libelle: 'Libellé A de q3' },
      { id: 'opt-b-q3', libelle: 'Libellé B de q3' },
    ],
    bonnesReponses: ['opt-a-q3'],
    explication: 'EXPLICATION-Q3 : le référent d’abord.',
  },
];

function contenu(questions: QuestionQuestionnaire[], seuil = 90): ContenuEdition {
  return {
    titre: 'Comportements inappropriés',
    description: '',
    questions,
    seuil,
    plansAction: { reussite: 'PLAN DE RÉUSSITE', consolidation: 'PLAN DE CONSOLIDATION' },
    mail: { objet: 'o', corps: 'c' },
    mailRappel: { objet: 'o', corps: 'c' },
    mailRapport: { objet: 'o', corps: 'c' },
    effectifConcerne: 10,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

/** Tout ce qui trahirait la correction, s'il apparaissait dans un échec. */
const INDICES_DE_CORRECTION = [
  ...QUESTIONS.flatMap((question) => question.options.flatMap((option) => [option.id, option.libelle])),
  ...QUESTIONS.map((question) => question.explication),
  'bonnesReponses',
  'explication',
  'optionsChoisies',
  'correcte',
  'options',
  'correction',
  'PLAN DE RÉUSSITE',
];

describe('Après un échec', () => {
  // q1 juste, q2 incomplet (le référent seul), q3 laissée vide : 1 sur 3.
  const reponses = { q1: ['opt-faux-q1'], q2: ['opt-referent-q2'] };
  const corrige = corriger(QUESTIONS, reponses, 90);
  const resultat = resultatAffiche(contenu(QUESTIONS), 2, corrige, 1_000, 2_000);

  it('aucune bonne réponse, explication, option ni marque de justesse, sur la réponse entière', () => {
    expect(resultat.reussi).toBe(false);
    const serialise = JSON.stringify(resultat);
    for (const indice of INDICES_DE_CORRECTION) expect(serialise).not.toContain(indice);
  });

  it('les questions ratées par ce que le salarié avait lu, et rien d’autre', () => {
    if (resultat.reussi) throw new Error('échec attendu');
    expect(resultat.questionsRatees).toEqual([
      { id: 'q2', enonce: 'Auprès de qui signaler ?' },
      { id: 'q3', enonce: 'Qui saisir en premier ?' },
    ]);
    expect(Object.keys(resultat).sort()).toEqual(
      ['bonnes', 'echeanceMs', 'numero', 'plan', 'pourcentage', 'questionsRatees', 'reussi', 'seuil', 'termineLeMs', 'total'].sort(),
    );
    expect(resultat).toMatchObject({ numero: 2, bonnes: 1, total: 3, pourcentage: 33, seuil: 90, echeanceMs: 2_000 });
    expect(resultat.plan).toEqual({ nature: 'consolidation', blocs: [{ type: 'paragraphe', texte: 'PLAN DE CONSOLIDATION' }] });
  });

  it('l’intitulé et la mise en situation d’une question ratée y sont, quand elle en a', () => {
    const rate = resultatAffiche(contenu(QUESTIONS), 1, corriger(QUESTIONS, {}, 90), 1_000, null);
    if (rate.reussi) throw new Error('échec attendu');
    expect(rate.questionsRatees[0]).toEqual({
      id: 'q1',
      intitule: 'Consentement',
      contexte: 'Lors d’un salon, une personne ne répond pas à des avances insistantes.',
      enonce: 'Le silence vaut accord.',
    });
    const serialise = JSON.stringify(rate);
    for (const indice of INDICES_DE_CORRECTION) expect(serialise).not.toContain(indice);
  });

  it('un champ ajouté plus tard au modèle ne sort pas de lui-même', () => {
    const augmentees = QUESTIONS.map((question) => ({ ...question, indiceSecret: 'CHAMP-FUTUR' }));
    const rate = resultatAffiche(contenu(augmentees), 1, corriger(augmentees, {}, 90), 1_000, null);
    expect(JSON.stringify(rate)).not.toContain('CHAMP-FUTUR');
  });
});

describe('Après une réussite', () => {
  // Seuil 60 : q1 et q3 justes, q2 incomplète — 2 sur 3, 66 %, réussi.
  const reponses = { q1: ['opt-faux-q1'], q2: ['opt-referent-q2'], q3: ['opt-a-q3'] };
  const resultat = resultatAffiche(contenu(QUESTIONS, 60), 1, corriger(QUESTIONS, reponses, 60), 1_000, null);

  it('la correction complète : chaque question entière, ce qui a été choisi, et si c’était juste', () => {
    if (!resultat.reussi) throw new Error('réussite attendue');
    expect(resultat.correction.map((ligne) => [ligne.id, ligne.correcte])).toEqual([
      ['q1', true],
      ['q2', false],
      ['q3', true],
    ]);
    const q2 = resultat.correction[1];
    expect(q2).toMatchObject({
      bonnesReponses: ['opt-referent-q2', 'opt-rh-q2'],
      optionsChoisies: ['opt-referent-q2'],
      explication: 'EXPLICATION-Q2 : le référent et les ressources humaines.',
      options: QUESTIONS[1]?.options,
    });
    expect(resultat.plan.nature).toBe('reussite');
    expect(resultat).toMatchObject({ bonnes: 2, total: 3, pourcentage: 66 });
  });

  it('la correction ne partage rien avec la correction figée : la modifier ne change pas le résultat', () => {
    const corrige = corriger(QUESTIONS, reponses, 60);
    const rendu = resultatAffiche(contenu(QUESTIONS, 60), 1, corrige, 1_000, null);
    corrige.correction[0]?.optionsChoisies.push('opt-vrai-q1');
    if (!rendu.reussi) throw new Error('réussite attendue');
    expect(rendu.correction[0]?.optionsChoisies).toEqual(['opt-faux-q1']);
  });
});
