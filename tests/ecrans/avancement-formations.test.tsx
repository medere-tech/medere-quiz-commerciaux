// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { question, rendre } from './aide';
import { fausseIntention, fausseRequete, fauxRouteur } from '../aide/faux';
import type { Formation } from '@/lib/formations/lecture';
import { ID_FORMATION_TRANSVERSE } from '@/lib/formations/transverse';
import { etatsDesQuestions, type EtatComplet } from '@/lib/serie/etats';
import { avancementParFormation, stadeDe } from '@/lib/serie/maitrise';

/**
 * « Avancement par formation » : la recherche, les deux filtres, les pages de
 * dix et l'adresse. L'avancement est calculé par le vrai code, sur de vraies
 * questions et de vrais états — jamais une forme écrite à la main.
 */

let adresse = fausseRequete();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur(),
  usePathname: () => '/',
  useSearchParams: () => adresse,
}));
vi.mock(import('@/lib/navigation/intention'), () => fausseIntention());
/* Le vrai `Link` ne laisse aucune trace de `prefetch` dans le document : on la pose. */
vi.mock('next/link', () => ({
  default: ({ href, prefetch, children, className }: { href: string; prefetch?: boolean; children: ReactNode; className?: string }) => (
    <a href={href} data-prechargement={String(prefetch)} className={className}>
      {children}
    </a>
  ),
}));

const { AvancementFormations } = await import('@/composants/parcours/AvancementFormations');

const formation = (rang: number, plus: Partial<Formation> = {}): Formation => ({
  id: `f-${rang}`, numeroActionDpc: '99000001', nom: `Formation ${String(rang).padStart(2, '0')}`,
  cibles: ['Médecin'], format: 'E-Learning', modalite: 'Formation continue', blocsCertification: ['1'],
  dureeTotale: '7 heures', urlWebflow: '', sujetId: `recSujet${rang}`, actif: true, ...plus,
});

/** `total` questions, dont `vues` vues et `justes` acquises. */
type Jeu = { formation: Formation; total: number; vues: number; justes: number };

function avancements(jeux: Jeu[]) {
  const etats = new Map<string, EtatComplet>();
  const questions = jeux.flatMap(({ formation: { id }, total, vues, justes }) =>
    Array.from({ length: total }, (_, i) => {
      const cle = `${id}-${i}`;
      if (i < vues) etats.set(cle, { id: cle, dejaVue: true, vueLeMs: null, tentatives: 1, reussies: i < justes ? 1 : 0, derniereRatee: i >= justes });
      return question({ id: cle, formationIds: [id] });
    }),
  );
  const complets = etatsDesQuestions(questions.map(({ id }) => id), etats);
  return avancementParFormation(jeux.map((jeu) => jeu.formation), questions, complets);
}

/**
 * Vingt-trois formations : la 1 maîtrisée, la 2 à 199 sur 200, la 3 vue une fois
 * sans rien d'acquis, les autres jamais ouvertes. La 4 est pour les infirmiers,
 * la 5 n'a pas de public, la 6 n'a pas de sujet.
 */
const JEUX: Jeu[] = Array.from({ length: 23 }, (_, i) => {
  const rang = i + 1;
  if (rang === 1) return { formation: formation(1), total: 2, vues: 2, justes: 2 };
  if (rang === 2) return { formation: formation(2), total: 200, vues: 200, justes: 199 };
  if (rang === 3) return { formation: formation(3), total: 2, vues: 1, justes: 0 };
  const plus: Partial<Formation> =
    rang === 4 ? { cibles: ['Infirmier'], nom: 'Éveil du nourrisson' } : rang === 5 ? { cibles: [] } : rang === 6 ? { sujetId: null } : {};
  return { formation: formation(rang, plus), total: 2, vues: 0, justes: 0 };
});
const TRANSVERSE: Jeu = {
  formation: formation(99, { id: ID_FORMATION_TRANSVERSE, nom: 'DPC et réglementation', cibles: [], sujetId: null }),
  total: 1, vues: 0, justes: 0,
};

