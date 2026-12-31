// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseAuth, fausseRequete, fauxRouteur } from '../aide/faux';
import type { Formation } from '@/lib/formations/lecture';

/**
 * 11 · Formations : pages, recherche, et ce qui se lit. Ce que Firestore fait
 * de ces demandes est dans `tests/depot/formations-pages.test.ts`.
 */

let base: Formation[] = [];
/** Un total périmé, rendu tant que la liste n'a pas été lue. */
let totalPerime: number | null = null;
let sansStatut: string[] = [];
const pagesLues: number[] = [];
let rapatriements = 0;
const comptages: { ids: string[]; signal: AbortSignal }[] = [];

const formation = (rang: number, plus: Partial<Formation> = {}): Formation => ({
  id: `f${rang}`, numeroActionDpc: String(99_000_000 + rang),
  nom: `Formation ${String(rang).padStart(3, '0')}`, cibles: ['Médecin'], format: 'E-Learning',
  modalite: 'Formation continue', blocsCertification: ['1'], dureeTotale: '7', urlWebflow: '',
  sujetId: null, actif: true, ...plus,
});
const filtrer = (filtre: string) =>
  base.filter((f) => filtre === 'toutes' || f.actif === (filtre === 'actives'));

vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerPageFormations: async (filtre, { page, parPage }) => {
    pagesLues.push(page);
    return { formations: filtrer(filtre).slice((page - 1) * parPage, page * parPage), reperes: [] };
  },
  chargerToutesLesFormations: async (filtre) => {
    rapatriements += 1;
    return filtrer(filtre);
  },
  compterFormations: async (filtre) => {
    if (totalPerime !== null && pagesLues.length === 0) return totalPerime;
    return filtrer(filtre).length;
  },
  chargerNomsDeFormations: async (ids) =>
    new Map(base.filter(({ id }) => ids.includes(id)).map(({ id, nom }) => [id, nom])),
  chargerDernierRapport: async () => ({
    lanceeLe: null, luesAirtable: 0, creees: 0, misesAJour: 0, desactivees: 0, rejetees: 0, rejets: [],
    statutsInconnus: [], statutsAbsentsNombre: sansStatut.length, statutsAbsents: sansStatut,
  }),
}));
vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  // Ne répond jamais : on regarde ce qui est demandé, et ce qui est abandonné.
  compterServiesParFormation: (ids, signal) => {
    comptages.push({ ids: [...ids], signal: signal! });
    return new Promise(() => {});
  },
  compterBrouillonsParFormation: async () => ({ parFormation: new Map(), total: 0 }),
}));
vi.mock(import('@/lib/sujets/depot'), async (original) => ({
  ...(await original()),
  chargerNomsDeSujets: async () => new Map(),
  chargerPresentations: async () => new Map(),
}));
vi.mock(import('@/lib/firebase/client'), () => ({ authentification: () => fausseAuth(null) }));

let adresse = fausseRequete();
vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur(),
  usePathname: () => '/admin/formations',
  useSearchParams: () => adresse,
}));

const { EcranFormations } = await import('@/app/admin/formations/EcranFormations');

