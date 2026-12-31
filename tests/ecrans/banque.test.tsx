// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { question, rendre, session } from './aide';
import { fausseAuth, fausseIntention, fausseRequete, fauxRouteur } from '../aide/faux';
import type { FiltresQuestions, Question } from '@/lib/questions/depot';
import type { Session } from '@/lib/session/depot';

/**
 * 06 · La banque : pages, sélection, actions groupées.
 *
 * Le faux dépôt tient la banque en mémoire et applique filtres et pages comme
 * Firestore le ferait ; ce que les règles et l'émulateur en font est dans
 * `tests/depot/banque-pages.test.ts`.
 */

let banque: Question[] = [];
let refusees = new Set<string>();
let seances: Session[] | Error = [];
let ouvrir: (() => void) | null = null;
const ecritures: string[] = [];
const pagesLues: number[] = [];
let rapatriements = 0;

const filtrer = ({ statut, type, formationId }: FiltresQuestions) =>
  banque.filter(
    (q) =>
      (!statut || q.statut === statut) &&
      (!type || q.type === type) &&
      (!formationId || q.formationIds.includes(formationId)),
  );

async function ecrire(id: string, geste: () => void) {
  ecritures.push(id);
  if (ouvrir !== null) await attente;
  if (refusees.has(id)) throw new Error('permission-denied');
  geste();
}
let attente: Promise<void> = Promise.resolve();

vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  chargerPageNumerotee: async (filtres, _tri, { page, parPage }) => {
    pagesLues.push(page);
    return { questions: filtrer(filtres).slice((page - 1) * parPage, page * parPage), reperes: [] };
  },
  chargerToutesLesQuestions: async (filtres) => {
    rapatriements += 1;
    return { questions: filtrer(filtres), atteintLePlafond: false };
  },
  compterQuestions: async (filtres) => filtrer(filtres).length,
  compterQuestionsServies: async () => banque.filter((q) => q.statut !== 'brouillon').length,
  situerQuestion: async (id, filtres) => {
    const rang = filtrer(filtres).findIndex((q) => q.id === id);
    return rang < 0 ? null : { rang, document: {} as never };
  },
  marquerStatut: (id, statut) =>
    ecrire(id, () => {
      banque = banque.map((q) => (q.id === id ? { ...q, statut } : q));
    }),
  supprimerQuestion: (id) =>
    ecrire(id, () => {
      banque = banque.filter((q) => q.id !== id);
    }),
}));

vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerFormations: async () => [],
}));

vi.mock(import('@/lib/session/depot'), async (original) => ({
  ...(await original()),
  seancesAVenirContenant: async () => [],
  seancesAVenirContenantUne: async () => {
    if (seances instanceof Error) throw seances;
    return seances;
  },
}));

vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth({ uid: 'uid-noemie', displayName: 'Noémie' }),
}));
vi.mock(import('@/lib/navigation/intention'), () => fausseIntention());

// Comme le vrai : `replaceState` ne change pas ce que rend `useSearchParams`.
let adresse = fausseRequete();
vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur(),
  usePathname: () => '/admin/questions',
  useSearchParams: () => adresse,
}));

const { default: PageBanque } = await import('@/app/admin/questions/page');

const enonce = (rang: number) => `Question ${String(rang).padStart(3, '0')}`;

beforeEach(() => {
  banque = Array.from({ length: 65 }, (_, i) =>
    question({ id: `q${i + 1}`, enonce: enonce(i + 1), statut: i < 45 ? 'brouillon' : 'publiee' }),
  );
  refusees = new Set();
  seances = [];
  ouvrir = null;
  attente = Promise.resolve();
  ecritures.length = 0;
  pagesLues.length = 0;
  rapatriements = 0;
  adresse = fausseRequete();
  window.history.replaceState(null, '', '/admin/questions');
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function monter(requete = '') {
  adresse = fausseRequete(requete);
  window.history.replaceState(null, '', `/admin/questions${requete ? `?${requete}` : ''}`);
  await act(async () => {
    rendre(<PageBanque />);
  });
}

const cliquer = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};
const bouton = (name: string | RegExp) => screen.getByRole('button', { name });
const onglet = (name: string) => screen.getByRole('tab', { name });
const caseDe = (rang: number) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: `Sélectionner : ${enonce(rang)}` });
const casePage = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Sélectionner la page' });
const barre = () => screen.queryByRole('region', { name: 'Actions sur la sélection' });

