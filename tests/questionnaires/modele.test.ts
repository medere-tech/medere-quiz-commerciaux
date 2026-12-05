import { describe, expect, it } from 'vitest';

import {
  DELAI_RATTRAPAGE_PROPOSE,
  RAPPEL_AVANT_ECHEANCE_PROPOSE,
  SEUIL_PAR_DEFAUT,
  VARIABLES_MAIL,
  VARIABLES_RAPPORT,
  MODELE_RAPPORT_PAR_DEFAUT,
  corriger,
  estDateIso,
  fautesDEcriture,
  fautesDuPlan,
  problemesAvantOuverture,
  problemesDEcritureDesMails,
  problemesDEcritureDuBrouillon,
  variablesDuMail,
  variablesInconnues,
  type ContenuEdition,
  type QuestionQuestionnaire,
} from '@/lib/questionnaires/modele';
import { NATURES_PLAN, type NaturePlan } from '@/lib/questionnaires/plan';

/** Le plan de réussite de Justine (§13.11), tel qu'elle le tape. */
const PLAN_REUSSITE = [
  'Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous.',
  '',
  '# Cette semaine',
  '- Relire la fiche réflexe',
  '- Repérer la personne référente',
  '',
  "# D'ici un mois",
  "- Partager un repère en réunion d'équipe",
  '',
  "# Toute l'année",
  '- Signaler toute situation préoccupante',
].join('\n');

const PLAN_CONSOLIDATION = [
  'Vous avez de bonnes bases et quelques repères à consolider.',
  '',
  '# Cette semaine',
  '- Relire le livret',
  '- Contacter la référente',
].join('\n');

function question(remplacements: Partial<QuestionQuestionnaire> = {}): QuestionQuestionnaire {
  return {
    id: 'q1',
    type: 'choixUnique',
    enonce: 'Que faire face à un propos sexiste ?',
    options: [
      { id: 'a', libelle: 'Ne rien dire' },
      { id: 'b', libelle: 'Le signaler' },
    ],
    bonnesReponses: ['b'],
    explication: 'Le signalement est la seule réponse conforme.',
    ...remplacements,
  };
}

function contenu(remplacements: Partial<ContenuEdition> = {}): ContenuEdition {
  return {
    titre: 'Violences sexistes et sexuelles, handicap',
    description: 'Questionnaire annuel.',
    questions: [question()],
    seuil: SEUIL_PAR_DEFAUT,
    plansAction: { reussite: PLAN_REUSSITE, consolidation: PLAN_CONSOLIDATION },
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}, vous avez obtenu {score}.' },
    mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Bonjour {prenom}, refaites-le avant le {echeance}.' },
    mailRapport: {
      objet: 'Rapport : {questionnaire}',
      corps: 'Concernés : {concernes}\nTerminés : {termines} ({pourcentageTermines})\n{lien}',
    },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
    ...remplacements,
  };
}

/** `total` questions à choix unique, avec les réponses justes de chacune. */
function lot(total: number): { questions: QuestionQuestionnaire[]; justes: Record<string, string[]> } {
  const questions = Array.from({ length: total }, (_, i) => question({ id: `q${i}` }));
  const justes = Object.fromEntries(questions.map((q) => [q.id, ['b']]));
  return { questions, justes };
}

function champs(c: ContenuEdition): string[] {
  return problemesAvantOuverture(c).map((p) => p.champ);
}

describe('Constantes', () => {
  it('le seuil par défaut est 90 et les variables sont fermées', () => {
    expect(SEUIL_PAR_DEFAUT).toBe(90);
    expect([...VARIABLES_MAIL]).toEqual(['prenom', 'nom', 'questionnaire', 'score', 'seuil', 'date']);
  });

  it('le brouillon neuf propose un délai de 15 jours et un rappel 5 jours avant l’échéance (§13.10)', () => {
    expect(DELAI_RATTRAPAGE_PROPOSE).toBe(15);
    expect(RAPPEL_AVANT_ECHEANCE_PROPOSE).toBe(5);
  });
});

