// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import {
  enjeuxDeTerminer,
  lignesRecapitulatif,
  phraseRecapitulatif,
  phraseSansReponse,
} from '@/lib/questionnaires/presentation';

/**
 * A4 · Le récapitulatif et la confirmation de « Terminer ».
 *
 * Les phrases sont composées comme le fait la page serveur, par les mêmes
 * fonctions : le test exerce l'écran, `presentation.test.ts` garde les mots.
 *
 * Le faux de `fetch` répond ce que répond la vraie route `/terminer` : 200 et
 * le résultat ; 409 `{ erreur, resultat }` quand la tentative est déjà
 * terminée ; 409 `{ erreur }` quand l'édition est close. Textes de
 * `passations.ts` et `erreurs-questionnaires.ts`.
 */

const pousser = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser }),
}));

const { Recapitulatif } = await import('@/composants/questionnaires/Recapitulatif');

const QUESTIONS = [
  { id: 'q1', intitule: 'Consentement', enonce: 'Que conclure ?' },
  { id: 'q2', enonce: 'Auprès de qui pouvez-vous signaler ce comportement ?' },
  { id: 'q3', enonce: 'Le silence vaut accord.' },
  { id: 'q4', enonce: 'Qui peut saisir le référent ?' },
];

const RESULTAT = { numero: 1, bonnes: 3, total: 4, pourcentage: 75, seuil: 90, reussi: false };

let appels: string[];
let reponse: () => Promise<Response>;

