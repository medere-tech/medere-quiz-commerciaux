import { describe, expect, it } from 'vitest';

import {
  enCsv as enCsvBrut,
  nomDeFichierCsv,
  type LignePassation,
  type ProvenanceCsv,
  type SalarieCsv,
} from '@/lib/questionnaires/csv';
import type { StatutEnvoi } from '@/lib/questionnaires/envoi';

/**
 * L'export CSV, pur : ce qu'un auditeur ouvre dans Excel. Trois choses ne se
 * négocient pas : le BOM et le point-virgule (Excel français), les dates à
 * l'heure de Paris, et le préfixe contre l'injection de formules — un nom est
 * une saisie Google, donc une saisie libre.
 */

const NOVEMBRE = Date.UTC(2026, 10, 25, 10, 5); // 11 h 05 à Paris (UTC+1)
const JUILLET = Date.UTC(2026, 6, 14, 10, 5); // 12 h 05 à Paris (UTC+2)

function mail(surcharge: Partial<NonNullable<LignePassation['mail']>> = {}): NonNullable<LignePassation['mail']> {
  return {
    envoiId: 'e1_u1',
    statut: 'envoye',
    envoyeLeMs: null,
    tentatives: 0,
    derniereErreur: null,
    definitif: false,
    natureErreur: null,
    ...surcharge,
  };
}

function ligne(surcharge: Partial<LignePassation> = {}): LignePassation {
  return {
    uid: 'u1',
    numero: 1,
    nom: 'Marc Durand',
    email: 'marc@medere.fr',
    statut: 'terminee',
    commenceLeMs: NOVEMBRE,
    termineLeMs: NOVEMBRE + 5 * 60_000,
    pourcentage: 83,
    reussi: false,
    planRemis: 'consolidation',
    majLeMs: NOVEMBRE + 5 * 60_000,
    mail: mail({ statut: 'envoye', envoyeLeMs: NOVEMBRE + 6 * 60_000 }),
    rappel: null,
    interrompueLeMs: null,
    ...surcharge,
  };
}

/** Le salarié par défaut : en rattrapage, sans échange coché. */
const SALARIE: SalarieCsv = {
  etat: 'rattrapageAttendu',
  echecs: 1,
  reussites: 0,
  nonTerminees: 0,
  echeanceMs: NOVEMBRE + 15 * 24 * 60 * 60_000,
  echange: null,
};

/** Chaque uid des lignes reçoit le même résumé, sauf surcharge. */
function enCsv(lignes: LignePassation[], salarie: SalarieCsv = SALARIE): string {
  return enCsvBrut(lignes, new Map(lignes.map((l) => [l.uid, salarie])), PROVENANCE);
}

const PROVENANCE: ProvenanceCsv = {
  titre: 'Respect et \u00E9galit\u00E9',
  numero: 2,
  exporteLeMs: NOVEMBRE,
  par: 'justine@medere.fr',
};

function lignesBrutes(texte: string): string[] {
  return texte
    .replace(/^\uFEFF/, '')
    .split('\r\n')
    .filter((l) => l !== '');
}

/** Le tableau seul : en-t\u00EAtes puis rang\u00E9es, sans la ligne de provenance qui les pr\u00E9c\u00E8de. */
function cellules(texte: string): string[][] {
  return lignesBrutes(texte)
    .slice(1)
    .map((l) => l.split(';'));
}

