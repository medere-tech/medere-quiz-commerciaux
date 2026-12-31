import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RapportAnnuaire } from '@/lib/airtable/annuaire';
import type { RapportSynchronisation } from '@/lib/airtable/synchronisation';
import type { RapportRappels, RapportRapports, RapportReprise } from '@/lib/serveur/envois';
import type { RapportRelance } from '@/lib/serveur/relance-slack';

/**
 * La route de synchronisation rend `{ formations, commerciaux }` — plus
 * `rappels`, `rapports`, `relance` et `envois` sur l'appel planifié —, chacune avec
 * son succès ou son erreur. Les deux synchronisations sont simulées : c'est
 * l'aiguillage de la route qu'on éprouve — les statuts HTTP, et le fait
 * qu'une panne de l'annuaire n'emporte pas les formations.
 */

type RapportEnvois = RapportReprise;

const etat = vi.hoisted(() => ({
  formations: undefined as (() => Promise<RapportSynchronisation>) | undefined,
  commerciaux: undefined as (() => Promise<RapportAnnuaire>) | undefined,
  envois: undefined as (() => Promise<RapportReprise>) | undefined,
  rappels: undefined as ((maintenantMs: number) => Promise<RapportRappels>) | undefined,
  rapports: undefined as ((maintenantMs: number) => Promise<RapportRapports>) | undefined,
  relance: undefined as ((maintenantMs: number) => Promise<RapportRelance>) | undefined,
  ordre: [] as string[],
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
    secretCron: 'secret-de-test',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

vi.mock(import('@/lib/airtable/synchronisation'), async (original) => ({
  ...(await original()),
  synchroniserFormations: async () => {
    etat.ordre.push('formations');
    return await etat.formations!();
  },
}));

vi.mock(import('@/lib/airtable/annuaire'), async (original) => ({
  ...(await original()),
  synchroniserCommerciaux: async () => {
    etat.ordre.push('commerciaux');
    return await etat.commerciaux!();
  },
}));

// La file des envois a ses propres tests, sur l'émulateur
// (`tests/serveur/envois.test.ts`) : ici, on n'éprouve que l'aiguillage.
vi.mock(import('@/lib/serveur/envois'), async (original) => ({
  ...(await original()),
  reprendreEnvois: async () => {
    etat.ordre.push('envois');
    return await etat.envois!();
  },
  planifierRappels: async ({ maintenantMs }: { maintenantMs: number }) => {
    etat.ordre.push('rappels');
    return await etat.rappels!(maintenantMs);
  },
  planifierRapports: async ({ maintenantMs }: { maintenantMs: number }) => {
    etat.ordre.push('rapports');
    return await etat.rapports!(maintenantMs);
  },
}));

// La relance Slack aussi (`tests/serveur/relance-slack.test.ts`).
vi.mock(import('@/lib/serveur/relance-slack'), async (original) => ({
  ...(await original()),
  envoyerRelances: async ({ maintenantMs }: { maintenantMs: number }) => {
    etat.ordre.push('relance');
    return await etat.relance!(maintenantMs);
  },
}));

// Le bouton du back-office : un administrateur connecté. La garde elle-même
// est éprouvée par `tests/auth/session-serveur.test.ts`.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => ({
  ...(await original()),
  exigerAdmin: async () => ({
    uid: 'uid-noemie',
    email: 'noemie@medere.fr',
    nom: 'Noémie',
    admin: true,
    qualite: false,
    commercial: false,
    renouvellementConseille: false,
  }),
}));

const { GET, POST, maxDuration } = await import('@/app/api/airtable/sync/route');
const { BUDGET_REPRISE_MS } = await import('@/lib/serveur/envois');
const { BUDGET_RELANCE_MS } = await import('@/lib/serveur/relance-slack');
const { ErreurSynchronisation } = await import('@/lib/airtable/synchronisation');
const { ErreurAirtable } = await import('@/lib/airtable/client');

const requete = () =>
  new Request('http://localhost/api/airtable/sync', {
    headers: { authorization: 'Bearer secret-de-test' },
  });

