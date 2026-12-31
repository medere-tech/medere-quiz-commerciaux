import { describe, expect, it } from 'vitest';

import { lireArguments } from '../../scripts/controler-relance';

/** Le script vise la production : ce qu'il comprend de sa ligne de commande décide de ce qui part. */
describe('scripts/controler-relance.ts', () => {
  it('sans argument, contrôle à blanc', () => {
    expect(lireArguments([])).toEqual({ mode: 'controle' });
  });

  it('un essai exige les deux drapeaux', () => {
    expect(lireArguments(['--essai=U0TEST001', '--confirmer'])).toEqual({ mode: 'essai', slack: 'U0TEST001' });
    expect(() => lireArguments(['--essai=U0TEST001'])).toThrow(/--confirmer/);
    expect(() => lireArguments(['--confirmer'])).toThrow(/--essai/);
  });

  it.each([
    ['un canal', ['--essai=C0GENERAL', '--confirmer']],
    ['un essai vide', ['--essai=', '--confirmer']],
    ['deux destinataires', ['--essai=U0A', '--essai=U0B', '--confirmer']],
    ['une faute de frappe', ['--esai=U0A', '--confirmer']],
    ['une confirmation avec valeur', ['--essai=U0A', '--confirmer=oui']],
  ])('refuse %s, plutôt que d’en deviner le sens', (_nom, args) => {
    expect(() => lireArguments(args)).toThrow();
  });
});
