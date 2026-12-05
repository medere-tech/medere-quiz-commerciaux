// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AnnuaireCommerciauxEcran,
  type AnnuaireLu,
} from '@/composants/admin/AnnuaireCommerciaux';

/**
 * L'annuaire des commerciaux sur l'écran Formations : ce que la personne lit.
 *
 * Seul le miroir est fourni, en promesse comme la page le fait. On interroge
 * l'écran par texte visible.
 */

const MIROIR: AnnuaireLu = {
  membres: [
    { airtableId: 'recAlice000000001', email: 'alice@medere.fr', nom: 'Alice Martin' },
    { airtableId: 'recBob00000000001', email: 'bob@medere.fr', nom: 'Bob Durand' },
  ],
  ecartees: [{ airtableId: 'recDehors000000001', nom: 'Chloé Dehors', motif: 'horsDomaine' }],
  syncLeMs: 1_700_000_000_000,
};

/**
 * La promesse du miroir se lit par `use()` : le rendu doit être laissé finir
 * dans `act`, sans quoi rien n'est encore à l'écran.
 */
async function monter(ecran: ReactElement) {
  await act(async () => {
    render(ecran);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("L'annuaire des commerciaux", () => {
  it('liste les membres retenus (nom, adresse) et les lignes écartées avec leur motif', async () => {
    await monter(<AnnuaireCommerciauxEcran annuaire={Promise.resolve(MIROIR)} />);

    expect(screen.getByText('Alice Martin')).toBeTruthy();
    expect(screen.getByText('alice@medere.fr')).toBeTruthy();
    expect(screen.getByText('Bob Durand')).toBeTruthy();
    expect(screen.getByText('bob@medere.fr')).toBeTruthy();
    expect(screen.getByText('Chloé Dehors')).toBeTruthy();
    expect(screen.getByText('hors domaine')).toBeTruthy();
    expect(document.body.textContent).toContain('2 commerciaux retenus');
  });

  it('dit les quatre motifs en français', async () => {
    await monter(
      <AnnuaireCommerciauxEcran
        annuaire={Promise.resolve({
          ...MIROIR,
          ecartees: [
            { airtableId: 'rec1', nom: 'A', motif: 'sansAdresse' },
            { airtableId: 'rec2', nom: 'B', motif: 'adresseInvalide' },
            { airtableId: 'rec3', nom: 'C', motif: 'doublon' },
          ],
        })}
      />,
    );

    expect(screen.getByText('sans adresse')).toBeTruthy();
    expect(screen.getByText('adresse invalide')).toBeTruthy();
    expect(screen.getByText('doublon')).toBeTruthy();
  });

  it("miroir absent : la liste n'a jamais été synchronisée", async () => {
    await monter(<AnnuaireCommerciauxEcran annuaire={Promise.resolve(null)} />);

    expect(screen.getByText("La liste des commerciaux n'a jamais été synchronisée.")).toBeTruthy();
  });

  it("une panne de l'annuaire se dit à côté de la liste", async () => {
    await monter(
      <AnnuaireCommerciauxEcran
        annuaire={Promise.resolve(MIROIR)}
        sortie={{ erreur: "L'option « Actif » est introuvable." }}
      />,
    );

    expect(screen.getByText('Annuaire des commerciaux non synchronisé')).toBeTruthy();
    expect(screen.getByText("L'option « Actif » est introuvable.")).toBeTruthy();
    expect(screen.getByText('Alice Martin')).toBeTruthy();
  });

  it('une lecture du miroir en échec se dit, sans emporter le reste', async () => {
    // L'erreur de rendu attrapée par la frontière est journalisée par React.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await monter(
      <AnnuaireCommerciauxEcran
        annuaire={Promise.reject(new Error('lecture refusée'))}
        sortie={{ luesAirtable: 3, membres: 2, ecartees: [] }}
      />,
    );

    expect(screen.getByText('Liste des commerciaux indisponible')).toBeTruthy();
    expect(document.body.textContent).toContain('2 membres retenus');
  });
});
