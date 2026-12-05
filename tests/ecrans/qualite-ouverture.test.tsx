// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * B5 · Ouvrir la diffusion : la confirmation, ce qui manque, les refus.
 *
 * Le faux de `fetch` répond ce que répond la vraie route `/ouvrir` : 200 et
 * l'empreinte ; 422 `{ erreur, problemes }` ; 409 `{ erreur }` — textes
 * d'`ouvrirEdition` (questionnaires.ts) et de `reponseDeRefus`.
 */

const rafraichir = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ refresh: rafraichir }),
}));

const { useOuvrirDiffusion } = await import('@/composants/qualite/editeur/OuvrirDiffusion');

function contenu(remplacements: Partial<ContenuEdition> = {}): ContenuEdition {
  return {
    titre: 'Comportements inappropriés',
    description: 'Description.',
    questions: [
      {
        id: 'q1',
        type: 'choixUnique',
        enonce: 'Qui saisir ?',
        options: [
          { id: 'a', libelle: 'Le référent' },
          { id: 'b', libelle: 'Personne' },
        ],
        bonnesReponses: ['a'],
        explication: 'Le référent.',
      },
    ],
    seuil: 90,
    plansAction: { reussite: 'Partager.', consolidation: 'Relire.' },
    mail: { objet: 'Résultat', corps: 'Bonjour {prenom}.' },
    mailRappel: { objet: 'Rappel', corps: 'Avant le {echeance}.' },
    mailRapport: { objet: 'Rapport', corps: '{concernes}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
    ...remplacements,
  };
}

const aller = vi.fn();

function Banc({
  enregistre = contenu(),
  modifie = false,
  destinataires = ['justine@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'],
}: {
  enregistre?: ContenuEdition;
  modifie?: boolean;
  destinataires?: string[] | null;
}) {
  const ouverture = useOuvrirDiffusion({
    editionId: 'e3',
    numero: 3,
    enregistre,
    version: 7,
    modifie,
    bloque: false,
    destinataires,
    onAller: aller,
  });
  return (
    <>
      {ouverture.bouton('lg')}
      {ouverture.dialogue}
    </>
  );
}

let appels: { url: string; corps: unknown }[];
let reponse: () => Promise<Response>;

beforeEach(() => {
  appels = [];
  reponse = async () => new Response(JSON.stringify({ empreinte: 'abc' }), { status: 200 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      appels.push({ url, corps: JSON.parse(String(init.body)) });
      return reponse();
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function ouvrirLaConfirmation() {
  fireEvent.click(screen.getByRole('button', { name: 'Ouvrir la diffusion' }));
  return screen.getByRole('dialog', { name: 'Ouvrir la diffusion ?' });
}

describe('la confirmation dit ce qui se fige, ce qui ne part pas, ce qui commence', () => {
  it('les six lignes, avec les réglages et le nombre de destinataires', () => {
    render(<Banc />);
    const dialogue = ouvrirLaConfirmation();
    expect(within(dialogue).getByText('L’édition n° 3 devient accessible par son lien.')).toBeTruthy();
    const texte = dialogue.textContent ?? '';
    expect(texte).toContain('Tout le contenu sera figé : questions, plans, mails.');
    expect(texte).toContain('L’édition ne pourra plus être supprimée, ni le questionnaire qui la porte');
    expect(texte).toContain('Rattrapage : 15 jours ; rappel 5 jours avant l’échéance.');
    expect(texte).toContain('Ces deux valeurs ne changeront plus pour cette édition.');
    expect(texte).toContain('L’effectif déclaré, lui, restera modifiable dans les résultats.');
    expect(texte).toContain('Aucun message n’est envoyé aux salariés.');
    expect(texte).toContain('vous pourrez le coller sur Slack pour informer l’équipe');
    expect(texte).toContain('Le rapport d’état part chaque lundi à 3 destinataires.');
  });

  it('un rapport sans destinataire se dit, au lieu d’un « 0 destinataires »', () => {
    render(<Banc destinataires={[]} />);
    const texte = ouvrirLaConfirmation().textContent ?? '';
    expect(texte).toContain('Le rapport d’état ne partira à personne le lundi');
    expect(texte).not.toContain('0 destinataire');
  });

  it('« Ouvrir la diffusion » envoie la version relue, puis la page se relit', async () => {
    render(<Banc />);
    const dialogue = ouvrirLaConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Ouvrir la diffusion' }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/editions/e3/ouvrir', corps: { versionLue: 7 } }]);
  });

  it('« Annuler » referme sans rien envoyer', () => {
    render(<Banc />);
    fireEvent.click(within(ouvrirLaConfirmation()).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appels).toEqual([]);
  });
});

describe('on n’ouvre que ce qui est enregistré et complet', () => {
  it('avec des modifications non enregistrées, le bouton est indisponible', () => {
    render(<Banc modifie />);
    expect(screen.getByRole('button', { name: 'Ouvrir la diffusion' }).hasAttribute('disabled')).toBe(true);
  });

  it('un brouillon incomplet montre ce qui manque, par sa section, et y mène', () => {
    render(<Banc enregistre={contenu({ effectifConcerne: null })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir la diffusion' }));
    const dialogue = screen.getByRole('dialog', {
      name: 'L’édition ne peut pas être ouverte : corrigez d’abord ce qui manque.',
    });
    const lien = within(dialogue).getByRole('link', { name: /L'effectif concerné/ });
    expect(lien.textContent).toContain('Effectif et clôture');
    fireEvent.click(lien);
    expect(aller).toHaveBeenCalledWith('effectifConcerne');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(appels).toEqual([]);
  });
});

describe('les refus du serveur, tels quels', () => {
  it('422 : la liste du serveur remplace la confirmation', async () => {
    reponse = async () =>
      new Response(
        JSON.stringify({
          erreur: "L'édition ne peut pas être ouverte : corrigez d'abord ce qui manque.",
          problemes: [{ champ: 'mail.objet', message: "L'objet du mail de fin est vide." }],
        }),
        { status: 422 },
      );
    render(<Banc />);
    fireEvent.click(within(ouvrirLaConfirmation()).getByRole('button', { name: 'Ouvrir la diffusion' }));
    const lien = await screen.findByRole('link', { name: /L'objet du mail de fin est vide\./ });
    expect(lien.textContent).toContain('Mails');
    expect(rafraichir).not.toHaveBeenCalled();
  });

  it('409 : le message s’affiche, et l’action se fige', async () => {
    reponse = async () =>
      new Response(
        JSON.stringify({
          erreur:
            "L'édition n° 2 de ce questionnaire est encore ouverte. Clôturez-la avant d'en ouvrir une autre.",
        }),
        { status: 409 },
      );
    render(<Banc />);
    const dialogue = ouvrirLaConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Ouvrir la diffusion' }));
    expect(await within(dialogue).findByText(/L'édition n° 2 de ce questionnaire est encore ouverte/)).toBeTruthy();
    expect(within(dialogue).getByRole('button', { name: 'Ouvrir la diffusion' }).hasAttribute('disabled')).toBe(true);
    expect(rafraichir).not.toHaveBeenCalled();
  });

  it('une panne de réseau laisse réessayer', async () => {
    reponse = async () => {
      throw new TypeError('Failed to fetch');
    };
    render(<Banc />);
    const dialogue = ouvrirLaConfirmation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Ouvrir la diffusion' }));
    expect(await within(dialogue).findByText(/Vérifiez votre connexion, puis réessayez/)).toBeTruthy();
    expect(within(dialogue).getByRole('button', { name: 'Ouvrir la diffusion' }).hasAttribute('disabled')).toBe(false);
  });
});
