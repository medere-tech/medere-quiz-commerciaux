// @vitest-environment happy-dom
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  it('titre, retour, statut, et les trois premières sections dans le sommaire', () => {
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
