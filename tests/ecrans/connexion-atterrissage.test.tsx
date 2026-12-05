// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Droits } from '@/lib/navigation/espaces';

/**
 * L'atterrissage après la connexion, branché sur l'écran de connexion
 * (décision du 25 novembre 2026). La règle elle-même est éprouvée par
 * `tests/navigation/espaces.test.ts` ; ici, on vérifie que l'écran la suit, et
 * seulement depuis l'entrée générique.
 *
 * Le faux de `seConnecter` rend ce que rend la vraie : les droits de la
 * session ouverte, lus dans la réponse de `/api/auth/session`.
 */

const droits = vi.hoisted(() => ({ courants: null as Droits | null }));

// Sans le vrai module, qui tirerait le SDK Firebase et sa configuration : l'écran
// n'en emploie que `seConnecter` et la classe d'erreur, qu'il teste par `instanceof`.
vi.mock(import('@/lib/auth/connexion-client'), () => ({
  ErreurConnexion: class ErreurConnexion extends Error {},
  seConnecter: async () => {
    if (!droits.courants) throw new Error('Droits de test non posés.');
    return droits.courants;
  },
}));

const { Connexion } = await import('@/composants/parcours/Connexion');

let aller = vi.fn<(url: string | URL) => void>();
let recharger = vi.fn<() => void>();

beforeEach(() => {
  aller = vi.fn<(url: string | URL) => void>();
  recharger = vi.fn<() => void>();
  vi.spyOn(window.location, 'assign').mockImplementation(aller);
  vi.spyOn(window.location, 'reload').mockImplementation(recharger);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function seConnecterDepuis(chemin: string, courants: Droits) {
  // Changer d'adresse sans naviguer : l'écran ne lit que `location.pathname`.
  window.history.replaceState(null, '', chemin);
  droits.courants = courants;
  render(<Connexion motif="anonyme" />);
  fireEvent.click(screen.getByRole('button', { name: /Google/ }));
  await waitFor(() => expect(aller.mock.calls.length + recharger.mock.calls.length).toBe(1));
}

describe('Après la connexion depuis l’entrée générique', () => {
  it('un salarié qui n’est ni commercial ni administrateur arrive sur ses questionnaires', async () => {
    await seConnecterDepuis('/', { admin: false, qualite: false, commercial: false });
    expect(aller).toHaveBeenCalledWith('/questionnaires');
  });

  it('une administratrice arrive au back-office', async () => {
    await seConnecterDepuis('/', { admin: true, qualite: false, commercial: false });
    expect(aller).toHaveBeenCalledWith('/admin/questions');
  });

  it('un commercial reste sur son entraînement', async () => {
    await seConnecterDepuis('/', { admin: false, qualite: false, commercial: true });
    expect(aller).not.toHaveBeenCalled();
    expect(recharger).toHaveBeenCalledTimes(1);
  });
});

describe('Après la connexion depuis une autre page', () => {
  it('on reste sur la page demandée : le lien d’une édition reçu par mail', async () => {
    await seConnecterDepuis('/questionnaires/e1', { admin: false, qualite: false, commercial: false });
    expect(aller).not.toHaveBeenCalled();
    expect(recharger).toHaveBeenCalledTimes(1);
  });

  it('on reste sur la page demandée : une page de l’entraînement, même pour une administratrice', async () => {
    await seConnecterDepuis('/a-revoir', { admin: true, qualite: false, commercial: false });
    expect(aller).not.toHaveBeenCalled();
    expect(recharger).toHaveBeenCalledTimes(1);
  });
});
