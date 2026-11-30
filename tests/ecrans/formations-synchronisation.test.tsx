// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseAuth, fausseRequete, fauxRouteur } from '../aide/faux';

/**
 * Synchroniser depuis l'écran Formations : quand l'annuaire est écrit et que les
 * formations échouent, la page doit quand même relire le miroir de l'annuaire.
 * Sans quoi la liste affichée reste celle d'avant, sous un compte rendu vert.
 *
 * Les lectures Firestore sont remplacées par des listes vides ; seul le POST de
 * synchronisation est ce que l'on fait varier.
 */

const rafraichir = vi.fn();

vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth(null),
}));

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ refresh: rafraichir }),
  usePathname: () => '/admin/formations',
  useSearchParams: () => fausseRequete(),
}));

vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerPageFormations: async () => ({ formations: [], curseur: null, encore: false }),
  chargerToutesLesFormations: async () => [],
  compterFormations: async () => 0,
  chargerDernierRapport: async () => null,
}));

vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  compterServiesParFormation: async () => new Map(),
  compterBrouillonsParFormation: async () => ({ parFormation: new Map(), total: 0 }),
}));

vi.mock(import('@/lib/sujets/depot'), async (original) => ({
  ...(await original()),
  chargerNomsDeSujets: async () => new Map(),
  chargerPresentations: async () => new Map(),
}));

const { EcranFormations } = await import('@/app/admin/formations/EcranFormations');

const RAPPORT_ANNUAIRE = { luesAirtable: 4, membres: 3, ecartees: [] };

function reponseDeLaRoute(corps: unknown, statut: number) {
  return vi.fn(async () => new Response(JSON.stringify(corps), { status: statut }));
}

async function synchroniser() {
  await act(async () => {
    render(<EcranFormations maitriseEquipe={Promise.resolve({})} annuaire={Promise.resolve(null)} />);
  });
  const bouton = await screen.findByRole('button', { name: /Synchroniser depuis Airtable/ });
  await act(async () => {
    fireEvent.click(bouton);
  });
}

beforeEach(() => {
  rafraichir.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('La synchronisation depuis l’écran Formations', () => {
  it('relit la page quand l’annuaire est écrit alors que les formations échouent', async () => {
    vi.stubGlobal(
      'fetch',
      reponseDeLaRoute(
        { erreur: 'Airtable ne répond pas.', commerciaux: RAPPORT_ANNUAIRE },
        502,
      ),
    );

    await synchroniser();

    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
  });

  it('ne relit pas la page quand l’annuaire est en erreur lui aussi', async () => {
    vi.stubGlobal(
      'fetch',
      reponseDeLaRoute(
        { erreur: 'Airtable ne répond pas.', commerciaux: { erreur: 'Annuaire indisponible.' } },
        502,
      ),
    );

    await synchroniser();

    // Le message d'erreur s'affiche une fois la réponse traitée : seulement alors, l'absence d'appel veut dire quelque chose.
    await screen.findByText('Airtable ne répond pas.');
    expect(rafraichir).not.toHaveBeenCalled();
  });
});