describe('la pagination', () => {
  it('montre vingt questions, le compte, et tourne la page dans l’adresse', async () => {
    await monter();
    expect(screen.getAllByRole('checkbox', { name: /^Sélectionner : / })).toHaveLength(20);
    expect(screen.getByText('1 à 20 sur 65')).toBeTruthy();
    expect(bouton('Précédent')).toHaveProperty('disabled', true);

    await cliquer(bouton('Suivant'));
    expect(screen.getByText('21 à 40 sur 65')).toBeTruthy();
    expect(screen.getByText(enonce(21))).toBeTruthy();
    expect(screen.queryByText(enonce(1))).toBeNull();
    expect(window.location.search).toBe('?page=2');
    expect(bouton('Page 2').getAttribute('aria-current')).toBe('page');

    await cliquer(bouton('Page 4'));
    expect(screen.getByText('61 à 65 sur 65')).toBeTruthy();
    expect(bouton('Suivant')).toHaveProperty('disabled', true);
  });

  it('ne rapatrie jamais toute la banque hors recherche', async () => {
    await monter('page=3');
    await cliquer(bouton('Page 1'));
    expect(pagesLues).toEqual([3, 1]);
    expect(rapatriements).toBe(0);
  });

  it('un filtre, un tri ou une recherche ramènent à la page 1', async () => {
    await monter('page=3');
    await cliquer(onglet('Brouillons'));
    expect(window.location.search).toBe('?statut=brouillon');
    expect(screen.getByText('1 à 20 sur 45')).toBeTruthy();

    await cliquer(bouton('Page 2'));
    await act(async () => {
      fireEvent.change(screen.getByDisplayValue('Modifiées en dernier'), { target: { value: 'alpha' } });
    });
    expect(window.location.search).toBe('?statut=brouillon&tri=alpha');

    await cliquer(bouton('Page 2'));
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText(/^Rechercher/), { target: { value: 'question' } });
    });
    expect(new URLSearchParams(window.location.search).get('page')).toBeNull();
  });

  it('pagine une recherche en mémoire, sans relire à chaque page', async () => {
    await monter('q=question');
    expect(screen.getByText('1 à 20 sur 65')).toBeTruthy();
    await cliquer(bouton('Page 2'));
    expect(screen.getByText('21 à 40 sur 65')).toBeTruthy();
    expect(screen.getByText(enonce(21))).toBeTruthy();
    expect(rapatriements).toBe(1);
  });

  it.each(['page=40', 'page=40&q=question'])('une page qui n’existe plus ramène à la dernière (%s)', async (requete) => {
    await monter(requete);
    expect(screen.getByText('61 à 65 sur 65')).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get('page')).toBe('4');
    expect(pagesLues).not.toContain(40);
  });

  it.each(['page=3&surligne=q30', 'page=3&surligne=q30&q=question'])(
    'au retour de l’éditeur, suit la question sur sa page (%s)',
    async (requete) => {
      await monter(requete);
      expect(screen.getByText('21 à 40 sur 65')).toBeTruthy();
      const vises = vi.mocked(Element.prototype.scrollIntoView).mock.contexts as Element[];
      expect(vises.map(({ id }) => id)).toEqual(['question-q30']);
    },
  );

  it('au retour, une question sortie du filtre laisse la page quittée', async () => {
    await monter('statut=brouillon&page=2&surligne=q60');
    expect(screen.getByText('21 à 40 sur 45')).toBeTruthy();
  });

  it('une page tournée rend le focus au début de la liste', async () => {
    await monter();
    await cliquer(bouton('Suivant'));
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Questions, page 2' }));
  });
});

