import { describe, expect, it } from 'vitest';

import {
  ajouterJoursParis,
  derniereTentative,
  echeanceRattrapage,
  estJourDeParis,
  etatSalarie,
  LUNDI,
  MARDI,
  rappelDu,
  type ReglagesRattrapage,
  type TentativeResumee,
} from '@/lib/questionnaires/rattrapage';

const FIN = Date.UTC(2026, 10, 26, 10, 0);
const JOUR = 24 * 60 * 60 * 1000;
// Écrit en dur, et pas recalculé depuis les réglages : un calcul qui les lirait mal tombe ici.
const QUINZE_JOURS = 15 * JOUR;
const OUVERTE = true;
const CLOSE = false;
// Les réglages que le brouillon neuf propose (§13.10), passés explicitement : la règle n'a aucun défaut.
const R15: ReglagesRattrapage = { delaiRattrapageJours: 15, rappelAvantEcheanceJours: 5 };
const R30: ReglagesRattrapage = { delaiRattrapageJours: 30, rappelAvantEcheanceJours: 5 };

function terminee(numero: number, reussi: boolean, termineLeMs = FIN): TentativeResumee {
  return { numero, statut: 'terminee', reussi, termineLeMs };
}

function enCours(numero: number): TentativeResumee {
  return { numero, statut: 'enCours', reussi: null, termineLeMs: null };
}

describe('derniereTentative', () => {
  it('prend le plus grand numéro, quel que soit l’ordre reçu', () => {
    expect(derniereTentative([terminee(2, false), enCours(3), terminee(1, false)])?.numero).toBe(3);
    expect(derniereTentative([])).toBeNull();
  });
});

describe('echeanceRattrapage', () => {
  it('la fin du dernier échec, plus quinze jours ; chaque nouvel échec ouvre un nouveau délai', () => {
    expect(echeanceRattrapage([terminee(1, false)], OUVERTE, R15)).toBe(FIN + QUINZE_JOURS);
    expect(echeanceRattrapage([terminee(1, false), terminee(2, false, FIN + 3 * JOUR)], OUVERTE, R15)).toBe(
      FIN + 3 * JOUR + QUINZE_JOURS,
    );
  });

  it('court toujours pendant une nouvelle tentative', () => {
    expect(echeanceRattrapage([terminee(1, false), enCours(2)], OUVERTE, R15)).toBe(FIN + QUINZE_JOURS);
  });

  it('null sans échec, ou après une réussite', () => {
    expect(echeanceRattrapage([], OUVERTE, R15)).toBeNull();
    expect(echeanceRattrapage([enCours(1)], OUVERTE, R15)).toBeNull();
    expect(echeanceRattrapage([terminee(1, true)], OUVERTE, R15)).toBeNull();
    expect(echeanceRattrapage([terminee(1, false), terminee(2, true, FIN + JOUR)], OUVERTE, R15)).toBeNull();
  });
});

