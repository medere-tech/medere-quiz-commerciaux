// @vitest-environment happy-dom
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import type { ProprietesEditeur } from '@/composants/qualite/editeur/EditeurBrouillon';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * B3 · L'éditeur d'un brouillon, première partie : les sections, le résumé
 * des erreurs, les questions, le seuil — et **la perte de travail**, dans les
 * trois cas tranchés le 1er décembre 2026 :
 *
 * - l'onglet fermé : la copie de travail, et sa reprise ;
 * - le réseau coupé à l'enregistrement : rien ne quitte l'écran ;
 * - le conflit : rien n'est rechargé, la version de l'autre est relue, et le
 *   choix est laissé.
 *
 * Le faux serveur répond **comme les vraies routes** : `PUT` d'une édition,
 * `{ version }` ou 409 `{ erreur }` ; `GET`, `{ edition }` ; la copie de
 * travail, 204 sans corps. Les messages de 409 sont ceux de
 * `enregistrerBrouillon`, recopiés mot pour mot. **Un corps compressé est
 * décompressé comme la route le fait** (`corpsJsonCompressible`) : le test lit
 * ce que le serveur lirait, pas ce que l'éditeur croit envoyer.
 */

// « Ouvrir la diffusion » relit la page par le routeur une fois l'édition ouverte (B5).
vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur(),
}));

const { EditeurBrouillon } = await import('@/composants/qualite/editeur/EditeurBrouillon');
const { DELAI_APRES_FRAPPE_MS, INTERVALLE_MINIMUM_MS, LIMITE_KEEPALIVE_OCTETS } = await import(
  '@/composants/qualite/editeur/useCopieDeTravail'
);

const MESSAGE_CONFLIT_HARRY =
  'Ce brouillon a été enregistré par harry@medere.fr pendant que vous le modifiiez. ' +
  "Votre enregistrement n'a pas été fait, pour ne pas écraser le sien.";
const MESSAGE_OUVERTE = "Cette édition a été ouverte : elle ne se modifie plus. Créez une nouvelle édition.";
const LE_1ER_DECEMBRE = Date.UTC(2026, 11, 1, 13, 32); // 14 h 32 à Paris

function contenu(miseAJour: Partial<ContenuEdition> = {}): ContenuEdition {
  return {
    titre: 'Violences sexistes et sexuelles',
    description: 'Les repères à connaître.',
    questions: [
      {
        id: 'q1',
        type: 'choixUnique',
        enonce: 'Qui saisir en premier ?',
        options: [
          { id: 'a', libelle: 'Le référent' },
          { id: 'b', libelle: 'Personne' },
          { id: 'c', libelle: 'Un collègue' },
        ],
        bonnesReponses: ['a'],
        explication: 'Le référent est formé pour cela.',
      },
      {
        id: 'q2',
        type: 'choixMultiple',
        intitule: 'Signalement',
        enonce: 'Auprès de qui signaler ?',
        options: [
          { id: 'x', libelle: 'Le référent' },
          { id: 'y', libelle: 'Les ressources humaines' },
        ],
        bonnesReponses: ['x', 'y'],
        explication: '',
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
    ...miseAJour,
  };
}

function proprietes(miseAJour: Partial<ProprietesEditeur> = {}): ProprietesEditeur {
  return {
    editionId: 'e3',
    questionnaireId: 'q1',
    titreQuestionnaire: 'Violences sexistes et sexuelles',
    numero: 3,
    contenu: contenu(),
    version: 4,
    modifieLeMs: LE_1ER_DECEMBRE,
    modifiePar: 'justine@medere.fr',
    moi: 'justine@medere.fr',
    maCopie: null,
    autres: [],
    destinatairesRapport: ['justine@medere.fr', 'harry@medere.fr'],
    lienQualite: 'http://localhost:3000/qualite/editions/e3',
    ...miseAJour,
  };
}

function reponse(statut: number, corps?: unknown): Response {
  return new Response(corps === undefined ? null : JSON.stringify(corps), {
    status: statut,
    headers: { 'Content-Type': 'application/json' },
  });
}

type Appel = { url: string; methode: string; corps: unknown; keepalive: boolean; type: string | null; octets: number };
let appels: Appel[];

function serveur(rendre: (url: string, methode: string) => Response | Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const methode = init?.method ?? 'GET';
      const type = new Headers(init?.headers).get('Content-Type');
      const brut = init?.body;
      const corps =
        typeof brut === 'string'
          ? JSON.parse(brut)
          : brut instanceof Uint8Array
            ? JSON.parse(gunzipSync(brut).toString('utf8'))
            : undefined;
      appels.push({
        url,
        methode,
        corps,
        keepalive: init?.keepalive === true,
        type,
        octets: typeof brut === 'string' ? new TextEncoder().encode(brut).length : brut instanceof Uint8Array ? brut.length : 0,
      });
      return rendre(url, methode);
    }),
  );
}

/** Les routes, comme le serveur les sert ; `edition` répond à `PUT` et `GET` de l'édition. */
function routes(edition: (methode: string) => Response | Promise<Response>) {
  serveur((url, methode) => (url.endsWith('/copie-de-travail') ? reponse(204) : edition(methode)));
}

const appelsEdition = () => appels.filter((appel) => appel.url === '/api/qualite/editions/e3');
const appelsCopie = () => appels.filter((appel) => appel.url === '/api/qualite/editions/e3/copie-de-travail');

