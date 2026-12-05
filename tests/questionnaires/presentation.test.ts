import { describe, expect, it } from 'vitest';

import type { EtatMail } from '@/lib/questionnaires/envoi';
import { bonnesRequises, corriger, estReussi } from '@/lib/questionnaires/modele';
import {
  correctionAffichee,
  ecranEdition,
  enjeuxDeTerminer,
  enTeteScore,
  invitationARefaire,
  issueQuestion,
  ligneMail,
  optionsCorrigees,
  phraseIssue,
  questionsARetravailler,
  estSansReponse,
  heureParis,
  instantParis,
  jourParis,
  ligneAccueil,
  lignesHistorique,
  lignesRecapitulatif,
  optionsManquees,
  paragraphesDe,
  phraseMail,
  phraseRecapitulatif,
  phraseSansReponse,
  pluriel,
  positionsSansReponse,
  premiereSansReponse,
  reglesIntroduction,
  repereQuestion,
  type VueALEcran,
} from '@/lib/questionnaires/presentation';

/**
 * Ce que les écrans du salarié disent. Valeurs écrites en dur : un test qui
 * recalculerait l'attendu par la même formule ne garderait rien.
 */

const OPTIONS = [
  { id: 'a', libelle: 'Le référent harcèlement' },
  { id: 'b', libelle: 'Les ressources humaines' },
  { id: 'c', libelle: 'Le médecin du travail' },
  { id: 'd', libelle: 'Personne' },
];

describe('optionsManquees', () => {
  it('rend les attendues non cochées, dans l’ordre d’affichage et non dans celui des bonnes réponses', () => {
    expect(optionsManquees({ options: OPTIONS, bonnesReponses: ['c', 'a', 'b'], optionsChoisies: ['b'] })).toEqual([
      'a',
      'c',
    ]);
  });

  it('une réponse juste ne manque de rien ; une option fausse cochée n’est pas « manquée »', () => {
    expect(optionsManquees({ options: OPTIONS, bonnesReponses: ['a', 'b'], optionsChoisies: ['b', 'a'] })).toEqual([]);
    expect(optionsManquees({ options: OPTIONS, bonnesReponses: ['a'], optionsChoisies: ['a', 'd'] })).toEqual([]);
  });

  it('sans réponse, toutes les attendues manquent, et la question se dit sans réponse', () => {
    const ligne = { options: OPTIONS, bonnesReponses: ['a', 'b'], optionsChoisies: [] };
    expect(optionsManquees(ligne)).toEqual(['a', 'b']);
    expect(estSansReponse(ligne)).toBe(true);
    expect(estSansReponse({ optionsChoisies: ['d'] })).toBe(false);
  });
});

describe('questions sans réponse', () => {
  const questions = [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }, { id: 'q4' }];

  it('une clé absente et une liste vide disent la même chose', () => {
    expect(positionsSansReponse(questions, { q1: ['a'], q2: [], q4: ['b'] })).toEqual([1, 2]);
    expect(premiereSansReponse(questions, { q1: ['a'], q2: [], q4: ['b'] })).toBe(1);
  });

  it('toutes répondues : aucune position, et pas de première', () => {
    const toutes = { q1: ['a'], q2: ['b'], q3: ['c'], q4: ['d'] };
    expect(positionsSansReponse(questions, toutes)).toEqual([]);
    expect(premiereSansReponse(questions, toutes)).toBeNull();
  });

  it('une réponse à une question qui n’est pas dans la liste ne compte pas', () => {
    expect(premiereSansReponse(questions, { autre: ['a'] })).toBe(0);
  });
});

