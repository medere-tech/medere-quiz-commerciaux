import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Décision du 25 novembre 2026 : la production tourne sur des données réelles, le mode
 * `--table-rase` de `scripts/nettoyer-recette.ts` est retiré. Le script s'exécute à
 * l'import : on lit donc sa source, commentaires exclus (l'en-tête explique le retrait).
 */
describe('Nettoyage de recette : plus de table rase', () => {
  const source = readFileSync(join(process.cwd(), 'scripts', 'nettoyer-recette.ts'), 'utf8');
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/([^:'"`])\/\/.*$/gm, '$1');

  it('lit bien du code', () => {
    expect(code).toContain('principal');
  });

  it.each(['table-rase', 'TABLE-RASE', 'deleteUsers', 'recursiveDelete'])(
    'ne contient plus `%s`',
    (terme) => {
      expect(code).not.toContain(terme);
    },
  );
});