describe('etatSalarie', () => {
  it('aFaire, enCours, reussi', () => {
    expect(etatSalarie([], FIN, OUVERTE, R15)).toBe('aFaire');
    expect(etatSalarie([enCours(1)], FIN, OUVERTE, R15)).toBe('enCours');
    expect(etatSalarie([terminee(1, false), enCours(2)], FIN + 20 * JOUR, OUVERTE, R15)).toBe('enCours');
    expect(etatSalarie([terminee(1, true)], FIN, OUVERTE, R15)).toBe('reussi');
    expect(etatSalarie([terminee(1, false), terminee(2, true, FIN + JOUR)], FIN + 30 * JOUR, OUVERTE, R15)).toBe(
      'reussi',
    );
  });

  it('aux bornes de J+15 : attendu juste avant et à l’échéance, dépassé juste après', () => {
    const echec = [terminee(1, false)];
    expect(etatSalarie(echec, FIN, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, FIN + QUINZE_JOURS - 1, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, FIN + QUINZE_JOURS, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, FIN + QUINZE_JOURS + 1, OUVERTE, R15)).toBe('delaiDepasse');
  });

  it('un nouvel échec repart de sa propre fin', () => {
    const deuxEchecs = [terminee(1, false), terminee(2, false, FIN + 14 * JOUR)];
    expect(etatSalarie(deuxEchecs, FIN + 20 * JOUR, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(deuxEchecs, FIN + 14 * JOUR + QUINZE_JOURS + 1, OUVERTE, R15)).toBe('delaiDepasse');
  });

  it('une tentative terminée sans résultat lisible est une panne', () => {
    expect(() =>
      etatSalarie([{ numero: 1, statut: 'terminee', reussi: null, termineLeMs: FIN }], FIN, OUVERTE, R15),
    ).toThrow(/sans résultat/);
  });
});

describe('sur une édition close', () => {
  it('un échec est `rattrapageClos`, sans échéance, avant comme après le délai', () => {
    const echec = [terminee(1, false)];
    expect(etatSalarie(echec, FIN + JOUR, CLOSE, R15)).toBe('rattrapageClos');
    expect(etatSalarie(echec, FIN + QUINZE_JOURS + 1, CLOSE, R15)).toBe('rattrapageClos');
    expect(echeanceRattrapage(echec, CLOSE, R15)).toBeNull();
    expect(echeanceRattrapage([terminee(1, false), enCours(2)], CLOSE, R15)).toBeNull();
  });

  it('les autres états ne bougent pas', () => {
    expect(etatSalarie([], FIN, CLOSE, R15)).toBe('aFaire');
    expect(etatSalarie([terminee(1, false), enCours(2)], FIN, CLOSE, R15)).toBe('enCours');
    expect(etatSalarie([terminee(1, false), terminee(2, true, FIN + JOUR)], FIN, CLOSE, R15)).toBe('reussi');
  });
});

describe('une tentative interrompue par la clôture (§13.7)', () => {
  function interrompue(numero: number): TentativeResumee {
    return { numero, statut: 'interrompue', reussi: null, termineLeMs: null };
  }

  it('est `interrompu` sans échec avant elle, `rattrapageClos` après un échec, sans échéance', () => {
    expect(etatSalarie([interrompue(1)], FIN, CLOSE, R15)).toBe('interrompu');
    expect(etatSalarie([terminee(1, false), interrompue(2)], FIN, CLOSE, R15)).toBe('rattrapageClos');
    expect(etatSalarie([terminee(1, false), interrompue(2)], FIN + QUINZE_JOURS + 1, CLOSE, R15)).toBe('rattrapageClos');
    expect(echeanceRattrapage([terminee(1, false), interrompue(2)], CLOSE, R15)).toBeNull();
  });

  it('est terminale : plus d’échéance ni de rappel après elle, même lue comme sur une édition ouverte', () => {
    const tentatives = [terminee(1, false), interrompue(2)];
    expect(etatSalarie(tentatives, FIN + JOUR, OUVERTE, R15)).toBe('rattrapageClos');
    expect(echeanceRattrapage(tentatives, OUVERTE, R15)).toBeNull();
    expect(rappelDu(tentatives, FIN + 10 * JOUR, OUVERTE, R15)).toBeNull();
  });
});

describe('le calendrier de Paris', () => {
  it('quinze jours plus tard, à la même heure locale, à travers le passage à l’heure d’hiver', () => {
    // 20 octobre 2026, 0 h 30 à Paris (heure d'été, UTC+2). L'heure d'hiver
    // arrive le 25 : le 4 novembre à 0 h 30, Paris est à UTC+1.
    const fin = Date.UTC(2026, 9, 19, 22, 30);
    const echeance = ajouterJoursParis(fin, 15);
    expect(echeance).toBe(Date.UTC(2026, 10, 3, 23, 30));
    // Quinze fois vingt-quatre heures tomberaient la veille, à 23 h 30 : la date affichée bougerait.
    expect(fin + QUINZE_JOURS).toBe(Date.UTC(2026, 10, 3, 22, 30));
    expect(echeanceRattrapage([terminee(1, false, fin)], OUVERTE, R15)).toBe(echeance);
  });

  it('et à travers le passage à l’heure d’été', () => {
    // 20 mars 2027, 23 h 30 à Paris (UTC+1) ; le 4 avril, Paris est à UTC+2.
    expect(ajouterJoursParis(Date.UTC(2027, 2, 20, 22, 30), 15)).toBe(Date.UTC(2027, 3, 4, 21, 30));
  });

  it('garde les millisecondes, et ne bouge rien sans changement d’heure', () => {
    expect(ajouterJoursParis(FIN + 123, 15)).toBe(FIN + QUINZE_JOURS + 123);
    expect(ajouterJoursParis(FIN, 0)).toBe(FIN);
  });

  it('etatSalarie suit la même échéance : attendu jusqu’à l’instant, dépassé juste après', () => {
    const fin = Date.UTC(2026, 9, 19, 22, 30);
    const echec = [terminee(1, false, fin)];
    const echeance = Date.UTC(2026, 10, 3, 23, 30);
    // Entre « fin + 15 × 24 h » et l'échéance du calendrier, le délai court encore.
    expect(etatSalarie(echec, fin + QUINZE_JOURS + 1, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, echeance, OUVERTE, R15)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, echeance + 1, OUVERTE, R15)).toBe('delaiDepasse');
  });
});

