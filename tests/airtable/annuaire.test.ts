import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EnregistrementAirtable } from '@/lib/airtable/contrat';
import {
  CHAMPS_COMMERCIAL,
  OPTION_ACTIF,
  TABLE_COMMERCIAUX,
} from '@/lib/airtable/commerciaux';

import { fausseApplication, fausseAuth } from '../aide/faux';

/**
 * La synchronisation de l'annuaire, de bout en bout : Airtable simulé, le
 * reste réel — la synchronisation écrit sur l'émulateur Firestore, et
 * `lireAnnuaire` relit ce qu'elle a écrit.
 *
 * **Seule frontière simulée : Airtable.** `lireCommerciaux` rend des lignes de
 * la forme que l'API rend (statut = nom de l'option, champs par identifiant),
 * et `libelleOption` rend le nom lu au schéma — ou `undefined` quand l'option
 * a disparu, comme le vrai.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  lignes: [] as EnregistrementAirtable[],
  /** Le nom que le schéma donne à l'option « Actif », ou undefined si elle a disparu. */
  libelleActif: 'Actif' as string | undefined,
  /** Les arguments reçus par `libelleOption`. */
  demandesLibelle: [] as string[][],
}));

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

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

vi.mock(import('@/lib/airtable/client'), async (original) => ({
  ...(await original()),
  lireCommerciaux: async () => etat.lignes,
  libelleOption: async (table: string, champ: string, optionId: string) => {
    etat.demandesLibelle.push([table, champ, optionId]);
    return etat.libelleActif;
  },
}));

// La page importe son écran, qui importe le SDK du navigateur : il n'est jamais atteint ici.
vi.mock(import('@/lib/firebase/client'), () => ({
  applicationFirebase: fausseApplication,
  authentification: () => fausseAuth(null),
}));

// La page Formations n'est ouverte qu'à un administrateur : la session est
// donnée. La maîtrise d'équipe, qu'elle lit aussi, a ses propres tests.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const session = {
    uid: 'uid-noemie',
    email: 'noemie@medere.fr',
    nom: 'Noémie',
    admin: true,
    qualite: false,
    commercial: false,
    renouvellementConseille: false,
  };
  return { ...(await original()), lireSession: async () => session };
});

vi.mock(import('@/lib/serveur/maitrise-equipe'), async (original) => ({
  ...(await original()),
  chargerMaitriseEquipe: async () => ({ commerciaux: [], parFormation: [], parQuestion: [] }),
}));

const { synchroniserCommerciaux } = await import('@/lib/airtable/annuaire');
const { ErreurSynchronisation } = await import('@/lib/airtable/synchronisation');
const { ErreurAnnuaireIllisible, lireAnnuaire, lireAnnuairePourEcran } = await import('@/lib/serveur/annuaire');
const { default: PageFormations } = await import('@/app/admin/formations/page');

