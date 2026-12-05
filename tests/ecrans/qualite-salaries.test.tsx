// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import { MAINTENANT, passation, rappel, resultats, salarie } from '../aide/resultats';
import { TRACES } from '@/composants/ds/Icone';
import { vueResultats } from '@/lib/qualite/resultats';
import { vueSalaries } from '@/lib/qualite/salaries';
import type { ResultatsEdition } from '@/lib/serveur/questionnaires';

/**
 * B6 · Le tableau des salariés : le filtre, les tentatives dépliées, la case
 * Vanessa, « Relancer », le rappel et son motif, l'export.
 *
 * Les faux de `fetch` répondent ce que répondent les vraies routes :
 * `echange` rend `{ echangeFaitLe, echangePar }` (millisecondes et adresse, ou
 * `null`) ou, en 409, `{ erreur }` ; `relancer` rend `{ statut }` ou
 * `{ erreur }` (routes de `src/app/api/qualite`).
 *
 * Ces tests disent ce qui existe, pas ce qu'on voit : la mise en page se
 * recette au navigateur, aux quatre largeurs.
 */

const rafraichir = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ refresh: rafraichir }),
}));

/**
 * Le vrai `<Link>`, qui rend le vrai `<a>`, et note seulement ce qu'il reçoit
 * en `prefetch` : le préchargement ne se voit pas dans le document.
 */
const prechargements = new Map<string, unknown>();

vi.mock(import('next/link'), async (original) => {
  const vrai = await original();
  const Lien: typeof vrai.default = (proprietes) => {
    prechargements.set(String(proprietes.href), proprietes.prefetch);
    return <vrai.default {...proprietes} />;
  };
  return { ...vrai, default: Lien };
});

const { ResultatsEdition } = await import('@/composants/qualite/resultats/ResultatsEdition');

const MOTIF_REUSSITE = 'Le salarié a réussi le questionnaire depuis.';

/**
 * Quatre salariés, dans l'ordre du serveur (par nom) :
 * - Camille : un échec puis une réussite, rappel sans objet — la case Vanessa reste ;
 * - Karim : deux échecs, délai dépassé, rappel parti ;
 * - Léa : un échec puis une tentative en cours, rappel en échec définitif ;
 * - Yanis : une réussite au premier passage — ni case, ni rappel.
 */
function donnees(remplacements: Partial<ResultatsEdition> = {}): ResultatsEdition {
  return resultats({
    salaries: [
      salarie('camille', 'Camille Roux', {
        echecs: 1,
        reussites: 1,
        echangeOffert: true,
        rappel: rappel('camille', 1, { statut: 'caduc', envoyeLeMs: null, motifCaduc: MOTIF_REUSSITE }),
      }),
      salarie('karim', 'Karim Diallo', {
        echecs: 2,
        reussites: 0,
        etat: 'delaiDepasse',
        echeanceMs: Date.UTC(2026, 11, 16, 17, 10),
        echangeOffert: true,
        rappel: rappel('karim', 2),
      }),
      salarie('lea', 'Léa Fournier', {
        echecs: 1,
        reussites: 0,
        nonTerminees: 1,
        etat: 'enCours',
        echeanceMs: Date.UTC(2026, 11, 17, 9, 20),
        echangeOffert: true,
        echange: { faitLeMs: Date.UTC(2026, 11, 9, 10), par: 'harry@medere.fr' },
        rappel: rappel('lea', 1, { statut: 'echec', envoyeLeMs: null, definitif: true }),
      }),
      salarie('yanis', 'Yanis Belkacem'),
    ],
    passations: [
      passation('camille', 1, { pourcentage: 67, reussi: false, planRemis: 'consolidation' }),
      passation('camille', 2),
      passation('karim', 1, { pourcentage: 67, reussi: false, planRemis: 'consolidation' }),
      passation('karim', 2, {
        pourcentage: 75,
        reussi: false,
        planRemis: 'consolidation',
        mail: { envoiId: 'e2_karim_2', statut: 'echec', envoyeLeMs: null, tentatives: 5, derniereErreur: '550', definitif: true, natureErreur: 'refusServeur' },
        rappel: rappel('karim', 2),
      }),
      passation('lea', 1, {
        pourcentage: 58,
        reussi: false,
        planRemis: 'consolidation',
        rappel: rappel('lea', 1, { statut: 'echec', envoyeLeMs: null, definitif: true }),
      }),
      passation('lea', 2, { statut: 'enCours', termineLeMs: null, pourcentage: null, reussi: null, planRemis: null, mail: null }),
      passation('yanis', 1),
    ],
    ...remplacements,
  });
}