describe('la sélection', () => {
  it('survit au changement de page et au tri, le nombre toujours affiché', async () => {
    await monter();
    expect(barre()).toBeNull();
    await cliquer(caseDe(2));
    await cliquer(bouton('Suivant'));
    expect(screen.getByText('1 question sélectionnée')).toBeTruthy();
    await cliquer(caseDe(21));
    await act(async () => {
      fireEvent.change(screen.getByDisplayValue('Modifiées en dernier'), { target: { value: 'alpha' } });
    });
    expect(screen.getByText('2 questions sélectionnées')).toBeTruthy();
    expect(caseDe(2).checked).toBe(true);
    expect(caseDe(3).checked).toBe(false);
  });

  it('se vide quand le filtre change, et ne revient pas avec lui', async () => {
    await monter();
    await cliquer(caseDe(2));
    await cliquer(onglet('Brouillons'));
    expect(barre()).toBeNull();
    await cliquer(onglet('Tout'));
    expect(barre()).toBeNull();
    expect(caseDe(2).checked).toBe(false);
  });

  it('se vide quand la recherche change', async () => {
    await monter();
    await cliquer(caseDe(2));
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText(/^Rechercher/), { target: { value: 'question' } });
    });
    expect(barre()).toBeNull();
  });

  it('page cochée : propose tout le filtre, et le sélectionne', async () => {
    await monter('statut=brouillon');
    expect(screen.queryByRole('button', { name: /du filtre$/ })).toBeNull();
    await cliquer(casePage());
    expect(screen.getByText('20 questions sélectionnées')).toBeTruthy();

    await cliquer(bouton('Sélectionner les 45 questions du filtre'));
    expect(screen.getByText('45 questions sélectionnées')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /du filtre$/ })).toBeNull();

    await cliquer(casePage());
    expect(screen.getByText('25 questions sélectionnées')).toBeTruthy();
  });
});

