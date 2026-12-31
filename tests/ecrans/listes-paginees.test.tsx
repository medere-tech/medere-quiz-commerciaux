// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { question, rendre } from './aide';
import { fausseAuth, fausseIntention, fausseRequete, fauxRouteur } from '../aide/faux';
import type { Formation } from '@/lib/formations/lecture';
import type { EtatComplet } from '@/lib/serie/etats';

/**
 * Pages et recherche des listes déjà en mémoire : Statistiques, Questions d'un
 * commercial, À revoir, Composition de séance. Mêmes règles, quatre écrans.
 *
 * Quarante-cinq questions, de la plus ratée à la moins ratée : trois pages.
 */

const NOMBRE = 45;
const enonce = (rang: number) => `Question ${String(rang).padStart(3, '0')}`;
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => enonce(de + i));

const formation = (id: string, nom: string): Formation => ({
  id, numeroActionDpc: '99000001', nom, cibles: ['Médecin'], format: 'E-Learning',
  modalite: 'Formation continue', blocsCertification: ['1'], dureeTotale: '7 heures', urlWebflow: '',
  sujetId: null, actif: true,
});
const FORMATIONS = [formation('f-1', 'Urgences dentaires'), formation('f-2', 'Éveil de l’enfant')];

/** La 44e, sur la dernière page, est la seule de sa formation et de son angle. */
const QUESTIONS = Array.from({ length: NOMBRE }, (_, i) =>
  question({
    id: `q${i + 1}`,
    enonce: i === 41 ? `${enonce(42)} sur la Ménopause` : enonce(i + 1),
    type: i % 2 ? 'vf' : 'qcm',
    formationIds: [i === 43 ? 'f-2' : 'f-1'],
    theme: i === 43 ? 'Traçabilité' : 'Public',
  }),
);
const STATS = QUESTIONS.map(({ id }, i) => ({ questionId: id, tentatives: 100, echecs: 99 - i }));
let etats: EtatComplet[] = [];

vi.mock(import('@/lib/questions/depot'), async (original) => ({
  ...(await original()),
  chargerQuestionsServies: async () => QUESTIONS,
}));
vi.mock(import('@/lib/formations/depot'), async (original) => ({
  ...(await original()),
  chargerFormations: async () => FORMATIONS,
}));
vi.mock(import('@/lib/serie/depot'), async (original) => ({
  ...(await original()),
  chargerMesEtats: async () => new Map(etats.map((etat) => [etat.id, etat])),
  chargerProgression: async () => ({
    etoiles: 0,
    seriesTerminees: 0,
    assiduite: { dernierJour: '', serie: 0, record: 0, semaine: [] },
    recompenses: {},
  }),
}));
vi.mock(import('@/lib/session/depot'), async (original) => ({
  ...(await original()),
  mesSeances: async () => [],
}));
vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth({ uid: 'uid-lea', displayName: 'Léa' }),
}));
vi.mock(import('@/lib/navigation/intention'), () => fausseIntention());

// Comme le vrai : `replaceState` ne change pas ce que rend `useSearchParams`.
let adresse = fausseRequete();
const ouvrir = vi.fn();
vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: ouvrir }),
  usePathname: () => '/ecran',
  useSearchParams: () => adresse,
}));

const { EcranStatistiques } = await import('@/app/admin/statistiques/EcranStatistiques');
const { QuestionsDuCommercial } = await import(
  '@/app/admin/statistiques/commerciaux/[uid]/QuestionsDuCommercial'
);
const { ARevoir } = await import('@/composants/parcours/ARevoir');
const { ComposerSeance } = await import('@/composants/session/ComposerSeance');

beforeEach(() => {
  adresse = fausseRequete();
  window.history.replaceState(null, '', '/ecran');
  ouvrir.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
  etats = QUESTIONS.map(({ id }, i) => ({
    id, reussies: 0, tentatives: 99 - i, derniereRatee: true, dejaVue: true, vueLeMs: null,
  }));
});
afterEach(cleanup);

async function poser(element: React.ReactElement, requete: string) {
  adresse = fausseRequete(requete);
  window.history.replaceState(null, '', `/ecran${requete ? `?${requete}` : ''}`);
  await act(async () => {
    rendre(element);
  });
}

const statistiques = (requete = '') =>
  poser(<EcranStatistiques equipe={Promise.resolve([])} stats={Promise.resolve(STATS)} />, requete);
const commercial = (requete = '') =>
  poser(
    <QuestionsDuCommercial
      ordreFormations={['f-1', 'f-2']}
      lignes={QUESTIONS.map((q, i) => ({
        questionId: q.id,
        enonce: q.enonce,
        formationId: 'f-1',
        formationNom: FORMATIONS.find(({ id }) => id === q.formationIds[0])!.nom,
        formationFichier: null,
        tentatives: 99 - i,
        reussies: 0,
        etat: 'ratee',
        vueLeMs: null,
      }))}
    />,
    requete,
  );
