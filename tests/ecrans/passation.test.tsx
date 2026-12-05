// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseRequete, fauxRouteur } from '../aide/faux';
import type { QuestionPassation } from '@/composants/questionnaires/Passation';

/**
 * A3 · Répondre, une question par écran.
 *
 * Le faux de `useSearchParams` est celui du vrai Next 16 : une adresse
 * changée par `history.replaceState` ne le fait pas changer (CLAUDE.md, « Un
 * faux qui rend ce qui arrange »). La question courante vit donc dans l'état
 * du crochet, et c'est ce que ces tests exercent.
 *
 * Le faux de `fetch` répond ce que répond la vraie route `/reponse` : 204 sans
 * corps, ou un refus `{ erreur }` avec son statut — textes de `passations.ts`.
 */

const pousser = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser }),
  usePathname: () => '/questionnaires/e1/passation',
  useSearchParams: () => fausseRequete(''),
}));

const { Passation } = await import('@/composants/questionnaires/Passation');

const QUESTIONS: QuestionPassation[] = [
  {
    id: 'q1',
    type: 'choixUnique',
    intitule: 'Consentement',
    contexte:
      'Lors d’un événement Médéré, une personne ne répond pas à vos avances insistantes sans pour autant dire non.',
    enonce: 'Que conclure ?',
    options: [
      { id: 'a', libelle: 'Qu’elle consent' },
      { id: 'b', libelle: 'Qu’elle ne consent pas' },
    ],
  },
  {
    id: 'q2',
    type: 'choixMultiple',
    enonce: 'Auprès de qui pouvez-vous le signaler ?',
    options: [
      { id: 'r', libelle: 'Le référent harcèlement' },
      { id: 'h', libelle: 'Les ressources humaines' },
      { id: 'm', libelle: 'Le médecin du travail' },
    ],
  },
  {
    id: 'q3',
    type: 'vf',
    enonce: 'Le silence vaut accord.',
    options: [
      { id: 'o1', libelle: 'D’accord' },
      { id: 'o2', libelle: 'Pas d’accord' },
    ],
  },
];

type Appel = { corps: { questionId: string; options: string[] }; liberer: (reponse: Response) => void; rejeter: (e: unknown) => void };
let appels: Appel[];