describe('repereQuestion', () => {
  it('l’intitulé s’il y en a un', () => {
    expect(repereQuestion({ intitule: 'Consentement', enonce: 'Que conclure ?' })).toBe('Consentement');
  });

  it('sinon l’énoncé, entier s’il tient', () => {
    expect(repereQuestion({ enonce: 'Que conclure ?' })).toBe('Que conclure ?');
  });

  it('sinon le début de l’énoncé, coupé sur un mot, sans ponctuation pendante', () => {
    const enonce =
      'Lors d’un événement Médéré, une personne ne répond pas à vos avances insistantes, sans pour autant dire non. ' +
      'Que conclure ?';
    expect(repereQuestion({ enonce }, 40)).toBe('Lors d’un événement Médéré, une…');
    // Les 80 premiers caractères s'arrêtent dans « insistantes » : le mot entier tombe.
    expect(repereQuestion({ enonce })).toBe('Lors d’un événement Médéré, une personne ne répond pas à vos avances…');
  });

  it('les sauts de ligne de l’énoncé ne passent pas dans le repère', () => {
    expect(repereQuestion({ enonce: 'Première ligne.\nSeconde ligne.' })).toBe('Première ligne. Seconde ligne.');
  });
});

describe('pluriel', () => {
  it('le singulier jusqu’à 1, le pluriel à partir de 2', () => {
    expect(pluriel(0, 'jour')).toBe('0 jour');
    expect(pluriel(1, 'jour')).toBe('1 jour');
    expect(pluriel(2, 'jour')).toBe('2 jours');
    expect(pluriel(15, 'question')).toBe('15 questions');
    expect(pluriel(3, 'échec', 'échecs')).toBe('3 échecs');
  });
});

describe('dates et heures de Paris', () => {
  const DECEMBRE_2026 = Date.UTC(2026, 11, 10, 9, 0);

  it('le jour sans l’année quand c’est l’année en cours, « 1er » pour le premier', () => {
    expect(jourParis(Date.UTC(2026, 11, 3, 9, 41), DECEMBRE_2026)).toBe('3 décembre');
    expect(jourParis(Date.UTC(2026, 11, 1, 9, 0), DECEMBRE_2026)).toBe('1er décembre');
  });

  it('l’année quand ce n’est pas celle de maintenant', () => {
    expect(jourParis(Date.UTC(2026, 11, 3, 9, 41), Date.UTC(2027, 5, 1, 9, 0))).toBe('3 décembre 2026');
  });

  it('l’heure à la française, sans zéro devant l’heure, toujours deux chiffres aux minutes', () => {
    expect(heureParis(Date.UTC(2026, 11, 18, 13, 30))).toBe('14 h 30');
    expect(heureParis(Date.UTC(2026, 11, 15, 8, 2))).toBe('9 h 02');
    expect(heureParis(Date.UTC(2026, 11, 19, 17, 0))).toBe('18 h 00');
    // L'été, Paris est à UTC+2.
    expect(heureParis(Date.UTC(2026, 6, 14, 7, 5))).toBe('9 h 05');
  });

  it('l’instant est celui de Paris, y compris quand il change de jour et d’année', () => {
    expect(instantParis(Date.UTC(2026, 11, 18, 13, 30), DECEMBRE_2026)).toBe('18 décembre à 14 h 30');
    // 23 h 30 UTC le 31 décembre : déjà le 1er janvier 2027 à Paris.
    expect(instantParis(Date.UTC(2026, 11, 31, 23, 30), DECEMBRE_2026)).toBe('1er janvier 2027 à 0 h 30');
  });
});