describe('rappelDu', () => {
  // Écrit en dur : un calcul qui lirait mal les réglages tombe ici.
  const DIX_JOURS = 10 * JOUR;

  it('rien à J+9, dû dès le premier instant de J+10 à Paris, encore dû jusqu’à l’échéance, plus rien après', () => {
    // FIN : 26 novembre, 11 h à Paris. J+10 commence le 6 décembre à 0 h à Paris (5 décembre, 23 h UTC).
    const echec = [terminee(1, false)];
    expect(rappelDu(echec, FIN + 9 * JOUR, OUVERTE, R15)).toBeNull();
    expect(rappelDu(echec, Date.UTC(2026, 11, 5, 23, 0) - 1, OUVERTE, R15)).toBeNull();
    expect(rappelDu(echec, Date.UTC(2026, 11, 5, 23, 0), OUVERTE, R15)?.tentative.numero).toBe(1);
    expect(rappelDu(echec, FIN + DIX_JOURS, OUVERTE, R15)).toEqual({
      tentative: echec[0],
      echeanceMs: FIN + QUINZE_JOURS,
    });
    expect(rappelDu(echec, FIN + QUINZE_JOURS, OUVERTE, R15)?.tentative.numero).toBe(1);
    expect(rappelDu(echec, FIN + QUINZE_JOURS + 1, OUVERTE, R15)).toBeNull();
    expect(rappelDu(echec, FIN + 16 * JOUR, OUVERTE, R15)).toBeNull();
  });

  it('rien après une tentative plus récente, une réussite, ou sur une édition close', () => {
    expect(rappelDu([terminee(1, false), enCours(2)], FIN + 11 * JOUR, OUVERTE, R15)).toBeNull();
    expect(rappelDu([terminee(1, false), terminee(2, true, FIN + JOUR)], FIN + 11 * JOUR, OUVERTE, R15)).toBeNull();
    expect(rappelDu([terminee(1, false)], FIN + 11 * JOUR, CLOSE, R15)).toBeNull();
    expect(rappelDu([], FIN, OUVERTE, R15)).toBeNull();
  });

  it('un nouvel échec repart de sa propre fin, et c’est lui que le rappel désigne', () => {
    const deux = [terminee(1, false), terminee(2, false, FIN + 5 * JOUR)];
    expect(rappelDu(deux, FIN + 11 * JOUR, OUVERTE, R15)).toBeNull();
    expect(rappelDu(deux, FIN + 15 * JOUR, OUVERTE, R15)).toEqual({
      tentative: deux[1],
      echeanceMs: FIN + 5 * JOUR + QUINZE_JOURS,
    });
  });

  it('un échec à 23 h : le rappel est dû au passage de 8 h UTC du matin de J+10, pas avant', () => {
    // 26 novembre 2026, 23 h à Paris (22 h UTC). La tâche planifiée passe vers 8 h UTC, 9 h à Paris.
    const echec = [terminee(1, false, Date.UTC(2026, 10, 26, 22, 0))];
    expect(rappelDu(echec, Date.UTC(2026, 11, 5, 8, 0), OUVERTE, R15)).toBeNull(); // J+9, 9 h
    expect(rappelDu(echec, Date.UTC(2026, 11, 6, 8, 0), OUVERTE, R15)).toEqual({
      tentative: echec[0],
      // L'échéance, elle, reste à la même heure : le 11 décembre à 23 h. Cinq jours devant lui.
      echeanceMs: Date.UTC(2026, 11, 11, 22, 0),
    });
  });

  it('compte J+10 en dates du calendrier de Paris, à travers le passage à l’heure d’hiver', () => {
    const fin = Date.UTC(2026, 9, 19, 22, 30); // 20 octobre, 0 h 30 à Paris (UTC+2)
    const echec = [terminee(1, false, fin)];
    const dixiemeJour = Date.UTC(2026, 9, 29, 23, 0); // 30 octobre, 0 h à Paris (UTC+1)
    expect(rappelDu(echec, dixiemeJour - 1, OUVERTE, R15)).toBeNull();
    expect(rappelDu(echec, dixiemeJour, OUVERTE, R15)?.echeanceMs).toBe(Date.UTC(2026, 10, 3, 23, 30));
  });
});

