// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import { MAINTENANT, resultats } from '../aide/resultats';
import { vueResultats } from '@/lib/qualite/resultats';
import { vueSalaries } from '@/lib/qualite/salaries';
import type { ResultatsEdition } from '@/lib/serveur/questionnaires';

/**
 * B6 · Les résultats d'une édition, hors du tableau des salariés
 * (`qualite-salaries.test.tsx`).
 *
 * Les faux de `fetch` répondent ce que répondent les vraies routes : `clore`
 * et `rapport-final` rendent 204 ou `{ erreur }` ; `effectif` rend
 * `{ effectifConcerne }` ou, en 422, `{ erreur, problemes }` ; `relancer`
 * rend `{ statut }` ou `{ erreur }` (routes de `src/app/api/qualite`).
 */

const rafraichir = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ refresh: rafraichir }),
}));

const { ResultatsEdition } = await import('@/composants/qualite/resultats/ResultatsEdition');

function monter(donnees: ResultatsEdition = resultats()) {
  return render(
    <ResultatsEdition
      vue={vueResultats(donnees, MAINTENANT)}
      salaries={vueSalaries(donnees, MAINTENANT)}
      questionnaireId="q1"
      titreQuestionnaire="Comportements inappropriés"
      lienSalarie="https://exemple.test/questionnaires/e2"
    />,
  );
}

let appels: { url: string; corps: unknown }[];
let reponse: () => Promise<Response>;

beforeEach(() => {
  appels = [];
  reponse = async () => new Response(null, { status: 204 });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      appels.push({ url, corps: init.body === undefined ? null : JSON.parse(String(init.body)) });
      return reponse();
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const close = (remplacements: Partial<ResultatsEdition> = {}) =>
  resultats(remplacements, { statut: 'close', closeLeMs: Date.UTC(2026, 11, 19, 17) });

describe('ce que l’écran montre', () => {
  it('l’en-tête, les deux taux, les trois compteurs, l’effectif, les rapports et l’empreinte', () => {
    monter();
    expect(screen.getByRole('heading', { level: 1, name: 'Édition n° 2' })).toBeTruthy();
    expect(screen.getByText('Ouverte')).toBeTruthy();
    expect(screen.getByText('Rattrapage 15 jours, rappel 5 jours avant')).toBeTruthy();
    expect(screen.getByText((_, noeud) => noeud?.textContent === '43\u202F%' && noeud.children.length === 0)).toBeTruthy();
    expect(screen.getByText('6 sur 14')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Par état' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Effectif déclaré' })).toBeTruthy();
    expect(screen.getByText('Aucun rapport d’état pour l’instant. Le premier partira lundi prochain, au matin.')).toBeTruthy();
    expect(screen.getByText('9f2c4e81d0…b37a71')).toBeTruthy();
    expect(screen.getByText('Contenu vérifié : identique à celui de l’ouverture')).toBeTruthy();
  });

  it('une édition ouverte, avec des passations : le lien reste dans l’en-tête, avec sa copie', () => {
    monter();
    expect(screen.getByText('Lien de l’édition')).toBeTruthy();
    expect(screen.getByText('https://exemple.test/questionnaires/e2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copier le lien' })).toBeTruthy();
  });

  it('une édition ouverte où personne n’a commencé : le lien à la place des chiffres, « Clore » toujours là', () => {
    const base = resultats();
    monter(resultats({ compteurs: { ...base.compteurs, salaries: 0 } }));
    expect(screen.getByRole('heading', { name: 'Personne n’a encore commencé' })).toBeTruthy();
    expect(screen.getByText('https://exemple.test/questionnaires/e2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copier le lien' })).toBeTruthy();
    expect(screen.queryByText('Réussite au premier passage')).toBeNull();
    expect(screen.getByRole('button', { name: 'Clore' })).toBeTruthy();
  });

  it('une édition close : ni « Clore », ni saisie de l’effectif, qui se dit figé', () => {
    monter(close());
    expect(screen.getByText('Close')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clore' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: /^Salariés concernés/ })).toBeNull();
    expect(screen.getByText('salariés, figé à la clôture')).toBeTruthy();
    // Une édition close ne se diffuse plus : plus de lien.
    expect(screen.queryByText('Lien de l’édition')).toBeNull();
  });
});

describe('« Clore » : la confirmation relit les chiffres, dit qui perd quoi, et ne bloque pas', () => {
  it('à l’ouverture, la page se relit ; les deux conséquences s’affichent séparément', () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Clore' }));
    const dialogue = screen.getByRole('dialog', { name: 'Clore l’édition n° 2 ?' });
    expect(rafraichir).toHaveBeenCalledTimes(1);
    const texte = dialogue.textContent ?? '';
    expect(texte).toContain('L’effectif, les résultats et les plans remis sont figés.');
    expect(texte).toContain(
      '2 salariés perdront leur délai de rattrapage, et 1 perdra la tentative qu’il est en train de passer. La dernière échéance est le 18 décembre.',
    );
    expect(texte).toContain('1 passation en cours, sans échec antérieur, sera fermée.');
    expect(texte).not.toContain('rattrapage attendu');
    expect(appels).toEqual([]);
  });

  it('« Clore l’édition » envoie la clôture, puis la page se relit', async () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Clore' }));
    rafraichir.mockClear();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Clore l’édition' }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/editions/e2/clore', corps: null }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('« Cette édition est déjà close. » : le refus du serveur s’affiche, et la page se relit', async () => {
    reponse = async () => new Response(JSON.stringify({ erreur: 'Cette édition est déjà close.' }), { status: 409 });
    monter();
    fireEvent.click(screen.getByRole('button', { name: 'Clore' }));
    rafraichir.mockClear();
    const dialogue = screen.getByRole('dialog');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Clore l’édition' }));
    expect(await within(dialogue).findByText('Cette édition est déjà close.')).toBeTruthy();
    expect(rafraichir).toHaveBeenCalledTimes(1);
  });

  it('personne de concerné : la confirmation ne parle que de ce qui est figé', () => {
    monter(resultats({ cloture: { rattrapageAttendu: 0, dontEnCours: 0, enCoursSansEchec: 0, derniereEcheance: null } }));
    fireEvent.click(screen.getByRole('button', { name: 'Clore' }));
    const texte = screen.getByRole('dialog').textContent ?? '';
    expect(texte).not.toMatch(/perdr|fermée|ne pourront plus/);
  });
});

