import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseAuthAdmin } from '../aide/faux';
import { documentUtilisateurNeuf } from '@/lib/auth/document-utilisateur';

/**
 * La route de connexion, et les trois claims qu'elle pose.
 *
 * **Ce qui est vrai ici, et ce qui est simulé.** La base est l'émulateur
 * Firestore : le document utilisateur et l'annuaire `annuaire/commerciaux` y
 * sont réellement écrits et relus, par le vrai `lireAnnuaire`. Seule
 * l'authentification Firebase est remplacée — elle rend le jeton que le cas
 * décrit, et enregistre les claims posés.
 *
 * Les listes sont celles de la conception : Noémie administratrice, Justine
 * qualité, Harry et Déthié les deux, Jordan commercial, Elodie rien.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  claimsDuJeton: {} as Record<string, unknown>,
  email: 'jordan@medere.fr',
  claimsPoses: [] as Array<{ uid: string; claims: object | null }>,
  annuaireEnPanne: false,
}));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: ['noemie@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'],
    adressesQualite: ['justine@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

function jeton(): DecodedIdToken {
  const maintenant = Math.floor(Date.now() / 1000);
  const uid = `uid-${etat.email.split('@')[0]}`;
  return {
    aud: 'demo-medere-quiz',
    auth_time: maintenant,
    exp: maintenant + 3600,
    iat: maintenant,
    iss: 'https://securetoken.google.com/demo-medere-quiz',
    sub: uid,
    uid,
    email: etat.email,
    email_verified: true,
    name: 'Prénom Nom',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    ...etat.claimsDuJeton,
  };
}

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
  authAdmin: () =>
    fausseAuthAdmin({
      verifyIdToken: async () => jeton(),
      setCustomUserClaims: async (uid, claims) => {
        etat.claimsPoses.push({ uid, claims });
      },
      createSessionCookie: async () => 'cookie-de-test',
      revokeRefreshTokens: async () => {},
    }),
}));

/*
 * Le vrai `lireAnnuaire`, sauf quand le cas simule une panne de Firestore :
 * une lecture qui échoue n'est pas une lecture qui ne trouve rien.
 */
vi.mock(import('@/lib/serveur/annuaire'), async (original) => {
  const vrai = await original();
  return {
    ...vrai,
    lireAnnuaire: async () => {
      if (etat.annuaireEnPanne) throw new Error('14 UNAVAILABLE: Firestore injoignable');
      return vrai.lireAnnuaire();
    },
  };
});

const { POST } = await import('@/app/api/auth/session/route');
const { DOCUMENT_ANNUAIRE } = await import('@/lib/airtable/annuaire');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'route-session');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

const base = () => etat.base as Firestore;

async function poserAnnuaire(emails: string[]): Promise<void> {
  await base()
    .doc(DOCUMENT_ANNUAIRE)
    .set({
      membres: emails.map((email, rang) => ({ airtableId: `rec${rang}`, email, nom: email })),
      ecartees: [],
      syncLe: Timestamp.now(),
    });
}

beforeEach(async () => {
  await base().recursiveDelete(base().collection('users'));
  await base().recursiveDelete(base().collection('annuaire'));
  await base().recursiveDelete(base().collection('questionnaires'));
  await poserAnnuaire(['jordan@medere.fr']);
  etat.claimsDuJeton = {};
  etat.claimsPoses = [];
  etat.annuaireEnPanne = false;
});

function connexion(email: string, claimsDuJeton: Record<string, unknown>) {
  etat.email = email;
  etat.claimsDuJeton = claimsDuJeton;
  return POST(
    new Request('http://localhost/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: 'jeton-google' }),
    }),
  );
}

async function documentDe(email: string) {
  return (await base().doc(`users/uid-${email.split('@')[0]}`).get()).data();
}

