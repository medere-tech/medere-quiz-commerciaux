import type { DecodedIdToken } from 'firebase-admin/auth';
import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies';
import { RequestCookiesAdapter } from 'next/dist/server/web/spec-extension/adapters/request-cookies';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseAuthAdmin } from '../aide/faux';

/**
 * La lecture de session, et ce qu'elle dit des trois claims.
 *
 * Le cookie vient d'un vrai `RequestCookies` scellé comme Next le scelle — pas
 * d'un objet qui imiterait `cookies()`. Seule la vérification Firebase est
 * remplacée : elle rend le jeton que le cas décrit.
 */

const DUREE_SESSION_S = 14 * 24 * 60 * 60;

const etat = vi.hoisted(() => ({
  claims: {} as Record<string, unknown>,
  /** Secondes restantes avant l'expiration du cookie. */
  restantS: 0,
}));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: ['noemie@medere.fr'],
    adressesQualite: ['justine@medere.fr'],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

vi.mock(import('next/headers'), async (original) => ({
  ...(await original()),
  cookies: async () =>
    RequestCookiesAdapter.seal(
      new RequestCookies(new Headers({ cookie: 'session_medere=cookie-de-test' })),
    ),
}));

function jeton(): DecodedIdToken {
  const maintenant = Math.floor(Date.now() / 1000);
  return {
    aud: 'demo-medere-quiz',
    auth_time: maintenant,
    exp: maintenant + etat.restantS,
    iat: maintenant,
    iss: 'https://session.firebase.google.com/demo-medere-quiz',
    sub: 'uid-jordan',
    uid: 'uid-jordan',
    email: 'jordan@medere.fr',
    name: 'Jordan Martin',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    ...etat.claims,
  };
}

vi.mock(import('@/lib/firebase/admin'), () => ({
  authAdmin: () => fausseAuthAdmin({ verifySessionCookie: async () => jeton() }),
}));

const { lireSession, exigerQualite, exigerAdmin, ErreurAcces } = await import(
  '@/lib/auth/session-serveur'
);

/** Un cookie qui vient d'être fait : presque toute sa vie devant lui. */
const RECENT = DUREE_SESSION_S - 60;
/** Un cookie au-delà de sa mi-vie. */
const VIEUX = Math.floor(DUREE_SESSION_S * 0.4);

beforeEach(() => {
  etat.claims = {};
  etat.restantS = RECENT;
});

describe('lireSession', () => {
  it("un cookie antérieur au déploiement (admin sans commercial) : commercial inconnu, renouvellement demandé", async () => {
    etat.claims = { admin: true };
    const session = await lireSession();
    expect(session).toMatchObject({ admin: true, qualite: false, commercial: null });
    expect(session?.renouvellementConseille).toBe(true);
  });

  it('un cookie récent de commercial : rien à renouveler', async () => {
    etat.claims = { commercial: true };
    const session = await lireSession();
    expect(session).toMatchObject({ admin: false, qualite: false, commercial: true });
    expect(session?.renouvellementConseille).toBe(false);
  });

  it('un cookie récent de salariée qualité : commercial faux, qualité vraie', async () => {
    etat.claims = { qualite: true, commercial: false };
    const session = await lireSession();
    expect(session).toMatchObject({ admin: false, qualite: true, commercial: false });
    expect(session?.renouvellementConseille).toBe(false);
  });

  it('un cookie sans aucun claim : commercial inconnu, renouvellement demandé', async () => {
    const session = await lireSession();
    expect(session).toMatchObject({ admin: false, qualite: false, commercial: null });
    expect(session?.renouvellementConseille).toBe(true);
  });

  it('un cookie passé sa mi-vie se renouvelle, claims complets ou non', async () => {
    etat.claims = { commercial: true };
    etat.restantS = VIEUX;
    expect((await lireSession())?.renouvellementConseille).toBe(true);
  });

  it("un claim qui n'est pas un booléen ne vaut ni oui ni non", async () => {
    etat.claims = { admin: 'true', qualite: 1, commercial: 'oui' };
    const session = await lireSession();
    expect(session).toMatchObject({ admin: false, qualite: false, commercial: null });
  });
});

describe('exigerQualite', () => {
  it("refuse une session administrateur seule, en 403", async () => {
    etat.claims = { admin: true, commercial: false };
    const refus = await exigerQualite().catch((erreur: unknown) => erreur);
    expect(refus).toBeInstanceOf(ErreurAcces);
    expect(refus).toMatchObject({
      statut: 403,
      message: "Cet espace est réservé à l'équipe qualité.",
    });
  });

  it('laisse passer une session qualité', async () => {
    etat.claims = { qualite: true, commercial: false };
    await expect(exigerQualite()).resolves.toMatchObject({ qualite: true });
  });

  it("et exigerAdmin, lui, refuse la qualité seule", async () => {
    etat.claims = { qualite: true, commercial: false };
    await expect(exigerAdmin()).rejects.toMatchObject({ statut: 403 });
  });
});
