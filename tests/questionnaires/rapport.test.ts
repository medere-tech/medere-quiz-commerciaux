import { describe, expect, it } from 'vitest';

import {
  chiffresDuRapport,
  lignesDeLEffectif,
  tauxDesSalaries,
  variablesDuRapport,
} from '@/lib/questionnaires/rapport';
import type { ReglagesRattrapage, TentativeResumee } from '@/lib/questionnaires/rattrapage';

/**
 * Les chiffres du rapport d'état, sur un jeu connu, **valeurs écrites en dur**.
 * Le 7 décembre 2026 à 9 h, Paris (8 h UTC). Aucun changement d'heure entre
 * novembre et mars : quinze jours font ici quinze fois vingt-quatre heures.
 */
const JOUR = 24 * 60 * 60 * 1000;
const MAINTENANT = Date.UTC(2026, 11, 7, 8, 0);
// Les réglages que le brouillon neuf propose (§13.10), passés explicitement.
const R15: ReglagesRattrapage = { delaiRattrapageJours: 15, rappelAvantEcheanceJours: 5 };

const echec = (numero: number, joursAvant: number): TentativeResumee => ({
  numero,
  statut: 'terminee',
  reussi: false,
  termineLeMs: MAINTENANT - joursAvant * JOUR,
});
const reussite = (numero: number, joursAvant: number): TentativeResumee => ({
  numero,
  statut: 'terminee',
  reussi: true,
  termineLeMs: MAINTENANT - joursAvant * JOUR,
});
const enCours = (numero: number): TentativeResumee => ({ numero, statut: 'enCours', reussi: null, termineLeMs: null });

const JEU: TentativeResumee[][] = [
  // A : réussi au premier passage.
  [reussite(1, 4)],
  // B : un échec il y a 3 jours, rattrapage attendu.
  [echec(1, 3)],
  // C : un échec il y a 20 jours, délai dépassé.
  [echec(1, 20)],
  // D : un échec il y a 20 jours, puis une tentative rouverte et laissée : rattrapage abandonné.
  [echec(1, 20), enCours(2)],
  // E : un échec, puis une réussite : plus en rattrapage, pas au premier passage.
  [echec(1, 6), reussite(2, 2)],
  // F : une première tentative en cours : a commencé, n'a rien terminé.
  [enCours(1)],
  // G : un échec il y a 5 jours, une nouvelle tentative en cours : en rattrapage, dans le délai.
  [echec(1, 5), enCours(2)],
];

describe('chiffresDuRapport', () => {
  it('sur le jeu connu', () => {
    expect(chiffresDuRapport(JEU, 10, MAINTENANT, R15)).toEqual({
      concernes: 10,
      termines: 6,
      pourcentageTermines: 60,
      reussisPremierPassage: 1,
      enRattrapage: 4,
      delaiDepasse: 2,
      pasCommence: 3,
    });
  });

  it('pasCommence est borné à zéro quand l’effectif déclaré est trop bas', () => {
    expect(chiffresDuRapport(JEU, 5, MAINTENANT, R15)).toEqual({
      concernes: 5,
      termines: 6,
      pourcentageTermines: 120,
      reussisPremierPassage: 1,
      enRattrapage: 4,
      delaiDepasse: 2,
      pasCommence: 0,
    });
    expect(chiffresDuRapport(JEU, 7, MAINTENANT, R15).pasCommence).toBe(0);
    expect(chiffresDuRapport(JEU, 8, MAINTENANT, R15).pasCommence).toBe(1);
  });

  it('à l’instant même de l’échéance, le délai n’est pas dépassé ; une milliseconde après, il l’est', () => {
    const fin = Date.UTC(2026, 10, 22, 8, 0);
    const groupes = [[{ numero: 1, statut: 'terminee' as const, reussi: false, termineLeMs: fin }]];
    const echeance = fin + 15 * JOUR;
    expect(chiffresDuRapport(groupes, 1, echeance, R15)).toMatchObject({ enRattrapage: 1, delaiDepasse: 0 });
    expect(chiffresDuRapport(groupes, 1, echeance + 1, R15)).toMatchObject({ enRattrapage: 1, delaiDepasse: 1 });
  });

  it('une édition sans tentative : tout à zéro, sauf ceux qui n’ont pas commencé', () => {
    expect(chiffresDuRapport([], 4, MAINTENANT, R15)).toEqual({
      concernes: 4,
      termines: 0,
      pourcentageTermines: 0,
      reussisPremierPassage: 0,
      enRattrapage: 0,
      delaiDepasse: 0,
      pasCommence: 4,
    });
  });

  it('arrondit le pourcentage comme les taux : 1 sur 3 fait 33, 2 sur 3 fait 67', () => {
    expect(chiffresDuRapport([[reussite(1, 1)]], 3, MAINTENANT, R15).pourcentageTermines).toBe(33);
    expect(chiffresDuRapport([[reussite(1, 1)], [echec(1, 1)]], 3, MAINTENANT, R15).pourcentageTermines).toBe(67);
  });

  it.each([0, -1, 2.5])('refuse un effectif de %s', (effectif) => {
    expect(() => chiffresDuRapport(JEU, effectif, MAINTENANT, R15)).toThrow('Effectif concerné invalide');
  });

  it('juge l’échéance sur le délai de l’édition : avec 30 jours, C et D ne sont plus dépassés', () => {
    const r30: ReglagesRattrapage = { delaiRattrapageJours: 30, rappelAvantEcheanceJours: 5 };
    expect(chiffresDuRapport(JEU, 10, MAINTENANT, r30)).toMatchObject({ enRattrapage: 4, delaiDepasse: 0 });
  });

  it('termines et reussisPremierPassage sont ceux des taux des résultats', () => {
    const lesTaux = tauxDesSalaries(JEU);
    const chiffres = chiffresDuRapport(JEU, 10, MAINTENANT, R15);
    expect(chiffres.termines).toBe(lesTaux.premierPassage.sur);
    expect(chiffres.reussisPremierPassage).toBe(lesTaux.premierPassage.reussis);
    expect(lesTaux.final).toEqual({ reussis: 2, sur: 6, pourcentage: 33 });
  });
});

