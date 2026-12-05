import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * Les champs volumineux et jamais interrogés n'ont pas d'index : Firestore en
 * pose un par défaut sur chaque champ, ce qui coûte en écriture et, pour une
 * table ou un texte long, peut faire tomber l'écriture sur la limite de taille
 * des entrées d'index.
 */

type Exemption = { collectionGroup: string; fieldPath: string; indexes: unknown[] };

const { fieldOverrides } = JSON.parse(readFileSync('firestore.indexes.json', 'utf8')) as {
  fieldOverrides: Exemption[];
};

describe('Les exemptions d’index', () => {
  it.each([
    ['passations', 'reponses'],
    ['passations', 'correction'],
    ['envois', 'corps'],
  ])('%s.%s n’a aucun index', (collectionGroup, fieldPath) => {
    expect(fieldOverrides).toContainEqual({ collectionGroup, fieldPath, indexes: [] });
  });
});