describe('les actions groupées', () => {
  it.each([
    ['Publier', 'publiee', '20 questions publiées.'],
    ['Marquer à relire', 'aRelire', '20 questions marquées à relire.'],
  ])('« %s » pose le statut sur toute la sélection', async (libelle, statut, bilan) => {
    await monter();
    await cliquer(casePage());
    await cliquer(bouton(libelle));
    await waitFor(() => expect(screen.getByText(bilan)).toBeTruthy());
    expect(banque.filter((q) => q.statut === statut).length).toBeGreaterThanOrEqual(20);
    expect(banque[0]!.statut).toBe(statut);
    expect(banque[20]!.statut).toBe('brouillon');
    expect(casePage().checked).toBe(false);
  });

  it('« Repasser en brouillon » ne réécrit pas ce qui l’est déjà, et le dit', async () => {
    await monter('page=3');
    await cliquer(casePage());
    await cliquer(bouton('Repasser en brouillon'));
    await waitFor(() =>
      expect(screen.getByText('15 questions repassées en brouillon. 5 l’étaient déjà.')).toBeTruthy(),
    );
    expect(ecritures).toHaveLength(15);
  });

  it('un échec partiel se dit, nomme les questions et les garde sélectionnées', async () => {
    refusees = new Set(['q3', 'q7']);
    await monter();
    await cliquer(casePage());
    await cliquer(bouton('Publier'));
    await waitFor(() =>
      expect(screen.getByText('2 questions ont échoué et restent sélectionnées.')).toBeTruthy(),
    );
    expect(screen.getByText(/18 questions publiées\./)).toBeTruthy();
    const echecs = within(screen.getByRole('list', { name: 'Questions en échec' }));
    expect(echecs.getAllByRole('listitem').map((e) => e.textContent)).toEqual([enonce(3), enonce(7)]);
    expect(screen.getByText('2 questions sélectionnées')).toBeTruthy();
    expect(caseDe(3).checked).toBe(true);
    expect(caseDe(4).checked).toBe(false);
  });

  it('tous les brouillons publiés, le filtre vide ne se dit pas banque vide', async () => {
    await monter('statut=brouillon');
    await cliquer(casePage());
    await cliquer(bouton('Sélectionner les 45 questions du filtre'));
    await cliquer(bouton('Publier'));
    await waitFor(() => expect(screen.getByText('Aucune question ne correspond')).toBeTruthy());
    expect(screen.getByText('45 questions publiées.')).toBeTruthy();
    expect(screen.queryByText('Aucune question pour le moment')).toBeNull();
  });

  it('un double clic ne lance l’action qu’une fois', async () => {
    await monter();
    await cliquer(caseDe(1));
    await act(async () => {
      const publier = bouton('Publier');
      // Dans le même tour : React n'a pas encore éteint le bouton.
      publier.click();
      publier.click();
    });
    await waitFor(() => expect(screen.getByText('1 question publiée.')).toBeTruthy());
    expect(ecritures).toEqual(['q1']);
  });

  it('supprimer demande confirmation avec le nombre, et n’efface rien avant', async () => {
    await monter();
    await cliquer(casePage());
    await cliquer(bouton('Supprimer'));
    const panneau = within(screen.getByRole('dialog', { name: 'Supprimer 20 questions ?' }));
    expect(panneau.getByText(/il n’y a pas de corbeille/)).toBeTruthy();
    expect(ecritures).toEqual([]);

    await cliquer(panneau.getByRole('button', { name: 'Supprimer 20 questions' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(banque).toHaveLength(45);
    expect(screen.getByText('20 questions supprimées.')).toBeTruthy();
    expect(screen.getByText('1 à 20 sur 45')).toBeTruthy();
  });

  it('supprimer nomme les séances à venir concernées', async () => {
    seances = [session({ titre: 'Séance du jeudi 7', statut: 'attente' })];
    await monter();
    await cliquer(caseDe(1));
    await cliquer(bouton('Supprimer'));
    expect(screen.getByText(/« Séance du jeudi 7 »/)).toBeTruthy();
  });

  it('supprimer dit quand les séances n’ont pas pu être vérifiées', async () => {
    seances = new Error('hors ligne');
    await monter();
    await cliquer(caseDe(1));
    await cliquer(bouton('Supprimer'));
    expect(screen.getByText(/Impossible de vérifier/)).toBeTruthy();
  });

  it('pendant la suppression, Échap ne referme pas ; un échec garde le panneau ouvert', async () => {
    let liberer = () => {};
    attente = new Promise((ok) => (liberer = ok));
    ouvrir = liberer;
    refusees = new Set(['q1']);
    await monter();
    await cliquer(caseDe(1));
    await cliquer(bouton('Supprimer'));
    await cliquer(bouton('Supprimer 1 question'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeTruthy();

    await act(async () => liberer());
    await waitFor(() => expect(screen.getByText('1 question a échoué et reste sélectionnée.')).toBeTruthy());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(banque).toHaveLength(65);
  });

  it('supprimer toute la dernière page ramène à la nouvelle dernière', async () => {
    await monter('page=4');
    await cliquer(casePage());
    await cliquer(bouton('Supprimer'));
    await cliquer(bouton('Supprimer 5 questions'));
    await waitFor(() => expect(screen.getByText('41 à 60 sur 60')).toBeTruthy());
  });

  it('une suppression à l’unité retire aussi la question de la sélection', async () => {
    await monter();
    await cliquer(caseDe(1));
    await cliquer(bouton(`Supprimer : ${enonce(1)}`));
    await cliquer(within(screen.getByRole('dialog')).getByRole('button', { name: 'Supprimer' }));
    await waitFor(() => expect(screen.getByText('1 à 20 sur 64')).toBeTruthy());
    expect(barre()).toBeNull();
  });
});