beforeEach(() => {
  base = Array.from({ length: 50 }, (_, i) =>
    formation(i + 1, {
      actif: i < 45,
      ...(i === 43 ? { nom: 'Formation 044, éveil', cibles: ['Sage-femme'] } : {}),
    }),
  );
  totalPerime = null;
  sansStatut = [];
  pagesLues.length = 0;
  comptages.length = 0;
  rapatriements = 0;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

async function monter(requete = '') {
  adresse = fausseRequete(requete);
  window.history.replaceState(null, '', `/admin/formations${requete ? `?${requete}` : ''}`);
  await act(async () => {
    render(<EcranFormations maitriseEquipe={Promise.resolve({})} annuaire={Promise.resolve(null)} />);
  });
}
const cliquer = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const bouton = (name: string) => screen.getByRole('button', { name });
const region = () => screen.getByRole('region', { name: /^Formations, page/ });
const affichees = () => region().textContent!.match(/Formation \d{3}/g) ?? [];
const champ = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Chercher une formation' });
const chercher = async (value: string) => {
  await act(async () => {
    fireEvent.change(champ(), { target: { value } });
  });
};

describe('Les pages des formations', () => {
  it('ne lit que la page affichée', async () => {
    await monter();
    expect(affichees()).toHaveLength(20);
    expect(screen.getByText('1 à 20 sur 45')).toBeTruthy();
    await cliquer(bouton('Suivant'));
    expect(affichees()[0]).toBe('Formation 021');
    expect(document.activeElement).toBe(region());
    expect(window.location.search).toBe('?page=2');
    expect(pagesLues).toEqual([1, 2]);
    expect(rapatriements).toBe(0);
  });

  it('ne compte les questions que de la page, et abandonne le comptage quitté', async () => {
    await monter();
    expect(comptages).toHaveLength(1);
    expect(comptages[0]!.ids).toEqual(base.slice(0, 20).map(({ id }) => id));
    expect(comptages[0]!.signal.aborted).toBe(false);

    await cliquer(bouton('Suivant'));
    expect(comptages[0]!.signal.aborted).toBe(true);
    expect(comptages[1]!.ids).toEqual(base.slice(20, 40).map(({ id }) => id));

    cleanup();
    expect(comptages[1]!.signal.aborted).toBe(true);
  });

  it('ouvre la page de l’adresse, et la dernière quand elle n’existe plus', async () => {
    await monter('page=2');
    expect(affichees()[0]).toBe('Formation 021');
    cleanup();
    pagesLues.length = 0;
    await monter('page=900');
    expect(affichees()).toHaveLength(5);
    expect(window.location.search).toBe('?page=3');
    expect(pagesLues).toEqual([3]);
  });

  it('recule quand la liste a raccourci depuis le comptage', async () => {
    totalPerime = 100;
    await monter('page=5');
    expect(affichees()).toHaveLength(5);
    expect(window.location.search).toBe('?page=3');
    expect(pagesLues).toEqual([5, 3]);
  });

  it('changer de filtre ramène à la page 1', async () => {
    await monter('page=2');
    await cliquer(screen.getByRole('tab', { name: 'Toutes' }));
    expect(affichees()[0]).toBe('Formation 001');
    expect(screen.getByText('1 à 20 sur 50')).toBeTruthy();
  });
});

describe('La recherche des formations', () => {
  it.each([
    ['le nom, sans accent ni casse', 'EVEIL'],
    ['le numéro d’action', '99000044'],
    ['le public', 'sage-FEMME'],
  ])('trouve par %s, au-delà de la page affichée', async (_, terme) => {
    await monter('page=2');
    await chercher(terme);
    expect(affichees()).toEqual(['Formation 044']);
    expect(screen.getByText('1 résultat sur 45')).toBeTruthy();
    expect(screen.getByText(/^50 formations, dont 45 actives/)).toBeTruthy();
    expect(window.location.search).not.toContain('page');
  });

  it('pagine ses résultats sans rien relire', async () => {
    await monter('q=formation');
    await cliquer(bouton('Suivant'));
    expect(affichees()[0]).toBe('Formation 021');
    await chercher('formation 0');
    expect(affichees()[0]).toBe('Formation 001');
    expect(rapatriements).toBe(1);
  });

  it('dit qu’elle n’a rien donné, et s’efface', async () => {
    await monter();
    await chercher('zzz');
    expect(screen.getByText('Aucun résultat pour « zzz »')).toBeTruthy();
    expect(screen.queryByText('Aucune formation au référentiel')).toBeNull();
    await cliquer(bouton('Effacer la recherche'));
    expect(affichees()).toHaveLength(20);
    expect(document.activeElement).toBe(champ());
  });
});

it('nomme une formation sans statut qui n’est pas sur la page affichée', async () => {
  sansStatut = ['f50'];
  await monter();
  expect(affichees()).not.toContain('Formation 050');
  expect(screen.getByText('Formation 050')).toBeTruthy();
});
