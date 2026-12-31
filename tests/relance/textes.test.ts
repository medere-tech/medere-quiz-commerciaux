import { describe, expect, it } from 'vitest';

import { composerTexte, TEXTES_RELANCE, tirerTexte } from '@/lib/relance/textes';

const LIEN = 'https://quiz.medere.fr';

describe('Les textes de la relance', () => {
  it('sont cinq, chacun en un seul paragraphe suivi du lien à la ligne', () => {
    expect(TEXTES_RELANCE).toHaveLength(5);
    for (const texte of TEXTES_RELANCE) {
      const lignes = texte.split('\n');
      expect(lignes).toHaveLength(2);
      expect(lignes[0]).toContain('Salut {mention}, ');
      expect(lignes[0]).toMatch(/\.$/);
      expect(lignes[0]).not.toMatch(/ {2}/);
      expect(lignes[1]).toBe('➡️ {lien}');
    }
    expect(new Set(TEXTES_RELANCE).size).toBe(5);
  });

  it('mentionnent la personne par son identifiant et portent le lien, sans rien laisser à remplacer', () => {
    for (let numero = 1; numero <= 5; numero += 1) {
      const texte = composerTexte(numero, { slack: 'U0TEST001', lien: LIEN });
      expect(texte).toContain('Salut <@U0TEST001>, ');
      expect(texte.endsWith(`\n➡️ ${LIEN}`)).toBe(true);
      expect(texte).not.toMatch(/[{}]/);
    }
  });

  it('un numéro hors de la liste est une erreur, pas un message vide', () => {
    expect(() => composerTexte(0, { slack: 'U0TEST001', lien: LIEN })).toThrow(/texte/i);
    expect(() => composerTexte(6, { slack: 'U0TEST001', lien: LIEN })).toThrow(/texte/i);
  });
});

describe('Le tirage', () => {
  const HASARDS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.999999];

  it('atteint les cinq textes quand rien n’est exclu', () => {
    expect(new Set(HASARDS.map((h) => tirerTexte(null, () => h)))).toEqual(new Set([1, 2, 3, 4, 5]));
  });

  it.each([1, 2, 3, 4, 5])('ne reprend jamais le texte %i du mardi précédent, et atteint les quatre autres', (precedent) => {
    const tires = new Set(HASARDS.map((h) => tirerTexte(precedent, () => h)));
    expect(tires).toEqual(new Set([1, 2, 3, 4, 5].filter((numero) => numero !== precedent)));
  });
});