describe('l’effectif déclaré', () => {
  it('un effectif refusé : le titre du serveur en avis, son motif sur le champ, rien de relu', async () => {
    reponse = async () =>
      new Response(
        JSON.stringify({
          erreur: "L'effectif n'a pas été modifié.",
          problemes: [
            {
              champ: 'effectifConcerne',
              message: "L'effectif concerné est un nombre entier d'au moins 1 : celui des salariés à qui s'adresse le questionnaire.",
            },
          ],
        }),
        { status: 422 },
      );
    monter();
    fireEvent.change(screen.getByRole('textbox', { name: /^Salariés concernés/ }), { target: { value: 'douze' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText("L'effectif n'a pas été modifié.")).toBeTruthy();
    expect(screen.getByText(/celui des salariés à qui s'adresse le questionnaire/)).toBeTruthy();
    // Ce qui n'est pas un nombre part à 0 : le serveur le juge, avec son message.
    expect(appels).toEqual([{ url: '/api/qualite/editions/e2/effectif', corps: { effectif: 0 } }]);
    expect(rafraichir).not.toHaveBeenCalled();
  });

  it('un effectif accepté : la valeur du serveur dans le champ, puis la page se relit pour l’historique', async () => {
    reponse = async () => new Response(JSON.stringify({ effectifConcerne: 20 }), { status: 200 });
    monter();
    fireEvent.change(screen.getByRole('textbox', { name: /^Salariés concernés/ }), { target: { value: ' 20 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Effectif enregistré')).toBeTruthy();
    expect(appels[0]?.corps).toEqual({ effectif: 20 });
    expect(rafraichir).toHaveBeenCalledTimes(1);
  });
});

describe('les rapports et le rapport final', () => {
  const rapport = (statut: 'envoye' | 'echec', definitif: boolean) => ({
    envoiId: 'e2_rapport_2026-12-14',
    moment: 'hebdomadaire' as const,
    jour: '2026-12-14',
    statut,
    envoyeLeMs: statut === 'envoye' ? Date.UTC(2026, 11, 14, 7) : null,
    definitif,
    natureErreur: statut === 'echec' ? ('authentification' as const) : null,
    destinatairesRefuses: [],
  });

  it('seul un échec définitif offre « Relancer », qui relance cet envoi-là puis relit la page', async () => {
    reponse = async () => new Response(JSON.stringify({ statut: 'envoye' }), { status: 200 });
    monter(resultats({ rapports: [rapport('echec', true)] }));
    expect(screen.getByText('Rapport du lundi 14 décembre')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Relancer' }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/envois/e2_rapport_2026-12-14/relancer', corps: null }]);
  });

  it('un échec que la reprise retentera n’offre pas « Relancer »', () => {
    monter(resultats({ rapports: [rapport('echec', false)] }));
    expect(screen.queryByRole('button', { name: 'Relancer' })).toBeNull();
    expect(screen.getByText('En échec : un nouvel essai partira automatiquement')).toBeTruthy();
    // Le motif, en mots de la qualité : ce qui ne va pas et qui prévenir, jamais le code SMTP.
    expect(screen.getByText(/refuse la connexion de l’outil.*prévenez l’administrateur technique/)).toBeTruthy();
  });

  it('un rapport parti ne dit aucun motif', () => {
    monter(resultats({ rapports: [rapport('envoye', false)] }));
    expect(screen.queryByText(/prévenez/)).toBeNull();
  });

  it('le marqueur d’une édition close sans rapport final : « Produire le rapport final », puis toujours relire', async () => {
    const motif = "L'édition n'a pas d'effectif concerné.";
    reponse = async () =>
      new Response(JSON.stringify({ erreur: `Le rapport final ne peut toujours pas être établi. ${motif}` }), { status: 409 });
    monter(
      close({
        rapportClotureEnEchec: { motif, leMs: Date.UTC(2026, 11, 19, 17) },
        rapportFinal: { envoiId: 'e2_rapport_cloture', existe: false, statut: null, envoyeLeMs: null, definitif: false, aProduire: true },
      }),
    );
    expect(screen.getByText('Le rapport final n’a pas pu être établi à la clôture')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Produire le rapport final' }));
    expect(await screen.findByText(/Le rapport final ne peut toujours pas être établi\./)).toBeTruthy();
    expect(rafraichir).toHaveBeenCalledTimes(1);
    expect(appels).toEqual([{ url: '/api/qualite/editions/e2/rapport-final', corps: null }]);
  });
});