describe('le délai et le rappel de l’édition (§13.10)', () => {
  it('avec 30 jours, l’échéance tombe à J+30, à la même heure', () => {
    expect(echeanceRattrapage([terminee(1, false)], OUVERTE, R30)).toBe(FIN + 30 * JOUR);
  });

  it('avec 30 jours, un salarié à J+20 est toujours en rattrapage attendu, et dépassé juste après J+30', () => {
    const echec = [terminee(1, false)];
    expect(etatSalarie(echec, FIN + 20 * JOUR, OUVERTE, R30)).toBe('rattrapageAttendu');
    // Avec 15 jours, il serait déjà dépassé : c'est bien le délai de l'édition qui compte.
    expect(etatSalarie(echec, FIN + 20 * JOUR, OUVERTE, R15)).toBe('delaiDepasse');
    expect(etatSalarie(echec, FIN + 30 * JOUR, OUVERTE, R30)).toBe('rattrapageAttendu');
    expect(etatSalarie(echec, FIN + 30 * JOUR + 1, OUVERTE, R30)).toBe('delaiDepasse');
  });

  it('avec 30 et 5 : rien à J+24, un rappel le matin de J+25, l’échéance à J+30', () => {
    // FIN : 26 novembre 2026, 11 h à Paris. La tâche planifiée passe vers 8 h UTC, 9 h à Paris.
    const echec = [terminee(1, false)];
    expect(rappelDu(echec, FIN + 10 * JOUR, OUVERTE, R30)).toBeNull();
    expect(rappelDu(echec, Date.UTC(2026, 11, 20, 8, 0), OUVERTE, R30)).toBeNull(); // J+24, 9 h
    expect(rappelDu(echec, Date.UTC(2026, 11, 20, 22, 59), OUVERTE, R30)).toBeNull(); // J+24, 23 h 59
    expect(rappelDu(echec, Date.UTC(2026, 11, 21, 8, 0), OUVERTE, R30)).toEqual({
      tentative: echec[0],
      echeanceMs: FIN + 30 * JOUR, // 26 décembre, 11 h à Paris
    });
    expect(rappelDu(echec, FIN + 30 * JOUR, OUVERTE, R30)?.tentative.numero).toBe(1);
    expect(rappelDu(echec, FIN + 30 * JOUR + 1, OUVERTE, R30)).toBeNull();
  });

  it('un rappel à 1 tombe la veille de l’échéance, pas avant', () => {
    const r1: ReglagesRattrapage = { delaiRattrapageJours: 15, rappelAvantEcheanceJours: 1 };
    const echec = [terminee(1, false)];
    expect(rappelDu(echec, Date.UTC(2026, 11, 9, 8, 0), OUVERTE, r1)).toBeNull(); // J+13, 9 h
    expect(rappelDu(echec, Date.UTC(2026, 11, 10, 8, 0), OUVERTE, r1)).toEqual({
      tentative: echec[0],
      echeanceMs: FIN + QUINZE_JOURS, // 11 décembre, 11 h
    });
  });

  it('un rappel à 1 joint même un échec terminé avant le passage du matin', () => {
    // Pourquoi le rappel est d'au moins un jour (§13.10) : l'échéance tombe à 8 h,
    // avant le passage de 9 h ; le jour même, elle serait déjà passée.
    const r1: ReglagesRattrapage = { delaiRattrapageJours: 15, rappelAvantEcheanceJours: 1 };
    const echec = [terminee(1, false, Date.UTC(2026, 10, 26, 7, 0))]; // 26 novembre, 8 h à Paris
    expect(rappelDu(echec, Date.UTC(2026, 11, 10, 8, 0), OUVERTE, r1)?.tentative.numero).toBe(1); // J+14, 9 h
    expect(etatSalarie(echec, Date.UTC(2026, 11, 11, 8, 0), OUVERTE, r1)).toBe('delaiDepasse');
  });

  it('un délai de deux jours et un rappel à 1 : dû le lendemain matin, jusqu’à l’échéance', () => {
    const r21: ReglagesRattrapage = { delaiRattrapageJours: 2, rappelAvantEcheanceJours: 1 };
    const echec = [terminee(1, false)];
    expect(rappelDu(echec, FIN + 1000, OUVERTE, r21)).toBeNull();
    expect(rappelDu(echec, Date.UTC(2026, 10, 27, 8, 0), OUVERTE, r21)?.echeanceMs).toBe(FIN + 2 * JOUR);
    expect(rappelDu(echec, FIN + 2 * JOUR + 1, OUVERTE, r21)).toBeNull();
  });
});

describe('Le jour de la semaine, à Paris', () => {
  it('se lit à Paris, l’hiver comme l’été', () => {
    // Lundi 4 janvier 2027, 23 h 30 UTC : mardi à Paris (UTC+1).
    expect(estJourDeParis(Date.UTC(2027, 0, 4, 23, 30), MARDI)).toBe(true);
    expect(estJourDeParis(Date.UTC(2027, 0, 4, 23, 30), LUNDI)).toBe(false);
    // Lundi 5 juillet 2027, 22 h 30 UTC : mardi à Paris (UTC+2) ; à 21 h 30, encore lundi.
    expect(estJourDeParis(Date.UTC(2027, 6, 5, 22, 30), MARDI)).toBe(true);
    expect(estJourDeParis(Date.UTC(2027, 6, 5, 21, 30), LUNDI)).toBe(true);
  });
});
