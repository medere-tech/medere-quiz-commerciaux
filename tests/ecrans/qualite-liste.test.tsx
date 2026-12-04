// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fauxRouteur } from '../aide/faux';
import { ligneQuestionnaire, type ResumePourLaListe } from '@/lib/qualite/liste';

/**
 * B1 · La liste des questionnaires, et « Nouveau questionnaire ».
 *
 * Les lignes passent par `ligneQuestionnaire`, comme dans la page. Les refus
 * de création sont ceux du serveur, mot pour mot : le message de validation et
 * celui du champ (`creerQuestionnaire`), et le motif fixe d'une configuration
 * refusée (`MESSAGE_GRAINE_REFUSEE`).
 */

const pousser = vi.fn();

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur({ push: pousser }),
}));

const { ListeQuestionnaires } = await import('@/composants/qualite/ListeQuestionnaires');
const { MESSAGE_CREATION_RESEAU } = await import('@/composants/qualite/NouveauQuestionnaire');

const RESUMES: ResumePourLaListe[] = [
  {
    id: 'q1',
    titre: 'Violences sexistes et sexuelles au travail',
    editionCourante: { id: 'e2', numero: 2, statut: 'ouverte' },
    salariesAyantTermine: 14,
    envoisEnEchec: 1,
    envoisEnAttenteDeReprise: 1,
    archive: null,
  },
  {
    id: 'q2',
    titre: 'Sécurité et confidentialité des données de santé',
    editionCourante: { id: 'e3', numero: 1, statut: 'close' },
    salariesAyantTermine: 31,
    envoisEnEchec: 0,
    envoisEnAttenteDeReprise: 0,
    archive: null,
  },
  {
    id: 'q3',
    titre: 'Prévention des conflits d’intérêts',
    editionCourante: { id: 'e4', numero: 1, statut: 'brouillon' },
    salariesAyantTermine: 0,
    envoisEnEchec: 0,
    envoisEnAttenteDeReprise: 0,
    archive: null,
  },
];