function monter(d: ResultatsEdition = donnees()) {
  return render(
    <ResultatsEdition
      vue={vueResultats(d, MAINTENANT)}
      salaries={vueSalaries(d, MAINTENANT)}
      questionnaireId="q1"
      titreQuestionnaire="Comportements inappropriés"
      lienSalarie="https://exemple.test/questionnaires/e2"
    />,
  );
}

function ligne(nom: string): HTMLElement {
  const element = screen.getByText(nom).closest('li');
  if (!element) throw new Error(`Aucune ligne pour ${nom}`);
  return element;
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

describe('le filtre par état', () => {
  it('s’ouvre sur « Tous », jamais sur « Délai dépassé », et ne dit rien du nombre affiché', () => {
    monter();
    const filtre = screen.getByRole('radiogroup', { name: 'Filtrer les salariés par état' });
    expect(within(filtre).getByRole('radio', { name: 'Tous 4' }).getAttribute('aria-checked')).toBe('true');
    expect(within(filtre).getByRole('radio', { name: 'Délai dépassé 1' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByText(/affichés?\.$/)).toBeNull();
    expect(screen.getAllByRole('listitem').filter((li) => li.classList.contains('salaries-ligne'))).toHaveLength(4);
  });

  it('un état choisi ne garde que ses salariés, et dit combien sur combien', () => {
    monter();
    fireEvent.click(screen.getByRole('radio', { name: 'Délai dépassé 1' }));
    expect(screen.getByText('Karim Diallo')).toBeTruthy();
    expect(screen.queryByText('Camille Roux')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('1 salarié sur 4 affiché.');
    fireEvent.click(screen.getByRole('radio', { name: 'Tous 4' }));
    expect(screen.getByText('Camille Roux')).toBeTruthy();
    expect(screen.queryByText(/affichés?\.$/)).toBeNull();
  });
});

describe('une ligne par salarié', () => {
  it('le nom, l’adresse, les comptes en clair, l’état, l’échéance', () => {
    monter();
    const karim = ligne('Karim Diallo');
    expect(within(karim).getByText('karim@medere.fr')).toBeTruthy();
    expect(within(karim).getByText('2 échecs')).toBeTruthy();
    expect(within(karim).getByText('Délai dépassé')).toBeTruthy();
    expect(karim.querySelector('.salaries-echeance')?.textContent).toBe('Échéance le 16 décembre à 18 h 10');
    expect(within(ligne('Camille Roux')).getByText('1 réussite après 1 échec')).toBeTruthy();
  });

  it('un rappel en échec se dit sur l’envoi : ni icône d’alerte, ni ton d’erreur dans la ligne d’un salarié', () => {
    const { container } = monter();
    const lea = ligne('Léa Fournier');
    const envoi = lea.querySelector('.salaries-rappel');
    expect(envoi?.textContent).toContain('Rappel');
    expect(envoi?.textContent).toContain('En échec');
    // Le motif suit l'échec, neutre comme lui. Ce rappel est plus ancien que le champ : il le dit.
    expect(envoi?.querySelector('.salaries-envoi-motif')?.textContent).toMatch(/^Le motif de cet échec n’a pas été enregistré/);
    // Le mail de fin de Karim, refusé par le serveur, se lit dans ses tentatives : la cause probable, sans le code.
    fireEvent.click(within(ligne('Karim Diallo')).getByRole('button', { name: /les tentatives de Karim Diallo/ }));
    const motifs = [...container.querySelectorAll('.salaries-envoi-motif')].map((motif) => motif.textContent ?? '');
    expect(motifs.filter((motif) => motif.startsWith('Le serveur de messagerie a refusé ce mail'))).toHaveLength(1);
    expect(motifs.join(' ')).not.toContain('550');
    for (const salarieLigne of container.querySelectorAll('.salaries-ligne')) {
      expect(salarieLigne.innerHTML).not.toContain(TRACES.alert);
      expect(salarieLigne.innerHTML).not.toContain('danger');
      expect(salarieLigne.querySelector('.resultats-envoi-echec')).toBeNull();
    }
  });

  it('« Sans objet, plus dû » montre son motif et n’offre pas « Relancer »', () => {
    monter();
    const camille = ligne('Camille Roux');
    expect(within(camille).getByText('Sans objet, plus dû')).toBeTruthy();
    expect(within(camille).getByText(MOTIF_REUSSITE)).toBeTruthy();
    expect(within(camille).queryByRole('button', { name: /Relancer/ })).toBeNull();
  });
});

describe('la case « Échange avec Vanessa fait »', () => {
  it('visible dès qu’un échec figure dans l’historique, réussite ultérieure comprise ; absente sinon', () => {
    monter();
    expect(within(ligne('Camille Roux')).getByRole('checkbox', { name: 'Échange avec Vanessa fait, pour Camille Roux' })).toBeTruthy();
    expect(within(ligne('Karim Diallo')).getByRole('checkbox')).toBeTruthy();
    expect(within(ligne('Yanis Belkacem')).queryByRole('checkbox')).toBeNull();
  });

  it('cochée, elle dit le jour et l’auteur ; sinon, qu’elle se coche sur l’information de Vanessa', () => {
    monter();
    const lea = within(ligne('Léa Fournier')).getByRole('checkbox') as HTMLInputElement;
    expect(lea.checked).toBe(true);
    expect(within(ligne('Léa Fournier')).getByText('Fait le 9 décembre, par harry@medere.fr')).toBeTruthy();
    expect(within(ligne('Karim Diallo')).getByText('À cocher sur l’information de Vanessa')).toBeTruthy();
  });

  it('cocher envoie `{ fait: true }` et montre l’état que le serveur a en place', async () => {
    reponse = async () =>
      Response.json({ echangeFaitLe: Date.UTC(2026, 11, 17, 9, 30), echangePar: 'justine@medere.fr' }, { status: 200 });
    monter();
    fireEvent.click(within(ligne('Karim Diallo')).getByRole('checkbox'));
    expect(within(ligne('Karim Diallo')).getByText('Enregistrement…')).toBeTruthy();
    await waitFor(() => expect(within(ligne('Karim Diallo')).getByText('Fait le 17 décembre, par justine@medere.fr')).toBeTruthy());
    expect(appels).toEqual([{ url: '/api/qualite/editions/e2/suivis/karim/echange', corps: { fait: true } }]);
    expect((within(ligne('Karim Diallo')).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('décocher s’enregistre aussi', async () => {
    reponse = async () => Response.json({ echangeFaitLe: null, echangePar: null }, { status: 200 });
    monter();
    fireEvent.click(within(ligne('Léa Fournier')).getByRole('checkbox'));
    await waitFor(() => expect(within(ligne('Léa Fournier')).getByText('À cocher sur l’information de Vanessa')).toBeTruthy());
    expect(appels[0]?.corps).toEqual({ fait: false });
  });

  it('un refus : la case revient à son état d’avant, et le message du serveur s’affiche, sans ton d’erreur', async () => {
    const refus =
      'Ce salarié n’a échoué à aucune tentative de cette édition : l’échange avec Vanessa ne se coche qu’après un échec.';
    reponse = async () => Response.json({ erreur: refus }, { status: 409 });
    monter();
    fireEvent.click(within(ligne('Karim Diallo')).getByRole('checkbox'));
    const alerte = await within(ligne('Karim Diallo')).findByRole('alert');
    expect(alerte.textContent).toBe(refus);
    expect(alerte.innerHTML).not.toContain(TRACES.alert);
    expect((within(ligne('Karim Diallo')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });

  it('sans réponse du serveur : la case revient, avec le message réseau', async () => {
    reponse = async () => {
      throw new TypeError('Failed to fetch');
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    monter();
    fireEvent.click(within(ligne('Karim Diallo')).getByRole('checkbox'));
    expect((await within(ligne('Karim Diallo')).findByRole('alert')).textContent).toContain('L’échange n’a pas été enregistré');
    expect((within(ligne('Karim Diallo')).getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
  });
});

describe('les tentatives, dépliées', () => {
  it('fermées à l’ouverture ; le bouton dit de qui, et se déplie en une ligne par tentative', () => {
    monter();
    const bouton = screen.getByRole('button', { name: /Voir les tentatives de Karim Diallo/ });
    expect(bouton.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Tentatives de Karim Diallo' })).toBeNull();
    fireEvent.click(bouton);
    expect(bouton.getAttribute('aria-expanded')).toBe('true');
    const liste = screen.getByRole('list', { name: 'Tentatives de Karim Diallo' });
    const lignes = within(liste).getAllByRole('listitem');
    expect(lignes.map((l) => l.querySelector('.salaries-t-numero')?.textContent)).toEqual(['Tentative 1', 'Tentative 2']);
    expect(within(lignes[1] as HTMLElement).getByText('Plan de consolidation')).toBeTruthy();
    expect(within(lignes[1] as HTMLElement).getByText('Mail de fin')).toBeTruthy();
  });

  it('une tentative en cours n’a ni score ni mail', () => {
    monter();
    fireEvent.click(screen.getByRole('button', { name: /Voir les tentatives de Léa Fournier/ }));
    const [, enCours] = within(screen.getByRole('list', { name: 'Tentatives de Léa Fournier' })).getAllByRole('listitem');
    expect(enCours?.textContent).toContain('En cours');
    expect(enCours?.textContent).not.toMatch(/%/);
    expect(enCours?.querySelector('.salaries-envoi')).toBeNull();
  });

  it('« Relancer » un mail de fin en échec définitif : cet envoi-là, puis la page se relit', async () => {
    reponse = async () => Response.json({ statut: 'envoye' }, { status: 200 });
    monter();
    fireEvent.click(screen.getByRole('button', { name: /Voir les tentatives de Karim Diallo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Relancer : mail de fin de Karim Diallo' }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/envois/e2_karim_2/relancer', corps: null }]);
  });
});

describe('« Relancer » le rappel d’un salarié', () => {
  it('se désactive pendant la demande, relance ce rappel-là, puis relit la page', async () => {
    let repondre: (r: Response) => void = () => undefined;
    reponse = () => new Promise((resolution) => (repondre = resolution));
    monter();
    const bouton = within(ligne('Léa Fournier')).getByRole('button', { name: 'Relancer : rappel de Léa Fournier' });
    fireEvent.click(bouton);
    expect((within(ligne('Léa Fournier')).getByRole('button', { name: 'Relance : rappel de Léa Fournier' }) as HTMLButtonElement).disabled).toBe(true);
    repondre(Response.json({ statut: 'envoye' }, { status: 200 }));
    await waitFor(() => expect(rafraichir).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/envois/e2_lea_1_rappel/relancer', corps: null }]);
  });

  it('un refus du serveur s’affiche tel quel, en texte neutre', async () => {
    const refus = 'Ce mail est déjà parti : il n’y a rien à relancer.';
    reponse = async () => Response.json({ erreur: refus }, { status: 409 });
    monter();
    fireEvent.click(within(ligne('Léa Fournier')).getByRole('button', { name: 'Relancer : rappel de Léa Fournier' }));
    const alerte = await within(ligne('Léa Fournier')).findByRole('alert');
    expect(alerte.textContent).toBe(refus);
    expect(alerte.innerHTML).not.toContain(TRACES.alert);
  });
});

describe('l’attestation', () => {
  it('s’ouvre depuis l’en-tête, comme une page : un lien, pas un téléchargement', () => {
    monter();
    const lien = screen.getByRole('link', { name: 'Attestation' });
    expect(lien.getAttribute('href')).toBe('/qualite/editions/e2/attestation');
    expect(lien.hasAttribute('download')).toBe(false);
  });

  it('ne se précharge pas : l’afficher l’inscrit au journal (mesuré le 4 décembre 2026)', () => {
    monter();
    expect(prechargements.get('/qualite/editions/e2/attestation')).toBe(false);
  });

  it('absente tant que personne n’a commencé', () => {
    const base = resultats();
    monter(resultats({ compteurs: { ...base.compteurs, salaries: 0 } }));
    expect(screen.queryByRole('link', { name: 'Attestation' })).toBeNull();
  });
});

describe('l’export CSV', () => {
  it('se télécharge depuis l’en-tête, par la route de l’export', () => {
    monter();
    const lien = screen.getByRole('link', { name: 'Exporter en CSV' });
    expect(lien.getAttribute('href')).toBe('/api/qualite/editions/e2/export');
    expect(lien.hasAttribute('download')).toBe(true);
  });

  it('absent tant que personne n’a commencé, comme le tableau', () => {
    const base = resultats();
    monter(resultats({ compteurs: { ...base.compteurs, salaries: 0 } }));
    expect(screen.queryByRole('link', { name: 'Exporter en CSV' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Salariés' })).toBeNull();
  });
});