beforeEach(() => {
  appels = [];
  routes(() => reponse(500));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const enregistrer = () => screen.getAllByRole('button', { name: 'Enregistrer' })[0]!;
const titre = () => screen.getByRole('textbox', { name: /^Titre/ }) as HTMLInputElement;

/**
 * La compression passe par les flux de Node, qui avancent par `setImmediate` :
 * les faux minuteurs n'en simulent que `setTimeout` et `Date`. Le test attend
 * **la condition**, pas un nombre de tours de boucle : trente tours suffisaient
 * seul, et ne suffisaient plus quand la machine manquait de mémoire (échec
 * observé le 2 décembre 2026, suite complète, 358 Mo libres). La borne est en
 * temps réel — `performance.now`, que les faux minuteurs ne touchent pas.
 */
async function attendreLesCopies(nombre: number, bornesMs = 5_000) {
  const fin = performance.now() + bornesMs;
  while (appelsCopie().length < nombre && performance.now() < fin) {
    await new Promise((resoudre) => setImmediate(resoudre));
  }
}

function taper(champ: HTMLElement, valeur: string) {
  fireEvent.change(champ, { target: { value: valeur } });
}

describe('B3 · la structure', () => {
  it('titre, retour, statut, et les sept sections dans le sommaire', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Édition n° 3' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Violences sexistes et sexuelles' }).getAttribute('href')).toBe(
      '/qualite/questionnaires/q1',
    );
    const sommaire = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(sommaire).getAllByRole('link').map((lien) => lien.getAttribute('href'))).toEqual([
      '#section-titre',
      '#section-questions',
      '#section-seuil',
      '#section-plans',
      '#section-mails',
      '#section-effectif',
      '#section-rattrapage',
    ]);
    // Rien à enregistrer tant que rien n'a changé.
    expect((enregistrer() as HTMLButtonElement).disabled).toBe(true);
  });

  it('le résumé reprend la règle du serveur et mène au champ : la question fautive se déplie', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Un titre retouché');
    fireEvent.click(enregistrer());
    const resume = await screen.findByRole('region', { name: '1 point à corriger avant d’ouvrir la diffusion' });
    const lien = within(resume).getByRole('link', { name: "La question 2 n'a pas d'explication." });
    // La question 1 est dépliée au départ ; la 2 est une ligne repliée qui compte son erreur, montrée après la tentative.
    const repliee = screen.getByRole('button', { name: /Signalement/ });
    expect(repliee.getAttribute('aria-expanded')).toBe('false');
    expect(repliee.textContent).toBe('2Choix multipleSignalement1 erreur');
    fireEvent.click(lien);
    await waitFor(() => expect(document.activeElement?.id).toBe('champ-questions-1-explication'));
    expect(screen.getByRole('heading', { level: 3, name: 'Question 2' })).toBeTruthy();
    // L'erreur est aussi à côté du champ, sous son aide.
    const explication = screen.getByRole('textbox', { name: /^Explication/ });
    expect(explication.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(explication.getAttribute('aria-describedby')!.split(' ')[1]!)?.textContent).toBe(
      "La question 2 n'a pas d'explication.",
    );
  });

  it('un brouillon neuf n’est pas rouge : ni résumé, ni erreur sur les champs, tant que rien n’est quitté ni tenté', () => {
    const neuf = contenu({ titre: '', description: '', questions: [] });
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes({ contenu: neuf })} />);
    expect(screen.queryByRole('region', { name: /points? à corriger/ })).toBeNull();
    expect(titre().getAttribute('aria-invalid')).toBeNull();
    expect(document.body.textContent).not.toContain('Le titre est obligatoire');
    // Le sommaire, lui, compte : il informe.
    const sommaire = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(sommaire).getByRole('link', { name: /Titre et description/ }).textContent).toBe('1Titre et description1');

    // Le champ quitté vide : son erreur se montre, et elle seule.
    fireEvent.focus(titre());
    fireEvent.blur(titre());
    expect(titre().getAttribute('aria-invalid')).toBe('true');
    expect(document.body.textContent).toContain("Le titre est obligatoire : c'est lui que le salarié voit.");
    expect(document.body.textContent).not.toContain('Le questionnaire ne contient aucune question.');
    expect(screen.queryByRole('region', { name: /points? à corriger/ })).toBeNull();
  });

  it('après une tentative d’enregistrement, tout se montre : le résumé et chaque champ', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes({ contenu: contenu({ titre: '', questions: [] }) })} />);
    taper(screen.getByRole('textbox', { name: /^Description/ }), 'Commencée');
    fireEvent.click(enregistrer());
    const resume = await screen.findByRole('region', { name: '2 points à corriger avant d’ouvrir la diffusion' });
    expect(within(resume).getAllByRole('listitem').map((ligne) => ligne.textContent)).toEqual([
      "Le titre est obligatoire : c'est lui que le salarié voit.",
      'Le questionnaire ne contient aucune question. Ajoutez-en au moins une.',
    ]);
    expect(titre().getAttribute('aria-invalid')).toBe('true');
  });

  it('passer d’une option à l’autre ne fait pas apparaître les erreurs des options ; les quitter, si', () => {
    render(<EditeurBrouillon {...proprietes({ contenu: contenu({ questions: [{ ...contenu().questions[0]!, bonnesReponses: [] }] }) })} />);
    const [premiere, seconde] = screen.getAllByRole('textbox', { name: /^Option/ });
    fireEvent.focus(premiere!);
    fireEvent.blur(premiere!, { relatedTarget: seconde });
    expect(document.body.textContent).not.toContain("n'a pas de bonne réponse");
    fireEvent.blur(seconde!, { relatedTarget: titre() });
    expect(document.body.textContent).toContain("La question 1 n'a pas de bonne réponse. Désignez-en au moins une.");
  });

  it('le sommaire compte les erreurs de chaque section', () => {
    render(<EditeurBrouillon {...proprietes({ contenu: contenu({ titre: '', seuil: 0 }) })} />);
    const sommaire = screen.getByRole('navigation', { name: 'Sections' });
    expect(within(sommaire).getByRole('link', { name: /Titre et description/ }).textContent).toBe('1Titre et description1');
    expect(within(sommaire).getByRole('link', { name: /Seuil de réussite/ }).textContent).toBe('3Seuil de réussite1');
  });
});

