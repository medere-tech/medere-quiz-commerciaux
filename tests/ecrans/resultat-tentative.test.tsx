// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import { corriger, type ContenuEdition, type QuestionQuestionnaire } from '@/lib/questionnaires/modele';
import { resultatAffiche } from '@/lib/questionnaires/resultat';
import type { EtatSalarie, VuePassation } from '@/lib/serveur/passations';

/**
 * A5, A6, A7, A8, A9 · La fin d'une tentative.
 *
 * Le résultat n'est pas écrit à la main : il est produit par `corriger` puis
 * `resultatAffiche`, les fonctions mêmes du serveur. Un faux résultat qui
 * contiendrait ce que le serveur n'envoie pas ferait passer un écran qui fuit.
 */

const pousser = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser }),
}));

const { ResultatTentative, proprietesResultat, estTerminee } = await import(
  '@/composants/questionnaires/ResultatTentative'
);

const QUESTIONS: QuestionQuestionnaire[] = [
  {
    id: 'q1',
    type: 'vf',
    intitule: 'Consentement',
    contexte: 'Lors d’un salon, une personne ne répond pas à des avances insistantes.',
    enonce: 'Le silence vaut accord.',
    options: [
      { id: 'v', libelle: 'Libellé Vrai' },
      { id: 'f', libelle: 'Libellé Faux' },
    ],
    bonnesReponses: ['f'],
    explication: 'Explication de la une.',
  },
  {
    id: 'q2',
    type: 'choixMultiple',
    enonce: 'Auprès de qui signaler ce comportement ?',
    options: [
      { id: 'r', libelle: 'Le référent harcèlement' },
      { id: 'h', libelle: 'Les ressources humaines' },
      { id: 'p', libelle: 'Personne' },
    ],
    bonnesReponses: ['r', 'h'],
    explication: 'Explication de la deux.',
  },
  {
    id: 'q3',
    type: 'choixUnique',
    intitule: 'Premier geste',
    enonce: 'Qui saisir en premier ?',
    options: [
      { id: 'a', libelle: 'Le référent, d’abord' },
      { id: 'b', libelle: 'La direction, d’abord' },
    ],
    bonnesReponses: ['a'],
    explication: 'Explication de la trois.',
  },
];

const MAINTENANT = Date.UTC(2026, 11, 3, 12, 0);
const FIN = Date.UTC(2026, 11, 3, 9, 42);

