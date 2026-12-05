// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, render, screen } from '@testing-library/react';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies';
import { RequestCookiesAdapter } from 'next/dist/server/web/spec-extension/adapters/request-cookies';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fausseAuthAdmin, fauxRouteur } from '../aide/faux';

/**
 * Qui entre dans l'espace qualité — la disposition `/qualite` **et** sa page
 * B1 —, jugé par **la vraie garde** : `accesQualite`, sur la vraie
 * `lireSession`, sur un cookie scellé comme Next le scelle. Seule la
 * vérification Firebase du cookie est remplacée : elle rend le jeton du cas,
 * avec ses claims. C'est la preuve des routes (`questionnaires-routes-roles`),
 * portée aux écrans.
 *
 * **C'est ici que se sépare Noémie des résultats d'un questionnaire sur les
 * violences sexistes.** Administratrice sans la qualité, elle reçoit l'écran
 * de refus : ni la coquille, ni le contenu de la page, et **la page ne lit
 * rien**. Une disposition qui remplace ses enfants ne les empêche pas de
 * s'exécuter (Next 16, « Layouts and auth checks ») : la page est donc
 * éprouvée elle aussi, à part.
 *
 * Ce test **tombe si la garde accepte `admin`** : remplacer, dans
 * `acces-qualite.ts`, `!session.qualite` par `!session.qualite && !session.admin`
 * fait échouer les deux cas de Noémie.
 */

const etat = vi.hoisted(() => ({
  claims: {} as Record<string, unknown>,
  email: 'justine@medere.fr',
  cookie: 'cookie-de-test' as string | null,
}));

