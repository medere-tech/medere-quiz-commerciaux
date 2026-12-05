import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { comparerPopulations, type CompteObserve } from '@/lib/statistiques/bascule';
import type { Formation } from '@/lib/formations/depot';
import type { QuestionListee } from '@/lib/questions/lecture';
import type { EtatComplet } from '@/lib/serie/etats';

/**
 * Ce que ces tests protègent : la bascule de population ne doit jamais
 * surprendre Noémie. Les trois comptes du scénario couvrent les trois cas :
 * un commercial de l'annuaire qui joue, un compte qui n'a jamais joué et un
 * compte absent de l'annuaire qui a déjà joué (celui qui perdrait son parcours).
 */

function formation(id: string, nom: string): Formation {
  return {
    id,
    nom,
    numeroActionDpc: '',
    cibles: [],
    format: '',
    modalite: '',
    dureeTotale: '',
    urlWebflow: '',
    blocsCertification: [],
    sujetId: null,
    actif: true,
  };
}

function question(id: string, formationIds: string[], enonce = `Énoncé ${id}`): QuestionListee {
  return {
    id,
    type: 'qcm',
    enonce,
    formationIds,
    theme: 'publics',
    difficulte: 1,
    statut: 'publiee',
    creeePar: '',
    modifieeLe: null,
    creeeLe: null,
  };
}

function etat(id: string, reussies: number, tentatives: number, derniereRatee = false): EtatComplet {
  return { id, reussies, tentatives, derniereRatee, dejaVue: tentatives > 0, vueLeMs: null };
}

const referentiel = {
  formations: [formation('f1', 'Formation un'), formation('f2', 'Formation deux')],
  questions: [question('q1', ['f1']), question('q2', ['f1']), question('q3', ['f2'])],
};

const jordan: CompteObserve = { uid: 'jordan', email: 'jordan@medere.fr', nom: 'Jordan', seriesTerminees: 3 };
const elodie: CompteObserve = { uid: 'elodie', email: 'elodie@medere.fr', nom: 'Élodie', seriesTerminees: 0 };
const marc: CompteObserve = { uid: 'marc', email: 'marc@medere.fr', nom: 'Marc', seriesTerminees: 4 };
const noemie: CompteObserve = { uid: 'noemie', email: 'noemie@medere.fr', nom: 'Noémie', seriesTerminees: 0 };

/**
 * Jordan a joué q1 et q2 (q1 réussie, q2 ratée). Marc a joué q3 seul, et l'a
 * ratée : seul un sortant y a répondu. Élodie n'a rien joué.
 */
const etats = new Map<string, Map<string, EtatComplet>>([
  ['jordan', new Map([['q1', etat('q1', 2, 2)], ['q2', etat('q2', 0, 1, true)]])],
  ['marc', new Map([['q3', etat('q3', 0, 4, true)], ['q1', etat('q1', 0, 2, true)]])],
]);

function comparer(partiel: Partial<Parameters<typeof comparerPopulations>[0]> = {}) {
  return comparerPopulations({
    comptes: [jordan, elodie, marc, noemie],
    admins: ['noemie@medere.fr'],
    membres: ['jordan@medere.fr'],
    referentiel,
    etats,
    ...partiel,
  });
}

