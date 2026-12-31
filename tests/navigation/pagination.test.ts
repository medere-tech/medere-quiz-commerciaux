import { describe, expect, it } from 'vitest';

import { nombreDePages, numerosDePage, pageExistante } from '@/lib/pagination';
import { planDePage } from '@/lib/questions/plan-de-page';

describe('les pages', () => {
  it('compte les pages, et une liste vide en a une', () => {
    expect(nombreDePages(312, 20)).toBe(16);
    expect(nombreDePages(320, 20)).toBe(16);
    expect(nombreDePages(0, 20)).toBe(1);
  });

  it('ramène une page qui n’existe plus à la dernière', () => {
    expect(pageExistante(40, 312, 20)).toBe(16);
    expect(pageExistante(16, 300, 20)).toBe(15);
    expect(pageExistante(3, 0, 20)).toBe(1);
    expect(pageExistante(5, 312, 20)).toBe(5);
  });

  it('montre la première, la dernière, la courante et ses voisines', () => {
    expect(numerosDePage(8, 16)).toEqual([1, null, 7, 8, 9, null, 16]);
    expect(numerosDePage(1, 16)).toEqual([1, 2, null, 16]);
    expect(numerosDePage(2, 3)).toEqual([1, 2, 3]);
  });

  it('affiche la page au lieu d’un saut d’une seule page', () => {
    expect(numerosDePage(4, 16)).toEqual([1, 2, 3, 4, 5, null, 16]);
  });

  it('ne dépasse jamais sept cases', () => {
    for (let page = 1; page <= 50; page += 1) {
      expect(numerosDePage(page, 50).length).toBeLessThanOrEqual(7);
    }
  });
});

describe('le plan de lecture d’une page', () => {
  const base = { parPage: 20, total: 312, reperes: [], rebours: true };

  it('part du début, de la fin, ou du repère le plus proche', () => {
    expect(planDePage({ ...base, debut: 0 })).toMatchObject({ sens: 'avant', depuis: null, limite: 20 });
    expect(planDePage({ ...base, debut: 300 })).toMatchObject({ sens: 'arriere', depuis: null, limite: 12 });
    expect(planDePage({ ...base, debut: 80, reperes: [{ rang: 60 }, { rang: 79 }] })).toMatchObject({
      sens: 'avant', depuis: { rang: 79 }, saut: 0, limite: 20,
    });
    expect(planDePage({ ...base, debut: 80, reperes: [{ rang: 100 }] })).toMatchObject({
      sens: 'arriere', depuis: { rang: 100 }, limite: 20,
    });
  });

  it('ne lit jamais plus de la moitié de la liste, plus une page', () => {
    for (let debut = 0; debut < 312; debut += 20) {
      const plan = planDePage({ ...base, debut });
      if (plan.sens !== 'autour') expect(plan.limite).toBeLessThanOrEqual(176);
    }
  });

  it('ne lit jamais à rebours une liste sans index dans ce sens', () => {
    const plan = planDePage({ ...base, debut: 300, rebours: false, reperes: [{ rang: 310 }] });
    expect(plan).toMatchObject({ sens: 'avant', depuis: null, limite: 320 });
  });
});