describe('phraseMail', () => {
  const mail = (remplacements: Partial<EtatMail>): EtatMail => ({
    statut: 'envoye',
    destinataire: 'ines.morel@medere.fr',
    envoyeLeMs: Date.UTC(2026, 11, 3, 9, 42),
    definitif: false,
    ...remplacements,
  });

  it('envoyé : l’adresse du salarié', () => {
    expect(phraseMail(mail({}))).toBe('Un récapitulatif vous a été envoyé à ines.morel@medere.fr.');
  });

  it('à envoyer ou en cours : une phrase sans horloge, qui reste vraie sans rafraîchissement', () => {
    expect(phraseMail(mail({ statut: 'aEnvoyer', envoyeLeMs: null }))).toBe("Un récapitulatif vous est envoyé par e-mail.");
    expect(phraseMail(mail({ statut: 'enCours', envoyeLeMs: null }))).toBe("Un récapitulatif vous est envoyé par e-mail.");
  });

  it('en échec : la reprise n’est promise que si elle aura lieu', () => {
    expect(phraseMail(mail({ statut: 'echec', envoyeLeMs: null }))).toBe(
      "Le récapitulatif n'est pas encore parti : son envoi sera retenté automatiquement. Votre résultat, lui, est " +
        'enregistré.',
    );
    const definitif = phraseMail(mail({ statut: 'echec', envoyeLeMs: null, definitif: true }));
    expect(definitif).toBe(
      "Le récapitulatif n'a pas pu partir. Votre résultat, lui, est enregistré ; l'équipe qualité peut relancer " +
        "l'envoi.",
    );
    expect(definitif).not.toMatch(/automatiquement/);
  });

  it('caduc ou aucun envoi : rien', () => {
    expect(phraseMail(mail({ statut: 'caduc' }))).toBeNull();
    expect(phraseMail(null)).toBeNull();
  });
});

describe('ligneAccueil (A1)', () => {
  // Le 10 décembre 2026, 10 h à Paris.
  const MAINTENANT = Date.UTC(2026, 11, 10, 9, 0);
  const base = {
    editionId: 'e1',
    titre: 'Comportements inappropriés',
    total: 12,
    reussiLeMs: null,
    echeanceMs: null,
    numero: null,
    repondues: null,
    dernierPourcentage: null,
  };

  it('à faire : la seule action principale de l’écran', () => {
    expect(ligneAccueil({ ...base, etat: 'aFaire' }, MAINTENANT)).toEqual({
      etiquette: 'À faire',
      ton: 'neutre',
      precision: null,
      action: 'Commencer',
      variante: 'primaire',
    });
  });

  it('en cours : les réponses déjà données, au singulier comme au pluriel', () => {
    expect(ligneAccueil({ ...base, etat: 'enCours', numero: 1, repondues: 4 }, MAINTENANT)).toMatchObject({
      etiquette: 'En cours, 4 questions répondues sur 12',
      ton: 'accent',
      precision: null,
      action: 'Reprendre',
    });
    expect(ligneAccueil({ ...base, etat: 'enCours', numero: 1, repondues: 1 }, MAINTENANT).etiquette).toBe(
      'En cours, 1 question répondue sur 12',
    );
  });

  it('en cours après un échec : l’échéance reste rappelée', () => {
    const ligne = ligneAccueil(
      { ...base, etat: 'enCours', numero: 2, repondues: 0, echeanceMs: Date.UTC(2026, 11, 18, 13, 30) },
      MAINTENANT,
    );
    expect(ligne.precision).toBe('Tentative 2, à terminer avant le 18 décembre');
  });

  it('réussi : la date de la réussite et le score, sur la ligne', () => {
    expect(
      ligneAccueil(
        { ...base, etat: 'reussi', reussiLeMs: Date.UTC(2026, 11, 3, 13, 0), dernierPourcentage: 92 },
        MAINTENANT,
      ),
    ).toEqual({
      etiquette: 'Réussi le 3 décembre, 92 %',
      ton: 'accent',
      precision: null,
      action: 'Voir le résultat',
      variante: 'fantome',
    });
  });

  it('réussi l’an passé : l’année est dite', () => {
    const ligne = ligneAccueil(
      { ...base, etat: 'reussi', reussiLeMs: Date.UTC(2026, 11, 3, 13, 0), dernierPourcentage: 92 },
      Date.UTC(2027, 5, 1, 9, 0),
    );
    expect(ligne.etiquette).toBe('Réussi le 3 décembre 2026, 92 %');
  });

  it('rattrapage attendu et délai dépassé : le même ton, aucune alerte', () => {
    const attendu = ligneAccueil(
      {
        ...base,
        etat: 'rattrapageAttendu',
        numero: 1,
        echeanceMs: Date.UTC(2026, 11, 18, 13, 30),
        dernierPourcentage: 75,
      },
      MAINTENANT,
    );
    expect(attendu).toEqual({
      etiquette: 'À refaire avant le 18 décembre, dernière tentative 75 %',
      ton: 'sable',
      precision: null,
      action: 'Refaire le quiz',
      variante: 'secondaire',
    });

    const depasse = ligneAccueil(
      { ...base, etat: 'delaiDepasse', numero: 2, echeanceMs: Date.UTC(2026, 11, 9, 17, 10), dernierPourcentage: 63 },
      MAINTENANT,
    );
    expect(depasse).toEqual({
      etiquette: 'À refaire, échéance du 9 décembre dépassée',
      ton: 'sable',
      precision: 'Dernière tentative 63 %',
      action: 'Refaire le quiz',
      variante: 'secondaire',
    });
  });
});

