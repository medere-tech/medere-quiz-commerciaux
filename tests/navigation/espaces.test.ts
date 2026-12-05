import { describe, expect, it } from 'vitest';

import { atterrissage, basculesDe, type Droits } from '@/lib/navigation/espaces';

/**
 * Les passages entre espaces, et l'atterrissage à la connexion (décision du
 * 25 novembre 2026). Valeurs écrites en dur, une personne par ligne.
 */

const NOEMIE: Droits = { admin: true, qualite: false, commercial: false };
const HARRY: Droits = { admin: true, qualite: true, commercial: false };
const JUSTINE: Droits = { admin: false, qualite: true, commercial: false };
const CAMILLE: Droits = { admin: false, qualite: false, commercial: true };
const INES: Droits = { admin: false, qualite: false, commercial: false };
const INCONNU: Droits = { admin: false, qualite: false, commercial: null };

const libelles = (droits: Droits, espace: Parameters<typeof basculesDe>[1]) =>
  basculesDe(droits, espace).map((bascule) => bascule.libelle);

describe('atterrissage', () => {
  it('commercial : son entraînement ; administrateur : le back-office ; les autres : leurs questionnaires', () => {
    expect(atterrissage(CAMILLE)).toBe('/');
    expect(atterrissage(NOEMIE)).toBe('/admin/questions');
    expect(atterrissage(HARRY)).toBe('/admin/questions');
    expect(atterrissage(JUSTINE)).toBe('/questionnaires');
    expect(atterrissage(INES)).toBe('/questionnaires');
  });

  it('un commercial administrateur reste un commercial', () => {
    expect(atterrissage({ admin: true, qualite: false, commercial: true })).toBe('/');
  });

  it('tant que l’annuaire n’a pas été lu, personne n’est sorti de son entraînement', () => {
    expect(atterrissage(INCONNU)).toBe('/');
    expect(atterrissage({ ...INCONNU, admin: true })).toBe('/');
  });
});

describe('basculesDe', () => {
  it('l’entraînement : le retour au back-office pour un administrateur, rien pour les autres', () => {
    expect(libelles(NOEMIE, 'entrainement')).toEqual(['Revenir au back-office']);
    expect(libelles(CAMILLE, 'entrainement')).toEqual([]);
  });

  it('le back-office : voir le parcours, et l’espace qualité pour qui en est', () => {
    // Noémie n'est pas de la qualité : sa bascule reste celle d'avant.
    expect(libelles(NOEMIE, 'backOffice')).toEqual(['Voir le parcours']);
    expect(libelles(HARRY, 'backOffice')).toEqual(['Voir le parcours', 'Espace qualité']);
    expect(basculesDe(HARRY, 'backOffice').map((bascule) => bascule.route)).toEqual(['/', '/qualite']);
  });

  it('l’espace qualité : le back-office pour un administrateur, rien pour Justine', () => {
    expect(libelles(HARRY, 'qualite')).toEqual(['Back-office pédagogique']);
    expect(libelles(JUSTINE, 'qualite')).toEqual([]);
    expect(libelles({ admin: false, qualite: true, commercial: true }, 'qualite')).toEqual(['Entraînement']);
  });

  it('les questionnaires : l’entraînement pour un commercial, le back-office pour un administrateur', () => {
    expect(libelles(CAMILLE, 'questionnaires')).toEqual(['Entraînement']);
    expect(libelles(HARRY, 'questionnaires')).toEqual(['Espace qualité', 'Back-office pédagogique']);
    expect(libelles({ admin: true, qualite: false, commercial: true }, 'questionnaires')).toEqual([
      'Entraînement',
      'Back-office pédagogique',
    ]);
    expect(libelles(INES, 'questionnaires')).toEqual([]);
    // Justine atterrit sur ses questionnaires : l'espace qualité est à un clic.
    expect(libelles(JUSTINE, 'questionnaires')).toEqual(['Espace qualité']);
    // Inconnu : on ne retire pas à un commercial le chemin de son entraînement.
    expect(libelles(INCONNU, 'questionnaires')).toEqual(['Entraînement']);
  });
});
