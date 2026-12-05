import { describe, expect, it } from 'vitest';

import { comptesTentatives, decrireTentatives } from '@/lib/questionnaires/comptes';
import type { TentativeResumee } from '@/lib/questionnaires/rattrapage';

describe('decrireTentatives', () => {
  it.each([
    [{ echecs: 0, reussites: 0, nonTerminees: 0 }, 'aucune tentative'],
    [{ echecs: 1, reussites: 0, nonTerminees: 0 }, '1 échec'],
    [{ echecs: 2, reussites: 0, nonTerminees: 0 }, '2 échecs'],
    [{ echecs: 0, reussites: 1, nonTerminees: 0 }, '1 réussite'],
    [{ echecs: 0, reussites: 2, nonTerminees: 0 }, '2 réussites'],
    [{ echecs: 1, reussites: 1, nonTerminees: 0 }, '1 réussite après 1 échec'],
    [{ echecs: 3, reussites: 1, nonTerminees: 0 }, '1 réussite après 3 échecs'],
    [{ echecs: 0, reussites: 0, nonTerminees: 1 }, '1 tentative non terminée'],
    [{ echecs: 0, reussites: 0, nonTerminees: 2 }, '2 tentatives non terminées'],
    [{ echecs: 1, reussites: 0, nonTerminees: 1 }, '1 échec, 1 tentative non terminée'],
    [{ echecs: 2, reussites: 0, nonTerminees: 1 }, '2 échecs, 1 tentative non terminée'],
    [{ echecs: 2, reussites: 2, nonTerminees: 2 }, '2 réussites après 2 échecs, 2 tentatives non terminées'],
  ])('%o se dit « %s »', (comptes, attendu) => {
    expect(decrireTentatives(comptes)).toBe(attendu);
  });

  it('n’écrit jamais « (s) »', () => {
    for (let n = 0; n <= 3; n += 1) {
      expect(decrireTentatives({ echecs: n, reussites: n, nonTerminees: n })).not.toContain('(s)');
    }
  });
});

describe('comptesTentatives', () => {
  const echec = (numero: number): TentativeResumee => ({ numero, statut: 'terminee', reussi: false, termineLeMs: 1 });

  it('sépare les échecs, la réussite, et ce qui n’a jamais été terminé', () => {
    expect(
      comptesTentatives([
        echec(1),
        echec(2),
        { numero: 3, statut: 'terminee', reussi: true, termineLeMs: 2 },
      ]),
    ).toEqual({ echecs: 2, reussites: 1, nonTerminees: 0 });
    expect(comptesTentatives([echec(1), { numero: 2, statut: 'enCours', reussi: null, termineLeMs: null }])).toEqual({
      echecs: 1,
      reussites: 0,
      nonTerminees: 1,
    });
    expect(
      comptesTentatives([echec(1), { numero: 2, statut: 'interrompue', reussi: null, termineLeMs: null }]),
    ).toEqual({ echecs: 1, reussites: 0, nonTerminees: 1 });
    expect(comptesTentatives([])).toEqual({ echecs: 0, reussites: 0, nonTerminees: 0 });
  });
});
