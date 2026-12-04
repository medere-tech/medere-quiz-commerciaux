import { describe, expect, it } from 'vitest';

import { ligneQuestionnaire, phrasesEnvois, titreArchives, type ResumePourLaListe } from '@/lib/qualite/liste';

/**
 * B1 · Les phrases de la liste des questionnaires, écrites en dur.
 */

function resume(remplacements: Partial<ResumePourLaListe> = {}): ResumePourLaListe {
  return {
    id: 'q1',
    titre: 'Violences sexistes et sexuelles au travail',
    editionCourante: { id: 'e2', numero: 2, statut: 'ouverte' },
    salariesAyantTermine: 14,
    envoisEnEchec: 0,
    envoisEnAttenteDeReprise: 0,
    archive: null,
    ...remplacements,
  };
}

describe('ligneQuestionnaire', () => {
  it('une édition ouverte : son numéro, son statut et son ton, les salariés qui ont terminé', () => {
    expect(ligneQuestionnaire(resume())).toEqual({
      id: 'q1',
      titre: 'Violences sexistes et sexuelles au travail',
      route: '/qualite/questionnaires/q1',
      edition: { numero: 2, statut: 'ouverte', libelle: 'Ouverte', ton: 'accent' },
      termines: '14 salariés ont terminé',
      terminesDiscret: false,
      aRelancer: null,
      repriseAutomatique: null,
      archive: false,
    });
  });

  it('des personnes, au singulier comme au pluriel ; zéro se dit, éteint', () => {
    expect(ligneQuestionnaire(resume({ salariesAyantTermine: 1 })).termines).toBe('1 salarié a terminé');
    expect(ligneQuestionnaire(resume({ salariesAyantTermine: 0 }))).toMatchObject({
      termines: 'Aucun salarié n’a terminé',
      terminesDiscret: true,
    });
  });

  it('un brouillon n’a jamais été ouvert ; une close se lit en encre', () => {
    expect(
      ligneQuestionnaire(resume({ editionCourante: { id: 'e1', numero: 1, statut: 'brouillon' }, salariesAyantTermine: 0 })),
    ).toMatchObject({
      edition: { libelle: 'Brouillon', ton: 'neutre' },
      termines: 'Pas encore ouverte',
      terminesDiscret: true,
    });
    expect(ligneQuestionnaire(resume({ editionCourante: { id: 'e1', numero: 1, statut: 'close' } })).edition).toEqual({
      numero: 1,
      statut: 'close',
      libelle: 'Close',
      ton: 'encre',
    });
  });

  it('toutes les éditions supprimées : le dire, sans numéro', () => {
    expect(ligneQuestionnaire(resume({ editionCourante: null, salariesAyantTermine: 0 }))).toMatchObject({
      edition: null,
      termines: 'Aucune édition',
    });
  });

  it('archivé : la ligne le sait, sans dire qui l’a archivé — la liste ne porte aucune adresse', () => {
    const ligne = ligneQuestionnaire(resume({ archive: { leMs: Date.UTC(2026, 11, 7, 9), par: 'justine@medere.fr' } }));
    expect(ligne.archive).toBe(true);
    expect(JSON.stringify(ligne)).not.toContain('@');
    expect(ligneQuestionnaire(resume()).archive).toBe(false);
    expect(titreArchives(2)).toBe('Questionnaires archivés (2)');
  });

  it('l’identifiant est encodé dans l’adresse', () => {
    expect(ligneQuestionnaire(resume({ id: 'a b' })).route).toBe('/qualite/questionnaires/a%20b');
  });
});

describe('phrasesEnvois : à relancer, et à part ce que la reprise automatique retentera', () => {
  it('aucun envoi en échec : rien', () => {
    expect(phrasesEnvois({ envoisEnEchec: 0, envoisEnAttenteDeReprise: 0 })).toEqual({
      aRelancer: null,
      repriseAutomatique: null,
    });
  });

  it('des envois, au singulier comme au pluriel, chacun de son côté', () => {
    expect(phrasesEnvois({ envoisEnEchec: 1, envoisEnAttenteDeReprise: 1 })).toEqual({
      aRelancer: '1 envoi à relancer',
      repriseAutomatique: '1 envoi sera retenté automatiquement',
    });
    expect(phrasesEnvois({ envoisEnEchec: 3, envoisEnAttenteDeReprise: 2 })).toEqual({
      aRelancer: '3 envois à relancer',
      repriseAutomatique: '2 envois seront retentés automatiquement',
    });
    expect(phrasesEnvois({ envoisEnEchec: 0, envoisEnAttenteDeReprise: 2 }).aRelancer).toBeNull();
  });
});

describe('ce que la liste ne montre jamais', () => {
  it('ni code SMTP, ni nom de variable, ni adresse — même quand la lecture en porte à côté', () => {
    // La lecture du serveur rend plus que la liste n'en dessine : les
    // destinataires du rapport d'état et leur historique. Et si, un jour, elle
    // rendait la cause d'un échec, la ligne ne la reprendrait pas : elle ne
    // copie que ce qu'elle nomme.
    const lu = {
      ...resume({ envoisEnEchec: 2, envoisEnAttenteDeReprise: 1 }),
      destinatairesRapport: ['justine@medere.fr'],
      historiqueDestinataires: [],
      derniereErreur: '550 5.1.1 <ines@medere.fr>: Recipient address rejected',
      motif: 'QUALITE_EMAILS est refusée',
    };
    const texte = JSON.stringify(ligneQuestionnaire(lu));
    expect(texte).not.toMatch(/\b[245]\d\d\b/);
    expect(texte).not.toMatch(/[A-Z]{2,}_[A-Z]{2,}/);
    expect(texte).not.toContain('@');
    expect(texte).not.toMatch(/SMTP|Gmail|Recipient/i);
    expect(Object.keys(ligneQuestionnaire(lu)).sort()).toEqual(
      [
        'aRelancer',
        'archive',
        'edition',
        'id',
        'repriseAutomatique',
        'route',
        'termines',
        'terminesDiscret',
        'titre',
      ].sort(),
    );
  });
});