describe('B3 · les questions', () => {
  it('l’intitulé et la mise en situation se placent au-dessus de l’énoncé, et un texte vidé redevient absent', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const question = screen.getByRole('heading', { level: 3, name: 'Question 1' }).closest('li')!;
    const libelles = within(question)
      .getAllByRole('textbox')
      .map((champ) => champ.getAttribute('aria-label') ?? champ.closest('label')?.firstChild?.textContent);
    expect(libelles.slice(0, 3)).toEqual(['Intitulé', 'Mise en situation', 'Énoncé']);

    taper(within(question).getByRole('textbox', { name: /^Mise en situation/ }), 'Lors d’un salon…');
    taper(within(question).getByRole('textbox', { name: /^Mise en situation/ }), '');
    taper(titre(), 'Autre titre');
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
    const envoye = appelsEdition()[0]!.corps as { contenu: ContenuEdition };
    expect('contexte' in envoye.contenu.questions[0]!).toBe(false);
  });

  it('passer en vrai ou faux garde les deux premières options, libellés tapés compris, et retire la troisième', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const question = screen.getByRole('heading', { level: 3, name: 'Question 1' }).closest('li')!;
    fireEvent.click(within(question).getByRole('radio', { name: 'Vrai ou faux' }));
    const options = within(question).getAllByRole('textbox', { name: /^Option/ }) as HTMLInputElement[];
    expect(options.map((option) => option.value)).toEqual(['Le référent', 'Personne']);
    // Un vrai ou faux n'ajoute ni ne retire d'option.
    expect(within(question).queryByRole('button', { name: 'Ajouter une option' })).toBeNull();
    expect(within(question).queryByRole('button', { name: /^Retirer l’option/ })).toBeNull();
  });

  it('une question neuve s’ouvre, l’énoncé prend le focus ; la supprimer se confirme', async () => {
    render(<EditeurBrouillon {...proprietes()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Ajouter une question' })[0]!);
    await waitFor(() => expect(document.activeElement?.id).toBe('champ-questions-2-enonce'));
    expect(screen.getByRole('heading', { level: 3, name: 'Question 3' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Supprimer la question 3' }));
    const dialogue = screen.getByRole('dialog', { name: 'Supprimer la question 3 ?' });
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer la question' }));
    expect(screen.queryByRole('heading', { level: 3, name: 'Question 3' })).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Questions' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('un choix unique ne garde qu’une bonne réponse : cocher l’une décoche l’autre', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const bonneB = screen.getByRole('checkbox', { name: 'Bonne réponse : Personne' }) as HTMLInputElement;
    fireEvent.click(bonneB);
    expect(bonneB.checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Bonne réponse : Le référent' }) as HTMLInputElement).checked).toBe(false);
  });
});

describe('B3 · le seuil', () => {
  it('vidé, il reste vide à l’écran et la validation le refuse, sans valeur inventée', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const seuil = screen.getByRole('textbox', { name: /^Seuil/ }) as HTMLInputElement;
    taper(seuil, '');
    expect(seuil.value).toBe('');
    fireEvent.blur(seuil);
    expect(screen.getAllByText('Le seuil doit être un nombre entier entre 1 et 100.').length).toBeGreaterThan(0);
  });
});

describe('B3 · enregistrer', () => {
  it('envoie le contenu et la version lue, puis dit « Enregistré »', async () => {
    routes((methode) => (methode === 'PUT' ? reponse(200, { version: 5 }) : reponse(500)));
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Nouveau titre');
    expect(screen.getAllByText('Modifications non enregistrées').length).toBeGreaterThan(0);
    fireEvent.click(enregistrer());
    await waitFor(() => expect(screen.getAllByText(/^Enregistré à \d+ h \d+$/).length).toBeGreaterThan(0));
    expect(appelsEdition()[0]).toMatchObject({
      methode: 'PUT',
      corps: { versionLue: 4, contenu: { titre: 'Nouveau titre' } },
    });

    // La version suivante part avec le prochain enregistrement.
    taper(titre(), 'Encore un autre');
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(2));
    expect(appelsEdition()[1]!.corps).toMatchObject({ versionLue: 5 });
  });

  it('réseau coupé : rien ne quitte l’écran, l’avis le dit, et « Réessayer » renvoie', async () => {
    serveur(async () => Promise.reject(new TypeError('Failed to fetch')));
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Une heure de travail');
    fireEvent.click(enregistrer());

    const avis = await screen.findByRole('alert');
    expect(avis.textContent).toContain('Vos modifications n’ont pas été enregistrées');
    expect(avis.textContent).toContain('Vos modifications sont toujours à l’écran.');
    expect(titre().value).toBe('Une heure de travail');

    routes(() => reponse(200, { version: 5 }));
    fireEvent.click(within(avis).getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(titre().value).toBe('Une heure de travail');
    bruit.mockRestore();
  });

  it('au retour du réseau, l’enregistrement en échec repart seul', async () => {
    serveur(async () => Promise.reject(new TypeError('Failed to fetch')));
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Hors ligne');
    fireEvent.click(enregistrer());
    await screen.findByRole('alert');

    routes((methode) => (methode === 'PUT' ? reponse(200, { version: 5 }) : reponse(500)));
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(appelsEdition().at(-1)).toMatchObject({ methode: 'PUT', corps: { contenu: { titre: 'Hors ligne' } } });
    bruit.mockRestore();
  });

  /*
   * L'instant même où l'avis entre dans la page : `Profiler` rend la main pendant la validation du
   * rendu, avant les effets ordinaires. Le test ci-dessus ne tombait là qu'au hasard, trois fois
   * sur cent (vérification GitHub du 31 décembre 2026).
   */
  it('le réseau revient à l’instant où l’avis s’affiche : l’enregistrement repart quand même', async () => {
    serveur(async () => Promise.reject(new TypeError('Failed to fetch')));
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    let revenu = false;
    const surRendu = () => {
      if (revenu || screen.queryByRole('alert') === null) return;
      revenu = true;
      routes((methode) => (methode === 'PUT' ? reponse(200, { version: 5 }) : reponse(500)));
      window.dispatchEvent(new Event('online'));
    };
    render(
      <Profiler id="editeur" onRender={surRendu}>
        <EditeurBrouillon {...proprietes()} />
      </Profiler>,
    );
    taper(titre(), 'Hors ligne');
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(2));
    expect(appelsEdition()[1]).toMatchObject({ methode: 'PUT', corps: { contenu: { titre: 'Hors ligne' } } });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(revenu).toBe(true);
    bruit.mockRestore();
  });

  it('demande confirmation avant de quitter tant que des modifications ne sont pas enregistrées', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const avant = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(avant);
    expect(avant.defaultPrevented).toBe(false);

    taper(titre(), 'Modifié');
    const apres = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(apres);
    expect(apres.defaultPrevented).toBe(true);
  });
});

describe('B3 · le conflit', () => {
  /** Harry a enregistré la version 5 entre-temps : il a changé le seuil. */
  function harryAEnregistre(statut: 'brouillon' | 'ouverte' = 'brouillon') {
    routes((methode) => {
      if (methode === 'PUT') {
        return reponse(409, { erreur: statut === 'brouillon' ? MESSAGE_CONFLIT_HARRY : MESSAGE_OUVERTE });
      }
      return reponse(200, {
        edition: {
          ...contenu({ seuil: 80 }),
          id: 'e3',
          statut,
          version: 5,
          modifiePar: 'harry@medere.fr',
          modifieLeMs: LE_1ER_DECEMBRE,
        },
      });
    });
  }

  it('ne recharge rien : il nomme Harry, dit ce que chacun a modifié, et garde le texte à l’écran', async () => {
    harryAEnregistre();
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Le titre de Justine');
    fireEvent.click(enregistrer());

    const avis = await screen.findByRole('alert');
    expect(avis.textContent).toContain(MESSAGE_CONFLIT_HARRY);
    expect(avis.textContent).toContain('Vos modifications sont toujours à l’écran : rien n’est perdu.');
    expect(avis.textContent).toContain('Modifiées par harry@medere.fr : Seuil de réussite.');
    expect(avis.textContent).toContain('Modifiées par vous : Titre et description.');
    expect(document.body.textContent).not.toMatch(/[Rr]echarg/);
    expect(titre().value).toBe('Le titre de Justine');
    expect(appelsEdition().map((appel) => appel.methode)).toEqual(['PUT', 'GET']);
  });

  it('avec soi-même, dans une autre fenêtre : il parle des deux fenêtres, pas deux fois de « vous »', async () => {
    // Trouvé à la recette du 2 décembre 2026, entre deux onglets du même compte.
    routes((methode) =>
      methode === 'PUT'
        ? reponse(409, {
            erreur:
              'Ce brouillon a été enregistré depuis une autre fenêtre ouverte avec votre compte pendant que vous le ' +
              "modifiiez. Votre enregistrement n'a pas été fait, pour ne pas écraser le sien.",
          })
        : reponse(200, {
            edition: { ...contenu({ seuil: 80 }), id: 'e3', statut: 'brouillon', version: 5, modifiePar: 'justine@medere.fr', modifieLeMs: LE_1ER_DECEMBRE },
          }),
    );
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Dans cette fenêtre');
    fireEvent.click(enregistrer());
    const avis = await screen.findByRole('alert');
    expect(avis.textContent).toContain('Modifiées dans l’autre fenêtre : Seuil de réussite.');
    expect(avis.textContent).toContain('Modifiées dans celle-ci : Titre et description.');
    expect(avis.textContent).not.toContain('Modifiées par vous');
  });

  it('« Garder ma version » renvoie son contenu sur la version de Harry', async () => {
    harryAEnregistre();
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Le titre de Justine');
    fireEvent.click(enregistrer());
    const avis = await screen.findByRole('alert');

    routes(() => reponse(200, { version: 6 }));
    fireEvent.click(within(avis).getByRole('button', { name: 'Garder ma version' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(appelsEdition().at(-1)).toMatchObject({
      methode: 'PUT',
      corps: { versionLue: 5, contenu: { titre: 'Le titre de Justine', seuil: 90 } },
    });
  });

  it('« Prendre la sienne » se confirme, reprend sa version et abandonne la copie', async () => {
    harryAEnregistre();
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Le titre de Justine');
    fireEvent.click(enregistrer());
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Prendre la sienne' }));

    const dialogue = screen.getByRole('dialog', { name: 'Abandonner vos modifications ?' });
    expect(titre().value).toBe('Le titre de Justine');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Abandonner mes modifications' }));

    expect(titre().value).toBe('Violences sexistes et sexuelles');
    expect((screen.getByRole('textbox', { name: /^Seuil/ }) as HTMLInputElement).value).toBe('80');
    expect(appelsCopie().at(-1)).toMatchObject({ methode: 'DELETE' });
    // Plus rien à enregistrer : c'est la version en place.
    expect((enregistrer() as HTMLButtonElement).disabled).toBe(true);
  });

  it('une édition ouverte entre-temps n’est pas un conflit : l’avis le dit', async () => {
    harryAEnregistre('ouverte');
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Trop tard');
    fireEvent.click(enregistrer());
    const avis = await screen.findByRole('alert');
    expect(avis.textContent).toContain(MESSAGE_OUVERTE);
    expect(within(avis).getByRole('link', { name: 'Voir le questionnaire' }).getAttribute('href')).toBe(
      '/qualite/questionnaires/q1',
    );
  });
});

describe('B3 · la copie de travail', () => {
  it('propose de reprendre ses modifications ; les reprendre remplit l’éditeur', () => {
    render(
      <EditeurBrouillon
        {...proprietes({
          maCopie: { contenu: contenu({ titre: 'Tapé hier soir' }), versionDeBase: 4, ecriteLeMs: LE_1ER_DECEMBRE },
        })}
      />,
    );
    const dialogue = screen.getByRole('dialog', { name: 'Reprendre vos modifications non enregistrées ?' });
    expect(dialogue.textContent).toContain('le 1er décembre 2026 à 14 h 32');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Les reprendre' }));
    expect(titre().value).toBe('Tapé hier soir');
    expect(screen.getAllByText('Modifications non enregistrées').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('les abandonner efface la copie et garde le brouillon enregistré', () => {
    render(
      <EditeurBrouillon
        {...proprietes({
          maCopie: { contenu: contenu({ titre: 'Tapé hier soir' }), versionDeBase: 4, ecriteLeMs: LE_1ER_DECEMBRE },
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Les abandonner' }));
    expect(titre().value).toBe('Violences sexistes et sexuelles');
    expect(appelsCopie()).toEqual([expect.objectContaining({ methode: 'DELETE' })]);
  });

  it('une copie commencée sur une version qui a bougé mène tout de suite au conflit, sans perdre la copie', () => {
    render(
      <EditeurBrouillon
        {...proprietes({
          modifiePar: 'harry@medere.fr',
          maCopie: { contenu: contenu({ titre: 'Tapé hier soir' }), versionDeBase: 3, ecriteLeMs: LE_1ER_DECEMBRE },
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Les reprendre' }));
    const avis = screen.getByRole('alert');
    expect(avis.textContent).toContain('enregistré par harry@medere.fr le 1er décembre 2026 à 14 h 32');
    expect(avis.textContent).toContain('Sections qui diffèrent entre les deux versions : Titre et description.');
    expect(titre().value).toBe('Tapé hier soir');
  });

  it('s’écrit trois secondes après la dernière frappe, compressée, puis jamais plus d’une fois toutes les cinq secondes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'A');
    taper(titre(), 'AB');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELAI_APRES_FRAPPE_MS - 1);
    });
    expect(appelsCopie()).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await attendreLesCopies(1);
    });
    expect(appelsCopie()).toEqual([
      expect.objectContaining({
        methode: 'PUT',
        type: 'application/gzip',
        corps: { versionDeBase: 4, contenu: expect.objectContaining({ titre: 'AB' }) },
      }),
    ]);

    taper(titre(), 'ABC');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELAI_APRES_FRAPPE_MS);
      // Une fenêtre réelle, pour qu'un envoi parti trop tôt ait le temps de se montrer.
      await attendreLesCopies(2, 300);
    });
    // Le plafond : pas avant cinq secondes après la précédente.
    expect(INTERVALLE_MINIMUM_MS).toBe(5_000);
    expect(appelsCopie()).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALLE_MINIMUM_MS - DELAI_APRES_FRAPPE_MS);
      await attendreLesCopies(2);
    });
    expect(appelsCopie()).toHaveLength(2);
    expect(appelsCopie()[1]!.corps).toMatchObject({ contenu: { titre: 'ABC' } });
  });

  it('au départ de la page, ce qui n’a pas été copié part en keepalive, compressé d’avance', async () => {
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Fermé trop vite');
    // La compression du corps de départ se prépare à chaque modification.
    await act(async () => {
      await new Promise((resoudre) => setTimeout(resoudre, 50));
    });
    window.dispatchEvent(new Event('pagehide'));
    expect(appelsCopie()).toEqual([
      expect.objectContaining({
        methode: 'PUT',
        keepalive: true,
        type: 'application/gzip',
        corps: expect.objectContaining({ contenu: expect.objectContaining({ titre: 'Fermé trop vite' }) }),
      }),
    ]);
  });

  it('une frappe dans la milliseconde du départ part en clair, plutôt qu’avec le corps préparé en retard', async () => {
    render(<EditeurBrouillon {...proprietes()} />);
    taper(titre(), 'Avant');
    await act(async () => {
      await new Promise((resoudre) => setTimeout(resoudre, 50));
    });
    taper(titre(), 'Avant la toute dernière lettre');
    window.dispatchEvent(new Event('pagehide'));
    expect(appelsCopie().at(-1)).toMatchObject({
      keepalive: true,
      type: 'application/json',
      corps: { contenu: { titre: 'Avant la toute dernière lettre' } },
    });
  });

  it('trop long même compressé : l’écran le dit avant qu’elle ferme, au lieu d’un envoi qui échouerait en silence', async () => {
    render(<EditeurBrouillon {...proprietes()} />);
    // Incompressible : du hasard, en base 64.
    const enorme = randomBytes(LIMITE_KEEPALIVE_OCTETS).toString('base64');
    taper(screen.getByRole('textbox', { name: /^Description/ }), enorme);
    await waitFor(() => expect(document.body.textContent).toContain('Enregistrez avant de fermer l’onglet'));
    expect(document.body.textContent).toContain('trop long pour être copié au moment où vous fermez l’onglet');
    window.dispatchEvent(new Event('pagehide'));
    expect(appelsCopie().filter((appel) => appel.keepalive)).toEqual([]);
  });

  it('dit qui d’autre a des modifications en cours, sans rien de leur contenu', () => {
    render(<EditeurBrouillon {...proprietes({ autres: [{ par: 'harry@medere.fr', ecriteLeMs: LE_1ER_DECEMBRE }] })} />);
    expect(document.body.textContent).toContain(
      'harry@medere.fr a des modifications non enregistrées sur ce brouillon, le 1er décembre 2026 à 14 h 32.',
    );
  });
});

const zone = (nom: RegExp) => screen.getByRole('textbox', { name: nom }) as HTMLTextAreaElement;
const blocMail = (titre: string) => screen.getByRole('group', { name: titre });
const quitter = (champ: HTMLElement) => {
  fireEvent.focus(champ);
  fireEvent.blur(champ);
};

describe('B3 · les plans', () => {
  it('l’aperçu dessine le plan tel que le salarié le verra, à chaque frappe', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    taper(zone(/^Plan de consolidation/), 'Vous avez de bonnes bases.\n\n# Cette semaine\n- Relisez la charte.\n- Notez les référents.');
    const apercu = screen.getByRole('group', { name: 'Aperçu du plan de consolidation' });
    expect(within(apercu).getByRole('heading', { level: 4, name: 'Cette semaine' })).toBeTruthy();
    expect(within(apercu).getAllByRole('listitem').map((element) => element.textContent)).toEqual([
      'Relisez la charte.',
      'Notez les référents.',
    ]);
    expect(within(apercu).getByText('Vous avez de bonnes bases.').tagName).toBe('P');
    // Le texte reste du texte : rien n'est interprété.
    taper(zone(/^Plan de consolidation/), '**gras** <b>balise</b>');
    expect(within(apercu).getByText('**gras** <b>balise</b>')).toBeTruthy();
  });

  it('un plan à moitié tapé se dessine sans casser : intertitre sans contenu, liste ouverte, « # » seul', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const champ = zone(/^Plan de réussite/);
    const apercu = screen.getByRole('group', { name: 'Aperçu du plan de réussite' });
    for (const etape of ['#', '# ', '# Cette', '# Cette semaine', '# Cette semaine\n-', '# Cette semaine\n- ', '# Cette semaine\n- Re', '# Cette semaine\n- Relisez\n#']) {
      taper(champ, etape);
      expect(apercu.isConnected).toBe(true);
    }
    // Le « # » final, vide, ne se dessine pas ; l'élément tapé, si.
    expect(within(apercu).getAllByRole('heading').map((titre) => titre.textContent)).toEqual(['Cette semaine']);
    expect(within(apercu).getAllByRole('listitem').map((element) => element.textContent)).toEqual(['Relisez']);
    // Ce qui manque, c'est la validation qui le dit, sous le champ, une fois le champ quitté.
    taper(champ, '# Cette semaine\n\n# Toute l’année');
    quitter(champ);
    expect(document.body.textContent).toContain(
      'Le plan de réussite a un intertitre sans contenu sous lui : « Cette semaine », « Toute l’année ».',
    );
  });

  it('vide, l’aperçu le dit ; le compteur suit la longueur, sur 6 000', () => {
    render(<EditeurBrouillon {...proprietes({ contenu: contenu({ plansAction: { reussite: '', consolidation: 'Relire.' } }) })} />);
    const apercu = screen.getByRole('group', { name: 'Aperçu du plan de réussite' });
    expect(apercu.textContent).toContain('L’aperçu se dessine ici');
    taper(zone(/^Plan de réussite/), 'x'.repeat(6001));
    expect(document.body.textContent).toContain('6\u202f001 / 6\u202f000');
  });

  it('une variable dans un plan : l\u2019enregistrement est refus\u00e9 sans rien envoyer, la faute est point\u00e9e (3 d\u00e9cembre 2026)', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const champ = zone(/^Plan de r\u00e9ussite/);
    taper(champ, '# Cette semaine\n- Bravo {prenom}, relisez la fiche.');
    fireEvent.click(enregistrer());

    expect(appelsEdition()).toEqual([]);
    expect(await screen.findByText(/Ce brouillon n'a pas \u00e9t\u00e9 enregistr\u00e9 : un mail ou un plan contient une variable/)).toBeTruthy();
    expect(champ.getAttribute('aria-invalid')).toBe('true');

    const reperes = screen.getByRole('list', { name: 'Fautes dans le plan de r\u00e9ussite' });
    expect(reperes.textContent).toContain('Ligne 2 :');
    expect(reperes.querySelector('mark')?.textContent).toBe('{prenom}');
    // Un plan n'a aucune variable vers laquelle corriger : la faute se retire.
    expect(within(reperes).queryByRole('button', { name: /^Remplacer/ })).toBeNull();
    fireEvent.click(within(reperes).getByRole('button', { name: 'Montrer dans le texte' }));
    expect(document.activeElement).toBe(champ);
    expect(champ.value.slice(champ.selectionStart, champ.selectionEnd)).toBe('{prenom}');

    taper(champ, '# Cette semaine\n- Bravo, relisez la fiche.');
    expect(screen.queryByRole('list', { name: 'Fautes dans le plan de r\u00e9ussite' })).toBeNull();
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
  });
});

describe('B3 · les mails et leurs variables', () => {
  it('chaque mail montre ses variables, et seulement elles', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const variables = (titre: string) =>
      within(blocMail(titre))
        .getAllByRole('button', { name: /^Insérer/ })
        .map((bouton) => bouton.querySelector('b')?.textContent);
    expect(variables('Mail de fin')).toEqual(['{prenom}', '{nom}', '{questionnaire}', '{score}', '{seuil}', '{date}']);
    expect(variables('Mail de rappel')).toEqual([
      '{prenom}',
      '{nom}',
      '{questionnaire}',
      '{score}',
      '{seuil}',
      '{date}',
      '{echeance}',
    ]);
    expect(variables('Rapport d’état')).toHaveLength(11);
    expect(variables('Rapport d’état')).not.toContain('{prenom}');
    expect(within(blocMail('Rapport d’état')).getByRole('button', { name: /^Insérer \{lien\}/ }).textContent).toContain(
      'le lien vers cette édition dans l’espace qualité',
    );
  });

  it('{echance} pour {echeance} : l’enregistrement est refusé sans rien envoyer, la faute est nommée et pointée', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const corps = within(blocMail('Mail de rappel')).getByRole('textbox', { name: /^Corps/ }) as HTMLTextAreaElement;
    taper(corps, 'Bonjour {prenom},\n\nRefaites le quiz avant le {echance}.');
    fireEvent.click(enregistrer());

    // Rien n'est parti : vingt-cinq salariés ne recevront pas « avant le {echance} ».
    expect(appelsEdition()).toEqual([]);
    const avis = await screen.findByText(/Ce brouillon n'a pas été enregistré : un mail ou un plan contient une variable/);
    expect(avis).toBeTruthy();
    const message =
      'Variable inconnue : {echance}. Variables disponibles : {prenom}, {nom}, {questionnaire}, {score}, {seuil}, ' +
      '{date}, {echeance}.';
    expect(screen.getAllByRole('link', { name: message }).length).toBeGreaterThan(0);
    expect(corps.getAttribute('aria-invalid')).toBe('true');

    // Pointée dans le texte : la ligne, l'extrait, la faute marquée.
    const reperes = within(blocMail('Mail de rappel')).getByRole('list', { name: 'Fautes dans le corps' });
    expect(reperes.textContent).toContain('Ligne 3 :');
    expect(reperes.querySelector('mark')?.textContent).toBe('{echance}');
    fireEvent.click(within(reperes).getByRole('button', { name: 'Montrer dans le texte' }));
    expect(document.activeElement).toBe(corps);
    expect(corps.value.slice(corps.selectionStart, corps.selectionEnd)).toBe('{echance}');

    // La correction proposée, puis l'enregistrement qui passe.
    fireEvent.click(within(reperes).getByRole('button', { name: 'Remplacer par {echeance}' }));
    expect(corps.value).toBe('Bonjour {prenom},\n\nRefaites le quiz avant le {echeance}.');
    expect(screen.queryByText(/un mail ou un plan contient une variable/)).toBeNull();
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
    expect(appelsEdition()[0]!.corps).toMatchObject({
      contenu: { mailRappel: { corps: 'Bonjour {prenom},\n\nRefaites le quiz avant le {echeance}.' } },
    });
  });

  it('une variable valable dans le mauvais mail, dans l’objet : refusée, sans correction à proposer', () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const objet = within(blocMail('Mail de fin')).getByRole('textbox', { name: /^Objet/ }) as HTMLInputElement;
    taper(objet, 'À refaire avant le {echeance}');
    quitter(objet);
    expect(document.body.textContent).toContain(
      "La variable {echeance} n'existe que dans le rappel : le mail de fin part avant qu'il y ait une échéance. Retirez-la de ce mail.",
    );
    const reperes = within(blocMail('Mail de fin')).getByRole('list', { name: 'Fautes dans l’objet' });
    // Une seule ligne : pas de numéro de ligne.
    expect(reperes.textContent).not.toContain('Ligne');
    expect(within(reperes).queryByRole('button', { name: /^Remplacer/ })).toBeNull();
    fireEvent.click(enregistrer());
    expect(appelsEdition()).toEqual([]);
  });

  it('une variable mal fermée, un seul repère ; une accolade seule, le sien : chacune pointée à sa place', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const corps = within(blocMail('Mail de fin')).getByRole('textbox', { name: /^Corps/ }) as HTMLTextAreaElement;
    taper(corps, 'Bonjour {prenom, votre score } est là.\nMerci }');
    quitter(corps);
    expect(document.body.textContent).toContain(
      "Accolade isolée dans le corps du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
    );
    const reperes = within(blocMail('Mail de fin')).getByRole('list', { name: 'Fautes dans le corps' });
    // Une seule faute par variable mal fermée, avec l'extrait complet (3 décembre 2026).
    expect([...reperes.querySelectorAll('mark')].map((marque) => marque.textContent)).toEqual([
      '{prenom, votre score }',
      '}',
    ]);
    fireEvent.click(within(reperes).getAllByRole('button', { name: 'Montrer dans le texte' })[0]!);
    expect([corps.selectionStart, corps.selectionEnd]).toEqual([8, 30]);
    fireEvent.click(within(reperes).getAllByRole('button', { name: 'Montrer dans le texte' })[1]!);
    expect([corps.selectionStart, corps.selectionEnd]).toEqual([45, 46]);
  });

  it('une variable s’insère d’un clic au curseur du dernier champ de ce mail', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const bloc = blocMail('Mail de rappel');
    const objet = within(bloc).getByRole('textbox', { name: /^Objet/ }) as HTMLInputElement;
    taper(objet, 'Rappel : ');
    fireEvent.focus(objet);
    objet.setSelectionRange(9, 9);
    fireEvent.click(within(bloc).getByRole('button', { name: /^Insérer \{echeance\}/ }));
    expect(objet.value).toBe('Rappel : {echeance}');
    expect(document.activeElement).toBe(objet);
    expect(objet.selectionStart).toBe(19);
  });

  it('un mail vide s’enregistre : un brouillon peut être incomplet', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    taper(within(blocMail('Mail de fin')).getByRole('textbox', { name: /^Corps/ }), '');
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
  });
});