const aRevoir = (requete = '') =>
  poser(<ARevoir referentiel={{ questions: QUESTIONS, formations: FORMATIONS }} />, requete);
const composition = () =>
  poser(
    <ComposerSeance referentiel={{ questions: QUESTIONS, formations: FORMATIONS }} stats={Promise.resolve(STATS)} />,
    '',
  );

const region = () => screen.getByRole('region', { name: /^Questions.*page \d+$/ });
const affichees = () => region().textContent!.match(/Question \d{3}/g) ?? [];
const cliquer = async (nom: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: nom }));
  });
};
const onglet = async (nom: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getAllByRole('tab', { name: nom })[0]!);
  });
};
const champ = () => screen.getByRole<HTMLInputElement>('textbox', { name: /hercher une question/ });
const chercher = async (terme: string) => {
  await act(async () => {
    fireEvent.change(champ(), { target: { value: terme } });
  });
};
const parametre = (nom: string) => new URLSearchParams(window.location.search).get(nom);

describe.each([
  { nom: 'Statistiques', monter: statistiques, angle: true, url: true },
  { nom: 'Questions d’un commercial', monter: commercial, angle: false, url: true },
  { nom: 'À revoir', monter: aRevoir, angle: false, url: true },
  { nom: 'Composition de séance', monter: composition, angle: true, url: false },
])('$nom', ({ monter, angle, url }) => {
  it('montre vingt questions, et tourne la page', async () => {
    await monter();
    expect(affichees()).toEqual(suite(1, 20));
    expect(screen.getByText(/^1 à 20 sur 45/)).toBeTruthy();

    await cliquer('Suivant');
    expect(affichees()).toEqual(suite(21, 40));
    expect(document.activeElement).toBe(region());
    if (url) expect(parametre('page')).toBe('2');

    await cliquer('Page 3');
    // La composition regroupe la page par formation : la 44e y passe en dernier.
    expect(affichees().sort()).toEqual(suite(41, 45));
  });

  it('cherche dans toute la liste, sans accent ni casse, et revient à la page 1', async () => {
    await monter();
    await cliquer('Suivant');
    await chercher('MENOPAUSE');
    expect(affichees()).toEqual([enonce(42)]);
    expect(screen.getByText(/^1 à 1 sur 1/)).toBeTruthy();
    if (url) expect(parametre('page')).toBeNull();
  });

  it('cherche dans la formation', async () => {
    await monter();
    await chercher('eveil');
    expect(affichees()).toEqual([enonce(44)]);
  });

  it(angle ? 'cherche dans l’angle' : 'ne cherche pas dans l’angle', async () => {
    await monter();
    await chercher('tracabilite');
    if (angle) expect(affichees()).toEqual([enonce(44)]);
    else expect(screen.getByText('Aucun résultat pour « tracabilite »')).toBeTruthy();
  });

  it('pagine aussi les résultats, puis une nouvelle recherche repart de la page 1', async () => {
    await monter();
    await chercher('question');
    await cliquer('Suivant');
    expect(affichees()).toEqual(suite(21, 40));
    await chercher('question 0');
    expect(affichees()).toEqual(suite(1, 20));
  });

  it('dit qu’une recherche n’a rien donné, et l’efface', async () => {
    await monter();
    await chercher('zzz');
    expect(screen.getByText('Aucun résultat pour « zzz »')).toBeTruthy();
    expect(screen.queryByText(/Tout est acquis|ont été servies|Aucune question à revoir|sous ce filtre/)).toBeNull();
    expect(screen.queryByRole('navigation', { name: /Pages de la liste/ })).toBeNull();

    await cliquer('Effacer la recherche');
    expect(affichees()).toEqual(suite(1, 20));
    expect(document.activeElement).toBe(champ());
  });
});

describe.each([
  { nom: 'Statistiques', monter: statistiques },
  { nom: 'Questions d’un commercial', monter: commercial },
  { nom: 'À revoir', monter: aRevoir },
])('$nom, dans l’adresse', ({ monter }) => {
  it('rouvre la page et la recherche de l’adresse', async () => {
    await monter('page=3');
    expect(affichees()).toEqual(suite(41, 45));
    cleanup();
    await monter('q=menopause');
    expect(affichees()).toEqual([enonce(42)]);
  });

  it('ramène une page qui n’existe plus à la dernière', async () => {
    await monter('page=9');
    expect(affichees()).toEqual(suite(41, 45));
    expect(screen.getByRole('button', { name: 'Page 3' }).getAttribute('aria-current')).toBe('page');
  });
});

