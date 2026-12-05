// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import {
  lignesEditions,
  lignesHistorique,
  messageSuppressionRefusee,
  phraseArchive,
  refusDArchivage,
  refusDeSuppression,
  type DetailPourLaPage,
} from '@/lib/qualite/questionnaire';

/**
 * B2 · La page d'un questionnaire : ses éditions, « Nouvelle édition », la
 * suppression d'un brouillon et celle du questionnaire, les destinataires du
 * rapport d'état et leur historique.
 *
 * Les phrases passent par `lignesEditions` et `lignesHistorique`, comme dans
 * la page. Les refus sont ceux du serveur, mot pour mot
 * (`modifierDestinatairesRapport`, `supprimerQuestionnaire`) : ce fichier
 * vérifie qu'ils s'affichent, et que rien de technique ne s'y ajoute.
 */

const pousser = vi.fn();
const remplacer = vi.fn();
const relire = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser, replace: remplacer, refresh: relire }),
}));

const { PageQuestionnaire } = await import('@/composants/qualite/PageQuestionnaire');

const JUIN = Date.UTC(2026, 5, 2, 8, 0);
const JUIN_FIN = Date.UTC(2026, 5, 30, 15, 0);
const DECEMBRE = Date.UTC(2026, 11, 1, 9, 0);
const MODIFICATION = Date.UTC(2026, 5, 3, 8, 12); // 10 h 12 à Paris

const DETAIL: DetailPourLaPage = {
  id: 'q1',
  titre: 'Violences sexistes et sexuelles au travail',
  editions: [
    { id: 'e3', numero: 3, statut: 'brouillon', ouverteLeMs: null, closeLeMs: null, salariesAyantTermine: 0 },
    { id: 'e2', numero: 2, statut: 'ouverte', ouverteLeMs: DECEMBRE, closeLeMs: null, salariesAyantTermine: 14 },
    { id: 'e1', numero: 1, statut: 'close', ouverteLeMs: JUIN, closeLeMs: JUIN_FIN, salariesAyantTermine: 1 },
  ],
  destinatairesRapport: ['justine@medere.fr', 'harry@medere.fr'],
  archive: null,
  historiqueDestinataires: [
    {
      par: 'justine@medere.fr',
      leMs: MODIFICATION,
      ancien: ['justine@medere.fr'],
      nouveau: ['justine@medere.fr', 'harry@medere.fr'],
    },
  ],
};

function page(detail: DetailPourLaPage = DETAIL) {
  return render(
    <PageQuestionnaire
      questionnaireId={detail.id}
      titre={detail.titre}
      editions={lignesEditions(detail)}
      refusDeSuppression={refusDeSuppression(detail)}
      refusDArchivage={refusDArchivage(detail)}
      archive={phraseArchive(detail.archive)}
      destinataires={detail.destinatairesRapport}
      historique={lignesHistorique(detail.historiqueDestinataires)}
      domaine="medere.fr"
    />,
  );
}

function reponse(statut: number, corps?: unknown): Response {
  return new Response(corps === undefined ? null : JSON.stringify(corps), {
    status: statut,
    headers: { 'Content-Type': 'application/json' },
  });
}

let appels: { url: string; methode: string; corps: unknown }[];

function serveur(rendre: (url: string, methode: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const methode = init?.method ?? 'GET';
      appels.push({ url, methode, corps: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      return rendre(url, methode);
    }),
  );
}

