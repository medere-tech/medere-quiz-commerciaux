import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

/**
 * Les garanties de la passation qui se lisent dans le code, sur le modèle de
 * `questionnaires-garde.test.ts`, et la garde par la session.
 *
 * Le module lit et écrit par le SDK Admin, qui ignore les règles Firestore : ce
 * qui sépare un visiteur sans session des questionnaires, et un salarié de la
 * passation d'un autre, c'est `exigerSession()` en tête de chaque fonction, et
 * l'uid qu'il rend. On le vérifie dans le texte, puis à l'exécution en
 * comptant les accès à la base.
 */

const SOURCE = readFileSync('src/lib/serveur/passations.ts', 'utf8');
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

const FONCTIONS = ['editionsOuvertesPourMoi', 'lirePassation', 'commencer', 'repondre', 'terminer'];

describe('Garanties lues dans le code', () => {
  it('importe server-only', () => {
    expect(CODE).toMatch(/^import 'server-only';/m);
  });

  it('vérifie la session avant toute chose, dans chaque fonction exportée', () => {
    const corps = [...CODE.matchAll(/export\s+async\s+function\s+(\w+)\s*\([^)]*\)[^{]*\{\s*([^\n]*)/g)];

    expect(corps.map(([, nom]) => nom)).toEqual(FONCTIONS);
    for (const [, nom, premiereLigne] of corps) {
      expect(`${nom} : ${premiereLigne?.trim().replace(/^const \w+ = /, '')}`).toBe(
        `${nom} : await exigerSession();`,
      );
    }
  });

  it('n’exporte rien d’exécutable qui ne soit une fonction asynchrone, donc gardée', () => {
    expect(CODE).not.toMatch(/export\s+function\s/);
    expect(CODE).not.toMatch(/export\s+(const|let|var|class)\s/);
    expect(CODE).not.toMatch(/export\s*\{/);
    expect(CODE).not.toMatch(/export\s+\*/);
  });

  it('ne prend jamais l’uid d’ailleurs que de la session', () => {
    // Aucune fonction n'accepte de paramètre `uid` : le seul uid est `session.uid`.
    expect(CODE).not.toMatch(/export\s+async\s+function\s+\w+\s*\([^)]*\buid\b/);
    // Et la passation ne tire ni la garde ni le module de l'éditeur.
    expect(CODE).not.toMatch(/exigerQualite/);
    expect(CODE).not.toMatch(/serveur\/questionnaires['"]/);
  });
});

/* ------------------------------------------------------------- exécution */

const etat = vi.hoisted(() => ({ acces: 0 }));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    adressesQualite: [],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

// Chaque accès à la base passe par `firestoreAdmin()` : il lève, pour qu'un
// accès ne passe pas pour un succès.
vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    etat.acces += 1;
    throw new Error('Aucun accès à la base n’était attendu.');
  },
}));

// Personne n'est connecté. Le faux reprend la règle de la vraie fonction
// (`ErreurAcces` 401), éprouvée par `tests/auth/session-serveur.test.ts`.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  return {
    ...vrai,
    lireSession: async () => null,
    exigerSession: async () => {
      throw new vrai.ErreurAcces('Vous devez être connecté pour accéder à cette page.', 401);
    },
  };
});

const passations = await import('@/lib/serveur/passations');
const { ErreurAcces } = await import('@/lib/auth/session-serveur');

describe('Sans session', () => {
  it('chaque fonction lève un 401, même sur une entrée mal formée, et la base n’est jamais atteinte', async () => {
    const appels: [string, () => Promise<unknown>][] = [
      ['editionsOuvertesPourMoi', () => passations.editionsOuvertesPourMoi()],
      ['lirePassation', () => passations.lirePassation('a/b')],
      ['commencer', () => passations.commencer('')],
      ['repondre', () => passations.repondre('e1', undefined, 'pas une liste')],
      ['terminer', () => passations.terminer('a/b')],
    ];
    expect(appels.map(([nom]) => nom)).toEqual(FONCTIONS);

    for (const [nom, appel] of appels) {
      const erreur = await appel().then(
        () => new Error(`${nom} n'a pas levé`),
        (probleme: unknown) => probleme,
      );
      expect(erreur, nom).toBeInstanceOf(ErreurAcces);
      expect(erreur instanceof ErreurAcces ? erreur.statut : null, nom).toBe(401);
    }
    expect(etat.acces).toBe(0);
  });
});