async function monter(requete = '', jeux = JEUX) {
  adresse = fausseRequete(requete);
  window.history.replaceState(null, '', `/${requete ? `?${requete}` : ''}`);
  await rendre(<AvancementFormations avancements={avancements(jeux)} />);
}

const cartes = () =>
  [...within(screen.getByRole('region', { name: /^Formations, page/ })).queryAllByText(/./, { selector: '.avancement-titre' })].map(
    (titre) => titre.textContent,
  );
const parametre = (nom: string) => new URLSearchParams(window.location.search).get(nom);
const chercher = (terme: string) =>
  act(async () => {
    fireEvent.change(screen.getByLabelText('Chercher une formation'), { target: { value: terme } });
  });
const clic = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const avancement = (nom: string) => clic(screen.getByRole('tab', { name: nom }));
const selecteur = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filtrer par public' });
const parPublic = (valeur: string) =>
  act(async () => void fireEvent.change(selecteur(), { target: { value: valeur } }));
const page = (nom: string) => clic(screen.getByRole('button', { name: nom }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe('Le stade se compte sur les questions', () => {
  it.each([
    ['aucune vue', 200, 0, 0, 'pasCommencee'],
    ['une vue, ratée', 200, 1, 0, 'enCours'],
    ['199 sur 200, arrondi à 100 %', 200, 200, 199, 'enCours'],
    ['toutes', 200, 200, 200, 'maitrisee'],
  ] as const)('%s', (_, total, vues, justes, attendu) => {
    const [seul] = avancements([{ formation: formation(1), total, vues, justes }]);
    expect(stadeDe(seul!)).toBe(attendu);
  });

  it('l’exemple tient : 199 sur 200 s’affiche bien 100 %', () => {
    const [seul] = avancements([{ formation: formation(1), total: 200, vues: 200, justes: 199 }]);
    expect(seul!.maitrise.pourcentage).toBe(100);
  });
});

describe('Pages', () => {
  it('dix par page, les moins avancées d’abord', async () => {
    await monter();
    expect(cartes()).toHaveLength(10);
    expect(document.body.textContent).toMatch(/1 à 10 sur 23/);
    await page('Page 3');
    expect(cartes()).toHaveLength(3);
    expect(cartes().at(-1)).toMatch(/Formation 0[12]/);
    expect(parametre('page')).toBe('3');
  });

  it('une page qui n’existe plus ramène à la dernière', async () => {
    await monter('page=9');
    expect(cartes()).toHaveLength(3);
  });

  it('l’indice du titre compte toutes les formations, filtre ou non', async () => {
    await monter('q=nourrisson');
    expect(cartes()).toHaveLength(1);
    expect(screen.getByText('23 formations ont au moins une question')).toBeTruthy();
  });
});

describe('Recherche', () => {
  it('par nom, sans accent ni casse, sur toute la liste et non sur la page', async () => {
    await monter('page=3');
    await chercher('EVEIL');
    expect(cartes()).toEqual(['Éveil du nourrisson']);
    expect(parametre('q')).toBe('EVEIL');
    expect(parametre('page')).toBeNull();
  });

  it('par public', async () => {
    await monter();
    await chercher('infirmier');
    expect(cartes()).toEqual(['Éveil du nourrisson']);
  });
});

describe('Filtre d’avancement', () => {
  it.each([
    ['Maîtrisées', ['Formation 01']],
    ['En cours', ['Formation 03', 'Formation 02']],
  ])('« %s »', async (nom, attendues) => {
    await monter('page=2');
    await avancement(nom);
    expect(cartes()).toEqual(attendues);
    expect(parametre('page')).toBeNull();
  });

  it('la liste du téléphone filtre comme les onglets, et ramène à la première page', async () => {
    await monter('page=2');
    const liste = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filtrer par avancement' });
    expect([...liste.options].map((option) => option.text)).toEqual([
      'Tous les avancements', 'Pas commencées', 'En cours', 'Maîtrisées',
    ]);
    await act(async () => void fireEvent.change(liste, { target: { value: 'maitrisee' } }));
    expect(cartes()).toEqual(['Formation 01']);
    expect(parametre('avancement')).toBe('maitrisee');
    expect(parametre('page')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Maîtrisées' }).getAttribute('aria-selected')).toBe('true');
  });

  it('« Pas commencées » : aucune question vue', async () => {
    await monter();
    await avancement('Pas commencées');
    expect(document.body.textContent).toMatch(/1 à 10 sur 20/);
  });

  it('une valeur inconnue dans l’adresse vaut « Toutes »', async () => {
    await monter('avancement=nimporte&public=Astronaute');
    expect(document.body.textContent).toMatch(/sur 23/);
    expect(screen.getByRole('tab', { name: 'Toutes' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('Filtre par public', () => {
  it('ne propose que les publics présents', async () => {
    await monter();
    expect([...selecteur().options].map((option) => option.text)).toEqual(['Tous les publics', 'Infirmier', 'Médecin']);
  });

  it('filtre, et ramène à la première page', async () => {
    await monter('page=2');
    await parPublic('Infirmier');
    expect(cartes()).toEqual(['Éveil du nourrisson']);
    expect(parametre('public')).toBe('Infirmier');
    expect(parametre('page')).toBeNull();
  });

  it('la formation commune à tous les publics répond à chacun', async () => {
    await monter('public=Infirmier', [...JEUX, TRANSVERSE]);
    expect(cartes().sort()).toEqual(['DPC et réglementation', 'Éveil du nourrisson']);
  });
});

describe('Sans résultat', () => {
  it('une recherche vaine le dit, et le bouton efface tout', async () => {
    await monter('q=zzz&public=Infirmier&avancement=maitrisee');
    expect(screen.getByText('Aucune formation pour « zzz »')).toBeTruthy();
    await clic(screen.getByRole('button', { name: 'Tout effacer' }));
    expect(cartes()).toHaveLength(10);
    expect(window.location.search).toBe('');
  });

  it('un filtre seul a son propre message', async () => {
    await monter('public=Infirmier&avancement=maitrisee');
    expect(screen.getByText('Aucune formation ne correspond à ces filtres')).toBeTruthy();
    expect(screen.queryByText(/pour «/)).toBeNull();
  });
});

describe('La carte', () => {
  const carte = (nom: string) => screen.getByText(nom).closest<HTMLElement>('.ligne-formation')!;

  it('l’icône a sa colonne, et la jauge vit avec le titre', async () => {
    await monter('q=Formation 03');
    const [icone, corps, ...reste] = [...carte('Formation 03').children];
    expect(reste).toHaveLength(0);
    expect(icone!.querySelector('img')).toBeTruthy();
    expect(icone!.textContent).toBe('');
    expect([...corps!.children].map((bloc) => bloc.textContent)).toEqual(['Formation 03', 'Médecin', '0 %2 questions']);
  });

  it('dit quand le public n’est pas précisé', async () => {
    await monter('q=Formation 05');
    expect(carte('Formation 05').textContent).toMatch(/Public non précisé/);
  });

  it('mène à son sujet sans préchargement ; sans sujet, elle reste inerte', async () => {
    await monter();
    const lien = screen.getByText('Formation 07').closest('a')!;
    expect(lien.getAttribute('href')).toBe('/sujet/recSujet7');
    expect(lien.dataset.prechargement).toBe('false');
    expect(screen.getByText('Formation 06').closest('a')).toBeNull();
  });

  it('emporte la recherche, les filtres et la page quittés', async () => {
    await monter('avancement=pasCommencee&public=Médecin');
    await page('Page 2');
    const href = screen.getAllByRole('link')[0]!.getAttribute('href')!;
    const retour = new URLSearchParams(new URLSearchParams(href.split('?')[1]).get('retour')!);
    expect(Object.fromEntries(retour)).toEqual({ avancement: 'pasCommencee', public: 'Médecin', page: '2' });
  });
});
