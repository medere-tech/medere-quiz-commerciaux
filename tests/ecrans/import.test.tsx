// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rendre } from './aide';
import { fausseAuth } from '../aide/faux';

/** 08 · L'import : ce que l'écran dit de la publication, avant et après le clic. */

const ecrites: { enonce: string; statut: string }[] = [];

vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  enoncesDejaEnBanque: async () => new Set<string>(),
  creerQuestion: async (question) => {
    ecrites.push(question);
    return `q${ecrites.length}`;
  },
}));

vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerFormations: async () => [
    {
      id: 'f-1',
      airtableId: 'rec1',
      numeroActionDpc: '99000001',
      nom: 'Urgences au cabinet dentaire',
      cibles: ['Chirurgien-dentiste'],
      format: 'Présentiel',
      modalite: 'Formation continue',
      blocsCertification: ['1'],
      dureeTotale: '14 heures',
      urlWebflow: '',
      sujetId: null,
      actif: true,
      syncLe: null,
    },
  ],
}));

vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth({ uid: 'uid-noemie', displayName: 'Noémie' }),
}));

const { default: PageImport } = await import('@/app/admin/import/page');

const ligne = (enonce: string, explication = 'Parce que.', angle = 'Public et conditions') =>
  ['choix multiples', enonce, '', 'Oui|Non', '1', explication, '', 'Urgences au cabinet dentaire', angle].join('\t');
const ENTETE = 'format\tenonce\tcontexte\treponses\tbonnesReponses\texplication\targumentaire\tformations\ttheme';

beforeEach(() => {
  ecrites.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function coller(...lignes: string[]) {
  await act(async () => {
    rendre(<PageImport />);
  });
  await act(async () => {
    fireEvent.change(screen.getByPlaceholderText(/^format/), {
      target: { value: [ENTETE, ...lignes].join('\n') },
    });
  });
}

describe('importer publie', () => {
  it('le dit avant le clic, puis au compte rendu, et n’écrit que les lignes justes', async () => {
    await coller(ligne('Première ?'), ligne('Deuxième ?'), ligne('Sans explication ?', ''));

    expect(
      screen.getByText(/Ces 2 questions seront publiées dès l’import : les commerciaux les verront aussitôt/),
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/brouillon/i);
    expect(ecrites).toEqual([]);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Importer 2 questions/ }));
    });
    await waitFor(() => expect(screen.getByText(/2 questions importées et publiées/)).toBeTruthy());
    expect(ecrites.map(({ enonce, statut }) => [enonce, statut])).toEqual([
      ['Première ?', 'publiee'],
      ['Deuxième ?', 'publiee'],
    ]);
    expect(screen.getByRole('link', { name: 'Voir les questions dans la banque' })).toBeTruthy();
  });

  it('un doublon ou un angle hors liste se signale sans bloquer', async () => {
    await coller(ligne('La même ?'), ligne('La même ?'), ligne('Autre ?', 'Parce que.', 'Angle inventé'));
    expect(screen.getByRole('button', { name: /^Importer 3 questions/ })).toBeTruthy();
    expect(document.body.textContent).toMatch(/doublon|déjà/i);
    expect(document.body.textContent).toMatch(/hors liste|angle/i);
  });
});