describe('enCsv', () => {
  it('commence par le BOM, sépare par des points-virgules et termine les lignes par \r\n', () => {
    const csv = enCsv([ligne()]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv).not.toMatch(/[^\r]\n/);
    expect(cellules(csv)[0]).toEqual([
      'Nom',
      'Adresse',
      'Tentative',
      'Statut',
      'Commencé le',
      'Terminé le',
      'Score',
      'Réussi',
      'Plan remis',
      'Mail',
      'Horodatage Firestore',
      'État du salarié',
      'Échecs',
      'Réussites',
      'Tentatives non terminées',
      'Échéance',
      'Échange fait le',
      'Échange par',
      'Rappel',
      'Interrompue le',
    ]);
  });

  it('écrit une passation terminée avec ses dates à l’heure de Paris', () => {
    const [, rangee] = cellules(enCsv([ligne()]));
    expect(rangee).toEqual([
      'Marc Durand',
      'marc@medere.fr',
      '1',
      'Terminée',
      '25/11/2026 11:05',
      '25/11/2026 11:10',
      '83 %',
      'Non',
      'Consolidation',
      'Envoyé le 25/11/2026 11:11',
      '25/11/2026 11:10',
      'Rattrapage attendu',
      '1',
      '0',
      '0',
      '10/12/2026 11:05',
      '',
      '',
      '',
      '',
    ]);
  });

  it('suit l’heure d’été : 10 h 05 UTC en juillet est 12 h 05 à Paris', () => {
    const [, rangee] = cellules(enCsv([ligne({ commenceLeMs: JUILLET })]));
    expect(rangee?.[4]).toBe('14/07/2026 12:05');
  });

  it('laisse vides le score, le résultat, le plan et le mail d’une passation en cours', () => {
    const [, rangee] = cellules(
      enCsv([
        ligne({
          statut: 'enCours',
          termineLeMs: null,
          pourcentage: null,
          reussi: null,
          planRemis: null,
          majLeMs: null,
          mail: null,
        }),
      ]),
    );
    expect(rangee?.slice(0, 11)).toEqual([
      'Marc Durand',
      'marc@medere.fr',
      '1',
      'En cours',
      '25/11/2026 11:05',
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  });

  it('écrit l’horodatage Firestore, témoin indépendant de l’heure de fin, après le mail', () => {
    const [entetes, rangee] = cellules(enCsv([ligne({ majLeMs: JUILLET })]));
    expect(entetes?.[10]).toBe('Horodatage Firestore');
    expect(rangee?.[10]).toBe('14/07/2026 12:05');
  });

  it('dit le statut du mail', () => {
    const texte = (statut: StatutEnvoi) =>
      cellules(enCsv([ligne({ mail: mail({ statut, envoyeLeMs: null }) })]))[1]?.[9];
    expect(texte('echec')).toBe('En échec');
    expect(texte('enCours')).toBe('En cours d\'envoi');
    expect(texte('aEnvoyer')).toBe('À envoyer');
    expect(texte('envoye')).toBe('Envoyé');
  });

  it('écrit « Oui » et le plan de réussite pour une réussite (§13.11)', () => {
    const [, rangee] = cellules(enCsv([ligne({ pourcentage: 100, reussi: true, planRemis: 'reussite' })]));
    expect(rangee?.slice(6, 9)).toEqual(['100 %', 'Oui', 'Réussite']);
  });

  it('préfixe d’une apostrophe toute cellule qui pourrait être lue comme une formule', () => {
    const dangereux = ['=SOMME(A1)', '+33', '-Marc', '@cmd', '\tTab', '\rRetour'];
    for (const nom of dangereux) {
      const csv = enCsv([ligne({ nom, email: `${nom}@x.fr` })]);
      expect(csv, JSON.stringify(nom)).toContain(`'${nom}`);
    }
    expect(cellules(enCsv([ligne({ nom: '=SOMME(A1)' })]))[1]?.[0]).toBe("'=SOMME(A1)");
    expect(cellules(enCsv([ligne({ nom: '-Marc' })]))[1]?.[0]).toBe("'-Marc");
  });

  it('ne préfixe pas un nom ordinaire, même avec un tiret au milieu', () => {
    expect(cellules(enCsv([ligne({ nom: 'Anne-Laure Petit' })]))[1]?.[0]).toBe('Anne-Laure Petit');
  });

  it('met entre guillemets, doublés, une cellule qui porte un point-virgule ou un guillemet', () => {
    const csv = enCsv([ligne({ nom: 'Durand; "Marc"' })]);
    expect(csv).toContain('"Durand; ""Marc"""');
  });
});

describe('enCsv, une ligne par tentative', () => {
  it('écrit le numéro de chaque tentative, et répète sur chacune ce qui vaut pour le salarié', () => {
    const echange = { faitLeMs: JUILLET, par: 'justine@medere.fr' };
    const salarie: SalarieCsv = { etat: 'reussi', echecs: 1, reussites: 1, nonTerminees: 0, echeanceMs: null, echange };
    const lignes = [
      ligne({ numero: 1, reussi: false, pourcentage: 50 }),
      ligne({ numero: 2, reussi: true, pourcentage: 100, planRemis: 'reussite' }),
    ];
    const [, premiere, seconde] = cellules(enCsv(lignes, salarie));

    expect(premiere?.[2]).toBe('1');
    expect(seconde?.[2]).toBe('2');
    for (const rangee of [premiere, seconde]) {
      expect(rangee?.slice(11)).toEqual(['Réussi', '1', '1', '0', '', '14/07/2026 12:05', 'justine@medere.fr', '', '']);
    }
  });

  it.each([
    ['aFaire', 'À faire'],
    ['enCours', 'En cours'],
    ['reussi', 'Réussi'],
    ['rattrapageAttendu', 'Rattrapage attendu'],
    ['delaiDepasse', 'Délai dépassé'],
    ['rattrapageClos', 'Rattrapage clos'],
    ['interrompu', 'Interrompu par la clôture'],
  ] as const)('dit l’état %s en français', (etat, libelle) => {
    const [, rangee] = cellules(enCsv([ligne()], { ...SALARIE, etat, echeanceMs: null, echange: null }));
    expect(rangee?.[11]).toBe(libelle);
    expect(rangee?.[15]).toBe('');
  });

  it('écrit l’échéance à l’heure de Paris', () => {
    const [, rangee] = cellules(enCsv([ligne()], { ...SALARIE, echeanceMs: JUILLET }));
    expect(rangee?.[15]).toBe('14/07/2026 12:05');
  });

  it('dit le rappel de chaque tentative dans sa colonne : envoyé le, en échec, sans objet, ou rien', () => {
    const rappel = { envoiId: 'e1_u1_1_rappel', definitif: false, natureErreur: null, motifCaduc: null };
    const colonne = (r: LignePassation['rappel']) => cellules(enCsv([ligne({ rappel: r })]))[1]?.[18];
    expect(cellules(enCsv([ligne()]))[0]?.[18]).toBe('Rappel');
    expect(colonne(null)).toBe('');
    expect(colonne({ ...rappel, statut: 'envoye', envoyeLeMs: JUILLET })).toBe('Envoyé le 14/07/2026 12:05');
    expect(colonne({ ...rappel, statut: 'echec', envoyeLeMs: null, definitif: true })).toBe('En échec');
    expect(colonne({ ...rappel, statut: 'aEnvoyer', envoyeLeMs: null })).toBe('À envoyer');
    expect(colonne({ ...rappel, statut: 'caduc', envoyeLeMs: null, motifCaduc: "L'échéance est passée." })).toBe(
      'Sans objet, plus dû',
    );
  });

  it('chaque ligne porte son propre rappel : celui d’un échec ancien reste sur sa ligne', () => {
    const parti = {
      envoiId: 'e1_u1_1_rappel',
      statut: 'envoye' as const,
      envoyeLeMs: JUILLET,
      definitif: false,
      natureErreur: null,
      motifCaduc: null,
    };
    const [, premiere, seconde] = cellules(
      enCsv([ligne({ numero: 1, rappel: parti }), ligne({ numero: 2, rappel: null })]),
    );
    expect(premiere?.[18]).toBe('Envoyé le 14/07/2026 12:05');
    expect(seconde?.[18]).toBe('');
  });

  it('écrit une tentative interrompue par la clôture : son statut, l’instant de l’interruption, rien d’autre', () => {
    const [entetes, rangee] = cellules(
      enCsv(
        [
          ligne({
            statut: 'interrompue',
            termineLeMs: null,
            pourcentage: null,
            reussi: null,
            planRemis: null,
            majLeMs: NOVEMBRE + 60_000,
            mail: null,
            rappel: null,
            interrompueLeMs: JUILLET,
          }),
        ],
        { etat: 'interrompu', echecs: 0, reussites: 0, nonTerminees: 1, echeanceMs: null, echange: null },
      ),
    );
    expect(entetes?.at(-1)).toBe('Interrompue le');
    expect(rangee).toEqual([
      'Marc Durand',
      'marc@medere.fr',
      '1',
      'Interrompue par la clôture',
      '25/11/2026 11:05',
      '',
      '',
      '',
      '',
      '',
      '25/11/2026 11:06',
      'Interrompu par la clôture',
      '0',
      '0',
      '1',
      '',
      '',
      '',
      '',
      '14/07/2026 12:05',
    ]);
  });

  it('protège aussi la ligne d’une tentative interrompue contre les formules', () => {
    const csv = enCsv([ligne({ nom: '=SOMME(A1)', statut: 'interrompue', mail: null, interrompueLeMs: JUILLET })]);
    expect(cellules(csv)[1]?.[0]).toBe("'=SOMME(A1)");
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).not.toMatch(/[^\r]\n/);
  });

  it('une ligne dont le salarié manque est une panne, pas une cellule vide', () => {
    expect(() => enCsvBrut([ligne({ uid: 'inconnu' })], new Map([['u1', SALARIE]]), PROVENANCE)).toThrow(/inconnu/);
  });
});

describe('enCsv, les comptes de tentatives en clair', () => {
  it('une colonne par compte, des nombres nus, aucun « (s) » ni dans l’en-tête ni dans les cellules', () => {
    const csv = enCsv([ligne()], { ...SALARIE, echecs: 2, reussites: 0, nonTerminees: 1 });
    const [entetes, rangee] = cellules(csv);
    expect(entetes?.slice(12, 15)).toEqual(['Échecs', 'Réussites', 'Tentatives non terminées']);
    expect(rangee?.slice(12, 15)).toEqual(['2', '0', '1']);
    expect(csv).not.toContain('(s)');
    expect(entetes).not.toContain('Tentatives');
  });
});

describe('enCsv, la ligne de provenance', () => {
  // Le fichier sort de l'outil et finit dans des téléchargements : qui tombe
  // dessus doit comprendre, à la première ligne, ce qu'il a sous les yeux.
  it('précède les en-têtes et dit, en une cellule, ce que contient le fichier et à qui il est destiné', () => {
    const [premiere, deuxieme] = lignesBrutes(enCsv([ligne()]));
    expect(premiere).toBe(
      'Résultats nominatifs du questionnaire de conformité « Respect et égalité », édition n° 2, ' +
        'exportés le 25/11/2026 à 11:05 par justine@medere.fr. ' +
        'Document confidentiel, destiné à la seule équipe qualité de Médéré.',
    );
    expect(deuxieme?.startsWith('Nom;Adresse;')).toBe(true);
  });

  it('suit immédiatement le BOM : Excel ouvre le fichier en UTF-8', () => {
    expect(enCsv([ligne()]).startsWith('﻿Résultats nominatifs du questionnaire de conformité')).toBe(true);
  });

  it('reste une seule cellule quel que soit le titre', () => {
    const csv = enCsvBrut([], new Map(), { ...PROVENANCE, titre: 'Bilan; "annuel"\r\n=1+1' });
    const [premiere] = csv.replace(/^﻿/, '').split('\r\nNom;');
    expect(premiere?.startsWith('"Résultats nominatifs')).toBe(true);
    expect(premiere).toContain('« Bilan; ""annuel""\r\n=1+1 »');
    expect(premiere?.endsWith('Médéré."')).toBe(true);
  });

  it('dit « sans titre » plutôt que des guillemets vides', () => {
    const [premiere] = lignesBrutes(enCsvBrut([], new Map(), { ...PROVENANCE, titre: '   ' }));
    expect(premiere).toContain('questionnaire de conformité « sans titre », édition n° 2');
  });

  it('date l’export à l’heure de Paris, été compris', () => {
    const [premiere] = lignesBrutes(enCsvBrut([], new Map(), { ...PROVENANCE, exporteLeMs: JUILLET }));
    expect(premiere).toContain('exportés le 14/07/2026 à 12:05 par');
  });
});

describe('nomDeFichierCsv', () => {
  // Il se lit seul, dans un dossier de téléchargements : ce que c'est, quelle
  // édition, de quand. Un seul nom pour tous les navigateurs : une forme
  // accentuée dans `filename*` l'emporterait, et le fichier rangé changerait de nom.
  it('rend le titre en minuscules sans accents, l’édition et la date de Paris', () => {
    expect(nomDeFichierCsv('Respect et égalité', 2, Date.UTC(2026, 11, 4, 13, 0))).toBe(
      'respect-et-egalite-edition-2-2026-12-04.csv',
    );
  });

  it('prend la date de Paris, pas celle d’UTC, autour de minuit', () => {
    // 23 h 30 UTC le 3 décembre : déjà le 4 à Paris.
    expect(nomDeFichierCsv('Bilan', 1, Date.UTC(2026, 11, 3, 23, 30))).toBe('bilan-edition-1-2026-12-04.csv');
  });

  it('ne garde que des caractères sûrs dans un en-tête', () => {
    expect(nomDeFichierCsv('Hygiène des mains / « édition »', 3, NOVEMBRE)).toBe(
      'hygiene-des-mains-edition-edition-3-2026-11-25.csv',
    );
  });

  it('retombe sur « questionnaire » quand le titre ne laisse rien', () => {
    expect(nomDeFichierCsv('???', 1, NOVEMBRE)).toBe('questionnaire-edition-1-2026-11-25.csv');
  });

  it.each([
    ['un guillemet', 'Bilan "2026"', 'bilan-2026-edition-1-2026-11-25.csv'],
    ['un retour à la ligne', 'Bilan\r\nannuel', 'bilan-annuel-edition-1-2026-11-25.csv'],
    ['un point-virgule', 'Bilan; annuel', 'bilan-annuel-edition-1-2026-11-25.csv'],
    ['une demi-paire de substitution isolée', 'Bilan \uD83D annuel \uDE00', 'bilan-annuel-edition-1-2026-11-25.csv'],
  ])('neutralise %s', (_cas, titre, attendu) => {
    const nom = nomDeFichierCsv(titre, 1, NOVEMBRE);
    expect(nom).toBe(attendu);
    expect(nom).toMatch(/^[a-z0-9.-]+$/);
  });

  it('tronque le titre à 80 caractères, sans tiret pendu avant l’édition', () => {
    expect(nomDeFichierCsv('x'.repeat(300), 1, NOVEMBRE)).toBe(`${'x'.repeat(80)}-edition-1-2026-11-25.csv`);
    expect(nomDeFichierCsv(`${'a'.repeat(79)} ${'b'.repeat(220)}`, 1, NOVEMBRE)).toBe(
      `${'a'.repeat(79)}-edition-1-2026-11-25.csv`,
    );
  });
});