const rapportFormations: RapportSynchronisation = {
  lanceeLe: '2026-11-25T08:00:00.000Z',
  dureeMs: 850,
  luesAirtable: 12,
  creees: 1,
  misesAJour: 10,
  desactivees: 0,
  rejetees: 0,
  rejets: [],
  statutsInconnus: [],
  statutsAbsentsNombre: 0,
  statutsAbsents: [],
  sujetsLus: 5,
  sujetsDesactives: 0,
  sujetsIntrouvables: [],
};
const rapportAnnuaire: RapportAnnuaire = { luesAirtable: 4, membres: 3, ecartees: [] };
const rapportEnvois: RapportEnvois = { repris: 3, envoyes: 1, echecs: 1, pannes: 1, restants: 0, caducs: 0 };
const rapportRappels: RapportRappels = { planifies: 2, dejaLa: 1, erreurs: 0 };
const rapportRapports: RapportRapports = { planifies: 1, dejaLa: 0, erreurs: 0 };
const rapportRelance: RapportRelance = {
  arret: null,
  envoyees: 2,
  echecs: 0,
  inconnues: 0,
  dejaReservees: 0,
  dejaJoue: 6,
  sansIdentifiant: 1,
  lecturesEnEchec: 0,
  nonAtteints: 0,
};

beforeEach(() => {
  etat.formations = async () => rapportFormations;
  etat.commerciaux = async () => rapportAnnuaire;
  etat.envois = async () => rapportEnvois;
  etat.rappels = async () => rapportRappels;
  etat.rapports = async () => rapportRapports;
  etat.relance = async () => rapportRelance;
  etat.ordre = [];
});

describe('La durée de la route planifiée', () => {
  it('déclare 60 s : au-delà du budget de reprise, et dans ce que le plan Hobby accepte', () => {
    // Sans déclaration, la plateforme applique sa valeur par défaut, qui ne laisse pas toujours
    // aux deux synchronisations et à la reprise des envois le temps de finir.
    expect(maxDuration).toBe(60);
    expect(maxDuration * 1000).toBeGreaterThan(BUDGET_REPRISE_MS);
  });

  it('laisse à la reprise des mails ses 40 s, une fois le budget de la relance dépensé', () => {
    expect(maxDuration * 1000 - BUDGET_RELANCE_MS).toBeGreaterThanOrEqual(40_000);
  });
});