function contenu(seuil: number): ContenuEdition {
  return {
    titre: 'Comportements inappropriés',
    description: '',
    questions: QUESTIONS,
    seuil,
    plansAction: {
      reussite: 'Partagez les repères avec votre équipe.',
      consolidation: '# Relire le protocole\n- Le guide du référent\n- La charte',
    },
    mail: { objet: 'o', corps: 'c' },
    mailRappel: { objet: 'o', corps: 'c' },
    mailRapport: { objet: 'o', corps: 'c' },
    effectifConcerne: 10,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

// q1 juste, q2 incomplète (le référent seul), q3 laissée vide : 1 sur 3, 33 %.
const REPONSES = { q1: ['f'], q2: ['r'] };

function vue({
  seuil,
  statut = 'ouverte',
  etat,
  echeanceMs = null,
}: {
  seuil: number;
  statut?: 'ouverte' | 'close';
  etat: EtatSalarie;
  echeanceMs?: number | null;
}): VuePassation {
  const corrige = corriger(QUESTIONS, REPONSES, seuil);
  const resultat = resultatAffiche(contenu(seuil), 1, corrige, FIN, echeanceMs);
  return {
    edition: {
      id: 'e1',
      numero: 2,
      titre: 'Comportements inappropriés',
      description: '',
      nombreQuestions: 3,
      statut,
      seuil,
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
    },
    questions: QUESTIONS.map(({ id, type, intitule, contexte, enonce, options }) => ({
      id,
      type,
      ...(intitule === undefined ? {} : { intitule }),
      ...(contexte === undefined ? {} : { contexte }),
      enonce,
      options,
    })),
    etat,
    reussiLeMs: corrige.reussi ? FIN : null,
    echeanceMs,
    historique: [
      {
        numero: 1,
        bonnes: corrige.bonnes,
        total: corrige.total,
        pourcentage: corrige.pourcentage,
        reussi: corrige.reussi,
        termineLeMs: FIN,
      },
    ],
    tentative: {
      numero: 1,
      statut: 'terminee',
      commenceLeMs: FIN - 60_000,
      resultat,
      mail: { statut: 'envoye', destinataire: 'anne@medere.fr', envoyeLeMs: FIN + 5_000, definitif: false },
    },
  };
}

function rendre(lue: VuePassation) {
  if (!estTerminee(lue)) throw new Error('tentative terminée attendue');
  return render(<ResultatTentative {...proprietesResultat(lue, MAINTENANT)} />);
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('A5 · une réussite', () => {
  // Seuil 30 : 1 sur 3 réussit.
  const reussie = () => vue({ seuil: 30, etat: 'reussi' });

  it('le score, en nombre et en pourcentage, et la phrase de la réussite ; aucun « Refaire »', () => {
    rendre(reussie());
    const score = screen.getByRole('region', { name: 'Votre score' });
    expect(score.textContent).toContain('Tentative 1');
    expect(score.textContent).toContain('terminée le 3 décembre à 10 h 42');
    expect(score.textContent).toContain('33 %');
    expect(score.textContent).toContain('1 sur 3');
    expect(score.textContent).toContain('seuil de réussite : 30 %');
    expect(score.textContent).toContain('Ce questionnaire est terminé pour vous.');
    expect(screen.queryByRole('button', { name: 'Refaire le quiz' })).toBeNull();
  });

  it('la correction, dans l’ordre : la juste repliée, l’incomplète et la vide dépliées', () => {
    const { container } = rendre(reussie());
    const correction = screen.getByRole('region', { name: 'Correction' });
    expect(correction.textContent).toContain('3 questions, dans l’ordre');

    // La juste : une ligne repliée, par son repère, qui se déplie.
    const repliee = container.querySelector('details');
    expect(repliee?.open).toBe(false);
    expect(repliee?.querySelector('summary')?.textContent).toContain('1. Consentement');
    expect(repliee?.querySelector('summary')?.textContent).toContain('Bonne réponse');

    // L'incomplète : ce qui manquait.
    const q2 = screen.getByRole('article', { name: 'Question 2' });
    expect(q2.textContent).toContain('Réponse incomplète');
    expect(q2.textContent).toContain('Plusieurs réponses possibles');
    const options = [...q2.querySelectorAll('[data-etat]')].map((o) => [o.getAttribute('data-etat'), o.textContent]);
    expect(options).toEqual([
      ['juste', expect.stringContaining('Votre réponse, juste')],
      ['manquee', expect.stringContaining('Bonne réponse, non cochée')],
      ['inerte', expect.not.stringContaining('réponse')],
    ]);
    expect(q2.textContent).toContain('Explication de la deux.');

    // La vide : elle le dit, et montre sa bonne réponse.
    const q3 = screen.getByRole('article', { name: 'Question 3' });
    expect(q3.textContent).toContain('Sans réponse');
    expect(q3.textContent).toContain('Premier geste');
    expect([...q3.querySelectorAll('[data-etat]')].map((o) => o.getAttribute('data-etat'))).toEqual([
      'manquee',
      'inerte',
    ]);
  });

  it('le plan de réussite, le mail avec son adresse, l’historique', () => {
    rendre(reussie());
    expect(screen.getByRole('heading', { level: 2, name: 'Votre plan de réussite' })).toBeTruthy();
    expect(screen.getByText('Partagez les repères avec votre équipe.')).toBeTruthy();
    const mail = screen.getByRole('status');
    expect(mail.textContent).toBe('Un récapitulatif vous a été envoyé à anne@medere.fr.');
    expect(within(mail).getByText('anne@medere.fr').tagName).toBe('STRONG');
    expect(screen.getByRole('heading', { level: 2, name: 'Vos tentatives' })).toBeTruthy();
    expect(screen.getByText('1 sur 3, 33 %')).toBeTruthy();
  });
});

describe('A6 · un échec, l’édition ouverte', () => {
  const echouee = () => vue({ seuil: 90, etat: 'rattrapageAttendu', echeanceMs: Date.UTC(2026, 11, 18, 9, 42) });

  it('rien de ce qui était juste : ni option, ni explication, ni correction', () => {
    const { container } = rendre(echouee());
    const texte = container.textContent ?? '';
    for (const question of QUESTIONS) {
      for (const option of question.options) expect(texte).not.toContain(option.libelle);
      expect(texte).not.toContain(question.explication);
    }
    expect(container.querySelectorAll('[data-etat]')).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Correction' })).toBeNull();
  });

  it('les questions à retravailler, numérotées par leur place, avec ce que le salarié avait lu', () => {
    rendre(echouee());
    const section = screen.getByRole('region', { name: 'Les questions à retravailler' });
    expect(section.textContent).toContain('2 questions');
    const lignes = within(section).getAllByRole('listitem').map((ligne) => ligne.textContent);
    // Le numéro en pastille, l'annonce pour le lecteur d'écran, l'intitulé s'il existe, puis l'énoncé.
    expect(lignes).toEqual([
      '2Question 2 : Auprès de qui signaler ce comportement ?',
      '3Question 3 : Premier gesteQui saisir en premier ?',
    ]);
  });

  it('l’échéance et « Refaire le quiz », qui lance la tentative 2', async () => {
    rendre(echouee());
    expect(screen.getByText('Refaites le quiz avant le 18 décembre.')).toBeTruthy();
    expect(screen.getByText('La tentative 2 reprend les 3 questions.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Votre plan de consolidation' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Relire le protocole' })).toBeTruthy();
    // Deux boutons : celui de l'échéance, et son rappel après le plan, que le CSS ne peint qu'au téléphone.
    const boutons = screen.getAllByRole('button', { name: 'Refaire le quiz' });
    expect(boutons).toHaveLength(2);
    fireEvent.click(boutons[0]!);
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/questionnaires/e1/passation'));
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/questionnaires/e1/commencer']);
  });

  it('les deux « Refaire » partagent une seule garde : une tape sur chacun n’envoie qu’un /commencer', async () => {
    // Le serveur ne tient pas lieu de garde : un second /commencer retardé par
    // le conflit de transaction peut arriver après la fin du premier et ouvrir
    // une seconde tentative (tâche 5). Les deux tapes tombent dans le même lot
    // de React, avant tout nouveau rendu : `disabled` ne les arrête pas, seule
    // la garde tenue hors du rendu le fait — à condition d'être unique.
    rendre(echouee());
    const [bloc, rappel] = screen.getAllByRole('button', { name: 'Refaire le quiz' });
    await act(async () => {
      bloc!.click();
      rappel!.click();
    });
    await waitFor(() => expect(pousser).toHaveBeenCalledTimes(1));
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    // L'état s'affiche sous le bouton touché, et sous lui seul.
    expect(screen.getAllByText('Lancement de la tentative 2…')).toHaveLength(1);
  });

  it('l’échéance passée reste une proposition', () => {
    rendre(vue({ seuil: 90, etat: 'delaiDepasse', echeanceMs: Date.UTC(2026, 11, 1, 9, 0) }));
    expect(screen.getByText('L’échéance du 1er décembre est dépassée.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Refaire le quiz' })).toHaveLength(2);
  });
});

describe('A9 · un échec sur une édition close', () => {
  it('ni échéance ni « Refaire » : la seule mention qu’il ne se refait plus', () => {
    rendre(vue({ seuil: 90, statut: 'close', etat: 'rattrapageClos' }));
    expect(screen.getByText('Ce questionnaire est clos : il ne peut plus être refait.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refaire le quiz' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Les questions à retravailler' })).toBeTruthy();
  });
});
