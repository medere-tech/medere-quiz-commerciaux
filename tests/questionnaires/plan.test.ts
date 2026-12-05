import { describe, expect, it } from 'vitest';

import { blocsDuPlan, natureDuPlan, type BlocPlan } from '@/lib/questionnaires/plan';

/** Le plan de réussite de Justine (§13.11), tel qu'elle le tape. */
const PLAN_A = [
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

/** La structure attendue, écrite en dur. */
const BLOCS_A: BlocPlan[] = [
  {
    type: 'paragraphe',
    texte: 'Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous.',
  },
  { type: 'intertitre', texte: 'Cette semaine' },
  { type: 'liste', elements: ['Relire la fiche réflexe', 'Repérer la personne référente'] },
  { type: 'intertitre', texte: "D'ici un mois" },
  { type: 'liste', elements: ["Partager un repère en réunion d'équipe"] },
  { type: 'intertitre', texte: "Toute l'année" },
  { type: 'liste', elements: ['Signaler toute situation préoccupante'] },
];

describe('blocsDuPlan', () => {
  it('découpe le plan de Justine', () => {
    expect(blocsDuPlan(PLAN_A)).toEqual(BLOCS_A);
  });

  it('accepte des fins de ligne mixtes, et des espaces de bord', () => {
    const mixte = PLAN_A.split('\n')
      .map((ligne, i) => (i % 3 === 0 ? `  ${ligne}\t` : ligne))
      .reduce((texte, ligne, i) => texte + (i === 0 ? '' : i % 2 === 0 ? '\r\n' : '\n') + ligne, '');
    expect(mixte).toContain('\r\n');
    expect(mixte).toMatch(/[^\r]\n/);
    expect(blocsDuPlan(mixte)).toEqual(BLOCS_A);
    expect(blocsDuPlan(PLAN_A.replace(/\n/g, '\r\n'))).toEqual(BLOCS_A);
  });

  it('une liste en tête, sans intertitre ni paragraphe', () => {
    expect(blocsDuPlan('- Relire\n- Signaler\n\nPuis en parler.')).toEqual([
      { type: 'liste', elements: ['Relire', 'Signaler'] },
      { type: 'paragraphe', texte: 'Puis en parler.' },
    ]);
  });

  it('une ligne vide sépare deux listes ; un paragraphe interrompt une liste', () => {
    expect(blocsDuPlan('- A\n\n- B\nTexte\n- C')).toEqual([
      { type: 'liste', elements: ['A'] },
      { type: 'liste', elements: ['B'] },
      { type: 'paragraphe', texte: 'Texte' },
      { type: 'liste', elements: ['C'] },
    ]);
  });

  it('chaque ligne non vide qui n’est ni intertitre ni élément est un paragraphe', () => {
    expect(blocsDuPlan('Première ligne.\nSeconde ligne.')).toEqual([
      { type: 'paragraphe', texte: 'Première ligne.' },
      { type: 'paragraphe', texte: 'Seconde ligne.' },
    ]);
  });

  it('un « # » ou un « - » sans espace reste un paragraphe', () => {
    expect(blocsDuPlan('#Cette semaine\n-Relire\n## Deux dièses')).toEqual([
      { type: 'paragraphe', texte: '#Cette semaine' },
      { type: 'paragraphe', texte: '-Relire' },
      { type: 'paragraphe', texte: '## Deux dièses' },
    ]);
  });

  it('« # » et « - » seuls sont un intertitre et un élément vides, que la validation refuse', () => {
    expect(blocsDuPlan('#\n-\n- ')).toEqual([
      { type: 'intertitre', texte: '' },
      { type: 'liste', elements: ['', ''] },
    ]);
  });

  it('le HTML reste du texte brut : rien n’est interprété ni retiré', () => {
    expect(blocsDuPlan('# <b>Titre</b>\n- <script>alert(1)</script>\n<img src=x onerror=alert(1)>\n**gras**')).toEqual([
      { type: 'intertitre', texte: '<b>Titre</b>' },
      { type: 'liste', elements: ['<script>alert(1)</script>'] },
      { type: 'paragraphe', texte: '<img src=x onerror=alert(1)>' },
      { type: 'paragraphe', texte: '**gras**' },
    ]);
  });

  it('un texte vide ou blanc ne donne aucun bloc', () => {
    expect(blocsDuPlan('')).toEqual([]);
    expect(blocsDuPlan(' \n\r\n\t')).toEqual([]);
  });
});

describe('natureDuPlan', () => {
  it('suit l’issue : réussite au seuil, consolidation sous lui', () => {
    expect(natureDuPlan(true)).toBe('reussite');
    expect(natureDuPlan(false)).toBe('consolidation');
  });
});