/**
 * Le pied du téléphone (moins de 720 px) : mesuré le 4 décembre 2026 à 360 px,
 * un refus déclenché depuis le pied ne se voyait pas — l'avis s'ouvrait
 * 6 063 px plus haut, le focus restait sur la page, le pied disait toujours
 * « Modifications non enregistrées ». Le pied dit désormais le refus et le
 * nombre de champs en cause, et mène au premier, dans l'ordre de la page.
 */
describe('B3 · le refus vu depuis le pied', () => {
  const pied = () => document.querySelector<HTMLElement>('.editeur-pied')!;
  const enregistrerDuPied = () => within(pied()).getByRole('button', { name: 'Enregistrer' });
  const etatDuPied = () => within(pied()).getByRole('status').textContent;
  let defilements: Element[];

  beforeEach(() => {
    defilements = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      defilements.push(this);
    });
  });

  it('dit le refus et combien de champs sont en cause, puis suit les corrections', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const rappel = within(blocMail('Mail de rappel')).getByRole('textbox', { name: /^Corps/ }) as HTMLTextAreaElement;
    const plan = zone(/^Plan de réussite/);
    taper(rappel, 'Avant le {echance}.');
    taper(plan, '- Bravo {prenom}.');
    fireEvent.click(enregistrerDuPied());

    expect(appelsEdition()).toEqual([]);
    expect(etatDuPied()).toBe('Non enregistré : 2 champs à corriger');

    taper(plan, '- Bravo.');
    expect(etatDuPied()).toBe('Non enregistré : 1 champ à corriger');
    taper(rappel, 'Avant le {echeance}.');
    expect(etatDuPied()).toBe('Modifications non enregistrées');
  });

  it('fait défiler jusqu’au premier champ en cause dans l’ordre de la page, et lui donne le focus', async () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const rappel = within(blocMail('Mail de rappel')).getByRole('textbox', { name: /^Corps/ }) as HTMLTextAreaElement;
    const plan = zone(/^Plan de réussite/);
    // Le mail est tapé d'abord, mais le plan le précède dans la page : c'est lui qu'elle rejoint.
    taper(rappel, 'Avant le {echance}.');
    taper(plan, '- Bravo {prenom}.');
    fireEvent.click(enregistrerDuPied());

    await waitFor(() => expect(document.activeElement).toBe(plan));
    expect(defilements).toContain(plan);
  });

  it('depuis la barre du haut, l’avis est à côté du bouton : le focus ne quitte pas la barre', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    taper(zone(/^Plan de réussite/), '- Bravo {prenom}.');
    const bouton = enregistrer();
    expect(pied().contains(bouton)).toBe(false);
    bouton.focus();
    fireEvent.click(bouton);

    expect(document.activeElement).toBe(bouton);
    expect(defilements).toEqual([]);
  });
});