describe('L’écran d’une édition (A2, A9)', () => {
  const MAINTENANT = Date.UTC(2026, 11, 10, 9, 0);
  const vue = (remplacements: Partial<VueALEcran> = {}): VueALEcran => ({
    edition: {
      id: 'e1',
      numero: 2,
      titre: 'Comportements inappropriés',
      description: '',
      nombreQuestions: 4,
      statut: 'ouverte',
      seuil: 90,
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
    },
    questions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }, { id: 'q4' }],
    etat: 'aFaire',
    echeanceMs: null,
    historique: [],
    tentative: null,
    ...remplacements,
  });
  const close = (v: VueALEcran): VueALEcran => ({ ...v, edition: { ...v.edition, statut: 'close' } });

  it('décide quel écran montrer', () => {
    expect(ecranEdition(null)).toEqual({ sorte: 'introuvable' });
    expect(ecranEdition(vue())).toEqual({ sorte: 'introduction', action: 'commencer' });
    expect(ecranEdition(close(vue()))).toEqual({ sorte: 'close' });
    expect(ecranEdition(vue({ etat: 'enCours', tentative: { numero: 1, statut: 'enCours', reponses: {} } }))).toEqual({
      sorte: 'introduction',
      action: 'reprendre',
    });
    expect(ecranEdition(vue({ etat: 'rattrapageAttendu', tentative: { numero: 1, statut: 'terminee' } }))).toEqual({
      sorte: 'introduction',
      action: 'refaire',
    });
    expect(ecranEdition(vue({ etat: 'delaiDepasse', tentative: { numero: 1, statut: 'terminee' } }))).toEqual({
      sorte: 'introduction',
      action: 'refaire',
    });
    expect(ecranEdition(vue({ etat: 'reussi', tentative: { numero: 1, statut: 'terminee' } }))).toEqual({
      sorte: 'resultat',
    });
    expect(
      ecranEdition(close(vue({ etat: 'rattrapageClos', tentative: { numero: 1, statut: 'terminee' } }))),
    ).toEqual({ sorte: 'resultat' });
    expect(
      ecranEdition(
        close(vue({ etat: 'interrompu', tentative: { numero: 2, statut: 'interrompue', interrompueLeMs: 5 } })),
      ),
    ).toEqual({ sorte: 'interrompue', numero: 2, interrompueLeMs: 5 });
  });

  it('commencer : la règle chiffrée de l’édition, pluriels suivis', () => {
    expect(reglesIntroduction(vue(), 'commencer', MAINTENANT).map((r) => [r.titre, r.detail])).toEqual([
      ['Le seuil de réussite est de 90 %', 'Une réussite clôt le questionnaire.'],
      [
        'Sous le seuil, un plan de consolidation',
        'Vous avez 15 jours pour refaire le quiz ; un rappel vous est envoyé 5 jours avant l’échéance.',
      ],
      ['Vos réponses sont enregistrées au fil de l’eau', 'Vous pouvez vous arrêter et reprendre plus tard.'],
    ]);
    const unJour = vue({ edition: { ...vue().edition, delaiRattrapageJours: 2, rappelAvantEcheanceJours: 1 } });
    expect(reglesIntroduction(unJour, 'commencer', MAINTENANT)[1]?.detail).toBe(
      'Vous avez 2 jours pour refaire le quiz ; un rappel vous est envoyé 1 jour avant l’échéance.',
    );
  });

  it('reprendre : où l’on en est, et la question où l’on reprend', () => {
    const enCours = vue({
      etat: 'enCours',
      tentative: { numero: 1, statut: 'enCours', reponses: { q1: ['a'], q2: ['b'], q4: ['c'] } },
    });
    expect(reglesIntroduction(enCours, 'reprendre', MAINTENANT)[0]).toEqual({
      icone: 'play',
      titre: 'Vous avez répondu à 3 questions sur 4',
      detail: 'Vos réponses sont enregistrées : vous reprenez à la question 3.',
    });
  });

  it('reprendre un rattrapage : l’échéance reste en vue', () => {
    const rattrapage = vue({
      etat: 'enCours',
      echeanceMs: Date.UTC(2026, 11, 18, 13, 30),
      tentative: { numero: 2, statut: 'enCours', reponses: {} },
    });
    expect(reglesIntroduction(rattrapage, 'reprendre', MAINTENANT)[1]).toEqual({
      icone: 'refresh',
      titre: 'Tentative 2',
      detail: 'À terminer avant le 18 décembre à 14 h 30.',
    });
  });

  it('refaire : la tentative qui va commencer, et son échéance', () => {
    const refaire = vue({
      etat: 'rattrapageAttendu',
      echeanceMs: Date.UTC(2026, 11, 18, 13, 30),
      tentative: { numero: 1, statut: 'terminee' },
    });
    expect(reglesIntroduction(refaire, 'refaire', MAINTENANT)[0]).toEqual({
      icone: 'refresh',
      titre: 'Tentative 2',
      detail: 'Refaites le quiz avant le 18 décembre à 14 h 30. Un rappel vous est envoyé 5 jours avant.',
    });
    const depasse = { ...refaire, etat: 'delaiDepasse' as const, echeanceMs: Date.UTC(2026, 11, 1, 8, 0) };
    expect(reglesIntroduction(depasse, 'refaire', MAINTENANT)[0]?.detail).toBe(
      'L’échéance du 1er décembre à 9 h 00 est passée ; vous pouvez encore refaire le quiz tant que le questionnaire est ouvert.',
    );
  });

  it('la description en paragraphes, l’historique par son score seul', () => {
    expect(paragraphesDe('Premier paragraphe,\nsur deux lignes.\n\n\nSecond.\n')).toEqual([
      'Premier paragraphe, sur deux lignes.',
      'Second.',
    ]);
    expect(
      lignesHistorique(
        [
          { numero: 2, bonnes: 11, total: 12, pourcentage: 91, reussi: true, termineLeMs: Date.UTC(2026, 11, 8, 10, 0) },
          { numero: 1, bonnes: 9, total: 12, pourcentage: 75, reussi: false, termineLeMs: Date.UTC(2026, 11, 3, 10, 0) },
        ],
        MAINTENANT,
      ),
    ).toEqual([
      { numero: 1, fin: 'terminée le 3 décembre', score: '9 sur 12, 75 %', issue: 'sous le seuil' },
      { numero: 2, fin: 'terminée le 8 décembre', score: '11 sur 12, 91 %', issue: 'réussie' },
    ]);
  });
});

