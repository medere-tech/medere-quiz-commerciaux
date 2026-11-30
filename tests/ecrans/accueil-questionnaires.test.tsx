// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import type { EditionALAccueil } from '@/lib/questionnaires/presentation';

/**
 * A1 · L'accueil des questionnaires, et sa coquille.
 *
 * Par rôle et par texte visible. La mise en page — une carte par ligne au
 * bureau, l'action sous le texte à 375 px — se recette au navigateur.
 */

const adresse = '/questionnaires';
const rafraichir = vi.fn();
const seDeconnecter = vi.fn(async () => {});

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ refresh: rafraichir }),
  usePathname: () => adresse,
}));

vi.mock(import('@/lib/auth/connexion-client'), () => ({
  seDeconnecter: () => seDeconnecter(),
}));

const { AccueilQuestionnaires } = await import('@/composants/questionnaires/AccueilQuestionnaires');
const { CoquilleQuestionnaires } = await import('@/composants/questionnaires/CoquilleQuestionnaires');
const { basculesDe } = await import('@/lib/navigation/espaces');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// Le 10 décembre 2026, 10 h à Paris.
const MAINTENANT = Date.UTC(2026, 11, 10, 9, 0);

function edition(remplacements: Partial<EditionALAccueil> & Pick<EditionALAccueil, 'editionId' | 'etat'>): EditionALAccueil {
  return {
    titre: `Questionnaire ${remplacements.editionId}`,
    total: 12,
    reussiLeMs: null,
    echeanceMs: null,
    numero: null,
    repondues: null,
    dernierPourcentage: null,
    ...remplacements,
  };
}

const CINQ_ETATS: EditionALAccueil[] = [
  edition({ editionId: 'a-faire', etat: 'aFaire', titre: 'Prévention des conflits d’intérêts', total: 10 }),
  edition({ editionId: 'en-cours', etat: 'enCours', numero: 1, repondues: 4, total: 15 }),
  edition({
    editionId: 'rattrapage',
    etat: 'rattrapageAttendu',
    numero: 1,
    echeanceMs: Date.UTC(2026, 11, 18, 13, 30),
    dernierPourcentage: 75,
  }),
  edition({
    editionId: 'depasse',
    etat: 'delaiDepasse',
    numero: 1,
    echeanceMs: Date.UTC(2026, 11, 9, 17, 10),
    dernierPourcentage: 63,
  }),
  edition({
    editionId: 'reussi',
    etat: 'reussi',
    numero: 2,
    reussiLeMs: Date.UTC(2026, 11, 3, 13, 0),
    dernierPourcentage: 92,
  }),
];

describe('A1 · l’accueil des questionnaires', () => {
  it('une carte par édition, son état en clair, son action vers l’édition', () => {
    render(<AccueilQuestionnaires editions={CINQ_ETATS} maintenantMs={MAINTENANT} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Vos questionnaires' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(5);

    expect(screen.getByText('À faire')).toBeTruthy();
    expect(screen.getByText('En cours, 4 questions répondues sur 15')).toBeTruthy();
    expect(screen.getByText('À refaire avant le 18 décembre, dernière tentative 75 %')).toBeTruthy();
    expect(screen.getByText('À refaire, échéance du 9 décembre dépassée')).toBeTruthy();
    expect(screen.getByText('Réussi le 3 décembre, 92 %')).toBeTruthy();
    expect(screen.getByText('12 questions, dernière tentative 63 %')).toBeTruthy();

    const actions = screen.getAllByRole('link').map((lien) => [lien.textContent, lien.getAttribute('href')]);
    expect(actions).toEqual([
      ['Commencer', '/questionnaires/a-faire'],
      ['Reprendre', '/questionnaires/en-cours'],
      ['Refaire le quiz', '/questionnaires/rattrapage'],
      ['Refaire le quiz', '/questionnaires/depasse'],
      ['Voir le résultat', '/questionnaires/reussi'],
    ]);
  });

  it('sans édition ouverte : un écran qui dit quoi attendre, et aucune action', () => {
    render(<AccueilQuestionnaires editions={[]} maintenantMs={MAINTENANT} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Aucun questionnaire ne vous attend' })).toBeTruthy();
    expect(screen.getByText(/vous recevrez son lien par mail/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('La coquille des questionnaires', () => {
  function rendre(droits: Parameters<typeof basculesDe>[0]) {
    render(
      <CoquilleQuestionnaires
        nom="Inès Morel"
        entrees={[{ libelle: 'Questionnaires', route: '/questionnaires', chemin: '/questionnaires' }]}
        bascules={basculesDe(droits, 'questionnaires')}
      >
        <p>contenu</p>
      </CoquilleQuestionnaires>,
    );
  }

  it('rien du parcours commercial : aucune de ses sections', () => {
    rendre({ admin: false, qualite: false, commercial: false });
    for (const section of ['Accueil', 'À revoir', 'Récompenses', 'Session du jeudi']) {
      expect(screen.queryByRole('link', { name: section })).toBeNull();
    }
    expect(screen.getByRole('link', { name: 'Questionnaires' }).getAttribute('aria-current')).toBe('page');
  });

  it('un salarié sans autre espace n’a aucun passage ; un commercial et une administratrice ont le leur', () => {
    rendre({ admin: false, qualite: false, commercial: false });
    expect(screen.queryByRole('link', { name: /Entraînement|Back-office/ })).toBeNull();
    cleanup();

    rendre({ admin: false, qualite: false, commercial: true });
    expect(screen.getByRole('link', { name: 'Entraînement' }).getAttribute('href')).toBe('/');
    cleanup();

    rendre({ admin: true, qualite: false, commercial: false });
    expect(screen.getByRole('link', { name: 'Back-office pédagogique' }).getAttribute('href')).toBe(
      '/admin/questions',
    );
  });

  it('se déconnecter charge la déconnexion au clic, puis fait relire la disposition', async () => {
    rendre({ admin: false, qualite: false, commercial: false });
    expect(seDeconnecter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(seDeconnecter).toHaveBeenCalledTimes(1);
  });

  it('à l’étroit, le tiroir porte les sections, les passages et la déconnexion, et Échap le referme', () => {
    rendre({ admin: true, qualite: false, commercial: false });
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    const tiroir = screen.getByRole('complementary', { name: 'Menu' });
    expect(tiroir.textContent).toContain('Questionnaires');
    expect(tiroir.textContent).toContain('Back-office pédagogique');
    expect(tiroir.querySelector('[aria-label="Se déconnecter"]')).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('complementary', { name: 'Menu' })).toBeNull();
  });
});