describe('Les trois claims à la connexion', () => {
  it.each([
    ['noemie@medere.fr', { admin: true, commercial: false }],
    ['justine@medere.fr', { qualite: true, commercial: false }],
    ['harry@medere.fr', { admin: true, qualite: true, commercial: false }],
    ['dethie@medere.fr', { admin: true, qualite: true, commercial: false }],
    ['jordan@medere.fr', { commercial: true }],
    ['elodie@medere.fr', { commercial: false }],
  ])('%s, jeton sans claim : pose %o et demande un jeton frais', async (email, attendus) => {
    const reponse = await connexion(email, {});

    expect(reponse.status).toBe(409);
    expect(await reponse.json()).toMatchObject({ rafraichirJeton: true });
    expect(etat.claimsPoses).toStrictEqual([{ uid: `uid-${email.split('@')[0]}`, claims: attendus }]);
    expect(reponse.cookies.get('session_medere')).toBeUndefined();
    // Rien n'est écrit tant que le jeton n'est pas conforme.
    expect(await documentDe(email)).toBeUndefined();
  });

  it.each([
    ['noemie@medere.fr', { admin: true, commercial: false }, 'admin'],
    ['justine@medere.fr', { qualite: true, commercial: false }, 'salarie'],
    ['harry@medere.fr', { admin: true, qualite: true, commercial: false }, 'admin'],
    ['jordan@medere.fr', { commercial: true }, 'commercial'],
    ['elodie@medere.fr', { commercial: false }, 'salarie'],
  ])('%s, jeton conforme : ouvre la session, rôle affiché « %s »', async (email, claims, role) => {
    const reponse = await connexion(email, claims);

    expect(reponse.status).toBe(200);
    expect(etat.claimsPoses).toStrictEqual([]);
    expect(reponse.cookies.get('session_medere')?.value).toBe('cookie-de-test');
    expect(await documentDe(email)).toMatchObject({ email, role });
  });

  it('destinataire du rapport d’état sans être dans QUALITE_EMAILS : aucun claim qualite', async () => {
    // Un questionnaire dont le rapport d'état part à direction@, qui n'est pas
    // dans QUALITE_EMAILS : la liste est un réglage d'envoi, pas un accès.
    await base()
      .collection('questionnaires')
      .doc('q-hygiene')
      .set({ titre: 'Hygiène des mains', destinatairesRapport: ['justine@medere.fr', 'direction@medere.fr'] });

    const reponse = await connexion('direction@medere.fr', {});

    expect(reponse.status).toBe(409);
    expect(etat.claimsPoses).toStrictEqual([{ uid: 'uid-direction', claims: { commercial: false } }]);
  });

  it("le cookie d'un administrateur antérieur au déploiement ({ admin: true } seul) est refait", async () => {
    const reponse = await connexion('harry@medere.fr', { admin: true });

    expect(reponse.status).toBe(409);
    expect(etat.claimsPoses).toStrictEqual([
      { uid: 'uid-harry', claims: { admin: true, qualite: true, commercial: false } },
    ]);
  });

  it("un commercial sorti de l'annuaire perd son claim à la connexion suivante", async () => {
    await poserAnnuaire(['autre@medere.fr']);
    const reponse = await connexion('jordan@medere.fr', { commercial: true });

    expect(reponse.status).toBe(409);
    expect(etat.claimsPoses).toStrictEqual([{ uid: 'uid-jordan', claims: { commercial: false } }]);
  });

  it('met à jour le rôle d’un document existant', async () => {
    await base()
      .doc('users/uid-elodie')
      .set(
        documentUtilisateurNeuf(
          { email: 'elodie@medere.fr', nom: 'Elodie', photoURL: '', admin: false },
          Timestamp.now(),
        ),
      );
    expect((await documentDe('elodie@medere.fr'))?.role).toBe('commercial');

    expect((await connexion('elodie@medere.fr', { commercial: false })).status).toBe(200);
    expect((await documentDe('elodie@medere.fr'))?.role).toBe('salarie');
  });
});

describe("Avant la première synchronisation de l'annuaire", () => {
  beforeEach(async () => {
    await base().recursiveDelete(base().collection('annuaire'));
  });

  it("le claim commercial n'est pas posé, et un jeton sans lui est conforme", async () => {
    const reponse = await connexion('jordan@medere.fr', {});

    expect(reponse.status).toBe(200);
    expect(etat.claimsPoses).toStrictEqual([]);
    // Rien ne change pour un commercial tant que l'annuaire n'existe pas.
    expect(await documentDe('jordan@medere.fr')).toMatchObject({ role: 'commercial' });
  });

  it("les deux autres claims sont posés quand même", async () => {
    const reponse = await connexion('harry@medere.fr', { admin: true });

    expect(reponse.status).toBe(409);
    expect(etat.claimsPoses).toStrictEqual([
      { uid: 'uid-harry', claims: { admin: true, qualite: true } },
    ]);
  });

  it('un claim commercial resté sur le jeton est retiré', async () => {
    const reponse = await connexion('jordan@medere.fr', { commercial: true });

    expect(reponse.status).toBe(409);
    expect(etat.claimsPoses).toStrictEqual([{ uid: 'uid-jordan', claims: {} }]);
  });
});

describe("Une panne de lecture de l'annuaire", () => {
  it("n'est pas un annuaire absent : 503, journal, aucun claim touché", async () => {
    etat.annuaireEnPanne = true;
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await connexion('jordan@medere.fr', {});

      expect(reponse.status).toBe(503);
      expect((await reponse.json()).erreur).not.toMatch(/UNAVAILABLE/);
      expect(etat.claimsPoses).toStrictEqual([]);
      expect(reponse.cookies.get('session_medere')).toBeUndefined();
      expect(await documentDe('jordan@medere.fr')).toBeUndefined();
      expect(bruit).toHaveBeenCalledWith(
        "Lecture de l'annuaire des commerciaux impossible",
        expect.objectContaining({ message: expect.stringMatching(/UNAVAILABLE/) }),
      );
    } finally {
      bruit.mockRestore();
    }
  });

  it.each([
    ['sans liste de membres', { ecartees: [], syncLe: Timestamp.now() }],
    ['avec un membre sans adresse', { membres: [{ airtableId: 'rec1', nom: 'Sans adresse' }], ecartees: [] }],
  ])('un miroir illisible (%s) est aussi une panne : 503, journal, aucun claim touché', async (_nom, document) => {
    await base().doc(DOCUMENT_ANNUAIRE).set(document);
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await connexion('jordan@medere.fr', {});

      expect(reponse.status).toBe(503);
      expect(etat.claimsPoses).toStrictEqual([]);
      expect(reponse.cookies.get('session_medere')).toBeUndefined();
      expect(await documentDe('jordan@medere.fr')).toBeUndefined();
      expect(bruit).toHaveBeenCalledWith(
        "Lecture de l'annuaire des commerciaux impossible",
        expect.objectContaining({ name: 'ErreurAnnuaireIllisible' }),
      );
    } finally {
      bruit.mockRestore();
    }
  });
});