beforeEach(() => {
  appels = [];
  serveur(() => reponse(500));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const champ = () => screen.getByRole('textbox', { name: /^Adresses, une par ligne/ }) as HTMLTextAreaElement;

function saisir(valeur: string) {
  fireEvent.change(champ(), { target: { value: valeur } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
}

/** Rien de technique : ni nom de variable, ni adresse de serveur, ni code HTTP ou SMTP. */
function sansRienDeTechnique() {
  const texte = document.body.textContent ?? '';
  expect(texte).not.toMatch(/QUALITE_EMAILS|ADMIN_EMAILS|VERCEL|MAIL_|[A-Z]{2,}_[A-Z]{2,}/);
  expect(texte).not.toMatch(/https?:\/\/|localhost|\/api\//);
  expect(texte).not.toMatch(/\b(4\d\d|5\d\d)\b|SMTP|ECONN|Firestore/);
}

describe('B2 · les éditions', () => {
  it('de la plus récente à la plus ancienne : numéro, statut, dates, salariés, et l’action qui mène à chacune', () => {
    page();
    expect(screen.getByRole('heading', { level: 1, name: DETAIL.titre })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Questionnaires' }).getAttribute('href')).toBe('/qualite');

    const lignes = within(screen.getByRole('list', { name: 'Éditions' })).getAllByRole('listitem');
    expect(lignes.map((ligne) => ligne.textContent)).toEqual([
      'Édition n° 3BrouillonJamais ouverteSupprimerRédiger',
      'Édition n° 2OuverteOuverte le 1er décembre 2026, toujours ouverte14 salariés ont terminéRésultats',
      'Édition n° 1CloseOuverte le 2 juin 2026, close le 30 juin 20261 salarié a terminéRésultats',
    ]);
    expect(within(lignes[0]!).getByRole('link', { name: 'Rédiger' }).getAttribute('href')).toBe('/qualite/editions/e3');
    expect(within(lignes[1]!).getByRole('link', { name: 'Résultats' }).getAttribute('href')).toBe('/qualite/editions/e2');
    // Seul le brouillon se supprime.
    expect(screen.getAllByRole('button', { name: /^Supprimer le brouillon/ })).toHaveLength(1);
    // Le brouillon ne dit pas de quelle édition il est la copie.
    expect(lignes[0]!.textContent).not.toMatch(/[Cc]opie/);
    sansRienDeTechnique();
  });

  it('« Nouvelle édition » crée la copie côté serveur, puis mène à son brouillon', async () => {
    serveur(() => reponse(201, { editionId: 'e4' }));
    page();
    // Deux boutons dans le document, un seul affiché selon la largeur : le premier, au bureau.
    fireEvent.click(screen.getAllByRole('button', { name: 'Nouvelle édition' })[0]!);
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/qualite/editions/e4'));
    expect(appels).toEqual([{ url: '/api/qualite/questionnaires/q1/editions', methode: 'POST', corps: undefined }]);
  });

  it('supprimer un brouillon : une confirmation, puis la suppression et la relecture de la page', async () => {
    serveur(() => reponse(204));
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le brouillon de l’édition n° 3' }));
    const dialogue = screen.getByRole('dialog', { name: 'Supprimer le brouillon de l’édition n° 3 ?' });
    expect(dialogue.textContent).toContain(
      'Une édition ouverte ou close ne se supprime pas : elle est la trace de ce qui a été diffusé.',
    );
    expect(appels).toEqual([]);

    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer le brouillon' }));
    await waitFor(() => expect(relire).toHaveBeenCalled());
    expect(appels).toEqual([{ url: '/api/qualite/editions/e3', methode: 'DELETE', corps: undefined }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('B2 · supprimer le questionnaire', () => {
  it('une édition a été ouverte : le dialogue dit pourquoi, compte les éditions, et n’offre que « Fermer »', () => {
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le questionnaire' }));
    const dialogue = screen.getByRole('dialog', { name: 'Ce questionnaire ne peut pas être supprimé' });
    expect(dialogue.textContent).toContain('2 de ses éditions ont été ouvertes.');
    expect(within(dialogue).getAllByRole('button').map((bouton) => bouton.textContent)).toEqual(['Fermer']);
    // Aucun contournement suggéré.
    expect(dialogue.textContent).not.toMatch(/clore|clôtur|d’abord|supprimez/i);
    expect(appels).toEqual([]);
  });

  it('jamais ouvert : une confirmation, puis la suppression et le retour à la liste', async () => {
    serveur(() => reponse(204));
    page({ ...DETAIL, editions: [DETAIL.editions[0]!] });
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le questionnaire' }));
    const dialogue = screen.getByRole('dialog', { name: `Supprimer le questionnaire « ${DETAIL.titre} » ?` });
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer le questionnaire' }));

    await waitFor(() => expect(remplacer).toHaveBeenCalledWith('/qualite'));
    expect(appels).toEqual([{ url: '/api/qualite/questionnaires/q1', methode: 'DELETE', corps: undefined }]);
  });

  it('une ouverture survenue entre-temps : le refus du serveur, tel quel, et rien ne bouge', async () => {
    serveur(() => reponse(409, { erreur: messageSuppressionRefusee(1) }));
    page({ ...DETAIL, editions: [DETAIL.editions[0]!] });
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer le questionnaire' }));
    const dialogue = screen.getByRole('dialog');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Supprimer le questionnaire' }));

    expect(await within(dialogue).findByRole('alert')).toHaveProperty('textContent', messageSuppressionRefusee(1));
    expect(remplacer).not.toHaveBeenCalled();
    sansRienDeTechnique();
  });
});

describe('B2 · archiver le questionnaire', () => {
  const CLOS = { ...DETAIL, editions: [DETAIL.editions[2]!] };

  it('une édition ouverte : le dialogue le dit, mène à elle, et ne demande rien au serveur', () => {
    page();
    fireEvent.click(screen.getByRole('button', { name: 'Archiver le questionnaire' }));
    const dialogue = screen.getByRole('dialog', { name: 'Ce questionnaire ne peut pas encore être archivé' });
    expect(dialogue.textContent).toContain('L’édition n° 2 est encore ouverte.');
    expect(within(dialogue).getByRole('link', { name: 'Voir l’édition n° 2' }).getAttribute('href')).toBe('/qualite/editions/e2');
    expect(within(dialogue).queryByRole('button', { name: 'Archiver le questionnaire' })).toBeNull();
    expect(appels).toEqual([]);
  });

  it('toutes closes : une confirmation qui dit que rien n’est effacé, puis l’archivage et la relecture de la page', async () => {
    serveur(() => reponse(200, { archive: { leMs: DECEMBRE, par: 'justine@medere.fr' } }));
    page(CLOS);
    fireEvent.click(screen.getByRole('button', { name: 'Archiver le questionnaire' }));
    const dialogue = screen.getByRole('dialog', { name: `Archiver le questionnaire « ${DETAIL.titre} » ?` });
    expect(dialogue.textContent).toContain('Rien n’est effacé');
    expect(dialogue.textContent).toContain('vous pourrez le désarchiver');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Archiver le questionnaire' }));

    await waitFor(() => expect(relire).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/questionnaires/q1/archive', methode: 'POST', corps: undefined }]);
  });

  it('une édition ouverte entre-temps : le refus du serveur, et le lien vers l’édition qu’il nomme', async () => {
    const message = 'L’édition n° 4 est encore ouverte. Un questionnaire ne s’archive qu’une fois toutes ses éditions closes.';
    serveur(() => reponse(409, { erreur: message, edition: { id: 'e4', numero: 4 } }));
    page(CLOS);
    fireEvent.click(screen.getByRole('button', { name: 'Archiver le questionnaire' }));
    const dialogue = screen.getByRole('dialog');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Archiver le questionnaire' }));

    expect(await within(dialogue).findByRole('alert')).toHaveProperty('textContent', message);
    expect(within(dialogue).getByRole('link', { name: 'Voir l’édition n° 4' }).getAttribute('href')).toBe('/qualite/editions/e4');
    expect(relire).not.toHaveBeenCalled();
    sansRienDeTechnique();
  });

  it('archivé : le bandeau dit qui et quand, « Nouvelle édition » disparaît, « Désarchiver » relit la page', async () => {
    serveur(() => reponse(204));
    page({ ...CLOS, archive: { leMs: MODIFICATION, par: 'justine@medere.fr' } });
    const bandeau = screen.getByRole('status');
    expect(bandeau.textContent).toContain('Ce questionnaire est archivé');
    expect(bandeau.textContent).toContain('Archivé le 3 juin 2026 à 10 h 12, par justine@medere.fr.');
    expect(screen.queryByRole('button', { name: 'Archiver le questionnaire' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nouvelle édition' })).toBeNull();

    fireEvent.click(within(bandeau).getByRole('button', { name: 'Désarchiver' }));
    await waitFor(() => expect(relire).toHaveBeenCalledTimes(1));
    expect(appels).toEqual([{ url: '/api/qualite/questionnaires/q1/archive', methode: 'DELETE', corps: undefined }]);
  });
});

describe('B2 · les destinataires du rapport d’état', () => {
  it('la liste en place, l’aide qui dit qu’elle n’ouvre aucun accès, et l’historique', () => {
    page();
    expect(champ().value).toBe('justine@medere.fr\nharry@medere.fr');
    expect(document.body.textContent).toContain('Cette liste ne donne aucun accès à l’espace qualité.');
    expect(document.body.textContent).toContain('Seules les adresses du domaine medere.fr sont acceptées.');
    expect(screen.getByRole('button', { name: 'Historique des modifications' }).getAttribute('aria-expanded')).toBe('true');
    expect(document.body.textContent).toContain('3 juin 2026 à 10 h 12, par justine@medere.fr');
    expect(document.body.textContent).toContain('Avant : justine@medere.fr');
    expect(document.body.textContent).toContain('Après : justine@medere.fr, harry@medere.fr');
  });

  it('une adresse hors du domaine : le titre du refus, le motif sur le champ qui la cite, la saisie gardée', async () => {
    serveur(() =>
      reponse(422, {
        erreur: "Les destinataires du rapport d'état n'ont pas été modifiés.",
        problemes: [
          {
            champ: 'destinatairesRapport',
            message:
              "L'adresse « harry.sitbon@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées.",
          },
        ],
      }),
    );
    page();
    saisir('justine@medere.fr\nharry.sitbon@gmail.com\n');

    const avis = await screen.findByRole('alert');
    expect(avis.textContent).toBe(
      "Les destinataires du rapport d'état n'ont pas été modifiés.La liste en place reste celle d’avant.",
    );
    expect(document.body.textContent).toContain(
      "L'adresse « harry.sitbon@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées.",
    );
    expect(champ().getAttribute('aria-invalid')).toBe('true');
    expect(champ().value).toBe('justine@medere.fr\nharry.sitbon@gmail.com\n');
    // La ligne vide finale ne part pas : ce n'est pas une adresse vide.
    expect(appels[0]!.corps).toEqual({ adresses: ['justine@medere.fr', 'harry.sitbon@gmail.com'] });
    expect(relire).not.toHaveBeenCalled();
    sansRienDeTechnique();
  });

  it('une liste vidée part vide, et le refus du serveur le dit', async () => {
    serveur(() =>
      reponse(422, {
        erreur: "Les destinataires du rapport d'état n'ont pas été modifiés.",
        problemes: [
          { champ: 'destinatairesRapport', message: "Le rapport d'état doit partir à au moins une adresse du domaine medere.fr." },
        ],
      }),
    );
    page();
    saisir('  \n');
    expect(await screen.findByText("Le rapport d'état doit partir à au moins une adresse du domaine medere.fr.")).toBeTruthy();
    expect(appels[0]!.corps).toEqual({ adresses: [] });
  });

  it('enregistrée : le champ montre la liste que rend le serveur, normalisée, et la page se relit', async () => {
    serveur(() => reponse(200, { destinatairesRapport: ['justine@medere.fr', 'direction@medere.fr'] }));
    page();
    saisir(' Justine@Medere.fr , direction@medere.fr; JUSTINE@medere.fr');

    await waitFor(() => expect(champ().value).toBe('justine@medere.fr\ndirection@medere.fr'));
    expect(screen.getByRole('status').textContent).toBe('Liste enregistrée');
    expect(relire).toHaveBeenCalled();
    expect(appels[0]!.corps).toEqual({ adresses: ['Justine@Medere.fr', 'direction@medere.fr', 'JUSTINE@medere.fr'] });
  });

  it('le serveur ne répond pas : le dire, sans rien perdre de la saisie', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    page();
    saisir('justine@medere.fr');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Les destinataires n’ont pas été enregistrés : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.',
    );
    expect(champ().value).toBe('justine@medere.fr');
    bruit.mockRestore();
  });

  it('une liste illisible ne bloque pas l’écran, et son historique reste lisible', () => {
    page({ ...DETAIL, destinatairesRapport: null });
    expect(screen.getByRole('alert').textContent).toBe(
      'La liste des destinataires est illisible. Le rapport d’état ne partira pas tant qu’elle n’est pas corrigée : ' +
        'saisissez-la de nouveau, puis enregistrez.',
    );
    expect(champ().value).toBe('');
    expect(document.body.textContent).toContain('Après : justine@medere.fr, harry@medere.fr');
    // L'écran reste utilisable : les éditions et l'enregistrement.
    expect(screen.getByRole('list', { name: 'Éditions' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Enregistrer' }) as HTMLButtonElement).disabled).toBe(false);
    sansRienDeTechnique();
  });

  it('jamais modifiée : l’historique le dit', () => {
    page({ ...DETAIL, historiqueDestinataires: [] });
    expect(document.body.textContent).toContain('Jamais modifiée depuis la création du questionnaire.');
  });
});