const lister = vi.hoisted(() => vi.fn());

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: ['noemie@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'],
    adressesQualite: ['justine@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

vi.mock(import('next/headers'), async (original) => ({
  ...(await original()),
  cookies: async () =>
    RequestCookiesAdapter.seal(
      new RequestCookies(new Headers(etat.cookie ? { cookie: `session_medere=${etat.cookie}` } : {})),
    ),
}));

function jeton(): DecodedIdToken {
  const maintenant = Math.floor(Date.now() / 1000);
  const uid = `uid-${etat.email.split('@')[0]}`;
  return {
    aud: 'demo-medere-quiz',
    auth_time: maintenant,
    exp: maintenant + 14 * 24 * 60 * 60,
    iat: maintenant,
    iss: 'https://session.firebase.google.com/demo-medere-quiz',
    sub: uid,
    uid,
    email: etat.email,
    name: 'Prénom Nom',
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    ...etat.claims,
  };
}

vi.mock(import('@/lib/firebase/admin'), () => ({
  authAdmin: () => fausseAuthAdmin({ verifySessionCookie: async () => jeton() }),
  firestoreAdmin: () => {
    throw new Error('La base ne doit pas être lue par ce test.');
  },
}));

// La lecture elle-même a ses tests sur l'émulateur ; ici, on compte seulement
// qui l'atteint. La vraie fonction lève pour Noémie (`exigerQualite`) : le
// faux n'en dit rien, pour que seul le contrôle de la page soit éprouvé.
vi.mock(import('@/lib/serveur/questionnaires'), () => ({ listerQuestionnaires: lister }));

vi.mock(import('next/navigation'), () => ({
  usePathname: () => '/qualite',
  useRouter: () => fauxRouteur(),
}));

// L'écran de connexion charge le SDK du navigateur au clic : rien ne part ici.
vi.mock(import('@/lib/auth/connexion-client'), () => ({
  ErreurConnexion: class ErreurConnexion extends Error {},
  seConnecter: async () => ({ admin: false, qualite: false, commercial: false }),
  seDeconnecter: async () => {},
}));

const { default: DispositionQualite } = await import('@/app/qualite/(espace)/layout');
const { default: PageQualite } = await import('@/app/qualite/(espace)/page');

const RESULTATS_CONFIDENTIELS = 'Contenu réservé à la qualité';

/** Justine : qualité seule. */
const JUSTINE = { email: 'justine@medere.fr', claims: { qualite: true, commercial: false } };
/** Harry : administrateur et qualité. */
const HARRY = { email: 'harry@medere.fr', claims: { admin: true, qualite: true, commercial: false } };
/** Noémie : administratrice seule. */
const NOEMIE = { email: 'noemie@medere.fr', claims: { admin: true, commercial: false } };
/** Un commercial, venu par une adresse recopiée. */
const CAMILLE = { email: 'camille@medere.fr', claims: { commercial: true } };

function connecte(personne: { email: string; claims: Record<string, unknown> }): void {
  etat.cookie = 'cookie-de-test';
  etat.email = personne.email;
  etat.claims = personne.claims;
}

async function rendreDisposition() {
  return render(await DispositionQualite({ children: <p>{RESULTATS_CONFIDENTIELS}</p> }));
}

beforeEach(() => {
  lister.mockReset();
  lister.mockResolvedValue([
    {
      id: 'q1',
      titre: 'Violences sexistes et sexuelles au travail',
      editionCourante: { id: 'e1', numero: 2, statut: 'ouverte', titre: 'Violences sexistes et sexuelles au travail' },
      salariesAyantTermine: 14,
      envoisEnEchec: 1,
      envoisEnAttenteDeReprise: 0,
      destinatairesRapport: ['justine@medere.fr'],
      historiqueDestinataires: [],
    },
  ]);
});

afterEach(cleanup);

describe('La disposition /qualite', () => {
  it('Noémie, administratrice sans la qualité : l’écran de refus, ni la coquille ni le contenu', async () => {
    connecte(NOEMIE);
    const { container } = await rendreDisposition();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Cet espace ne vous est pas ouvert');
    expect(container.textContent).not.toContain(RESULTATS_CONFIDENTIELS);
    expect(screen.queryByRole('navigation')).toBeNull();
    // Le seul chemin offert : ses propres questionnaires.
    expect(screen.getByRole('link', { name: 'Voir mes questionnaires' }).getAttribute('href')).toBe('/questionnaires');
  });

  it('un commercial sans la qualité : le même refus', async () => {
    connecte(CAMILLE);
    const { container } = await rendreDisposition();
    expect(container.textContent).toContain('Cet espace ne vous est pas ouvert');
    expect(container.textContent).not.toContain(RESULTATS_CONFIDENTIELS);
  });

  it('Justine, qualité seule : la coquille de l’espace qualité, et le contenu', async () => {
    connecte(JUSTINE);
    const { container } = await rendreDisposition();
    expect(container.textContent).toContain(RESULTATS_CONFIDENTIELS);
    expect(container.textContent).toContain('Espace qualité');
    expect(container.textContent).not.toContain('Cet espace ne vous est pas ouvert');
    const sections = screen.getAllByRole('navigation', { name: 'Sections des questionnaires' })[0]!;
    expect([...sections.querySelectorAll('a')].map((lien) => [lien.textContent, lien.getAttribute('href')])).toEqual([
      ['Questionnaires', '/qualite'],
      ['Mes questionnaires', '/questionnaires'],
    ]);
    // Justine n'a pas le back-office : aucun passage vers lui.
    expect(container.textContent).not.toContain('Back-office pédagogique');
  });

  it('Harry, administrateur et qualité : il entre, avec le passage vers le back-office', async () => {
    connecte(HARRY);
    const { container } = await rendreDisposition();
    expect(container.textContent).toContain(RESULTATS_CONFIDENTIELS);
    expect(screen.getByRole('link', { name: 'Back-office pédagogique' }).getAttribute('href')).toBe('/admin/questions');
  });

  it('sans session : l’écran de connexion de l’espace qualité, sans le contenu', async () => {
    etat.cookie = null;
    const { container } = await rendreDisposition();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Espace qualité');
    expect(container.textContent).not.toContain(RESULTATS_CONFIDENTIELS);
  });
});

describe('La page B1, jugée à part de sa disposition', () => {
  it('Noémie : la page ne lit rien et ne rend rien', async () => {
    connecte(NOEMIE);
    expect(await PageQualite()).toBeNull();
    expect(lister).not.toHaveBeenCalled();
  });

  it('sans session : rien non plus', async () => {
    etat.cookie = null;
    expect(await PageQualite()).toBeNull();
    expect(lister).not.toHaveBeenCalled();
  });

  it('Justine : la liste est lue et rendue', async () => {
    connecte(JUSTINE);
    const { container } = render((await PageQualite())!);
    expect(lister).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Violences sexistes et sexuelles au travail');
    expect(container.textContent).toContain('14 salariés ont terminé');
    // Les destinataires du rapport, que la lecture rend aussi, ne descendent pas au navigateur.
    expect(container.innerHTML).not.toContain('justine@medere.fr');
  });

  it('Harry : la liste aussi', async () => {
    connecte(HARRY);
    expect(await PageQualite()).not.toBeNull();
    expect(lister).toHaveBeenCalledTimes(1);
  });
});

describe('Chaque page de l’espace qualité juge l’accès elle-même', () => {
  // B1, B2, B6 et B7, dans les groupes `(espace)` et `(impression)` : chacune juge
  // l'accès avant toute lecture, et `generateMetadata` aussi quand elle existe (B7).
  it('la première instruction de chaque page est `accesQualite()`, suivie du refus', () => {
    const pages: string[] = [];
    const parcourir = (dossier: string) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = join(dossier, nom);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (nom === 'page.tsx') pages.push(chemin.replace(/\\/g, '/'));
      }
    };
    parcourir('src/app/qualite');
    expect(pages).toHaveLength(4);

    for (const page of pages) {
      const code = readFileSync(page, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      const corps = /export\s+default\s+async\s+function\s+\w+\s*\([^)]*\)[^{]*\{\s*([^\r\n]*)\r?\n\s*([^\r\n]*)/.exec(code);
      expect(corps, page).not.toBeNull();
      expect(corps![1]!.trim(), page).toBe('const acces = await accesQualite();');
      expect(corps![2]!.trim(), page).toMatch(/^if \(acces\.statut !== 'ouvert'\) return /);
      const metadonnees = /export\s+async\s+function\s+generateMetadata\s*\([^)]*\)[^{]*\{\s*([^\r\n]*)\r?\n\s*([^\r\n]*)/.exec(code);
      if (code.includes('generateMetadata')) expect(metadonnees, `${page} (generateMetadata)`).not.toBeNull();
      if (metadonnees) {
        expect(metadonnees[1]!.trim(), `${page} (generateMetadata)`).toBe('const acces = await accesQualite();');
        expect(metadonnees[2]!.trim(), `${page} (generateMetadata)`).toMatch(/^if \(acces\.statut !== 'ouvert'\) return /);
      }
    }
  });
});