describe('corriger', () => {
  it('9 bonnes sur 10 au seuil 90 : 90 %, réussi', () => {
    const { questions, justes } = lot(10);
    justes.q9 = ['a'];
    const r = corriger(questions, justes, 90);
    expect(r).toMatchObject({ bonnes: 9, total: 10, pourcentage: 90, reussi: true });
  });

  /** `bonnes` justes sur `total`, au seuil `seuil`. */
  function score(bonnes: number, total: number, seuil = 90) {
    const { questions, justes } = lot(total);
    for (let i = bonnes; i < total; i += 1) justes[`q${i}`] = ['a'];
    return corriger(questions, justes, seuil);
  }

  it('le seuil se compare exactement, sans arrondi (§13.11)', () => {
    expect(score(9, 10)).toMatchObject({ pourcentage: 90, reussi: true });
    // 89,66 % : sous le seuil, et affiché 89 %. Il réussissait, affiché 90 %, quand l'arrondi décidait.
    expect(score(26, 29)).toMatchObject({ bonnes: 26, total: 29, pourcentage: 89, reussi: false });
    // 89,74 %, même cas.
    expect(score(35, 39)).toMatchObject({ pourcentage: 89, reussi: false });
    expect(score(14, 15)).toMatchObject({ pourcentage: 93, reussi: true });
    expect(score(13, 15)).toMatchObject({ pourcentage: 86, reussi: false });
    // Pile sur le seuil : atteint.
    expect(score(27, 30)).toMatchObject({ pourcentage: 90, reussi: true });
    expect(score(2, 3, 67).reussi).toBe(false);
    expect(score(2, 3, 66).reussi).toBe(true);
  });

  it('le pourcentage affiché est tronqué : il ne contredit jamais la réussite', () => {
    expect(score(29, 50).pourcentage).toBe(58);
    expect(score(2, 3).pourcentage).toBe(66);
    expect(score(1, 3).pourcentage).toBe(33);
    for (let total = 1; total <= 40; total += 1) {
      for (let bonnes = 0; bonnes <= total; bonnes += 1) {
        for (const seuil of [0, 50, 67, 80, 90, 100]) {
          const r = score(bonnes, total, seuil);
          expect(r.pourcentage >= seuil, `${bonnes}/${total} au seuil ${seuil}`).toBe(r.reussi);
        }
      }
    }
  });

  it('8 sur 10 : 80 %, non réussi', () => {
    const { questions, justes } = lot(10);
    justes.q8 = ['a'];
    justes.q9 = ['a'];
    const r = corriger(questions, justes, 90);
    expect(r).toMatchObject({ bonnes: 8, pourcentage: 80, reussi: false });
  });

  it('2 sur 3 : tronqué à 66', () => {
    const { questions, justes } = lot(3);
    justes.q2 = ['a'];
    expect(corriger(questions, justes, 90).pourcentage).toBe(66);
  });

  it('une question absente des réponses est fausse, sans option choisie', () => {
    const { questions } = lot(1);
    const r = corriger(questions, {}, 90);
    expect(r.correction).toEqual([{ questionId: 'q0', optionsChoisies: [], correcte: false }]);
    expect(r.bonnes).toBe(0);
  });

  it("choix multiple : ensemble exact, dans n'importe quel ordre, dédupliqué", () => {
    const q = question({
      id: 'm',
      type: 'choixMultiple',
      options: [
        { id: 'a', libelle: 'A' },
        { id: 'b', libelle: 'B' },
        { id: 'c', libelle: 'C' },
      ],
      bonnesReponses: ['a', 'c'],
    });
    const verdict = (choix: string[]) => corriger([q], { m: choix }, 90).correction[0]!;
    expect(verdict(['a']).correcte).toBe(false);
    expect(verdict(['a', 'b', 'c']).correcte).toBe(false);
    expect(verdict(['c', 'a']).correcte).toBe(true);
    expect(verdict(['a', 'a', 'c']).correcte).toBe(true);
    expect(verdict(['a', 'a', 'c']).optionsChoisies).toEqual(['a', 'c']);
  });

  it('zéro question : 0 %, non réussi, sans diviser par zéro', () => {
    expect(corriger([], {}, 0)).toEqual({
      correction: [],
      bonnes: 0,
      total: 0,
      pourcentage: 0,
      reussi: false,
    });
  });

  it('un seuil à 0 est atteint par un score nul sur un questionnaire non vide', () => {
    const { questions } = lot(2);
    expect(corriger(questions, {}, 0).reussi).toBe(true);
  });

  it('ouvre et corrige le format de Justine : choix unique, quatre options, une seule bonne réponse', () => {
    const options = [
      { id: 'a', libelle: 'Ne rien dire' },
      { id: 'b', libelle: 'En parler à la personne référente' },
      { id: 'c', libelle: 'Attendre une seconde fois' },
      { id: 'd', libelle: 'En parler entre collègues seulement' },
    ];
    const questions = Array.from({ length: 10 }, (_, i) =>
      question({ id: `j${i}`, type: 'choixUnique', options, bonnesReponses: ['b'] }),
    );
    expect(problemesAvantOuverture(contenu({ questions }))).toEqual([]);

    const reponses = Object.fromEntries(questions.map((q) => [q.id, ['b']]));
    reponses.j9 = ['d'];
    const r = corriger(questions, reponses, 90);
    expect(r).toMatchObject({ bonnes: 9, total: 10, pourcentage: 90, reussi: true });
    expect(r.correction[9]).toEqual({ questionId: 'j9', optionsChoisies: ['d'], correcte: false });

    // Une seule bonne réponse : deux désignées bloquent l'ouverture.
    const deux = [{ ...questions[0]!, bonnesReponses: ['a', 'b'] }];
    expect(champs(contenu({ questions: deux }))).toEqual(['questions.0.bonnesReponses']);
  });
});