describe('A4 · le récapitulatif', () => {
  const QUESTIONS_RECAP = [
    { id: 'q1', intitule: 'Consentement', enonce: 'Que conclure ?' },
    {
      id: 'q2',
      enonce:
        'Lors d’un salon, un collègue tient des propos déplacés à une professionnelle de santé venue à votre stand : que faites-vous en premier ?',
    },
    { id: 'q3', enonce: 'Le silence vaut accord.' },
  ];

  it('le repère vient de l’intitulé, sinon de l’énoncé tronqué ; une sélection vidée est sans réponse', () => {
    expect(lignesRecapitulatif(QUESTIONS_RECAP, { q1: ['a'], q3: [] })).toEqual([
      { numero: 1, repere: 'Consentement', repondue: true },
      {
        numero: 2,
        repere: 'Lors d’un salon, un collègue tient des propos déplacés à une professionnelle de…',
        repondue: false,
      },
      { numero: 3, repere: 'Le silence vaut accord.', repondue: false },
    ]);
  });

  it('l’en-tête : toutes répondues, aucune, ou le compte et ce que valent les vides', () => {
    const ligne = (repondue: boolean, numero: number) => ({ numero, repere: '', repondue });
    expect(phraseRecapitulatif([ligne(true, 1), ligne(true, 2)])).toEqual({
      avant: 'Vous avez répondu ',
      gras: 'aux 2 questions',
      suite: '.',
    });
    expect(phraseRecapitulatif([ligne(false, 1), ligne(false, 2)])).toEqual({
      avant: 'Vous n’avez répondu à ',
      gras: 'aucune question',
      suite: '. Sans réponse, elles compteront toutes comme fausses.',
    });
    expect(phraseRecapitulatif([ligne(true, 1), ligne(false, 2), ligne(true, 3)])).toEqual({
      avant: 'Vous avez répondu à ',
      gras: '2 questions sur 3',
      suite: '. 1 question sans réponse : elle comptera comme fausse.',
    });
    expect(
      phraseRecapitulatif([ligne(true, 1), ligne(false, 2), ligne(false, 3)]).suite,
    ).toBe('. 2 questions sans réponse : elles compteront comme fausses.');
  });

  it('la confirmation nomme les questions sans réponse, sans en dresser une liste illisible', () => {
    expect(phraseSansReponse([])).toBeNull();
    expect(phraseSansReponse([7])).toBe('Une question est sans réponse, la 7. Elle comptera comme fausse.');
    expect(phraseSansReponse([7, 11])).toBe(
      'Deux questions sont sans réponse, la 7 et la 11. Elles compteront comme fausses.',
    );
    expect(phraseSansReponse([2, 5, 9])).toBe(
      'Trois questions sont sans réponse, la 2, la 5 et la 9. Elles compteront comme fausses.',
    );
    expect(phraseSansReponse([1, 2, 3, 4, 5, 6])).toBe(
      'Six questions sont sans réponse : le récapitulatif les signale. Elles compteront comme fausses.',
    );
    expect(phraseSansReponse([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe(
      '12 questions sont sans réponse : le récapitulatif les signale. Elles compteront comme fausses.',
    );
  });

  it('ce qui se joue : le seuil en bonnes réponses, la suite en dessous, et la réponse incomplète', () => {
    expect(
      enjeuxDeTerminer({ bonnesRequises: 14, total: 15, seuil: 90, delaiRattrapageJours: 15, avecChoixMultiple: true }),
    ).toEqual([
      'Il faut au moins 14 bonnes réponses sur 15 pour réussir, le seuil étant de 90 %. En dessous, vous recevrez un plan de consolidation et aurez 15 jours pour refaire le quiz.',
      'Une question à plusieurs réponses n’est comptée juste que si toutes les bonnes réponses sont cochées, et elles seules : une réponse incomplète est fausse.',
    ]);
    // Sans QCM, la phrase de la réponse incomplète n'a pas d'objet.
    expect(
      enjeuxDeTerminer({ bonnesRequises: 10, total: 10, seuil: 100, delaiRattrapageJours: 1, avecChoixMultiple: false }),
    ).toEqual([
      'Il faut répondre juste aux 10 questions pour réussir, le seuil étant de 100 %. En dessous, vous recevrez un plan de consolidation et aurez 1 jour pour refaire le quiz.',
    ]);
    expect(
      enjeuxDeTerminer({ bonnesRequises: 1, total: 3, seuil: 30, delaiRattrapageJours: 7, avecChoixMultiple: false })[0],
    ).toMatch(/^Il faut au moins 1 bonne réponse sur 3 pour réussir/);
  });

  it('le nombre exigé : la règle de Justine, et les seuils qui ne tombent pas juste', () => {
    expect(bonnesRequises(15, 90)).toBe(14);
    expect(bonnesRequises(10, 90)).toBe(9);
    // 26 sur 29 font 89,66 % : il en faut 27.
    expect(bonnesRequises(29, 90)).toBe(27);
    expect(bonnesRequises(12, 100)).toBe(12);
    expect(bonnesRequises(12, 0)).toBe(0);
  });

  it('le nombre exigé suit la décision de la correction, pour tout total et tout seuil', () => {
    const question = (n: number) => ({
      id: `q${n}`,
      type: 'vf' as const,
      enonce: 'É',
      options: [
        { id: 'v', libelle: 'Vrai' },
        { id: 'f', libelle: 'Faux' },
      ],
      bonnesReponses: ['v'],
      explication: '',
    });
    for (let total = 1; total <= 30; total++) {
      const questions = Array.from({ length: total }, (_, n) => question(n));
      for (let seuil = 0; seuil <= 100; seuil += 5) {
        const exige = bonnesRequises(total, seuil);
        const reponses = (bonnes: number) =>
          Object.fromEntries(questions.map((q, n) => [q.id, [n < bonnes ? 'v' : 'f']]));
        expect(corriger(questions, reponses(exige), seuil).reussi).toBe(true);
        if (exige > 0) expect(corriger(questions, reponses(exige - 1), seuil).reussi).toBe(false);
        expect(estReussi(exige, total, seuil)).toBe(true);
      }
    }
  });
});

describe('A5 à A9 · la fin d’une tentative', () => {
  const QCM = {
    id: 'q2',
    type: 'choixMultiple' as const,
    intitule: 'Signalement',
    enonce: 'Auprès de qui signaler ?',
    options: [
      { id: 'r', libelle: 'Le référent' },
      { id: 'h', libelle: 'Les ressources humaines' },
      { id: 'p', libelle: 'Personne' },
    ],
    bonnesReponses: ['r', 'h'],
    explication: 'Le référent et les ressources humaines.',
  };

  it('l’issue d’une question : juste, incomplète, inexacte, sans réponse', () => {
    expect(issueQuestion({ ...QCM, optionsChoisies: ['r', 'h'], correcte: true })).toBe('juste');
    expect(issueQuestion({ ...QCM, optionsChoisies: ['r'], correcte: false })).toBe('incomplete');
    expect(issueQuestion({ ...QCM, optionsChoisies: ['r', 'p'], correcte: false })).toBe('inexacte');
    expect(issueQuestion({ ...QCM, optionsChoisies: [], correcte: false })).toBe('sansReponse');
  });

  it('un QCM incomplet montre ce qui manquait', () => {
    expect(optionsCorrigees({ ...QCM, optionsChoisies: ['r'] })).toEqual([
      { id: 'r', libelle: 'Le référent', etat: 'juste', note: 'Votre réponse, juste' },
      { id: 'h', libelle: 'Les ressources humaines', etat: 'manquee', note: 'Bonne réponse, non cochée' },
      { id: 'p', libelle: 'Personne', etat: 'inerte', note: null },
    ]);
  });

  it('une option de trop se dit « Votre réponse », sans ton de faute', () => {
    expect(optionsCorrigees({ ...QCM, optionsChoisies: ['r', 'h', 'p'] }).map((o) => [o.id, o.etat, o.note])).toEqual([
      ['r', 'juste', 'Votre réponse, juste'],
      ['h', 'juste', 'Votre réponse, juste'],
      ['p', 'inexacte', 'Votre réponse'],
    ]);
  });

  it('une question laissée sans réponse montre sa bonne réponse', () => {
    const vf = {
      type: 'vf' as const,
      options: [
        { id: 'v', libelle: 'Vrai' },
        { id: 'f', libelle: 'Faux' },
      ],
      bonnesReponses: ['f'],
      optionsChoisies: [],
    };
    expect(optionsCorrigees(vf).map((o) => [o.id, o.etat, o.note])).toEqual([
      ['v', 'inerte', null],
      ['f', 'manquee', 'Bonne réponse'],
    ]);
  });

  it('la correction se lit dans l’ordre, numérotée, repérée, avec l’explication quand elle existe', () => {
    const lignes = correctionAffichee([
      { ...QCM, id: 'q1', optionsChoisies: ['r', 'h'], correcte: true, explication: '  ' },
      { ...QCM, optionsChoisies: ['r'], correcte: false },
    ]);
    expect(lignes.map((l) => [l.numero, l.repere, l.libelleType, l.issue, l.explication])).toEqual([
      [1, 'Signalement', 'Plusieurs réponses possibles', 'juste', null],
      [2, 'Signalement', 'Plusieurs réponses possibles', 'incomplete', 'Le référent et les ressources humaines.'],
    ]);
  });

  it('les questions à retravailler gardent leur numéro dans l’édition', () => {
    expect(
      questionsARetravailler(
        [
          { id: 'q3', enonce: 'Trois' },
          { id: 'q7', intitule: 'Sept', enonce: 'Que conclure ?' },
        ],
        Array.from({ length: 9 }, (_, rang) => ({ id: `q${rang + 1}` })),
      ),
    ).toEqual([
      { id: 'q3', enonce: 'Trois', numero: 3 },
      { id: 'q7', intitule: 'Sept', enonce: 'Que conclure ?', numero: 7 },
    ]);
    expect(() => questionsARetravailler([{ id: 'q99', enonce: 'x' }], [{ id: 'q1' }])).toThrow(/q99/);
  });

  it('l’en-tête du score et la phrase de l’issue', () => {
    const maintenant = Date.UTC(2026, 11, 3, 12, 0);
    expect(enTeteScore(2, Date.UTC(2026, 11, 3, 9, 42), maintenant)).toEqual({
      tentative: 'Tentative 2',
      fin: 'terminée le 3 décembre à 10 h 42',
    });
    expect(phraseIssue(true, false)).toBe(
      'Vous avez atteint le seuil de réussite. Ce questionnaire est terminé pour vous.',
    );
    expect(phraseIssue(false, true)).toBe(
      'Le seuil n’est pas atteint cette fois. Un plan de consolidation vous est remis ci-dessous, et vous pouvez refaire le quiz.',
    );
    expect(phraseIssue(false, false)).toBe('Ce questionnaire est clos : il ne peut plus être refait.');
  });

  it('l’invitation à refaire : avant l’échéance, puis échéance passée, sans alerte', () => {
    const maintenant = Date.UTC(2026, 11, 3, 12, 0);
    expect(invitationARefaire(Date.UTC(2026, 11, 18, 9, 0), maintenant, 2, 12)).toEqual({
      titre: 'Refaites le quiz avant le 18 décembre.',
      detail: 'La tentative 2 reprend les 12 questions.',
    });
    expect(invitationARefaire(Date.UTC(2026, 11, 1, 9, 0), maintenant, 3, 12)).toEqual({
      titre: 'L’échéance du 1er décembre est dépassée.',
      detail: 'Vous pouvez toujours refaire le quiz : la tentative 3 reprend les 12 questions.',
    });
  });

  it('la ligne du mail graisse l’adresse, et se tait quand l’écran n’a rien à dire', () => {
    const base = { destinataire: 'anne@medere.fr', envoyeLeMs: null, definitif: false };
    expect(ligneMail({ ...base, statut: 'envoye' })).toEqual({
      icone: 'mail',
      avant: 'Un récapitulatif vous a été envoyé à ',
      destinataire: 'anne@medere.fr',
      apres: '.',
    });
    expect(ligneMail({ ...base, statut: 'aEnvoyer' })).toMatchObject({
      icone: 'mail',
      avant: 'Un récapitulatif vous est envoyé par e-mail.',
      destinataire: null,
    });
    expect(ligneMail({ ...base, statut: 'echec' })?.icone).toBe('clock');
    expect(ligneMail({ ...base, statut: 'caduc' })).toBeNull();
    expect(ligneMail(null)).toBeNull();
  });
});
