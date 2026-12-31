import { afterEach, describe, expect, it, vi } from 'vitest';

import { CHAMPS, CHAMPS_SUJET, TABLE_SUJETS } from '@/lib/airtable/contrat';
import {
  CHAMPS_COMMERCIAL,
  OPTION_ACTIF,
  TABLE_COMMERCIAUX,
} from '@/lib/airtable/commerciaux';

/**
 * Ce que la synchronisation demande à Airtable — l'adresse elle-même, pas le
 * code qui la construit.
 *
 * **Le défaut que ce test garde.** Sans liste `fields[]`, Airtable renvoie
 * toutes les colonnes : la synchronisation lisait Prix, Devis et Indemnisation
 * depuis le premier lot, alors que le contrat dit de ne pas les lire. Ils
 * étaient ignorés à la conversion — et transitaient quand même par le serveur.
 *
 * Seul `fetch` est simulé : il enregistre l'adresse demandée et répond une
 * page vide, de la forme que l'API rend.
 */

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    adressesQualite: [],
    airtable: { jeton: 'jeton-de-test', baseId: 'appBaseDeTest0000', tableFormations: 'tblFormations0000' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

const { lireCommerciaux, lireSujets, lireFormations, libelleOption } = await import('@/lib/airtable/client');

function demandes(): URL[] {
  const adresses: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (adresse: URL) => {
      adresses.push(new URL(adresse));
      return new Response(JSON.stringify({ records: [] }), { status: 200 });
    }),
  );
  return adresses;
}

/** Un faux `fetch` qui rend `corps` et enregistre adresse et méthode. */
function reponds(corps: unknown) {
  const appels: { adresse: URL; methode: string | undefined }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (adresse: URL, init?: RequestInit) => {
      appels.push({ adresse: new URL(adresse), methode: init?.method });
      return new Response(JSON.stringify(corps), { status: 200 });
    }),
  );
  return appels;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Airtable — seuls les champs du contrat sont demandés', () => {
  it('la table Formations : les champs du contrat, et eux seuls', async () => {
    const adresses = demandes();
    await lireFormations();

    expect(adresses).toHaveLength(1);
    expect(adresses[0]?.pathname).toBe('/v0/appBaseDeTest0000/tblFormations0000');
    expect(adresses[0]?.searchParams.getAll('fields[]').sort()).toEqual(
      Object.values(CHAMPS).sort(),
    );
    expect(adresses[0]?.searchParams.get('returnFieldsByFieldId')).toBe('true');
  });

  it('ni Prix, ni Indemnisation, ni Devis', async () => {
    const adresses = demandes();
    await lireFormations();

    const demandes_ = adresses[0]?.searchParams.getAll('fields[]') ?? [];
    // Identifiants relevés au schéma de la base (docs/airtable-formations.md).
    for (const interdit of ['fldJQgWNl3AL0ofSN', 'fldx61z8Mjr6ezyg8', 'fldrS4zLnBcVc7G8n']) {
      expect(demandes_).not.toContain(interdit);
    }
    // Ni le champ de recherche, dont la forme change selon l'outil qui le lit.
    expect(demandes_).not.toContain('fldWnTXMH3bsdUQbx');
  });

  it('la table Sujets : son nom, et rien d’autre', async () => {
    const adresses = demandes();
    await lireSujets();

    expect(adresses[0]?.pathname).toBe(`/v0/appBaseDeTest0000/${TABLE_SUJETS}`);
    expect(adresses[0]?.searchParams.getAll('fields[]')).toEqual(Object.values(CHAMPS_SUJET));
  });
});

describe('Airtable — la table Commerciaux', () => {
  it('ses quatre champs, par identifiant, et eux seuls', async () => {
    const adresses = demandes();
    await lireCommerciaux();

    expect(adresses).toHaveLength(1);
    expect(adresses[0]?.pathname).toBe(`/v0/appBaseDeTest0000/${TABLE_COMMERCIAUX}`);
    expect(adresses[0]?.searchParams.getAll('fields[]').sort()).toEqual(
      Object.values(CHAMPS_COMMERCIAL).sort(),
    );
    expect(adresses[0]?.searchParams.get('returnFieldsByFieldId')).toBe('true');
  });
});

describe("Airtable — le libellé d'une option, lu au schéma", () => {
  const schema = {
    tables: [
      { id: 'tblAutre0000000', name: 'Autre', fields: [] },
      {
        id: TABLE_COMMERCIAUX,
        name: 'Commerciaux',
        fields: [
          { id: 'fldAutre0000000', name: 'Autre', type: 'singleLineText' },
          {
            id: CHAMPS_COMMERCIAL.statut,
            name: 'Statut',
            type: 'singleSelect',
            options: {
              choices: [
                { id: OPTION_ACTIF, name: 'En poste', color: 'greenBright' },
                { id: 'selInactif000000', name: 'Parti' },
              ],
            },
          },
        ],
      },
    ],
  };

  it("interroge l'API des métadonnées, en GET, et rend le nom de l'option", async () => {
    const appels = reponds(schema);
    const libelle = await libelleOption(TABLE_COMMERCIAUX, CHAMPS_COMMERCIAL.statut, OPTION_ACTIF);

    expect(libelle).toBe('En poste');
    expect(appels).toHaveLength(1);
    expect(appels[0]?.adresse.pathname).toBe('/v0/meta/bases/appBaseDeTest0000/tables');
    expect(appels[0]?.methode).toBe('GET');
  });

  it("rend undefined quand l'option, le champ ou la table n'existent plus", async () => {
    reponds(schema);
    expect(await libelleOption(TABLE_COMMERCIAUX, CHAMPS_COMMERCIAL.statut, 'selDisparue0000')).toBe(
      undefined,
    );
    expect(await libelleOption(TABLE_COMMERCIAUX, 'fldDisparu000000', OPTION_ACTIF)).toBe(undefined);
    expect(await libelleOption('tblDisparue00000', CHAMPS_COMMERCIAL.statut, OPTION_ACTIF)).toBe(
      undefined,
    );
  });

  it("refuse une réponse qui n'a pas la forme d'un schéma", async () => {
    reponds({ erreur: 'autre chose' });
    await expect(
      libelleOption(TABLE_COMMERCIAUX, CHAMPS_COMMERCIAL.statut, OPTION_ACTIF),
    ).rejects.toThrow(/inattendue/);
  });
});