describe('problemesAvantOuverture', () => {
  it('un contenu complet ne rend aucun problème', () => {
    expect(problemesAvantOuverture(contenu())).toEqual([]);
  });

  it('signale zéro question', () => {
    expect(champs(contenu({ questions: [] }))).toContain('questions');
  });

  it('signale un vrai/faux à trois options', () => {
    const q = question({
      type: 'vf',
      options: [
        { id: 'vrai', libelle: 'Vrai' },
        { id: 'faux', libelle: 'Faux' },
        { id: 'peutetre', libelle: 'Peut-être' },
      ],
      bonnesReponses: ['vrai'],
    });
    const p = problemesAvantOuverture(contenu({ questions: [q] }));
    expect(p.map((x) => x.champ)).toContain('questions.0.options');
    expect(p[0]?.message).toContain('La question 1');
  });

  it('signale un choix unique à deux bonnes réponses', () => {
    const q = question({ bonnesReponses: ['a', 'b'] });
    expect(champs(contenu({ questions: [q] }))).toContain('questions.0.bonnesReponses');
  });

  it("signale une bonne réponse qui n'est pas une option", () => {
    const q = question({ bonnesReponses: ['zzz'] });
    expect(champs(contenu({ questions: [q] }))).toContain('questions.0.bonnesReponses');
  });

  it('signale une explication vide', () => {
    const vide = question({ explication: '   ' });
    const p = problemesAvantOuverture(
      contenu({ questions: [question({ id: 'q1' }), question({ id: 'q2' }), { ...vide, id: 'q3' }] }),
    );
    const explication = p.find((x) => x.champ === 'questions.2.explication');
    expect(explication?.message).toBe("La question 3 n'a pas d'explication.");
  });

  it('signale un seuil hors de 1 à 100', () => {
    expect(champs(contenu({ seuil: 101 }))).toContain('seuil');
    expect(champs(contenu({ seuil: -1 }))).toContain('seuil');
    expect(champs(contenu({ seuil: Number.NaN }))).toContain('seuil');
    expect(champs(contenu({ seuil: 90.5 }))).toContain('seuil');
    expect(champs(contenu({ seuil: 89.5 }))).toContain('seuil');
    expect(problemesAvantOuverture(contenu({ seuil: 90.5 }))[0]?.message).toBe(
      'Le seuil doit être un nombre entier entre 1 et 100.',
    );
    // À 0, tout le monde réussirait, même sans une seule bonne réponse.
    expect(champs(contenu({ seuil: 0 }))).toContain('seuil');
    expect(problemesAvantOuverture(contenu({ seuil: 0 }))[0]?.message).toBe(
      'Le seuil doit être un nombre entier entre 1 et 100.',
    );
    expect(champs(contenu({ seuil: 1 }))).not.toContain('seuil');
    expect(champs(contenu({ seuil: 100 }))).not.toContain('seuil');
  });

  it('signale un objet de mail vide', () => {
    expect(champs(contenu({ mail: { objet: '', corps: 'Bonjour' } }))).toContain('mail.objet');
  });

  it('signale un corps de mail vide', () => {
    expect(champs(contenu({ mail: { objet: 'Objet', corps: '' } }))).toContain('mail.corps');
  });

  it('signale une variable inconnue dans le corps, et la liste des variables', () => {
    const p = problemesAvantOuverture(
      contenu({ mail: { objet: 'Objet', corps: 'Vous devez {montant} euros.' } }),
    );
    const probleme = p.find((x) => x.champ === 'mail.corps');
    expect(probleme?.message).toContain('Variable inconnue : {montant}.');
    expect(probleme?.message).toContain('Variables disponibles : {prenom}, {nom}');
  });

  it("signale aussi une variable inconnue dans l'objet", () => {
    const p = problemesAvantOuverture(contenu({ mail: { objet: '{montant}', corps: 'Bonjour' } }));
    expect(p.map((x) => x.champ)).toContain('mail.objet');
  });

  it.each(['{prénom}', '{ prenom }', '{}', '{score %}'])('refuse la variable mal écrite %s', (v) => {
    const p = problemesAvantOuverture(contenu({ mail: { objet: 'Objet', corps: `Bonjour ${v}` } }));
    expect(p.map((x) => x.champ)).toEqual(['mail.corps']);
    expect(p[0]?.message).toContain(`Variable inconnue : ${v}.`);
  });

  it.each([
    ['Bonjour {prenom,', 'accolade ouvrante jamais fermée'],
    ['Bonjour {{prenom}}', 'accolades doublées'],
    ['Bonjour prenom}', 'accolade fermante seule'],
    ['{prenom} } {score}', 'accolade fermante entre deux variables connues'],
  ])('refuse %s dans le corps (%s)', (corps) => {
    const p = problemesAvantOuverture(contenu({ mail: { objet: 'Objet', corps } }));
    expect(p).toEqual([
      {
        champ: 'mail.corps',
        message: "Accolade isolée dans le corps du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });

  it('refuse {echeance} dans le mail de fin, en disant pourquoi', () => {
    const p = problemesAvantOuverture(
      contenu({ mail: { objet: 'Objet', corps: 'Refaites-le avant le {echeance}.' } }),
    );
    expect(p).toEqual([
      {
        champ: 'mail.corps',
        message:
          "La variable {echeance} n'existe que dans le rappel : le mail de fin part avant qu'il y ait une " +
          'échéance. Retirez-la de ce mail.',
      },
    ]);
  });

  it("refuse une accolade isolée dans l'objet", () => {
    const p = problemesAvantOuverture(contenu({ mail: { objet: 'Résultat {questionnaire', corps: 'Bonjour' } }));
    expect(p).toEqual([
      {
        champ: 'mail.objet',
        message: "Accolade isolée dans l'objet du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });

  it('signale une bonne réponse citée deux fois', () => {
    const p = problemesAvantOuverture(contenu({ questions: [question({ bonnesReponses: ['b', 'b'] })] }));
    expect(p).toEqual([
      { champ: 'questions.0.bonnesReponses', message: 'La question 1 cite deux fois la même bonne réponse.' },
    ]);
  });

  it("sépare une option sans libellé (auteur) d'un identifiant en double (éditeur)", () => {
    const sansLibelle = question({
      options: [
        { id: 'a', libelle: ' ' },
        { id: 'b', libelle: 'B' },
      ],
    });
    expect(problemesAvantOuverture(contenu({ questions: [sansLibelle] })).map((x) => x.message)).toEqual([
      'La question 1 a une option sans libellé.',
    ]);

    const doublon = question({
      options: [
        { id: 'b', libelle: 'A' },
        { id: 'b', libelle: 'B' },
      ],
    });
    expect(problemesAvantOuverture(contenu({ questions: [doublon] })).map((x) => x.message)).toEqual([
      "La question 1 est mal formée (identifiant d'option en double). Rechargez l'éditeur ; si cela persiste, signalez-le.",
    ]);
  });

  it('signale un titre vide, un énoncé vide, une option vide et des identifiants en double', () => {
    const q = question({
      enonce: '',
      options: [
        { id: 'a', libelle: '' },
        { id: 'a', libelle: 'B' },
      ],
    });
    const c = champs(contenu({ titre: '', questions: [q, question({ id: 'q1' })] }));
    expect(c).toContain('titre');
    expect(c).toContain('questions.0.enonce');
    expect(c).toContain('questions.0.options');
    expect(c).toContain('questions.1.id');
  });
});

describe('variablesInconnues', () => {
  it("rend les variables hors liste, sans doublon, dans l'ordre", () => {
    expect(variablesInconnues('{prenom} {montant} {score} {montant} {autre}')).toEqual(['montant', 'autre']);
  });

  it.each(['{prénom}', '{ prenom }', '{}', '{score %}'])('rend la variable mal écrite %s', (v) => {
    expect(variablesInconnues(`Bonjour ${v}`)).toEqual([v.slice(1, -1)]);
  });

  it('ne rend rien pour un texte sans variable', () => {
    expect(variablesInconnues('Bonjour')).toEqual([]);
  });
});

describe('problemesAvantOuverture, le rappel à l’échéance', () => {
  it('accepte toutes les variables du mail de fin, plus {echeance}', () => {
    const corps = '{prenom} {nom} {questionnaire} {score} {seuil} {date} {echeance}';
    expect(problemesAvantOuverture(contenu({ mailRappel: { objet: 'Avant le {echeance}', corps } }))).toEqual([]);
  });

  it('un rappel vide bloque l’ouverture, objet comme corps', () => {
    expect(champs(contenu({ mailRappel: { objet: '', corps: 'Bonjour' } }))).toEqual(['mailRappel.objet']);
    expect(champs(contenu({ mailRappel: { objet: 'Rappel', corps: '  ' } }))).toEqual(['mailRappel.corps']);
    const p = problemesAvantOuverture(contenu({ mailRappel: { objet: '', corps: '' } }));
    expect(p.map((x) => x.champ)).toEqual(['mailRappel.objet', 'mailRappel.corps']);
    expect(p[0]?.message).toMatch(/^L'objet du rappel est vide/);
  });

  it('refuse une variable inconnue, en listant celles du rappel', () => {
    const p = problemesAvantOuverture(contenu({ mailRappel: { objet: 'Rappel', corps: 'Payez {montant}.' } }));
    expect(p).toEqual([
      {
        champ: 'mailRappel.corps',
        message:
          'Variable inconnue : {montant}. Variables disponibles : {prenom}, {nom}, {questionnaire}, {score}, ' +
          '{seuil}, {date}, {echeance}.',
      },
    ]);
  });

  it('refuse une accolade isolée, avec le même message que le mail de fin', () => {
    const p = problemesAvantOuverture(contenu({ mailRappel: { objet: 'Avant le {echeance', corps: 'Bonjour' } }));
    expect(p).toEqual([
      {
        champ: 'mailRappel.objet',
        message: "Accolade isolée dans l'objet du rappel : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });
});

describe('problemesAvantOuverture, le rapport d’état à la qualité', () => {
  const rapport = (objet: string, corps: string) => contenu({ mailRapport: { objet, corps } });

  it('accepte les onze variables, et elles seules', () => {
    const toutes =
      '{questionnaire} {ouverteLe} {cloturePrevue} {concernes} {termines} {pourcentageTermines} ' +
      '{reussisPremierPassage} {enRattrapage} {delaiDepasse} {pasCommence} {lien}';
    expect([...VARIABLES_RAPPORT]).toHaveLength(11);
    expect(problemesAvantOuverture(rapport(toutes, toutes))).toEqual([]);
  });

  it.each(['prenom', 'nom', 'score', 'seuil', 'echeance'])('refuse {%s}, propre à un salarié, et le dit', (nom) => {
    expect(problemesAvantOuverture(rapport('Rapport', `Bonjour {${nom}}`))).toEqual([
      {
        champ: 'mailRapport.corps',
        message:
          `La variable {${nom}} est propre à un salarié : le rapport d'état part à la qualité et ne nomme ` +
          'personne. Retirez-la : il ne donne que des chiffres et des dates.',
      },
    ]);
  });

  it('refuse {liste} et {nombre}, qui n’existent plus, en listant les variables du rapport', () => {
    expect(problemesAvantOuverture(rapport('Délais {nombre}', '{liste}'))).toEqual([
      {
        champ: 'mailRapport.objet',
        message:
          'Variable inconnue : {nombre}. Variables disponibles : {questionnaire}, {ouverteLe}, {cloturePrevue}, ' +
          '{concernes}, {termines}, {pourcentageTermines}, {reussisPremierPassage}, {enRattrapage}, ' +
          '{delaiDepasse}, {pasCommence}, {lien}.',
      },
      {
        champ: 'mailRapport.corps',
        message:
          'Variable inconnue : {liste}. Variables disponibles : {questionnaire}, {ouverteLe}, {cloturePrevue}, ' +
          '{concernes}, {termines}, {pourcentageTermines}, {reussisPremierPassage}, {enRattrapage}, ' +
          '{delaiDepasse}, {pasCommence}, {lien}.',
      },
    ]);
  });

  it('refuse une accolade isolée, avec le même message que les autres mails', () => {
    expect(problemesAvantOuverture(rapport('Rapport', '{concernes} {termines'))).toEqual([
      {
        champ: 'mailRapport.corps',
        message:
          "Accolade isolée dans le corps du rapport d'état : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });

  it('le modèle par défaut passe la validation, présente des lignes « libellé : n » et dit l’effectif déclaré', () => {
    expect(problemesAvantOuverture(contenu({ mailRapport: { ...MODELE_RAPPORT_PAR_DEFAUT } }))).toEqual([]);
    expect(MODELE_RAPPORT_PAR_DEFAUT.corps).toContain('(effectif déclaré par la qualité) : {concernes}');
    expect(MODELE_RAPPORT_PAR_DEFAUT.corps).toContain('Dont délai dépassé : {delaiDepasse}');
    expect(MODELE_RAPPORT_PAR_DEFAUT.corps).toContain('{lien}');
    expect(`${MODELE_RAPPORT_PAR_DEFAUT.objet} ${MODELE_RAPPORT_PAR_DEFAUT.corps}`).not.toContain('(s)');
  });

  it('un rapport vide bloque l’ouverture, objet comme corps', () => {
    const p = problemesAvantOuverture(rapport('', ' '));
    expect(p.map((x) => x.champ)).toEqual(['mailRapport.objet', 'mailRapport.corps']);
    expect(p[0]?.message).toBe("L'objet du rapport d'état est vide : il part à la qualité chaque lundi, puis à la clôture.");
  });

  it('les variables du rapport restent refusées dans le mail de fin et le rappel', () => {
    expect(
      champs(
        contenu({
          mail: { objet: 'R', corps: '{concernes}' },
          mailRappel: { objet: '{lien}', corps: 'Bonjour' },
        }),
      ),
    ).toEqual(['mail.corps', 'mailRappel.objet']);
  });
});

describe('problemesAvantOuverture, l’effectif concerné et la clôture prévue', () => {
  const MESSAGE_EFFECTIF =
    "L'effectif concerné est obligatoire : un nombre entier d'au moins 1, celui des salariés à qui " +
    "s'adresse le questionnaire. Le rapport d'état en déduit ceux qui n'ont pas commencé.";

  it.each([null, 0, -3, 2.5, Number.NaN])('un effectif %s bloque l’ouverture', (effectifConcerne) => {
    expect(problemesAvantOuverture(contenu({ effectifConcerne }))).toEqual([
      { champ: 'effectifConcerne', message: MESSAGE_EFFECTIF },
    ]);
  });

  it('un effectif de 1 suffit', () => {
    expect(problemesAvantOuverture(contenu({ effectifConcerne: 1 }))).toEqual([]);
  });

  it('la clôture prévue est facultative, et une date valable passe', () => {
    expect(problemesAvantOuverture(contenu({ cloturePrevueLe: null }))).toEqual([]);
    expect(problemesAvantOuverture(contenu({ cloturePrevueLe: '2026-12-31' }))).toEqual([]);
  });

  it.each(['2026-02-30', '2026-13-01', '31/12/2026', '2026-1-5', ''])(
    'une clôture prévue mal formée (%s) bloque l’ouverture',
    (cloturePrevueLe) => {
      expect(problemesAvantOuverture(contenu({ cloturePrevueLe }))).toEqual([
        {
          champ: 'cloturePrevueLe',
          message: 'La clôture prévue doit être une date au format AAAA-MM-JJ, ou rester vide.',
        },
      ]);
    },
  );

  it('estDateIso suit le calendrier, années bissextiles comprises', () => {
    expect(estDateIso('2028-02-29')).toBe(true);
    expect(estDateIso('2026-02-29')).toBe(false);
    expect(estDateIso(20261231)).toBe(false);
  });
});

describe('problemesAvantOuverture, le délai de rattrapage et le rappel (§13.10)', () => {
  const reglages = (delaiRattrapageJours: number | null, rappelAvantEcheanceJours: number | null) =>
    problemesAvantOuverture(contenu({ delaiRattrapageJours, rappelAvantEcheanceJours }));

  it.each([
    [15, 5],
    [30, 5],
    [15, 1],
    [2, 1],
  ])('un délai de %s jours et un rappel %s jours avant passent', (delai, rappel) => {
    expect(reglages(delai, rappel)).toEqual([]);
  });

  it.each([
    [0, '0'],
    [-3, '-3'],
    [2.5, '2.5'],
    [Number.NaN, 'NaN'],
  ])('un délai de %s bloque l’ouverture, et le message dit pourquoi', (delai, ecrit) => {
    // Le rappel n'est pas comparé à un délai qui n'en est pas un : un seul refus.
    expect(reglages(delai, 5)).toEqual([
      {
        champ: 'delaiRattrapageJours',
        message: `Le délai de rattrapage doit être un nombre entier de jours, d'au moins 1 : ${ecrit} ne l'est pas.`,
      },
    ]);
  });

  it.each([
    [-1, '-1'],
    [2.5, '2.5'],
  ])('un rappel de %s bloque l’ouverture, et le message dit pourquoi', (rappel, ecrit) => {
    expect(reglages(15, rappel)).toEqual([
      {
        champ: 'rappelAvantEcheanceJours',
        message: `Le rappel doit être un nombre entier de jours avant l'échéance, d'au moins 1 : ${ecrit} ne l'est pas.`,
      },
    ]);
  });

  it('un rappel à 0 bloque l’ouverture : il arriverait après l’échéance ; à 1, il passe', () => {
    expect(reglages(15, 0)).toEqual([
      {
        champ: 'rappelAvantEcheanceJours',
        message: "Le rappel doit partir au moins un jour avant l'échéance : à 0, il arriverait après elle.",
      },
    ]);
    expect(reglages(15, 1)).toEqual([]);
  });

  it('un délai d’un jour ne laisse place à aucun rappel : 1 jour avant 1 jour, c’est le jour de l’échec', () => {
    expect(reglages(1, 1).map((probleme) => probleme.champ)).toEqual(['rappelAvantEcheanceJours']);
  });

  it('un délai de 365 jours passe ; 366 bloque l’ouverture, sans être ramené à 365', () => {
    expect(reglages(365, 5)).toEqual([]);
    expect(reglages(366, 5)).toEqual([
      {
        champ: 'delaiRattrapageJours',
        message:
          "Le délai de rattrapage ne peut pas dépasser 365 jours : 366 jours, c'est sans doute une faute de frappe. " +
          "Il ne changera plus une fois l'édition ouverte.",
      },
    ]);
  });

  it('un rappel égal au délai bloque l’ouverture : ce serait le jour même de l’échec', () => {
    expect(reglages(15, 15)).toEqual([
      {
        champ: 'rappelAvantEcheanceJours',
        message:
          "Le rappel doit partir avant l'échéance : 15 jours avant un délai de 15 jours, ce serait le jour même de l'échec.",
      },
    ]);
  });

  it('un rappel supérieur au délai bloque l’ouverture, sans être ramené au délai', () => {
    expect(reglages(15, 20)).toEqual([
      {
        champ: 'rappelAvantEcheanceJours',
        message:
          "Le rappel doit partir avant l'échéance : 20 jours avant un délai de 15 jours, ce serait avant même " +
          "l'échec. Choisissez moins de jours que le délai.",
      },
    ]);
  });

  it('un délai et un rappel absents bloquent l’ouverture, chacun avec son message', () => {
    expect(reglages(null, null)).toEqual([
      {
        champ: 'delaiRattrapageJours',
        message:
          "Le délai de rattrapage est obligatoire : c'est le nombre de jours laissés à un salarié pour refaire " +
          'le questionnaire après un échec.',
      },
      {
        champ: 'rappelAvantEcheanceJours',
        message:
          "Le rappel est obligatoire : c'est le nombre de jours avant l'échéance où il part, au moins 1.",
      },
    ]);
  });
});

describe('problemesAvantOuverture, les deux plans d’action (§13.11)', () => {
  /** Le contenu complet, un seul plan remplacé ; l'autre reste valable. */
  function avecPlan(nature: NaturePlan, texte: string): ContenuEdition {
    const plansAction = { reussite: PLAN_REUSSITE, consolidation: PLAN_CONSOLIDATION, [nature]: texte };
    return contenu({ plansAction });
  }

  const NOMS: Record<NaturePlan, string> = {
    reussite: 'Le plan de réussite',
    consolidation: 'Le plan de consolidation',
  };

  it('les deux plans de Justine passent', () => {
    expect(problemesAvantOuverture(contenu())).toEqual([]);
  });

  describe.each(NATURES_PLAN)('le plan %s', (nature) => {
    const champ = `plansAction.${nature}`;
    const messages = (texte: string) => problemesAvantOuverture(avecPlan(nature, texte));

    it('vide ou blanc : refusé, avec son propre message', () => {
      for (const texte of ['', '  \n \r\n ']) {
        const p = messages(texte);
        expect(p, JSON.stringify(texte)).toHaveLength(1);
        expect(p[0]?.champ).toBe(champ);
        expect(p[0]?.message.startsWith(`${NOMS[nature]} est obligatoire : il est remis aux salariés`)).toBe(true);
      }
    });

    it('une variable ou une accolade : refusé', () => {
      expect(messages('Bonjour {prenom}, relisez.')).toEqual([
        {
          champ,
          message: `${NOMS[nature]} ne peut pas contenir de variable comme {prenom} : l'écran n'en remplace aucune, elle s'afficherait telle quelle.`,
        },
      ]);
      for (const texte of ['Relisez le livret {', 'Relisez } le livret', '- Relire {le livret']) {
        expect(messages(texte), texte).toEqual([
          { champ, message: `${NOMS[nature]} ne peut pas contenir d'accolade : il s'affiche tel quel à l'écran.` },
        ]);
      }
    });

    it('un élément de liste vide : refusé, « - » seul compris', () => {
      for (const texte of ['# Cette semaine\n- Relire\n- ', '# Cette semaine\n-\n- Relire']) {
        expect(messages(texte), JSON.stringify(texte)).toEqual([
          {
            champ,
            message: `${NOMS[nature]} a un élément de liste vide : écrivez un texte après « - », ou retirez la ligne.`,
          },
        ]);
      }
    });

    it('un intertitre sans contenu sous lui : refusé, qu’il en suive un autre ou finisse le texte', () => {
      expect(messages('# Cette semaine\n# D’ici un mois\n- Partager')).toEqual([
        {
          champ,
          message:
            `${NOMS[nature]} a un intertitre sans contenu sous lui : « Cette semaine ». ` +
            'Ajoutez-y un paragraphe ou une liste, ou retirez-le.',
        },
      ]);
      expect(messages('Introduction.\n\n# Toute l’année\n\n')[0]?.message).toContain('« Toute l’année »');
      expect(messages('Introduction.\n#\nSuite.')).toEqual([
        { champ, message: `${NOMS[nature]} a un intertitre vide : écrivez un texte après « # », ou retirez la ligne.` },
      ]);
    });

    it('6 000 caractères passent, 6 001 sont refusés', () => {
      expect(messages('a'.repeat(6000))).toEqual([]);
      const p = messages('a'.repeat(6001));
      expect(p).toHaveLength(1);
      expect(p[0]?.champ).toBe(champ);
      expect(p[0]?.message).toMatch(/dépasse 6\s000 caractères \(6\s001\) : raccourcissez-le\.$/);
    });

    it('l’autre plan ne répond pas des défauts de celui-ci', () => {
      const autre = nature === 'reussite' ? 'plansAction.consolidation' : 'plansAction.reussite';
      expect(champs(avecPlan(nature, ''))).not.toContain(autre);
    });
  });
});

describe('L’écriture des mails : refusée dès l’enregistrement (2 décembre 2026)', () => {
  const mails = (miseAJour: Partial<Pick<ContenuEdition, 'mail' | 'mailRappel' | 'mailRapport'>> = {}) => ({
    mail: { objet: 'Votre résultat', corps: 'Bonjour {prenom}.' },
    mailRappel: { objet: 'Rappel', corps: 'Avant le {echeance}.' },
    mailRapport: { ...MODELE_RAPPORT_PAR_DEFAUT },
    ...miseAJour,
  });

  it('chaque mail a ses variables, et seulement elles', () => {
    expect(variablesDuMail('mail')).toEqual(['prenom', 'nom', 'questionnaire', 'score', 'seuil', 'date']);
    expect(variablesDuMail('mailRappel')).toEqual([...VARIABLES_MAIL, 'echeance']);
    expect(variablesDuMail('mailRapport')).toEqual(VARIABLES_RAPPORT);
    expect(variablesDuMail('mailRapport')).not.toContain('prenom');
  });

  it('un brouillon bien écrit, même incomplet, ne porte aucune faute : un mail vide n’en est pas une', () => {
    expect(problemesDEcritureDesMails(mails())).toEqual([]);
    expect(problemesDEcritureDesMails(mails({ mail: { objet: '', corps: '   ' } }))).toEqual([]);
  });

  it('nomme la variable mal tapée, avec la liste du mail en cause', () => {
    expect(problemesDEcritureDesMails(mails({ mailRappel: { objet: 'Rappel', corps: 'Avant le {echance}.' } }))).toEqual([
      {
        champ: 'mailRappel.corps',
        message:
          'Variable inconnue : {echance}. Variables disponibles : {prenom}, {nom}, {questionnaire}, {score}, ' +
          '{seuil}, {date}, {echeance}.',
      },
    ]);
  });

  it('refuse une variable valable dans le mauvais mail, objet compris, avec le message qui dit pourquoi', () => {
    const problemes = problemesDEcritureDesMails(
      mails({
        mail: { objet: 'Avant le {echeance}', corps: 'Bonjour.' },
        mailRapport: { objet: 'Rapport', corps: 'Bonjour {prenom}, {concernes} concernés.' },
      }),
    );
    expect(problemes.map((probleme) => probleme.champ)).toEqual(['mail.objet', 'mailRapport.corps']);
    expect(problemes[0]?.message).toContain("La variable {echeance} n'existe que dans le rappel");
    expect(problemes[1]?.message).toContain('La variable {prenom} est propre à un salarié');
  });

  it.each([
    ['une accolade seule', 'Bonjour { à vous'],
    ['une accolade fermante seule', 'Bonjour } à vous'],
    ['une accolade non fermée', 'Bonjour {prenom, à vous'],
    ['une accolade doublée', 'Bonjour {{prenom}}'],
    // Refermée plus loin par une autre : ce n'est pas une variable, et le message ne le prétend pas.
    ['une accolade non fermée, refermée plus loin', 'Bonjour {prenom, votre score } est là'],
    ['une accolade non fermée, refermée deux lignes plus bas', 'Bonjour {prenom\n\nVotre score }'],
  ])('%s : accolade isolée, sur le champ en cause', (_cas, corps) => {
    expect(problemesDEcritureDesMails(mails({ mail: { objet: 'Résultat', corps } }))).toEqual([
      {
        champ: 'mail.corps',
        message: "Accolade isolée dans le corps du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });

  it('dit les mêmes choses que l’ouverture, sur les mêmes champs', () => {
    const fautif = {
      ...mails({
        mail: { objet: 'Avant le {echeance} }', corps: '{prénom}' },
        mailRappel: { objet: '', corps: '{echance}' },
      }),
    };
    const complet = contenu(fautif);
    const aLOuverture = problemesAvantOuverture(complet).filter((probleme) => /^mail/.test(probleme.champ));
    // L'ouverture dit en plus que l'objet du rappel est vide ; l'enregistrement, non.
    expect(aLOuverture.filter((probleme) => probleme.champ !== 'mailRappel.objet')).toEqual(problemesDEcritureDesMails(fautif));
    expect(aLOuverture.map((probleme) => probleme.champ)).toContain('mailRappel.objet');
  });
});

describe('Où sont les fautes d’un mail', () => {
  it('chaque occurrence d’une variable que le mail n’a pas, et chaque accolade isolée, dans l’ordre du texte', () => {
    const texte = 'Le {echance} et {prenom} } puis {echance} {';
    expect(fautesDEcriture('mailRappel', texte)).toEqual([
      { debut: 3, fin: 12, nature: 'variable' },
      { debut: 25, fin: 26, nature: 'accolade' },
      { debut: 32, fin: 41, nature: 'variable' },
      { debut: 42, fin: 43, nature: 'accolade' },
    ]);
    expect(texte.slice(3, 12)).toBe('{echance}');
  });

  it('une variable d’un autre mail est une faute ici, et une accolade doublée n’en fait qu’une', () => {
    expect(fautesDEcriture('mail', '{echeance}')).toEqual([{ debut: 0, fin: 10, nature: 'variable' }]);
    expect(fautesDEcriture('mail', '{{prenom}}')).toEqual([{ debut: 0, fin: 10, nature: 'accolade' }]);
    expect(fautesDEcriture('mail', 'Bonjour {prenom}')).toEqual([]);
  });

  it('une variable mal fermée est une seule faute, de l’ouvrante à la fermante (3 décembre 2026)', () => {
    const texte = 'Merci {prenom, votre score } !';
    expect(fautesDEcriture('mail', texte)).toEqual([{ debut: 6, fin: 28, nature: 'accolade' }]);
    expect(texte.slice(6, 28)).toBe('{prenom, votre score }');
  });

  it('ne réunit ni par-dessus une ligne, ni une fermante suivie d’une ouvrante, ni par-dessus une autre faute', () => {
    expect(fautesDEcriture('mail', 'Bonjour {prenom\nVotre score }')).toEqual([
      { debut: 8, fin: 9, nature: 'accolade' },
      { debut: 28, fin: 29, nature: 'accolade' },
    ]);
    expect(fautesDEcriture('mail', 'a } b { c')).toEqual([
      { debut: 2, fin: 3, nature: 'accolade' },
      { debut: 6, fin: 7, nature: 'accolade' },
    ]);
    expect(fautesDEcriture('mail', '{ {echance} }')).toEqual([
      { debut: 0, fin: 1, nature: 'accolade' },
      { debut: 2, fin: 11, nature: 'variable' },
      { debut: 12, fin: 13, nature: 'accolade' },
    ]);
  });

  it('dans un plan, toute variable est une faute, même une que les mails connaissent', () => {
    expect(fautesDuPlan('Bonjour {prenom}, à {lien}')).toEqual([
      { debut: 8, fin: 16, nature: 'variable' },
      { debut: 20, fin: 26, nature: 'variable' },
    ]);
    expect(fautesDuPlan('# Cette semaine\n- Relire { la fiche }')).toEqual([{ debut: 25, fin: 37, nature: 'variable' }]);
    expect(fautesDuPlan('# Cette semaine\n- Relire { la fiche, puis }')).toEqual([{ debut: 25, fin: 43, nature: 'accolade' }]);
    expect(fautesDuPlan(PLAN_REUSSITE)).toEqual([]);
  });
});

describe('L’écriture des plans : refusée dès l’enregistrement (3 décembre 2026)', () => {
  const brouillon = (plansAction: { reussite: string; consolidation: string }) => contenu({ plansAction });

  it('un plan vide ou à moitié tapé s’enregistre : il est incomplet, pas mal écrit', () => {
    expect(problemesDEcritureDuBrouillon(brouillon({ reussite: '', consolidation: '   ' }))).toEqual([]);
    expect(problemesDEcritureDuBrouillon(brouillon({ reussite: '# \n\n- ', consolidation: '# Cette semaine' }))).toEqual([]);
  });

  it('refuse une variable et une accolade, chacune sur son plan, avec le message de l’ouverture', () => {
    const fautif = brouillon({ reussite: 'Bravo {prenom} !', consolidation: 'Relisez { la fiche' });
    const problemes = problemesDEcritureDuBrouillon(fautif);
    expect(problemes).toEqual([
      {
        champ: 'plansAction.reussite',
        message:
          "Le plan de réussite ne peut pas contenir de variable comme {prenom} : l'écran n'en remplace aucune, " +
          "elle s'afficherait telle quelle.",
      },
      {
        champ: 'plansAction.consolidation',
        message: "Le plan de consolidation ne peut pas contenir d'accolade : il s'affiche tel quel à l'écran.",
      },
    ]);
    const aLOuverture = problemesAvantOuverture(fautif).filter((probleme) => probleme.champ.startsWith('plansAction'));
    expect(aLOuverture).toEqual(problemes);
  });

  it('réunit les fautes des mails et celles des plans', () => {
    const fautif = contenu({
      mail: { objet: 'Résultat', corps: 'Avant le {echance}' },
      plansAction: { reussite: '{prenom}', consolidation: PLAN_CONSOLIDATION },
    });
    expect(problemesDEcritureDuBrouillon(fautif).map((probleme) => probleme.champ)).toEqual([
      'mail.corps',
      'plansAction.reussite',
    ]);
  });
});