describe('Statistiques', () => {
  it('changer d’onglet ramène à la page 1, et le compte reste celui de l’onglet', async () => {
    await statistiques('page=2');
    await chercher('menopause');
    expect(screen.getByText('1 résultat sur 45 questions')).toBeTruthy();
    await statistiquesPage2();
    await onglet('Trop peu de réponses');
    expect(parametre('page')).toBeNull();
  });
  async function statistiquesPage2() {
    cleanup();
    await statistiques('page=2');
  }

  it('une recherche vaine dans « Jamais servies » ne dit pas que tout a été servi', async () => {
    await statistiques('vue=jamais&q=zzz');
    expect(screen.queryByText('Toutes les questions ont été servies')).toBeNull();
    expect(screen.getByText('Aucun résultat pour « zzz »')).toBeTruthy();
  });

  it('sans recherche, « Jamais servies » vide le dit toujours', async () => {
    await statistiques('vue=jamais');
    expect(screen.getByText('Toutes les questions ont été servies')).toBeTruthy();
  });

  it('ouvre le détail avec de quoi revenir à la page quittée', async () => {
    await statistiques('q=question&page=2');
    await cliquer(new RegExp(enonce(21)));
    const [route] = ouvrir.mock.calls[0] as [string];
    const [chemin, requete] = route.split('?');
    expect(chemin).toBe('/admin/statistiques/q21');
    expect(new URLSearchParams(requete).get('retour')).toBe('q=question&page=2');
  });
});

describe('Questions d’un commercial', () => {
  it('filtre et tri ramènent à la page 1 ; les onglets comptent l’ensemble', async () => {
    await commercial('page=2');
    await chercher('menopause');
    expect(screen.getAllByRole('tab', { name: 'Ratées 45' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('tab', { name: 'Toutes 45' }).length).toBeGreaterThan(0);

    cleanup();
    await commercial('page=2');
    await onglet(/Ratées/);
    expect(affichees()).toEqual(suite(1, 20));

    cleanup();
    await commercial('page=2');
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ratees' } });
    });
    expect(affichees()).toEqual(suite(1, 20));
  });
});

describe('À revoir', () => {
  it('format et tri ramènent à la page 1 ; le titre compte l’ensemble', async () => {
    await aRevoir('page=2');
    await chercher('menopause');
    expect(screen.getByText(/^45 questions ratées/)).toBeTruthy();

    cleanup();
    await aRevoir('page=2');
    await onglet('Vrai ou faux');
    expect(affichees()[0]).toBe(enonce(2));

    cleanup();
    await aRevoir('page=2');
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Trier les questions à revoir'), { target: { value: 'formation' } });
    });
    expect(parametre('page')).toBeNull();
  });

  it('garde le champ de recherche hors du bloc que le téléphone masque', async () => {
    await aRevoir();
    expect(champ().closest('.revoir-filtres')).toBeNull();
  });
});

describe('Composition de séance', () => {
  const ligne = (rang: number) => within(region()).getByRole('button', { name: new RegExp(enonce(rang)) });
  const prendre = async (element: HTMLElement) => {
    await act(async () => {
      fireEvent.click(element);
    });
  };
  const passage = () =>
    within(screen.getByRole('list')).getAllByRole('listitem').map((l) => l.textContent!.match(/Question \d{3}/)![0]);

  it('garde les questions retenues et leur ordre d’une page à l’autre', async () => {
    await composition();
    await prendre(ligne(5));
    await cliquer('Suivant');
    await prendre(ligne(30));
    await cliquer('Précédent');
    await prendre(ligne(2));
    expect(passage()).toEqual([enonce(5), enonce(30), enonce(2)]);
    expect(ligne(5).getAttribute('aria-pressed')).toBe('true');
  });

  it('« Tout prendre » prend la formation entière, toutes pages confondues, puis la rend', async () => {
    await composition();
    await prendre(ligne(3));
    await cliquer('Tout prendre : 44 questions');
    // La 44e est d'une autre formation ; la 3e rentre dans le rang de la liste.
    // Le panneau montre les cinq premières et compte le reste.
    expect(passage()).toEqual(suite(1, 5));
    expect(screen.getByText('et 39 autres plus bas.')).toBeTruthy();

    await cliquer('Page 3');
    expect(ligne(45).getAttribute('aria-pressed')).toBe('true');
    expect(ligne(44).getAttribute('aria-pressed')).toBe('false');
    await cliquer('Formation entière retenue');
    expect(screen.getByText('45 servies, 0 retenue')).toBeTruthy();
  });

  it('ne se dit pas entière quand seule la page affichée est retenue', async () => {
    await composition();
    for (let rang = 1; rang <= 20; rang += 1) await prendre(ligne(rang));
    expect(screen.queryByRole('button', { name: 'Formation entière retenue' })).toBeNull();
  });

  it('formation, format et vue ramènent à la page 1', async () => {
    await composition();
    const [parFormation, parFormat] = screen.getAllByRole('combobox');
    for (const geste of [
      () => fireEvent.change(parFormation!, { target: { value: 'f-1' } }),
      () => fireEvent.change(parFormat!, { target: { value: 'qcm' } }),
      () => fireEvent.click(screen.getByRole('tab', { name: 'Les plus ratées' })),
    ]) {
      await cliquer('Suivant');
      await act(async () => {
        geste();
      });
      expect(affichees()[0]).toBe(enonce(1));
    }
  });
});