describe('variablesDuRapport', () => {
  const chiffres = chiffresDuRapport(JEU, 10, MAINTENANT, R15);

  it('rend des nombres nus, le pourcentage au format de {score}, les dates au format de {date}', () => {
    expect(
      variablesDuRapport({
        titre: 'VSS et handicap',
        ouverteLeMs: Date.UTC(2026, 10, 1, 9, 0),
        cloturePrevueLe: '2027-01-01',
        chiffres,
        lien: 'http://localhost:3000/qualite/editions/e1',
      }),
    ).toEqual({
      questionnaire: 'VSS et handicap',
      ouverteLe: '1er novembre 2026',
      cloturePrevue: '1er janvier 2027',
      concernes: '10',
      termines: '6',
      pourcentageTermines: '60 %',
      reussisPremierPassage: '1',
      enRattrapage: '4',
      delaiDepasse: '2',
      pasCommence: '3',
      lien: 'http://localhost:3000/qualite/editions/e1',
    });
  });

  it('une clôture prévue absente se dit « non fixée »', () => {
    expect(
      variablesDuRapport({ titre: 'T', ouverteLeMs: MAINTENANT, cloturePrevueLe: null, chiffres, lien: 'l' })
        .cloturePrevue,
    ).toBe('non fixée');
  });
});

describe('lignesDeLEffectif', () => {
  // Le mardi 1er décembre à 10 h et le jeudi 3 décembre à 15 h, Paris.
  const MARDI = Date.UTC(2026, 11, 1, 9, 0);
  const JEUDI = Date.UTC(2026, 11, 3, 14, 0);

  it('une ligne par changement, dans l’ordre chronologique, quel que soit l’ordre lu', () => {
    expect(
      lignesDeLEffectif(
        [
          { ancien: 26, nouveau: 24, leMs: JEUDI },
          { ancien: 24, nouveau: 26, leMs: MARDI },
        ],
        null,
      ),
    ).toEqual(['Effectif porté de 24 à 26 le 1er décembre.', 'Effectif porté de 26 à 24 le 3 décembre.']);
  });

  it('la fenêtre : après le rapport précédent (exclu), sans borne haute', () => {
    const changements = [
      { ancien: 10, nouveau: 11, leMs: MARDI },
      { ancien: 11, nouveau: 12, leMs: JEUDI },
      { ancien: 12, nouveau: 13, leMs: MAINTENANT + 1 },
    ];
    expect(lignesDeLEffectif(changements, MARDI)).toEqual([
      'Effectif porté de 11 à 12 le 3 décembre.',
      'Effectif porté de 12 à 13 le 7 décembre.',
    ]);
    expect(lignesDeLEffectif(changements, MAINTENANT + 1)).toEqual([]);
    expect(lignesDeLEffectif([], null)).toEqual([]);
  });

  it('une réparation, sans ancienne valeur lisible : « porté à »', () => {
    expect(lignesDeLEffectif([{ ancien: null, nouveau: 9, leMs: MARDI }], null)).toEqual([
      'Effectif porté à 9 le 1er décembre.',
    ]);
  });
});
