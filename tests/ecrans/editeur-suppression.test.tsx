// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { question, rendre, session } from './aide';
import { fausseAuth, fausseIntention, fausseRequete, fauxRouteur } from '../aide/faux';
import type { Session } from '@/lib/session/depot';

/** 07 · Supprimer depuis l'éditeur : la même garde que la corbeille de la banque. */

const seancesAVenirContenant = vi.fn<(id: string) => Promise<Session[]>>();
const supprimerQuestion = vi.fn<(id: string) => Promise<void>>();
const ouvrir = vi.fn();

vi.mock(import('@/lib/session/depot'), async (original) => ({
  ...(await original()),
  seancesAVenirContenant: (id) => seancesAVenirContenant(id),
}));
vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  chargerQuestion: async () => question({ id: 'q7', enonce: 'Le DPC est-il obligatoire ?' }),
  supprimerQuestion: (id) => supprimerQuestion(id),
}));
vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerFormations: async () => [],
}));
vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth({ uid: 'uid-noemie', displayName: 'Noémie' }),
}));
vi.mock(import('@/lib/navigation/intention'), () => fausseIntention());
const routeur = fauxRouteur({ push: ouvrir });
vi.mock(import('next/navigation'), async (original) => ({
  ...(await original()),
  useRouter: () => routeur,
  useParams: <T,>() => ({ id: 'q7' }) as T,
  useSearchParams: () => fausseRequete('retour=page%3D2'),
}));

const { default: PageEditeur } = await import('@/app/admin/questions/[id]/page');

const bouton = (name: string) => screen.getAllByRole('button', { name }).at(-1)!;
const cliquer = async (name: string) => {
  await act(async () => {
    fireEvent.click(bouton(name));
  });
};

beforeEach(async () => {
  seancesAVenirContenant.mockReset().mockResolvedValue([]);
  supprimerQuestion.mockReset().mockResolvedValue();
  ouvrir.mockReset();
  await act(async () => {
    rendre(<PageEditeur />);
  });
});
afterEach(cleanup);

it('avertit de la séance à venir avant d’effacer quoi que ce soit', async () => {
  seancesAVenirContenant.mockResolvedValue([session({ titre: 'Séance du 7 janvier', statut: 'attente' })]);
  await cliquer('Supprimer');
  expect(seancesAVenirContenant).toHaveBeenCalledWith('q7');
  expect(screen.getByRole('dialog').textContent).toContain('« Séance du 7 janvier »');
  expect(screen.getByRole('dialog').textContent).toContain('Le DPC est-il obligatoire ?');
  expect(supprimerQuestion).not.toHaveBeenCalled();
});

it('dit quand les séances n’ont pas pu être vérifiées', async () => {
  seancesAVenirContenant.mockRejectedValue(new Error('hors ligne'));
  await cliquer('Supprimer');
  expect(screen.getByText(/Impossible de vérifier si une séance/)).toBeTruthy();
});

it('efface après confirmation, et revient à la page quittée de la banque', async () => {
  await cliquer('Supprimer');
  await cliquer('Supprimer');
  expect(supprimerQuestion).toHaveBeenCalledExactlyOnceWith('q7');
  expect(ouvrir).toHaveBeenCalledWith('/admin/questions?page=2');
});

it('reste sur la question quand l’effacement échoue', async () => {
  supprimerQuestion.mockRejectedValue(new Error('permission-denied'));
  await cliquer('Supprimer');
  await cliquer('Supprimer');
  expect(ouvrir).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByText(/La suppression a échoué/)).toBeTruthy();
});