describe('B3 · effectif, clôture, rattrapage et rappel', () => {
  it('dit dès l’ouverture de l’écran que le délai et le rappel seront figés', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const section = screen.getByRole('region', { name: 'Rattrapage et rappel' });
    expect(section.textContent).toContain(
      'Ces deux valeurs seront figées à l’ouverture : elles ne changeront plus pour cette édition.',
    );
    expect((within(section).getByRole('textbox', { name: /^Délai de rattrapage/ }) as HTMLInputElement).value).toBe('15');
    expect((within(section).getByRole('textbox', { name: /^Rappel, en jours/ }) as HTMLInputElement).value).toBe('5');
  });

  it('affiche les refus de problemesReglages tels quels, chacun sur son champ', () => {
    render(<EditeurBrouillon {...proprietes()} />);
    const rappel = screen.getByRole('textbox', { name: /^Rappel, en jours/ });
    taper(rappel, '15');
    quitter(rappel);
    expect(document.body.textContent).toContain(
      "Le rappel doit partir avant l'échéance : 15 jours avant un délai de 15 jours, ce serait le jour même de l'échec.",
    );
    const delai = screen.getByRole('textbox', { name: /^Délai de rattrapage/ });
    taper(delai, '366');
    quitter(delai);
    expect(document.body.textContent).toContain(
      "Le délai de rattrapage ne peut pas dépasser 365 jours : 366 jours, c'est sans doute une faute de frappe.",
    );
    taper(delai, '');
    expect(document.body.textContent).toContain('Le délai de rattrapage est obligatoire');
  });

  it('ce qui n’est pas un nombre est dit, et l’enregistrement refusé plutôt que d’écrire un champ vide', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const effectif = screen.getByRole('textbox', { name: /^Effectif déclaré/ });
    taper(effectif, 'vingt');
    fireEvent.click(enregistrer());
    expect(appelsEdition()).toEqual([]);
    expect(document.body.textContent).toContain('« vingt » n’est pas un nombre : écrivez-le en chiffres, par exemple 25.');
    // Le message de la règle sur le `null` laissé ne s'y ajoute pas.
    expect(document.body.textContent).not.toContain("L'effectif concerné est obligatoire");
    taper(effectif, '25');
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
    expect(appelsEdition()[0]!.corps).toMatchObject({ contenu: { effectifConcerne: 25 } });
  });

  it('la clôture prévue part en AAAA-MM-JJ, et vidée, en null', async () => {
    routes(() => reponse(200, { version: 5 }));
    render(<EditeurBrouillon {...proprietes()} />);
    const cloture = screen.getByLabelText(/^Clôture prévue/) as HTMLInputElement;
    expect(cloture.type).toBe('date');
    fireEvent.change(cloture, { target: { value: '2027-01-15' } });
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(1));
    expect(appelsEdition()[0]!.corps).toMatchObject({ contenu: { cloturePrevueLe: '2027-01-15' } });
    fireEvent.change(cloture, { target: { value: '' } });
    await waitFor(() => expect((enregistrer() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(enregistrer());
    await waitFor(() => expect(appelsEdition()).toHaveLength(2));
    expect(appelsEdition()[1]!.corps).toMatchObject({ contenu: { cloturePrevueLe: null } });
  });
});

