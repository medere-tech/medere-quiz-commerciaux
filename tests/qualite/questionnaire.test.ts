import { describe, expect, it } from 'vitest';

import {
  lignesEditions,
  lignesHistorique,
  messageSuppressionRefusee,
  raisonSuppressionRefusee,
  refusDeSuppression,
} from '@/lib/qualite/questionnaire';
import { adressesDeLaSaisie, saisieDesAdresses } from '@/lib/qualite/saisie-adresses';

/** B2 · les phrases de la page d'un questionnaire, et la saisie des destinataires. */

const brouillon = { id: 'e3', numero: 3, statut: 'brouillon' as const, ouverteLeMs: null, closeLeMs: null, salariesAyantTermine: 0 };
const ouverte = (salaries: number) => ({
  id: 'e2',
  numero: 2,
  statut: 'ouverte' as const,
  ouverteLeMs: Date.UTC(2026, 11, 1, 9),
  closeLeMs: null,
  salariesAyantTermine: salaries,
});

describe('La suppression d’un questionnaire', () => {
  it('nomme le nombre d’éditions ouvertes, au singulier comme au pluriel, sans contournement', () => {
    expect(messageSuppressionRefusee(1)).toBe(
      'Ce questionnaire ne peut pas être supprimé : 1 de ses éditions a été ouverte. Une édition ouverte est la trace ' +
        'de ce qui a été diffusé, et elle porte les résultats des salariés qui y ont répondu : elle ne s’efface pas.',
    );
    expect(raisonSuppressionRefusee(3)).toMatch(/^3 de ses éditions ont été ouvertes\./);
    for (const n of [1, 2, 7]) expect(messageSuppressionRefusee(n)).not.toMatch(/clore|clôtur|d’abord|supprimez/i);
  });

  it('la page l’annonce dès qu’une édition n’est plus un brouillon, et pas avant', () => {
    expect(refusDeSuppression({ editions: [] })).toBeNull();
    expect(refusDeSuppression({ editions: [brouillon] })).toBeNull();
    expect(refusDeSuppression({ editions: [brouillon, ouverte(0)] })).toBe(raisonSuppressionRefusee(1));
  });
});

describe('Les lignes des éditions', () => {
  it('écrit les dates avec l’année, et compte les salariés au singulier comme au pluriel', () => {
    const [b, o0, o1, c] = lignesEditions({
      editions: [
        brouillon,
        ouverte(0),
        ouverte(1),
        { ...ouverte(31), statut: 'close', ouverteLeMs: Date.UTC(2026, 5, 2, 8), closeLeMs: Date.UTC(2026, 5, 30, 15) },
      ],
    });
    expect(b).toMatchObject({ nom: 'Édition n° 3', dates: 'Jamais ouverte', termines: null, supprimable: true });
    expect(b!.action).toEqual({ libelle: 'Rédiger', route: '/qualite/editions/e3' });
    expect(o0).toMatchObject({ dates: 'Ouverte le 1er décembre 2026, toujours ouverte', termines: 'Aucun salarié n’a terminé' });
    expect(o1).toMatchObject({ termines: '1 salarié a terminé', supprimable: false });
    expect(o1!.action.libelle).toBe('Résultats');
    expect(c).toMatchObject({ dates: 'Ouverte le 2 juin 2026, close le 30 juin 2026', termines: '31 salariés ont terminé' });
  });
});

describe('L’historique des destinataires', () => {
  it('qui, quand, avant, après ; une liste réparée dit qu’elle était illisible', () => {
    expect(
      lignesHistorique([
        { par: 'justine@medere.fr', leMs: Date.UTC(2026, 5, 3, 8, 12), ancien: null, nouveau: ['justine@medere.fr'] },
      ]),
    ).toEqual([
      {
        entete: '3 juin 2026 à 10 h 12, par justine@medere.fr',
        avant: 'Avant : liste illisible',
        apres: 'Après : justine@medere.fr',
      },
    ]);
    expect(lignesHistorique(null)).toBeNull();
  });
});

describe('La saisie des adresses', () => {
  it('découpe aux lignes, virgules et points-virgules, retire les blancs, ne touche à rien d’autre', () => {
    expect(adressesDeLaSaisie(' A@medere.fr\n\nb@medere.fr, c@medere.fr;d@gmail.com\n')).toEqual([
      'A@medere.fr',
      'b@medere.fr',
      'c@medere.fr',
      'd@gmail.com',
    ]);
    expect(adressesDeLaSaisie('  \n ')).toEqual([]);
    expect(adressesDeLaSaisie('harry medere.fr')).toEqual(['harry medere.fr']);
    expect(saisieDesAdresses(['a@medere.fr', 'b@medere.fr'])).toBe('a@medere.fr\nb@medere.fr');
  });
});