function reponse(statut: number, corps: unknown): Response {
  return new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => reponse(201, { questionnaireId: 'q9', editionId: 'e9' })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function ouvrirLaCreation() {
  fireEvent.click(screen.getByRole('button', { name: 'Nouveau questionnaire' }));
  return screen.getByRole('dialog');
}

describe('B1 · la liste', () => {
  it('une ligne par questionnaire, chacune un lien vers lui', () => {
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Questionnaires' })).toBeTruthy();
    const liste = screen.getByRole('list', { name: 'Questionnaires' });
    const liens = within(liste).getAllByRole('link');
    expect(liens.map((lien) => lien.getAttribute('href'))).toEqual([
      '/qualite/questionnaires/q1',
      '/qualite/questionnaires/q2',
      '/qualite/questionnaires/q3',
    ]);
    expect(liens[0]!.textContent).toContain('Ouverte');
    expect(liens[0]!.textContent).toContain('14 salariés ont terminé');
    expect(liens[1]!.textContent).toContain('Close');
    expect(liens[2]!.textContent).toContain('Brouillon');
    expect(liens[2]!.textContent).toContain('Pas encore ouverte');
  });

  it('les envois en échec, séparés : à relancer, et la reprise automatique', () => {
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const [premiere, seconde] = within(screen.getByRole('list', { name: 'Questionnaires' })).getAllByRole('link');
    expect(premiere!.querySelector('.qualite-ligne-envois-colonne')?.textContent).toBe(
      '1 envoi à relancer1 envoi sera retenté automatiquement',
    );
    expect(seconde!.querySelector('.qualite-ligne-envois-colonne')?.textContent).toBe('Aucun envoi en échec');
    // Sous le titre (1024, téléphone), seulement quand il y a quelque chose à dire.
    expect(seconde!.querySelector('.qualite-ligne-envois-sous')).toBeNull();
  });

  it('un questionnaire archivé quitte la liste courante pour la section repliée du bas, toujours un lien', () => {
    const archive = { leMs: Date.UTC(2026, 11, 7, 9), par: 'justine@medere.fr' };
    const { container } = render(
      <ListeQuestionnaires lignes={[...RESUMES, { ...RESUMES[1]!, id: 'q4', titre: 'Essai de Justine', archive }].map(ligneQuestionnaire)} />,
    );
    const courante = screen.getByRole('list', { name: 'Questionnaires' });
    expect(within(courante).queryByText('Essai de Justine')).toBeNull();
    const section = container.querySelector('details.qualite-archives');
    expect(section).toBeTruthy();
    // Repliée par défaut : l'essai n'encombre pas la liste.
    expect((section as HTMLDetailsElement).open).toBe(false);
    expect(section?.querySelector('summary')?.textContent).toBe('Questionnaires archivés (1)');
    const archives = within(section as HTMLElement).getByRole('list', { name: 'Questionnaires archivés', hidden: true });
    expect(within(archives).getAllByRole('link', { hidden: true }).map((lien) => lien.getAttribute('href'))).toEqual([
      '/qualite/questionnaires/q4',
    ]);
  });

  it('sans questionnaire archivé, pas de section ; tous archivés, la liste courante le dit', () => {
    const { container, unmount } = render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    expect(container.querySelector('.qualite-archives')).toBeNull();
    unmount();
    const archive = { leMs: null, par: 'justine@medere.fr' };
    render(<ListeQuestionnaires lignes={RESUMES.map((r) => ligneQuestionnaire({ ...r, archive }))} />);
    expect(screen.getByText('Aucun questionnaire en cours : tous sont archivés.')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Questionnaires' })).toBeNull();
  });

  it('vide au premier usage : une invitation à créer le premier', () => {
    render(<ListeQuestionnaires lignes={[]} />);
    expect(screen.getByText('Créez votre premier questionnaire')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Questionnaires' })).toBeNull();
    // Une seule action : celle de l'état vide.
    expect(screen.getAllByRole('button', { name: 'Nouveau questionnaire' })).toHaveLength(1);
  });
});

describe('B1 · « Nouveau questionnaire »', () => {
  it('un titre, puis le brouillon de la première édition', async () => {
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const dialogue = ouvrirLaCreation();
    fireEvent.change(within(dialogue).getByLabelText('Titre'), { target: { value: 'Hygiène des mains' } });
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Créer et rédiger' }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/qualite/editions/e9'));
    const [url, options] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('/api/qualite/questionnaires');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({ titre: 'Hygiène des mains' });
  });

  it('deux envois dans le même lot : une seule création', async () => {
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const dialogue = ouvrirLaCreation();
    fireEvent.change(within(dialogue).getByLabelText('Titre'), { target: { value: 'Hygiène des mains' } });
    const formulaire = dialogue.querySelector('form')!;
    await act(async () => {
      formulaire.requestSubmit();
      formulaire.requestSubmit();
    });
    await waitFor(() => expect(pousser).toHaveBeenCalledTimes(1));
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it('sans titre : le refus du serveur, et le message sur le champ', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      reponse(422, {
        erreur: 'Le questionnaire ne peut pas être créé sans titre.',
        problemes: [{ champ: 'titre', message: 'Le titre est obligatoire.' }],
      }),
    );
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const dialogue = ouvrirLaCreation();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Créer et rédiger' }));
    expect(await within(dialogue).findByText('Le questionnaire ne peut pas être créé sans titre.')).toBeTruthy();
    expect(within(dialogue).getByText('Le titre est obligatoire.')).toBeTruthy();
    expect(pousser).not.toHaveBeenCalled();
    // On peut corriger et réessayer.
    expect((within(dialogue).getByRole('button', { name: 'Créer et rédiger' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('un refus de configuration : son motif entier, sans nom de variable', async () => {
    const motif =
      'Le questionnaire n’a pas été créé : la liste initiale des destinataires du rapport d’état, fixée dans la ' +
      'configuration du serveur, contient une adresse refusée. Prévenez l’administrateur technique ; une fois la ' +
      'configuration corrigée, créez de nouveau le questionnaire.';
    vi.mocked(fetch).mockResolvedValueOnce(reponse(409, { erreur: motif }));
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const dialogue = ouvrirLaCreation();
    fireEvent.change(within(dialogue).getByLabelText('Titre'), { target: { value: 'Hygiène' } });
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Créer et rédiger' }));
    expect(await within(dialogue).findByText(motif)).toBeTruthy();
    expect(dialogue.textContent).not.toMatch(/QUALITE_EMAILS|@/);
  });

  it('le réseau coupé : le dire, et laisser réessayer', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ListeQuestionnaires lignes={RESUMES.map(ligneQuestionnaire)} />);
    const dialogue = ouvrirLaCreation();
    fireEvent.change(within(dialogue).getByLabelText('Titre'), { target: { value: 'Hygiène' } });
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Créer et rédiger' }));
    expect(await within(dialogue).findByText(MESSAGE_CREATION_RESEAU)).toBeTruthy();
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Créer et rédiger' }));
    await waitFor(() => expect(pousser).toHaveBeenCalledWith('/qualite/editions/e9'));
    bruit.mockRestore();
  });
});
