// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * L'écran de connexion parle du questionnaire sous `/questionnaires`, et du
 * quiz commercial partout ailleurs — dans les deux sens.
 *
 * **Le quiz commercial ne change pas d'un caractère.** Les deux instantanés ont
 * été pris avant la modification, sur l'écran d'alors, par une première version
 * de ce test exécutée avec `-u`. Ils ne se régénèrent pas.
 */

let adresse = '/';

vi.mock(import('next/navigation'), () => ({
  usePathname: () => adresse,
}));

vi.mock(import('@/lib/auth/connexion-client'), () => ({
  ErreurConnexion: class ErreurConnexion extends Error {},
  seConnecter: async () => ({ admin: false, qualite: false, commercial: true }),
}));

const { Connexion } = await import('@/composants/parcours/Connexion');

afterEach(cleanup);

describe('Ailleurs que sous /questionnaires, le texte du quiz commercial, inchangé', () => {
  for (const chemin of ['/', '/a-revoir', '/serie']) {
    it(`${chemin} : le même écran qu’avant, au caractère près`, async () => {
      adresse = chemin;
      const anonyme = render(<Connexion motif="anonyme" />);
      await expect(anonyme.container.innerHTML).toMatchFileSnapshot(
        './__instantanes__/connexion-entrainement-anonyme.html',
      );
      cleanup();
      const domaine = render(<Connexion motif="domaine" />);
      await expect(domaine.container.innerHTML).toMatchFileSnapshot(
        './__instantanes__/connexion-entrainement-domaine.html',
      );
    });
  }

  it('un chemin qui commence comme /questionnaires sans en être ne bascule pas', () => {
    adresse = '/questionnaire';
    render(<Connexion motif="anonyme" />);
    expect(screen.getByText(/série du jour/)).toBeTruthy();
  });
});

describe('Sous /questionnaires, le questionnaire', () => {
  for (const chemin of ['/questionnaires', '/questionnaires/e1']) {
    it(`${chemin} : parle du questionnaire, jamais de la série`, () => {
      adresse = chemin;
      const { container } = render(<Connexion motif="anonyme" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Un questionnaire vous attend.');
      expect(container.textContent).toContain('Un questionnaire de l’équipe qualité.');
      expect(container.textContent).toContain('pour l’ouvrir.');
      expect(container.textContent).toContain('Vous arrivez sur le questionnaire dès la connexion faite.');
      for (const quiz of ['série', 'catalogue', 'dix questions', 'minutes']) {
        expect(container.textContent?.toLowerCase()).not.toContain(quiz);
      }
      // Même structure : le même bouton, au même endroit.
      expect(screen.getByRole('button', { name: 'Se connecter avec Google' })).toBeTruthy();
    });
  }

  it('une adresse hors domaine est refusée en parlant des questionnaires', () => {
    adresse = '/questionnaires/e1';
    render(<Connexion motif="domaine" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Cette adresse n’ouvre pas les questionnaires',
    );
  });
});

describe('Sous /qualite, l’espace qualité', () => {
  for (const chemin of ['/qualite', '/qualite/questionnaires/q1']) {
    it(`${chemin} : parle de l’espace qualité, ni du questionnaire à remplir ni de la série`, () => {
      adresse = chemin;
      const { container } = render(<Connexion motif="anonyme" />);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Espace qualité');
      expect(container.textContent).toContain('Vous arrivez sur la liste des questionnaires dès la connexion faite.');
      expect(container.textContent).not.toContain('vous attend');
      for (const quiz of ['série', 'catalogue', 'dix questions']) {
        expect(container.textContent?.toLowerCase()).not.toContain(quiz);
      }
      expect(screen.getByRole('button', { name: 'Se connecter avec Google' })).toBeTruthy();
    });
  }

  it('un chemin qui commence comme /qualite sans en être ne bascule pas', () => {
    adresse = '/qualites';
    render(<Connexion motif="anonyme" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe('Espace qualité');
  });
});
