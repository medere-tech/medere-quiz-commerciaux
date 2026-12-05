import { describe, expect, it } from 'vitest';

import { calculerClaims, memesClaims } from '@/lib/auth/claims';
import { documentUtilisateurNeuf } from '@/lib/auth/document-utilisateur';

/**
 * Les trois périmètres, calculés d'après les listes : `ADMIN_EMAILS`,
 * `QUALITE_EMAILS` et l'annuaire des commerciaux.
 *
 * Harry et Déthié sont dans les deux listes, Noémie dans la seule liste
 * administrateur, Justine dans la seule liste qualité. Jordan est commercial.
 * Elodie n'est nulle part : un salarié du domaine, rien de plus.
 */

const ADMINS = ['noemie@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'];
const QUALITE = ['justine@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'];
const MEMBRES = ['jordan@medere.fr'];

const claimsDe = (email: string, membres: string[] | null = MEMBRES) =>
  calculerClaims({ email, admins: ADMINS, qualite: QUALITE, membres });

describe('calculerClaims', () => {
  it.each([
    ['noemie@medere.fr', { admin: true, commercial: false }],
    ['justine@medere.fr', { qualite: true, commercial: false }],
    ['harry@medere.fr', { admin: true, qualite: true, commercial: false }],
    ['dethie@medere.fr', { admin: true, qualite: true, commercial: false }],
    ['jordan@medere.fr', { commercial: true }],
    ['elodie@medere.fr', { commercial: false }],
  ])('%s reçoit %o', (email, attendus) => {
    expect(claimsDe(email)).toStrictEqual(attendus);
  });

  it("annuaire jamais synchronisé : le claim commercial est absent, pas faux", () => {
    const claims = claimsDe('jordan@medere.fr', null);
    expect(claims).toStrictEqual({});
    expect('commercial' in claims).toBe(false);
  });

  it("annuaire jamais synchronisé : les deux autres claims restent posés", () => {
    expect(claimsDe('harry@medere.fr', null)).toStrictEqual({ admin: true, qualite: true });
  });

  it("compare les adresses sans tenir compte de la casse ni des espaces", () => {
    expect(claimsDe(' Jordan@Medere.FR ')).toStrictEqual({ commercial: true });
    expect(claimsDe('Harry@medere.fr')).toStrictEqual({ admin: true, qualite: true, commercial: false });
  });

  it("ne pose jamais `admin: false` ni `qualite: false` : un claim absent vaut refus", () => {
    const claims = claimsDe('elodie@medere.fr');
    expect('admin' in claims).toBe(false);
    expect('qualite' in claims).toBe(false);
  });
});

describe('memesClaims', () => {
  it("un jeton qui n'a que l'ancien claim admin n'est plus conforme", () => {
    expect(memesClaims({ admin: true }, { admin: true, commercial: false })).toBe(false);
  });

  it('un commercial: false identique est conforme', () => {
    expect(memesClaims({ commercial: false }, { commercial: false })).toBe(true);
  });

  it('ignore les champs ordinaires du jeton', () => {
    expect(
      memesClaims(
        { uid: 'u', email: 'jordan@medere.fr', exp: 1, iss: 'x', commercial: true },
        { commercial: true },
      ),
    ).toBe(true);
  });

  it('voit chacun des trois claims', () => {
    const attendus = { admin: true, qualite: true, commercial: false } as const;
    expect(memesClaims({ admin: true, qualite: true, commercial: false }, attendus)).toBe(true);
    expect(memesClaims({ qualite: true, commercial: false }, attendus)).toBe(false);
    expect(memesClaims({ admin: true, commercial: false }, attendus)).toBe(false);
    expect(memesClaims({ admin: true, qualite: true }, attendus)).toBe(false);
  });

  it('un claim de trop est un écart : commercial posé quand l’annuaire est absent', () => {
    expect(memesClaims({ commercial: true }, {})).toBe(false);
    expect(memesClaims({ commercial: false }, {})).toBe(false);
    expect(memesClaims({}, {})).toBe(true);
  });

  it('compare les valeurs strictement : un « true » textuel ne vaut pas true', () => {
    expect(memesClaims({ admin: 'true', commercial: true }, { admin: true, commercial: true })).toBe(false);
    expect(memesClaims({ admin: false, commercial: true }, { commercial: true })).toBe(false);
  });
});

describe('Le rôle affiché du document utilisateur', () => {
  const role = (admin: boolean, commercial?: boolean) =>
    documentUtilisateurNeuf({ email: 'x@medere.fr', nom: 'X', photoURL: '', admin, commercial }, 0).role;

  it('suit les claims attendus', () => {
    expect(role(true, false)).toBe('admin');
    expect(role(true, true)).toBe('admin');
    expect(role(false, true)).toBe('commercial');
    expect(role(false, false)).toBe('salarie');
  });

  it("annuaire absent : un non-administrateur garde « commercial », comme avant", () => {
    expect(role(false)).toBe('commercial');
    expect(role(false, undefined)).toBe('commercial');
  });
});