beforeEach(() => {
  appels = [];
  reponse = async () => new Response(JSON.stringify(RESULTAT), { status: 200 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      appels.push(url);
      return reponse();
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function rendre(reponses: Record<string, string[]> = { q1: ['a'], q3: ['v'] }) {
  const lignes = lignesRecapitulatif(QUESTIONS, reponses);
  render(
    <Recapitulatif
      editionId="e1"
      lignes={lignes}
      phrase={phraseRecapitulatif(lignes)}
      avertissement={phraseSansReponse(lignes.filter((l) => !l.repondue).map((l) => l.numero))}
      enjeux={enjeuxDeTerminer({
        bonnesRequises: 4,
        total: 4,
        seuil: 90,
        delaiRattrapageJours: 15,
        avecChoixMultiple: true,
      })}
    />,
  );
}

function ouvrirConfirmation() {
  fireEvent.click(screen.getByRole('button', { name: 'Terminer' }));
  return screen.getByRole('dialog', { name: 'Terminer la tentative ?' });
}

describe('A4 · le récapitulatif', () => {
  it('chaque question est un lien vers elle, par son repère ; les vides se signalent', () => {
    rendre();
    const liens = screen.getAllByRole('listitem').map((ligne) => within(ligne).getByRole('link'));
    expect(liens.map((lien) => lien.getAttribute('href'))).toEqual([
      '/questionnaires/e1/passation?question=1',
      '/questionnaires/e1/passation?question=2',
      '/questionnaires/e1/passation?question=3',
      '/questionnaires/e1/passation?question=4',
    ]);
    expect(liens[0]?.textContent).toContain('Consentement');
    expect(liens[0]?.textContent).toContain('Revoir');
    expect(liens[1]?.textContent).toContain('Auprès de qui pouvez-vous signaler ce comportement ?');
    expect(liens[1]?.textContent).toContain('Sans réponse, comptera comme fausse');
    expect(liens[1]?.textContent).toContain('Répondre');
    expect(liens[2]?.textContent).not.toContain('Sans réponse');
  });

  it('l’en-tête donne le compte, et « Aller à la question » mène à la première vide', () => {
    rendre();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Avant de terminer');
    expect(document.body.textContent).toContain(
      'Vous avez répondu à 2 questions sur 4. 2 questions sans réponse : elles compteront comme fausses.',
    );
    // Deux liens, un par largeur : happy-dom n'applique pas les règles de média, le CSS n'en peint qu'un.
    const aller = screen.getAllByRole('link', { name: 'Aller à la question 2' });
    expect(aller.map((lien) => lien.getAttribute('href'))).toEqual([
      '/questionnaires/e1/passation?question=2',
      '/questionnaires/e1/passation?question=2',
    ]);
    expect(aller.map((lien) => lien.className)).toEqual([
      'recap-q-aller recap-q-aller-bureau',
      'recap-q-aller recap-q-aller-telephone',
    ]);
  });

  it('sans question vide, pas d’« Aller à la question »', () => {
    rendre({ q1: ['a'], q2: ['r'], q3: ['v'], q4: ['x'] });
    expect(screen.queryByRole('link', { name: /Aller à la question/ })).toBeNull();
    expect(document.body.textContent).toContain('Vous avez répondu aux 4 questions.');
  });
});

describe('A4 · la confirmation', () => {
  it('dit ce qui se joue : irréversible, questions vides, seuil, suite, réponse incomplète', () => {
    rendre();
    const dialogue = ouvrirConfirmation();
    expect(appels).toEqual([]);
    const texte = dialogue.textContent ?? '';
    expect(texte).toContain('Vos réponses ne pourront plus être modifiées.');
    expect(texte).toContain('Deux questions sont sans réponse, la 2 et la 4. Elles compteront comme fausses.');
    expect(texte).toContain('Il faut répondre juste aux 4 questions pour réussir, le seuil étant de 90 %.');
    expect(texte).toContain('aurez 15 jours pour refaire le quiz');
    expect(texte).toContain('une réponse incomplète est fausse');
  });

  it('sans question vide, pas d’avertissement', () => {
    rendre({ q1: ['a'], q2: ['r'], q3: ['v'], q4: ['x'] });
    expect(ouvrirConfirmation().textContent).not.toContain('sans réponse');
  });

  it('« Revenir au récapitulatif » referme sans rien envoyer', () => {
    rendre();
    const dialogue = ouvrirConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Revenir au récapitulatif' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appels).toEqual([]);
  });

  it('Terminer termine, puis mène au résultat', async () => {
    rendre();
    fireEvent.click(within(ouvrirConfirmation()).getByRole('button', { name: 'Terminer' }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/resultat'));
    expect(appels).toEqual(['/api/questionnaires/e1/terminer']);
  });

  it('deux clics dans la même tâche, avant tout rendu, n’envoient qu’une demande', () => {
    reponse = () => new Promise<Response>(() => {});
    rendre();
    const bouton = within(ouvrirConfirmation()).getByRole('button', { name: 'Terminer' });
    act(() => {
      bouton.click();
      bouton.click();
    });
    expect(appels).toEqual(['/api/questionnaires/e1/terminer']);
  });

  it('déjà terminée ailleurs : le 409 et son résultat mènent au même résultat, sans erreur', async () => {
    reponse = async () =>
      new Response(
        JSON.stringify({ erreur: 'Vous avez déjà terminé ce questionnaire : voici votre résultat.', resultat: RESULTAT }),
        { status: 409 },
      );
    rendre();
    fireEvent.click(within(ouvrirConfirmation()).getByRole('button', { name: 'Terminer' }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/resultat'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('un refus sans résultat s’affiche tel quel et fige Terminer', async () => {
    const message =
      'Ce questionnaire est clos : votre tentative ne peut plus être terminée. Elle reste enregistrée comme commencée.';
    reponse = async () => new Response(JSON.stringify({ erreur: message }), { status: 409 });
    rendre();
    const dialogue = ouvrirConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Terminer' }));
    await waitFor(() => expect(within(dialogue).getByRole('alert').textContent).toContain(message));
    expect((within(dialogue).getByRole('button', { name: 'Terminer' }) as HTMLButtonElement).disabled).toBe(true);
    expect(pousser).not.toHaveBeenCalled();
  });

  it('une panne de réseau le dit, et laisse réessayer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reponse = async () => {
      throw new TypeError('Failed to fetch');
    };
    rendre();
    const dialogue = ouvrirConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Terminer' }));
    await waitFor(() =>
      expect(within(dialogue).getByRole('alert').textContent).toContain(
        'Votre tentative n’a pas pu être terminée. Vérifiez votre connexion, puis réessayez.',
      ),
    );
    const bouton = within(dialogue).getByRole('button', { name: 'Terminer' }) as HTMLButtonElement;
    expect(bouton.disabled).toBe(false);
    reponse = async () => new Response(JSON.stringify(RESULTAT), { status: 200 });
    fireEvent.click(bouton);
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/resultat'));
    expect(appels).toHaveLength(2);
  });
});
