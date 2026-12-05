import { describe, expect, it } from 'vitest';

import {
  ancreDuChamp,
  changerDeType,
  champDeLAncre,
  DESCRIPTIONS_VARIABLES,
  insererVariable,
  lireNombre,
  problemesVisibles,
  reperesDesFautes,
  reperesDuPlan,
  variableVoulue,
} from '@/lib/qualite/editeur';
import { VARIABLES_RAPPEL, VARIABLES_RAPPORT } from '@/lib/questionnaires/modele';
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

describe('Les fautes des mails, situées', () => {
  it('donnent la ligne et l’extrait, et proposent la variable voulue', () => {
    const corps = 'Bonjour {prenom},\n\nRefaites le quiz avant le {echance}.';
    expect(reperesDesFautes('mailRappel', corps)).toEqual([
      {
        debut: 45,
        fin: 54,
        nature: 'variable',
        ligne: 3,
        avant: 'Refaites le quiz avant le ',
        faute: '{echance}',
        apres: '.',
        suggestion: 'echeance',
      },
    ]);
  });

  it('coupent un extrait trop long de part et d’autre', () => {
    const corps = `${'a'.repeat(60)}{echance}${'b'.repeat(60)}`;
    const [repere] = reperesDesFautes('mailRappel', corps);
    expect(repere?.avant).toBe(`…${'a'.repeat(28)}`);
    expect(repere?.apres).toBe(`${'b'.repeat(28)}…`);
  });

  it('une accolade isolée n’a pas de suggestion, une variable d’un autre mail non plus', () => {
    expect(reperesDesFautes('mail', 'Bonjour {')[0]).toMatchObject({ nature: 'accolade', faute: '{', suggestion: null });
    expect(reperesDesFautes('mail', 'Avant le {echeance}')[0]).toMatchObject({ suggestion: null });
  });

  it('une variable mal fermée donne un seul repère, avec l’extrait complet', () => {
    expect(reperesDesFautes('mail', 'Bonjour,\nMerci {prenom, votre score } !')).toEqual([
      {
        debut: 15,
        fin: 37,
        nature: 'accolade',
        ligne: 2,
        avant: 'Merci ',
        faute: '{prenom, votre score }',
        apres: ' !',
        suggestion: null,
      },
    ]);
  });
});

describe('Les fautes des plans, situées', () => {
  it('pointent chaque variable et chaque accolade, sans jamais proposer de remplacement', () => {
    const plan = '# Cette semaine\n- Relire la fiche, {prenom}\n- Contacter { la référente';
    expect(reperesDuPlan(plan)).toEqual([
      expect.objectContaining({ ligne: 2, faute: '{prenom}', nature: 'variable', suggestion: null }),
      expect.objectContaining({ ligne: 3, faute: '{', nature: 'accolade', suggestion: null }),
    ]);
  });

  it('un plan bien écrit, même à moitié tapé, n’a aucun repère', () => {
    expect(reperesDuPlan('# \n\n- ')).toEqual([]);
  });
});

describe('La variable voulue', () => {
  it('lit à travers les accents, la casse, les espaces et deux fautes de frappe', () => {
    expect(variableVoulue('prénom', VARIABLES_RAPPEL)).toBe('prenom');
    expect(variableVoulue(' Prenom ', VARIABLES_RAPPEL)).toBe('prenom');
    expect(variableVoulue('echance', VARIABLES_RAPPEL)).toBe('echeance');
    expect(variableVoulue('échéance', VARIABLES_RAPPEL)).toBe('echeance');
    expect(variableVoulue('ouvertele', VARIABLES_RAPPORT)).toBe('ouverteLe');
  });

  it('ne devine pas : rien de proche, un nom trop court, ou une variable propre à un autre mail', () => {
    expect(variableVoulue('', VARIABLES_RAPPEL)).toBeNull();
    expect(variableVoulue('xyz', VARIABLES_RAPPEL)).toBeNull();
    expect(variableVoulue('telephone', VARIABLES_RAPPEL)).toBeNull();
    expect(variableVoulue('prenom', VARIABLES_RAPPORT)).toBeNull();
  });
});

describe('Insérer une variable', () => {
  it('au curseur, ou à la place de la sélection, et place le curseur après elle', () => {
    expect(insererVariable('Bonjour ,', 8, 8, 'prenom')).toEqual({ texte: 'Bonjour {prenom},', curseur: 16 });
    expect(insererVariable('Bonjour Justine,', 8, 15, 'prenom')).toEqual({ texte: 'Bonjour {prenom},', curseur: 16 });
    expect(insererVariable('', 3, 9, 'nom')).toEqual({ texte: '{nom}', curseur: 5 });
  });

  it('chaque variable a sa description', () => {
    for (const nom of [...VARIABLES_RAPPEL, ...VARIABLES_RAPPORT]) {
      expect(DESCRIPTIONS_VARIABLES[nom].length).toBeGreaterThan(0);
    }
  });
});

describe('Lire un nombre tapé', () => {
  it('rend null pour un champ vide, et le nombre tel qu’il est tapé, sans l’ajuster', () => {
    expect(lireNombre('  ')).toEqual({ valeur: null });
    expect(lireNombre('15')).toEqual({ valeur: 15 });
    expect(lireNombre('2,5')).toEqual({ valeur: 2.5 });
    expect(lireNombre('-1')).toEqual({ valeur: -1 });
    expect(lireNombre('0')).toEqual({ valeur: 0 });
  });

  it('dit illisible ce qui n’est pas un nombre, plutôt que d’en faire un champ vide', () => {
    for (const saisie of ['quinze', '15 j', '1e3', '1.2.3', '--1']) expect(lireNombre(saisie)).toEqual({ illisible: true });
  });
});