describe('B4 · l’aperçu depuis l’éditeur', () => {
  it('un brouillon incomplet ne s’aperçoit pas : ce qui manque est dit, et rien ne s’ouvre', () => {
    // La question 2 de la fixture n'a pas d'explication.
    render(<EditeurBrouillon {...proprietes()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Aperçu' })[0]!);
    const dialogue = screen.getByRole('dialog', {
      name: 'L’aperçu montre un brouillon complet : corrigez d’abord ce qui manque.',
    });
    expect(within(dialogue).getByRole('link', { name: /La question 2 n'a pas d'explication\./ })).toBeTruthy();
    expect(screen.queryByText('Aperçu, rien n’est enregistré')).toBeNull();
  });

  it('un brouillon complet s’ouvre en aperçu, module chargé au clic, et se referme', async () => {
    window.scrollTo = () => {};
    const complet = contenu();
    complet.questions[1] = { ...complet.questions[1]!, explication: 'Les deux.' };
    render(<EditeurBrouillon {...proprietes({ contenu: complet })} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Aperçu' })[0]!);
    // Le premier import du module passe par la transformation de Vitest : plus d'une seconde, d'où l'attente bornée large.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Aperçu, rien n’est enregistré', undefined, { timeout: 10_000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quitter l’aperçu' }));
    expect(screen.queryByText('Aperçu, rien n’est enregistré')).toBeNull();
  });
});