describe('comparerPopulations', () => {
  it('range elodie et marc parmi les sortants, avec leur nombre d états', () => {
    const { sortants } = comparer();
    expect(sortants.map((s) => s.uid)).toEqual(['elodie', 'marc']);
    expect(sortants.find((s) => s.uid === 'marc')?.etats).toBe(2);
    expect(sortants.find((s) => s.uid === 'elodie')?.etats).toBe(0);
  });

  it('ne met en alerte que marc : il a joué et n est pas dans l annuaire', () => {
    expect(comparer().enAlerte).toEqual([{ uid: 'marc', email: 'marc@medere.fr', nom: 'Marc' }]);
  });

  it('met en alerte un compte sans état mais dont des séries sont terminées, et lui seul', () => {
    const { enAlerte } = comparer({ etats: new Map() });
    expect(enAlerte.map((c) => c.uid)).toEqual(['marc']);
  });

  it('ne compte jamais l administrateur parmi les sortants', () => {
    expect(comparer().sortants.map((s) => s.uid)).not.toContain('noemie');
  });

  it('passe la maîtrise d équipe de la moyenne sur trois à celle de jordan seul', () => {
    const { parFormation } = comparer();
    // f1 : jordan 1 question maîtrisée sur 2 = 50 %, elodie 0, marc 0 (q1 ratée).
    const f1 = parFormation.find((ligne) => ligne.formationId === 'f1');
    expect(f1).toEqual({ formationId: 'f1', nom: 'Formation un', avant: Math.round(50 / 3), apres: 50 });
  });

  it('donne zéro après quand plus personne n est dans la population', () => {
    const { parFormation } = comparer({ membres: [] });
    expect(parFormation.every((ligne) => ligne.apres === 0)).toBe(true);
  });

  it('fait passer une question à laquelle seul marc a répondu de son taux à null', () => {
    const q3 = comparer().questionsQuiBougent.find((ligne) => ligne.questionId === 'q3');
    expect(q3).toEqual({ questionId: 'q3', enonce: 'Énoncé q3', avant: 1, apres: null });
  });

  it('n inclut pas une question dont le taux ne bouge pas', () => {
    const jouee = new Map([['jordan', new Map([['q2', etat('q2', 0, 1, true)]])]]);
    expect(comparer({ etats: jouee }).questionsQuiBougent).toEqual([]);
  });

  it('classe par écart absolu décroissant et en garde dix au plus', () => {
    const questions = Array.from({ length: 11 }, (_, i) => question(`x${i}`, ['f1']));
    // x1 à x9 : seul marc a répondu et a échoué, 100 % avant et rien après (écart 1).
    const parMarc = new Map<string, EtatComplet>(
      questions.map((q) => [q.id, etat(q.id, 0, 1, true)]),
    );
    // x0 : 3 échecs de marc, une réussite de jordan -> 0,75 avant, 0 après (écart 0,75).
    parMarc.set('x0', etat('x0', 0, 3, true));
    // x10 : 2 échecs de marc, 2 réussites de jordan -> 0,5 avant, 0 après (écart 0,5).
    parMarc.set('x10', etat('x10', 0, 2, true));
    const parJordan = new Map<string, EtatComplet>([
      ['x0', etat('x0', 1, 1)],
      ['x10', etat('x10', 2, 2)],
    ]);
    const { questionsQuiBougent } = comparer({
      referentiel: { ...referentiel, questions },
      etats: new Map([
        ['marc', parMarc],
        ['jordan', parJordan],
      ]),
    });
    expect(questionsQuiBougent).toHaveLength(10);
    expect(questionsQuiBougent.slice(0, 9).every((q) => q.avant === 1 && q.apres === null)).toBe(true);
    expect(questionsQuiBougent[9]).toEqual({ questionId: 'x0', enonce: 'Énoncé x0', avant: 0.75, apres: 0 });
    expect(questionsQuiBougent.some((q) => q.questionId === 'x10')).toBe(false);
  });

  it('range en entrants un administrateur présent dans l annuaire', () => {
    const { entrants, sortants } = comparer({ membres: ['jordan@medere.fr', 'noemie@medere.fr'] });
    expect(entrants).toEqual([{ uid: 'noemie', email: 'noemie@medere.fr' }]);
    expect(sortants.map((s) => s.uid)).toEqual(['elodie', 'marc']);
  });

  it('ignore la casse des adresses', () => {
    const { sortants } = comparer({ membres: ['JORDAN@medere.fr', 'Marc@Medere.fr'] });
    expect(sortants.map((s) => s.uid)).toEqual(['elodie']);
  });
});

/** Le code d'un script, sans ses commentaires. */
function codeDe(fichier: string): string {
  const texte = readFileSync(resolve(__dirname, '../../scripts', fichier), 'utf8');
  // Les commentaires disent pourquoi le script n'écrit pas : ils peuvent citer
  // les mots interdits. Seul le code est vérifié.
  return texte
    .split(/\r?\n/)
    .filter((ligne) => !/^\s*(\/\/|\*|\/\*)/.test(ligne))
    .join('\n');
}

// La bascule, et la lecture d'Airtable qu'elle partage avec `effacer-entrainement.ts`.
describe.each(['bascule-commerciaux.ts', 'annuaire-airtable.ts'])('%s, en lecture seule', (fichier) => {
  const code = codeDe(fichier);

  it.each([
    '.set(',
    '.update(',
    '.delete(',
    '.create(',
    'batch(',
    'runTransaction',
    "method: 'POST'",
    'PATCH',
    'PUT',
    'DELETE',
    '.add(',
    'bulkWriter',
    'recursiveDelete',
  ])('ne contient pas %s', (motif) => {
    expect(code).not.toContain(motif);
  });

});

describe('le script de bascule', () => {
  it('lit Airtable par le module partagé, en GET seul, et finit par un verdict', () => {
    expect(codeDe('annuaire-airtable.ts')).toContain("method: 'GET'");
    expect(codeDe('bascule-commerciaux.ts')).toContain("from './annuaire-airtable.ts'");
    expect(codeDe('bascule-commerciaux.ts')).toContain('BASCULE POSSIBLE');
    expect(codeDe('bascule-commerciaux.ts')).toContain('BASCULE BLOQUÉE');
  });
});
