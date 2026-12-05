// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseRequete, fauxRouteur } from '../aide/faux';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * B4 · L'aperçu d'un brouillon : **les écrans mêmes du salarié**, sur une
 * passation en mémoire.
 *
 * Ce que l'écran doit tenir, et que seul un rendu montre : rien ne part au
 * serveur — `fetch` n'est jamais appelé, le routeur ne navigue pas —, la
 * bascule mène au résultat annoncé, « Réponse enregistrée » ne s'affiche pas,
 * les trois mails partent aux bonnes adresses, et « Quitter l'aperçu » rend
 * la page.
 */

const pousser = vi.fn();
const remplacer = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser, replace: remplacer }),
  usePathname: () => '/qualite/editions/e3',
  useSearchParams: () => fausseRequete(''),
}));

const { ApercuEdition } = await import('@/composants/qualite/apercu/ApercuEdition');

function contenu(): ContenuEdition {
  return {
    titre: 'Comportements inappropriés',
    description: 'Une description lue avant de commencer.',
    questions: [
      {
        id: 'q1',
        type: 'choixUnique',
        enonce: 'Qui saisir en premier ?',
        options: [
          { id: 'a', libelle: 'Le référent' },
          { id: 'b', libelle: 'Personne' },
        ],
        bonnesReponses: ['a'],
        explication: 'Le référent est formé pour cela.',
      },
      {
        id: 'q2',
        type: 'choixUnique',
        enonce: 'Le silence vaut-il accord ?',
        options: [
          { id: 'c', libelle: 'Oui' },
          { id: 'd', libelle: 'Non' },
        ],
        bonnesReponses: ['d'],
        explication: 'Jamais.',
      },
    ],
    seuil: 90,
    plansAction: { reussite: 'Partagez la charte.', consolidation: 'Relisez la charte.' },
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}.' },
    mailRappel: { objet: 'Votre rattrapage', corps: 'Jusqu’au {echeance}.' },
    mailRapport: { objet: 'Rapport d’état : {questionnaire}', corps: 'Concernés : {concernes}.' },
    effectifConcerne: 18,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

const quitter = vi.fn();

function monter() {
  return render(
    <ApercuEdition
      contenu={contenu()}
      numero={3}
      destinataires={['justine@medere.fr', 'harry@medere.fr']}
      lienQualite="https://exemple.test/qualite/editions/e3"
      onQuitter={quitter}
    />,
  );
}

let fetchEspion: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchEspion = vi.fn(async () => new Response('{}', { status: 500 }));
  vi.stubGlobal('fetch', fetchEspion);
  window.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function choisir(groupe: string, valeur: string) {
  fireEvent.click(within(screen.getAllByRole('radiogroup', { name: groupe })[0]!).getByRole('radio', { name: valeur }));
}

describe('l’aperçu pose les écrans du salarié sur la page, sans rien écrire', () => {
  it('s’ouvre sur l’introduction, avec son bandeau, et masque la page dessous', () => {
    monter();
    expect(screen.getByText('Aperçu, rien n’est enregistré')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Comportements inappropriés' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Commencer' })).toBeTruthy();
    expect(document.documentElement.classList.contains('apercu-q-actif')).toBe(true);
    // Les commandes sont deux fois dans le document : sous le bandeau (à l'étroit) et dans l'en-tête de l'écran (au bureau).
    expect(screen.getAllByRole('radiogroup', { name: 'Fin de la tentative à montrer' })).toHaveLength(2);
  });

  it('« Sous le seuil », puis « Réussite » : les deux fins, calculées en mémoire', () => {
    monter();
    choisir('Fin de la tentative à montrer', 'Sous le seuil');
    expect(screen.getByRole('heading', { level: 1, name: 'Résultat de votre tentative' })).toBeTruthy();
    expect(screen.getByText(/Relisez la charte\./)).toBeTruthy();
    // Après un échec, rien de la correction.
    expect(screen.queryByText('Jamais.')).toBeNull();

    choisir('Fin de la tentative à montrer', 'Réussite');
    expect(screen.getByRole('heading', { level: 1, name: 'Questionnaire réussi' })).toBeTruthy();
    expect(screen.getByText(/Partagez la charte\./)).toBeTruthy();
    expect(fetchEspion).not.toHaveBeenCalled();
    expect(pousser).not.toHaveBeenCalled();
  });

  it('une passation jouée à la main : questions, récapitulatif, fin, sans serveur ni « Réponse enregistrée »', async () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Commencer' }));
    expect(await screen.findByText('Qui saisir en premier ?')).toBeTruthy();
    fireEvent.click(screen.getByText('Le référent'));
    expect(screen.queryByText('Réponse enregistrée')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Suivante' }));
    expect(await screen.findByText('Le silence vaut-il accord ?')).toBeTruthy();
    fireEvent.click(screen.getByText('Oui'));
    fireEvent.click(screen.getByRole('button', { name: 'Suivante' }));

    // Le récapitulatif ne dit pas que les réponses sont enregistrées : rien ne l'est.
    const terminer = await screen.findByRole('button', { name: 'Terminer' });
    expect(screen.queryByText('Toutes vos réponses sont enregistrées')).toBeNull();
    fireEvent.click(terminer);
    const confirmation = screen.getByRole('dialog', { name: 'Terminer la tentative ?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Terminer' }));

    // 1 sur 2, sous le seuil de 90 % : l'échec, par la règle du serveur.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Résultat de votre tentative' })).toBeTruthy());
    expect(screen.getAllByText(/50\s?%/).length).toBeGreaterThan(0);
    expect(fetchEspion).not.toHaveBeenCalled();
    expect(pousser).not.toHaveBeenCalled();
  });

  it('« Mails » : les trois, avec le salarié de l’exemple et les vrais destinataires du rapport', () => {
    monter();
    choisir('Ce que montre l’aperçu', 'Mails');
    expect(screen.getByRole('heading', { name: 'Les trois mails, avec des valeurs d’exemple' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mail de fin' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mail de rappel' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Rapport d’état' })).toBeTruthy();
    expect(screen.getAllByText('À : ines.morel@medere.fr')).toHaveLength(2);
    expect(screen.getByText('À : justine@medere.fr, harry@medere.fr')).toBeTruthy();
    expect(screen.getByText('Rapport d’état : Comportements inappropriés')).toBeTruthy();
    expect(screen.getByText('Concernés : 18.')).toBeTruthy();
  });

  it('le focus entre dans l’aperçu, puis revient au bouton qui l’a ouvert', () => {
    const ouvreur = document.createElement('button');
    ouvreur.textContent = 'Aperçu';
    document.body.appendChild(ouvreur);
    ouvreur.focus();
    const { unmount } = monter();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Quitter l’aperçu' }));
    unmount();
    expect(document.activeElement).toBe(ouvreur);
    ouvreur.remove();
  });

  it('« Quitter l’aperçu » rend la main à l’éditeur, et la page réapparaît au démontage', () => {
    const { unmount } = monter();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter l’aperçu' }));
    expect(quitter).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.documentElement.classList.contains('apercu-q-actif')).toBe(false);
    expect(document.querySelector('.apercu-q')).toBeNull();
  });
});
