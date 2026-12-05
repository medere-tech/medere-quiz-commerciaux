// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';

/**
 * A2 · L'introduction d'une édition et son action.
 *
 * Le faux de `fetch` répond ce que répond la vraie route `/commencer` : un
 * 200 avec la vue, ou un refus `{ erreur }` avec son statut. Les textes des
 * refus sont ceux du serveur (`passations.ts`).
 */

const pousser = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser }),
}));

const { IntroductionEdition } = await import('@/composants/questionnaires/IntroductionEdition');
const { EtatEdition } = await import('@/composants/questionnaires/EtatEdition');

let appels: string[];

function repondre(reponse: () => Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      appels.push(url);
      return reponse();
    }),
  );
}

beforeEach(() => {
  appels = [];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function rendre(action: 'commencer' | 'reprendre' | 'refaire') {
  render(
    <IntroductionEdition
      editionId="e1"
      numero={2}
      titre="Comportements inappropriés, violences sexistes et sexuelles, handicap"
      paragraphes={['Ce questionnaire fait partie de la démarche qualité.', 'Il ne s’agit pas d’un contrôle individuel.']}
      nombreQuestions={12}
      seuil={90}
      regles={[{ icone: 'check', titre: 'Le seuil de réussite est de 90 %', detail: 'Une réussite clôt le questionnaire.' }]}
      historique={
        action === 'refaire' ? [{ numero: 1, fin: 'terminée le 3 décembre', score: '9 sur 12, 75 %', issue: 'sous le seuil' }] : []
      }
      action={action}
      tentativeLancee={action === 'refaire' ? 2 : 1}
    />,
  );
}

describe('A2 · présenter le questionnaire', () => {
  it('le titre, l’édition, les chiffres, la description entière et la règle', () => {
    rendre('commencer');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Comportements inappropriés, violences sexistes et sexuelles, handicap',
    );
    expect(screen.getByText('Équipe qualité, édition 2')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('90 %')).toBeTruthy();
    // La description entière, à toutes les largeurs : rien du contenu du serveur n'est coupé.
    expect(screen.getByText('Il ne s’agit pas d’un contrôle individuel.')).toBeTruthy();
    expect(screen.getByText('Le seuil de réussite est de 90 %')).toBeTruthy();
    // Aucune durée inventée.
    expect(document.body.textContent).not.toMatch(/min\b|minutes/);
    // Sans tentative terminée, pas d'historique.
    expect(screen.queryByRole('heading', { name: 'Vos tentatives' })).toBeNull();
  });

  it('refaire : l’historique des tentatives, par leur score seul', () => {
    repondre(async () => new Response(null, { status: 200 }));
    rendre('refaire');
    expect(screen.getByRole('heading', { name: 'Vos tentatives' })).toBeTruthy();
    expect(screen.getByText('Tentative 1')).toBeTruthy();
    expect(screen.getByText('9 sur 12, 75 %')).toBeTruthy();
    expect(screen.getByText('sous le seuil')).toBeTruthy();
  });
});

describe('A2 · l’action', () => {
  it('Commencer crée la tentative, une seule fois même au double clic, puis mène à la passation', async () => {
    let liberer: (r: Response) => void = () => {};
    repondre(() => new Promise<Response>((ok) => (liberer = ok)));
    rendre('commencer');
    const bouton = screen.getByRole('button', { name: 'Commencer' });
    fireEvent.click(bouton);
    fireEvent.click(bouton);
    expect(appels).toEqual(['/api/questionnaires/e1/commencer']);
    expect((bouton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Lancement de la tentative 1…');

    liberer(new Response('{}', { status: 200 }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/passation'));
  });

  it('deux clics dans la même tâche, avant tout rendu, ne lancent qu’une tentative', () => {
    repondre(() => new Promise<Response>(() => {}));
    rendre('commencer');
    const bouton = screen.getByRole('button', { name: 'Commencer' });
    // Dans un même act : le bouton n'est pas encore redessiné désactivé entre les deux clics.
    act(() => {
      bouton.click();
      bouton.click();
    });
    expect(appels).toEqual(['/api/questionnaires/e1/commencer']);
  });

  it('Refaire le quiz lance la tentative suivante', async () => {
    repondre(async () => new Response('{}', { status: 200 }));
    rendre('refaire');
    fireEvent.click(screen.getByRole('button', { name: 'Refaire le quiz' }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/passation'));
    expect(appels).toEqual(['/api/questionnaires/e1/commencer']);
  });

  it('Reprendre est un lien vers la passation : rien n’est créé', () => {
    repondre(async () => new Response('{}', { status: 200 }));
    rendre('reprendre');
    expect(screen.getByRole('link', { name: 'Reprendre' }).getAttribute('href')).toBe('/questionnaires/e1/passation');
    expect(screen.queryByRole('button', { name: 'Reprendre' })).toBeNull();
    expect(appels).toEqual([]);
  });

  for (const refus of [
    'Vous avez réussi ce questionnaire : il ne se refait pas.',
    'Ce questionnaire est clos : il ne peut plus être commencé.',
    'Ce questionnaire n’est pas encore ouvert. Réessayez quand il aura été diffusé.',
  ]) {
    it(`un refus du serveur s’affiche tel quel, et l’action se fige : « ${refus.slice(0, 40)}… »`, async () => {
      repondre(async () => new Response(JSON.stringify({ erreur: refus }), { status: 409 }));
      rendre('commencer');
      fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(refus));
      expect((screen.getByRole('button', { name: 'Commencer' }) as HTMLButtonElement).disabled).toBe(true);
      expect(pousser).not.toHaveBeenCalled();
    });
  }

  it('une panne de réseau se dit, et laisse réessayer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    repondre(async () => {
      throw new TypeError('Failed to fetch');
    });
    rendre('commencer');
    fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'La tentative n’a pas pu être lancée. Vérifiez votre connexion, puis réessayez.',
      ),
    );
    expect((screen.getByRole('button', { name: 'Commencer' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('A9 · les écrans sans action', () => {
  it('introuvable : un chemin vers l’accueil des questionnaires', () => {
    render(
      <EtatEdition
        picto="question"
        titre="Questionnaire introuvable"
        texte="Ce questionnaire est introuvable. Vérifiez le lien reçu par mail, ou demandez-le à l’équipe qualité."
        versAccueil
      />,
    );
    expect(screen.getByRole('heading', { name: 'Questionnaire introuvable' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voir vos questionnaires' }).getAttribute('href')).toBe('/questionnaires');
  });

  it('interrompue : le message du serveur, l’instant, et l’historique d’avant', () => {
    render(
      <EtatEdition
        edition="Comportements, édition 2"
        picto="horloge"
        titre="Tentative 2 interrompue"
        texte="Votre tentative a été interrompue par la clôture du questionnaire : elle ne peut plus être terminée."
        precision="Interrompue le 19 décembre à 18 h 00."
        historique={[{ numero: 1, fin: 'terminée le 3 décembre', score: '9 sur 12, 75 %', issue: 'sous le seuil' }]}
      />,
    );
    expect(screen.getByText('Interrompue le 19 décembre à 18 h 00.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Vos tentatives' })).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