describe('La route de synchronisation', () => {
  it('rend les six rapports quand tout passe : synchronisations, rappels, rapports d’état, relance, puis la file', async () => {
    const avant = Date.now();
    let instant: number | undefined;
    let instantRapports: number | undefined;
    etat.rappels = async (maintenantMs) => {
      instant = maintenantMs;
      return rapportRappels;
    };
    etat.rapports = async (maintenantMs) => {
      instantRapports = maintenantMs;
      return rapportRapports;
    };
    const reponse = await GET(requete());
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({
      formations: rapportFormations,
      commerciaux: rapportAnnuaire,
      rappels: rapportRappels,
      rapports: rapportRapports,
      relance: rapportRelance,
      envois: rapportEnvois,
    });
    // Les rappels et les rapports d’état avant la reprise : ceux du jour partent dans la même exécution.
    expect(etat.ordre).toEqual(['formations', 'commerciaux', 'rappels', 'rapports', 'relance', 'envois']);
    // L'instant est celui de la tâche, pas une valeur figée.
    expect(instant).toBeGreaterThanOrEqual(avant);
    expect(instantRapports).toBeGreaterThanOrEqual(instant!);
    expect(instantRapports).toBeLessThanOrEqual(Date.now());
  });

  it('une panne des rapports d’état est journalisée et dite dans rapports.erreur ; la reprise passe quand même', async () => {
    const panne = new Error('détail interne de la base');
    etat.rapports = async () => {
      throw panne;
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await GET(requete());
      const corps = await reponse.json();
      expect(reponse.status).toBe(200);
      expect(corps.rapports.erreur).toBeTypeOf('string');
      expect(corps.rapports.erreur).not.toMatch(/détail interne/);
      expect(corps.rappels).toEqual(rapportRappels);
      expect(corps.envois).toEqual(rapportEnvois);
      expect(etat.ordre).toEqual(['formations', 'commerciaux', 'rappels', 'rapports', 'relance', 'envois']);
      expect(bruit).toHaveBeenCalledWith('Planification des rapports d’état interrompue', panne);
    } finally {
      bruit.mockRestore();
    }
  });

  it('une panne de la relance est journalisée et dite dans relance.erreur ; la reprise passe quand même', async () => {
    const panne = new Error('détail interne de la base');
    etat.relance = async () => {
      throw panne;
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await GET(requete());
      const corps = await reponse.json();
      expect(reponse.status).toBe(200);
      expect(corps.relance).toEqual({ erreur: expect.any(String) });
      expect(corps.relance.erreur).not.toMatch(/détail interne/);
      expect(corps.envois).toEqual(rapportEnvois);
      expect(etat.ordre).toEqual(['formations', 'commerciaux', 'rappels', 'rapports', 'relance', 'envois']);
      expect(bruit).toHaveBeenCalledWith('Relance Slack interrompue', panne);
    } finally {
      bruit.mockRestore();
    }
  });

  it('une panne des rappels est journalisée et dite dans rappels.erreur ; la reprise passe quand même', async () => {
    const panne = new Error('détail interne de la base');
    etat.rappels = async () => {
      throw panne;
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await GET(requete());
      const corps = await reponse.json();
      expect(reponse.status).toBe(200);
      expect(corps.rappels.erreur).toBeTypeOf('string');
      expect(corps.rappels.erreur).not.toMatch(/détail interne/);
      expect(corps.envois).toEqual(rapportEnvois);
      expect(corps.rapports).toEqual(rapportRapports);
      expect(etat.ordre).toEqual(['formations', 'commerciaux', 'rappels', 'rapports', 'relance', 'envois']);
      expect(bruit).toHaveBeenCalledWith('Planification des rappels interrompue', panne);
    } finally {
      bruit.mockRestore();
    }
  });

  it('traite la file des envois même quand l’annuaire a échoué', async () => {
    etat.commerciaux = async () => {
      throw new ErreurSynchronisation('Aucun commercial actif.');
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const corps = await (await GET(requete())).json();
      expect(corps.commerciaux).toEqual({ erreur: 'Aucun commercial actif.' });
      expect(corps.envois).toEqual(rapportEnvois);
    } finally {
      bruit.mockRestore();
    }
  });

  it('une panne de la reprise est journalisée et dite dans envois.erreur, sans effacer le reste ni rien divulguer', async () => {
    const panne = new Error('détail interne de la base');
    etat.envois = async () => {
      throw panne;
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reponse = await GET(requete());
      const corps = await reponse.json();
      expect(reponse.status).toBe(200);
      expect(corps.formations).toEqual(rapportFormations);
      expect(corps.commerciaux).toEqual(rapportAnnuaire);
      expect(corps.envois.erreur).toBeTypeOf('string');
      expect(corps.envois.erreur).not.toMatch(/détail interne/);
      expect(bruit).toHaveBeenCalledWith('Reprise des envois interrompue', panne);
    } finally {
      bruit.mockRestore();
    }
  });

  it('le bouton du back-office (POST) ne planifie ni rappels ni rapports d’état, ne relance personne et ne traite pas la file', async () => {
    const reponse = await POST(
      new Request('http://localhost/api/airtable/sync', { method: 'POST', body: JSON.stringify({ forcer: true }) }),
    );
    expect(reponse.status).toBe(200);
    const corps = await reponse.json();
    expect(corps).not.toHaveProperty('envois');
    expect(corps).not.toHaveProperty('rappels');
    expect(corps).not.toHaveProperty('rapports');
    expect(corps).not.toHaveProperty('relance');
    expect(etat.ordre).toEqual(['formations', 'commerciaux']);
  });

  it('un appel non autorisé ne traite pas la file des envois', async () => {
    await GET(new Request('http://localhost/api/airtable/sync'));
    expect(etat.ordre).toEqual([]);
  });

  it('vercel.json ne déclare toujours qu’un seul cron, celui de la synchronisation', () => {
    const configuration = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons?: { path: string }[] };
    expect(configuration.crons?.map((cron) => cron.path)).toEqual(['/api/airtable/sync']);
  });

  it("une erreur Airtable sur l'annuaire n'empêche pas les formations", async () => {
    etat.commerciaux = async () => {
      throw new ErreurAirtable('Airtable refuse le jeton (401).', 401);
    };

    const reponse = await GET(requete());
    const corps = await reponse.json();

    expect(reponse.status).toBe(200);
    expect(corps.formations).toEqual(rapportFormations);
    expect(corps.commerciaux.erreur).toMatch(/refuse le jeton/);
  });

  it("un garde-fou de l'annuaire est dit dans commerciaux.erreur, sans toucher aux formations", async () => {
    etat.commerciaux = async () => {
      throw new ErreurSynchronisation('Aucun commercial actif.');
    };

    const corps = await (await GET(requete())).json();

    expect(corps.formations).toEqual(rapportFormations);
    expect(corps.commerciaux).toEqual({ erreur: 'Aucun commercial actif.' });
  });

  it("journalise toute erreur de l'annuaire, connue ou non, bien que la route réponde 200", async () => {
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const connue = new ErreurSynchronisation('Aucun commercial actif.');
      etat.commerciaux = async () => {
        throw connue;
      };
      await GET(requete());
      expect(bruit).toHaveBeenCalledWith("Synchronisation de l'annuaire interrompue", connue);

      bruit.mockClear();
      const airtable = new ErreurAirtable('Airtable a répondu 500.', 500);
      etat.commerciaux = async () => {
        throw airtable;
      };
      await GET(requete());
      expect(bruit).toHaveBeenCalledWith("Synchronisation de l'annuaire interrompue", airtable);
    } finally {
      bruit.mockRestore();
    }
  });

  it('une erreur inattendue sur l’annuaire est dite sans détail interne', async () => {
    etat.commerciaux = async () => {
      throw new Error('secret interne');
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});

    const corps = await (await GET(requete())).json();

    expect(corps.formations).toEqual(rapportFormations);
    expect(corps.commerciaux.erreur).toBeTypeOf('string');
    expect(corps.commerciaux.erreur).not.toMatch(/secret interne/);
    bruit.mockRestore();
  });

  it('garde les statuts actuels quand ce sont les formations qui échouent', async () => {
    etat.formations = async () => {
      throw new ErreurSynchronisation('Aucune formation.');
    };
    let reponse = await GET(requete());
    expect(reponse.status).toBe(409);
    // Le corps garde son `erreur` d'avant ; le sort de l'annuaire et de la
    // file des envois s'y ajoutent.
    expect(await reponse.json()).toEqual({
      erreur: 'Aucune formation.',
      commerciaux: rapportAnnuaire,
      rappels: rapportRappels,
      rapports: rapportRapports,
      relance: rapportRelance,
      envois: rapportEnvois,
    });

    etat.formations = async () => {
      throw new ErreurAirtable('Airtable a répondu 500.', 500);
    };
    reponse = await GET(requete());
    expect(reponse.status).toBe(502);

    etat.formations = async () => {
      throw new Error('imprévu');
    };
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    reponse = await GET(requete());
    expect(reponse.status).toBe(500);
    bruit.mockRestore();
  });

  it("n'appelle pas l'annuaire quand les formations sont ignorées pour cause d'intervalle", async () => {
    const appel = vi.fn(async () => rapportAnnuaire);
    etat.commerciaux = appel;
    etat.formations = async () => ({
      ...rapportFormations,
      luesAirtable: 0,
      creees: 0,
      misesAJour: 0,
      ignoree: true,
      motif: 'Trop tôt.',
    });

    const corps = await (await GET(requete())).json();

    expect(appel).not.toHaveBeenCalled();
    expect(corps.commerciaux).toEqual({ ignoree: true, motif: 'Trop tôt.' });
  });

  it("n'appelle pas l'annuaire quand la requête n'est pas autorisée", async () => {
    const appel = vi.fn(async () => rapportAnnuaire);
    etat.commerciaux = appel;
    const reponse = await GET(new Request('http://localhost/api/airtable/sync'));
    expect(reponse.status).toBe(401);
    expect(appel).not.toHaveBeenCalled();
  });
});