function ligne(
  id: string,
  adresse: string | null,
  nom: string,
  statut: string | null = 'Actif',
  slack?: string,
) {
  return {
    id,
    fields: {
      ...(adresse === null ? {} : { [CHAMPS_COMMERCIAL.adresse]: adresse }),
      [CHAMPS_COMMERCIAL.nom]: nom,
      ...(statut === null ? {} : { [CHAMPS_COMMERCIAL.statut]: statut }),
      // Comme l'API : un champ vide est absent de la réponse.
      ...(slack === undefined ? {} : { [CHAMPS_COMMERCIAL.slack]: slack }),
    },
  };
}

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`.');
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'annuaire');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  const base = etat.base!;
  await base.recursiveDelete(base.collection('annuaire'));
  etat.libelleActif = 'Actif';
  etat.demandesLibelle = [];
  etat.lignes = [
    ligne('recAlice000000001', 'Alice@Medere.fr ', 'Alice Martin', 'Actif', 'U0FAUXALICE'),
    ligne('recBob00000000001', 'bob@medere.fr', 'Bob Durand'),
    ligne('recParti0000000001', 'parti@medere.fr', 'Parti', 'Inactif'),
    ligne('recSansStatut00001', 'sans@medere.fr', 'Sans statut', null),
    ligne('recDehors000000001', 'dehors@exemple.com', 'Dehors'),
    ligne('recSansAdresse0001', null, 'Sans adresse'),
  ];
});

async function miroir() {
  const document = await etat.base!.doc('annuaire/commerciaux').get();
  return document.exists ? document.data() : undefined;
}

describe("La synchronisation de l'annuaire", () => {
  // Bob n'a pas d'identifiant Slack : il reste membre à part entière.
  it('écrit annuaire/commerciaux avec les membres, les lignes écartées et la date', async () => {
    const avant = Date.now();
    const rapport = await synchroniserCommerciaux();

    expect(rapport.luesAirtable).toBe(6);
    expect(rapport.membres).toBe(2);
    expect(rapport.ecartees).toEqual([
      { airtableId: 'recDehors000000001', nom: 'Dehors', motif: 'horsDomaine' },
      { airtableId: 'recSansAdresse0001', nom: 'Sans adresse', motif: 'sansAdresse' },
    ]);

    const document = await miroir();
    expect(document?.membres).toEqual([
      { airtableId: 'recAlice000000001', email: 'alice@medere.fr', nom: 'Alice Martin', slack: 'U0FAUXALICE' },
      { airtableId: 'recBob00000000001', email: 'bob@medere.fr', nom: 'Bob Durand', slack: null },
    ]);
    expect(document?.ecartees).toEqual(rapport.ecartees);
    expect(document?.syncLe).toBeInstanceOf(Timestamp);
    expect((document?.syncLe as Timestamp).toMillis()).toBeGreaterThanOrEqual(avant);
  });

  it("résout l'option « Actif » par son identifiant, dans la table et le champ du contrat", async () => {
    await synchroniserCommerciaux();
    expect(etat.demandesLibelle).toEqual([
      [TABLE_COMMERCIAUX, CHAMPS_COMMERCIAL.statut, OPTION_ACTIF],
    ]);
  });

  it('une option renommée « En poste » : les lignes « En poste » sont retenues', async () => {
    etat.libelleActif = 'En poste';
    etat.lignes = [
      ligne('recAlice000000001', 'alice@medere.fr', 'Alice', 'En poste'),
      ligne('recBob00000000001', 'bob@medere.fr', 'Bob', 'Actif'),
    ];

    const rapport = await synchroniserCommerciaux();

    expect(rapport.membres).toBe(1);
    expect((await miroir())?.membres).toEqual([
      { airtableId: 'recAlice000000001', email: 'alice@medere.fr', nom: 'Alice', slack: null },
    ]);
  });

  it('relancée, produit le même miroir', async () => {
    await synchroniserCommerciaux();
    const premier = (await miroir())?.membres;
    await synchroniserCommerciaux();
    expect((await miroir())?.membres).toEqual(premier);
  });

  it('Airtable ne renvoie aucun actif alors que le miroir compte deux membres : interrompue, miroir inchangé', async () => {
    await synchroniserCommerciaux();
    const avant = await miroir();
    expect(avant?.membres).toHaveLength(2);

    etat.lignes = [ligne('recParti0000000001', 'parti@medere.fr', 'Parti', 'Inactif')];

    await expect(synchroniserCommerciaux()).rejects.toBeInstanceOf(ErreurSynchronisation);
    expect(await miroir()).toEqual(avant);
  });

  it("l'option « Actif » a disparu du schéma : interrompue, miroir inchangé", async () => {
    await synchroniserCommerciaux();
    const avant = await miroir();

    etat.libelleActif = undefined;

    await expect(synchroniserCommerciaux()).rejects.toBeInstanceOf(ErreurSynchronisation);
    expect(await miroir()).toEqual(avant);
  });

  it('miroir absent, aucun actif reçu : rien écrit, lireAnnuaire() rend null', async () => {
    etat.lignes = [ligne('recParti0000000001', 'parti@medere.fr', 'Parti', 'Inactif')];

    const echec = await synchroniserCommerciaux().then(
      () => undefined,
      (erreur: unknown) => erreur,
    );

    expect(echec).toBeInstanceOf(ErreurSynchronisation);
    expect((echec as Error).message).toMatch(/Aucun commercial actif exploitable/);
    expect(await miroir()).toBeUndefined();
    expect(await lireAnnuaire()).toBeNull();
  });

  it('miroir absent, actifs tous écartés : rien écrit non plus', async () => {
    etat.lignes = [ligne('recDehors000000001', 'dehors@exemple.com', 'Dehors')];
    await expect(synchroniserCommerciaux()).rejects.toBeInstanceOf(ErreurSynchronisation);
    expect(await lireAnnuaire()).toBeNull();
  });

  it("l'option disparue n'écrit rien non plus quand le miroir est vide", async () => {
    etat.libelleActif = undefined;
    await expect(synchroniserCommerciaux()).rejects.toBeInstanceOf(ErreurSynchronisation);
    expect(await miroir()).toBeUndefined();
  });
});

describe("La lecture de l'annuaire", () => {
  it('rend null tant que rien n’a été synchronisé', async () => {
    expect(await lireAnnuaire()).toBeNull();
  });

  it('rend les membres, les écartées et la date en millisecondes', async () => {
    await synchroniserCommerciaux();
    const annuaire = await lireAnnuaire();

    expect(annuaire?.membres.map((membre) => membre.email)).toEqual([
      'alice@medere.fr',
      'bob@medere.fr',
    ]);
    expect(annuaire?.ecartees).toHaveLength(2);
    expect(annuaire?.syncLeMs).toBeGreaterThan(0);
  });

  it('lit un miroir écrit avant l’identifiant Slack : la connexion en dépend', async () => {
    await etat.base!.doc('annuaire/commerciaux').set({
      membres: [{ airtableId: 'rec1', email: 'alice@medere.fr', nom: 'Alice' }],
      ecartees: [],
      syncLe: Timestamp.now(),
    });

    expect((await lireAnnuaire())?.membres).toEqual([
      { airtableId: 'rec1', email: 'alice@medere.fr', nom: 'Alice' },
    ]);
  });

  describe('pour l’écran', () => {
    it('dit qui est joignable, sans l’identifiant Slack', async () => {
      await synchroniserCommerciaux();
      const annuaire = await lireAnnuairePourEcran();

      expect(annuaire?.membres).toStrictEqual([
        { airtableId: 'recAlice000000001', email: 'alice@medere.fr', nom: 'Alice Martin', joignable: true },
        { airtableId: 'recBob00000000001', email: 'bob@medere.fr', nom: 'Bob Durand', joignable: false },
      ]);
      expect(annuaire?.ecartees).toHaveLength(2);
      expect(annuaire?.syncLeMs).toBeGreaterThan(0);
    });

    it('ne se prononce pas sur un miroir écrit avant l’identifiant Slack', async () => {
      await etat.base!.doc('annuaire/commerciaux').set({
        membres: [{ airtableId: 'rec1', email: 'alice@medere.fr', nom: 'Alice' }],
        ecartees: [],
        syncLe: Timestamp.now(),
      });

      expect((await lireAnnuairePourEcran())?.membres).toStrictEqual([
        { airtableId: 'rec1', email: 'alice@medere.fr', nom: 'Alice' },
      ]);
    });

    it('rend null tant que rien n’a été synchronisé', async () => {
      expect(await lireAnnuairePourEcran()).toBeNull();
    });

    /*
     * Les propriétés d'un composant client partent dans la réponse, affichées
     * ou non : c'est là que l'identifiant sortirait, pas à l'écran.
     */
    it('la page Formations ne remet aucun identifiant Slack à son écran', async () => {
      await synchroniserCommerciaux();
      const ecran = await PageFormations();
      const annuaire = await ecran?.props.annuaire;

      expect(annuaire?.membres).toHaveLength(2);
      expect(JSON.stringify(annuaire)).not.toContain('U0FAUXALICE');
    });
  });

  describe('un document qui existe sans être lisible', () => {
    // Écrits par le SDK Admin, comme le fait la synchronisation : on ne
    // normalise pas un miroir cassé en annuaire vide, tout le monde
    // recevrait `commercial: false`.
    const membre = { airtableId: 'rec1', email: 'alice@medere.fr', nom: 'Alice' };
    const cas: Array<[string, Record<string, unknown>]> = [
      ['`membres` absent', { ecartees: [], syncLe: Timestamp.now() }],
      ['`membres` n’est pas un tableau', { membres: 'alice@medere.fr', ecartees: [], syncLe: Timestamp.now() }],
      ['un membre sans adresse', { membres: [membre, { airtableId: 'rec2', nom: 'Sans adresse' }], ecartees: [] }],
      ['un membre à l’adresse vide', { membres: [{ ...membre, email: '  ' }], ecartees: [] }],
      ['un membre à l’adresse qui n’est pas une chaîne', { membres: [{ ...membre, email: 42 }], ecartees: [] }],
    ];

    it.each(cas)('%s : lève ErreurAnnuaireIllisible', async (_nom, document) => {
      await etat.base!.doc('annuaire/commerciaux').set(document);

      const lecture = lireAnnuaire();
      await expect(lecture).rejects.toThrow(ErreurAnnuaireIllisible);
      await expect(lecture).rejects.toThrow(/illisible.*Relancez la synchronisation/s);
    });

    it('une liste de membres vide est illisible : la synchronisation n’en écrit jamais', async () => {
      await etat.base!.doc('annuaire/commerciaux').set({ membres: [], ecartees: [], syncLe: Timestamp.now() });

      const lecture = lireAnnuaire();
      await expect(lecture).rejects.toThrow(ErreurAnnuaireIllisible);
      await expect(lecture).rejects.toThrow(/illisible.*Relancez la synchronisation/s);
    });
  });
});