beforeEach(() => {
  appels = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((liberer, rejeter) => {
          appels.push({ corps: JSON.parse(String(init.body)) as Appel['corps'], liberer, rejeter });
        }),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const ok = () => new Response(null, { status: 204 });
const refus = (statut: number, erreur: string) => new Response(JSON.stringify({ erreur }), { status: statut });

function rendre(positionDepart = 0, reponsesInitiales: Record<string, string[]> = {}) {
  return render(
    <Passation editionId="e1" questions={QUESTIONS} reponsesInitiales={reponsesInitiales} positionDepart={positionDepart} />,
  );
}

describe('A3 · ce que le salarié lit', () => {
  it('l’intitulé, la mise en situation, puis la question, distincts et dans cet ordre', () => {
    const { container } = rendre();
    const intitule = screen.getByText('Consentement');
    const contexte = screen.getByText(/une personne ne répond pas à vos avances/);
    const enonce = screen.getByRole('heading', { level: 1, name: 'Que conclure ?' });
    // Trois éléments, pas un texte concaténé.
    expect(new Set([intitule, contexte, enonce]).size).toBe(3);
    const ordre = [...container.querySelectorAll('*')];
    expect(ordre.indexOf(intitule)).toBeLessThan(ordre.indexOf(contexte));
    expect(ordre.indexOf(contexte)).toBeLessThan(ordre.indexOf(enonce));
    expect(screen.getByText('Question 1')).toBeTruthy();
  });

  it('les tuiles d’un vrai ou faux portent les libellés de la question', () => {
    rendre(2);
    expect(screen.getByRole('button', { name: 'D’accord' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pas d’accord' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vrai' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Faux' })).toBeNull();
  });

  it('aucune indication de justesse avant la fin, même après avoir répondu', async () => {
    const { container } = rendre(1, { q2: ['r'] });
    fireEvent.click(screen.getByRole('button', { name: /Les ressources humaines/ }));
    await act(async () => appels[0]?.liberer(ok()));
    // Seuls des états de passation : ni juste, ni inexacte, ni manquée.
    const etats = [...container.querySelectorAll('[data-etat]')].map((e) => e.getAttribute('data-etat'));
    expect(new Set(etats)).toEqual(new Set(['repos', 'selectionnee']));
    const texte = container.textContent?.toLowerCase() ?? '';
    for (const indice of ['juste', 'correct', 'bonne réponse', 'inexact', 'manqu', 'non cochée']) {
      expect(texte).not.toContain(indice);
    }
    // La consigne du QCM dit la règle, pas la réponse.
    expect(texte).toContain('une réponse incomplète est comptée fausse');
  });
});

describe('A3 · enregistrer au fil de l’eau', () => {
  it('un choix s’enregistre, puis se dit enregistré', async () => {
    rendre();
    fireEvent.click(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }));
    expect(appels.map((a) => a.corps)).toEqual([{ questionId: 'q1', options: ['b'] }]);
    expect(screen.getByRole('status').textContent).toContain('Enregistrement…');
    await act(async () => appels[0]?.liberer(ok()));
    expect(screen.getByRole('status').textContent).toContain('Réponse enregistrée');
  });

  it('une écriture en vol au plus : les choix suivants attendent, fusionnés par question', async () => {
    rendre(1);
    fireEvent.click(screen.getByRole('button', { name: /Le référent harcèlement/ }));
    fireEvent.click(screen.getByRole('button', { name: /Les ressources humaines/ }));
    fireEvent.click(screen.getByRole('button', { name: /Le médecin du travail/ }));
    // Un seul envoi parti ; les deux suivants attendent, réduits au dernier état.
    expect(appels).toHaveLength(1);
    expect(appels[0]?.corps).toEqual({ questionId: 'q2', options: ['r'] });

    await act(async () => appels[0]?.liberer(ok()));
    expect(appels).toHaveLength(2);
    expect(appels[1]?.corps).toEqual({ questionId: 'q2', options: ['r', 'h', 'm'] });
    await act(async () => appels[1]?.liberer(ok()));
    expect(appels).toHaveLength(2);
  });

  it('des clics rapprochés sur un QCM se cumulent, même groupés avant le rendu suivant', async () => {
    rendre(1);
    const option = (nom: RegExp) => screen.getByRole('button', { name: nom });
    // Dans un même act : aucun rendu entre les clics, comme quatre clics dans une même tâche du navigateur.
    act(() => {
      option(/Le référent harcèlement/).click();
      option(/Les ressources humaines/).click();
      option(/Le médecin du travail/).click();
      option(/Les ressources humaines/).click();
    });
    expect(option(/Le référent harcèlement/).getAttribute('aria-pressed')).toBe('true');
    expect(option(/Les ressources humaines/).getAttribute('aria-pressed')).toBe('false');
    expect(option(/Le médecin du travail/).getAttribute('aria-pressed')).toBe('true');
    await act(async () => appels[0]?.liberer(ok()));
    expect(appels.at(-1)?.corps).toEqual({ questionId: 'q2', options: ['r', 'm'] });
  });

  it('un choix unique ne se renvoie pas à l’identique', async () => {
    rendre(0, { q1: ['a'] });
    fireEvent.click(screen.getByRole('button', { name: /Qu’elle consent/ }));
    expect(appels).toHaveLength(0);
  });

  it('une panne de réseau garde la sélection, le dit, et Réessayer renvoie', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rendre();
    fireEvent.click(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }));
    await act(async () => appels[0]?.rejeter(new TypeError('Failed to fetch')));

    expect(screen.getByRole('alert').textContent).toContain(
      'Votre réponse n’a pas été enregistrée. Vérifiez votre connexion, puis réessayez.',
    );
    expect(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(appels[1]?.corps).toEqual({ questionId: 'q1', options: ['b'] });
    await act(async () => appels[1]?.liberer(ok()));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  for (const [statut, message] of [
    [409, 'Ce questionnaire est clos : vos réponses ne peuvent plus être modifiées. Votre tentative reste enregistrée comme commencée.'],
    [409, 'Votre tentative a été interrompue par la clôture du questionnaire : ses réponses ne se modifient plus.'],
    [409, 'Votre tentative est terminée : ses réponses ne se modifient plus. Pour refaire le questionnaire, commencez-en une nouvelle.'],
  ] as const) {
    it(`un refus qui ferme la tentative s’affiche tel quel et fige l’écran : « ${message.slice(0, 35)}… »`, async () => {
      rendre();
      fireEvent.click(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }));
      await act(async () => appels[0]?.liberer(refus(statut, message)));
      expect(screen.getByRole('alert').textContent).toContain(message);
      expect((screen.getByRole('button', { name: /Qu’elle consent/ }) as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByRole('button', { name: 'Suivante' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByRole('link', { name: 'Retour au questionnaire' }).getAttribute('href')).toBe('/questionnaires/e1');
    });
  }

  it('un refus sur la question elle-même s’affiche, sans figer la tentative', async () => {
    rendre();
    fireEvent.click(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }));
    await act(async () =>
      appels[0]?.liberer(refus(422, 'Cette réponse ne fait pas partie des options de la question. Rechargez la page.')),
    );
    expect(screen.getByRole('alert').textContent).toContain('Rechargez la page.');
    expect((screen.getByRole('button', { name: 'Suivante' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('A3 · aller d’une question à l’autre', () => {
  it('Précédente et Suivante changent de question ; la première n’a pas de Précédente', () => {
    rendre();
    expect((screen.getByRole('button', { name: 'Précédente' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Suivante' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Auprès de qui pouvez-vous le signaler ?');
    fireEvent.click(screen.getByRole('button', { name: 'Précédente' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Que conclure ?');
  });

  it('sur la dernière question, Suivante attend que la réponse soit partie, puis mène au récapitulatif', async () => {
    rendre(2);
    fireEvent.click(screen.getByRole('button', { name: 'D’accord' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suivante' }));
    expect(pousser).not.toHaveBeenCalled();
    await act(async () => appels[0]?.liberer(ok()));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/recapitulatif'));
  });

  it('Quitter attend lui aussi que la réponse soit partie : rien de ce qui a été choisi ne se perd', async () => {
    rendre();
    fireEvent.click(screen.getByRole('button', { name: /Qu’elle ne consent pas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));
    expect(pousser).not.toHaveBeenCalled();
    await act(async () => appels[0]?.liberer(ok()));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires'));
  });
});
