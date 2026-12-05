import type { DecodedIdToken } from 'firebase-admin/auth';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { RequestCookies } from 'next/dist/server/web/spec-extension/cookies';
import { RequestCookiesAdapter } from 'next/dist/server/web/spec-extension/adapters/request-cookies';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContenuEdition } from '@/lib/questionnaires/modele';

import { fausseAuthAdmin } from '../aide/faux';

/**
 * Qui franchit les routes nouvelles de la qualité — l'effectif, le rapport
 * final et les destinataires du rapport d'état —, jugé par **la vraie garde** : `exigerQualite` et
 * `lireSession` de `session-serveur.ts`, sur un cookie scellé comme Next le
 * scelle. Seule la vérification Firebase du cookie est remplacée : elle rend
 * le jeton du cas, avec ses claims.
 *
 * `questionnaires-routes.test.ts` simule la garde elle-même ; ici, c'est elle
 * qu'on éprouve. Harry est administrateur **et** qualité : il passe. Noémie
 * est administratrice seule : 403, l'administration n'ouvre pas la qualité.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  claims: {} as Record<string, unknown>,
  email: 'justine@medere.fr',
  apres: [] as Array<Promise<unknown> | (() => unknown)>,
}));

// `after()` lève hors d'une requête servie par Next : le faux garde la tâche.
vi.mock(import('next/server'), async (original) => ({
  ...(await original()),
  after: (tache: Promise<unknown> | (() => unknown)) => {
    etat.apres.push(tache);
  },
}));

// L'envoi a ses propres tests : ici, rien ne part.
vi.mock(import('@/lib/serveur/envois'), async (original) => ({
  ...(await original()),
  envoyer: async () => 'envoye' as const,
}));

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
    RequestCookiesAdapter.seal(new RequestCookies(new Headers({ cookie: 'session_medere=cookie-de-test' }))),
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
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

const routeQuestionnaires = await import('@/app/api/qualite/questionnaires/route');
const routeEdition = await import('@/app/api/qualite/editions/[editionId]/route');
const routeOuvrir = await import('@/app/api/qualite/editions/[editionId]/ouvrir/route');
const routeClore = await import('@/app/api/qualite/editions/[editionId]/clore/route');
const routeEffectif = await import('@/app/api/qualite/editions/[editionId]/effectif/route');
const routeRapportFinal = await import('@/app/api/qualite/editions/[editionId]/rapport-final/route');
const routeDestinataires = await import('@/app/api/qualite/questionnaires/[questionnaireId]/destinataires/route');
const routeQuestionnaire = await import('@/app/api/qualite/questionnaires/[questionnaireId]/route');
const routeArchive = await import('@/app/api/qualite/questionnaires/[questionnaireId]/archive/route');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'questionnaires-routes-roles');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.apres = [];
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'envois', 'journalAudit']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

/** Justine, qualité seule. */
const JUSTINE = { email: 'justine@medere.fr', claims: { qualite: true, commercial: false } };
/** Harry : administrateur et qualité. */
const HARRY = { email: 'harry@medere.fr', claims: { admin: true, qualite: true, commercial: false } };
/** Noémie : administratrice seule. */
const NOEMIE = { email: 'noemie@medere.fr', claims: { admin: true, commercial: false } };

function connecte(personne: { email: string; claims: Record<string, unknown> }): void {
  etat.email = personne.email;
  etat.claims = personne.claims;
}

const URL_BASE = 'http://localhost/api/qualite';

function requete(chemin: string, corps?: unknown): Request {
  return new Request(`${URL_BASE}${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
}

const edition = (editionId: string) => ({ params: Promise.resolve({ editionId }) });

function contenuComplet(): ContenuEdition {
  return {
    titre: 'Hygiène des mains',
    description: '',
    questions: [
      {
        id: 'q1',
        type: 'vf',
        enonce: 'La friction remplace le lavage sur des mains souillées.',
        options: [
          { id: 'v', libelle: 'Vrai' },
          { id: 'f', libelle: 'Faux' },
        ],
        bonnesReponses: ['f'],
        explication: 'Des mains souillées se lavent.',
      },
    ],
    seuil: 90,
    plansAction: { reussite: 'Partager les repères en équipe.', consolidation: 'Relire le protocole.' },
    mail: { objet: 'Résultat', corps: 'Bonjour {prenom}, {score} %.' },
    mailRappel: { objet: 'Rappel', corps: 'Bonjour {prenom}, avant le {echeance}.' },
    mailRapport: { objet: 'Rapport : {questionnaire}', corps: 'Terminés : {termines} sur {concernes}.\n{lien}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

/** Une édition ouverte, préparée par Justine par les vraies routes. */
async function ouverte(): Promise<string> {
  connecte(JUSTINE);
  const cree = await routeQuestionnaires.POST(
    new Request(`${URL_BASE}/questionnaires`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ titre: 'Hygiène des mains' }),
    }),
  );
  expect(cree.status).toBe(201);
  const { editionId } = (await cree.json()) as { editionId: string };
  const enregistre = await routeEdition.PUT(
    new Request(`${URL_BASE}/editions/${editionId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contenu: contenuComplet(), versionLue: 1 }),
    }),
    edition(editionId),
  );
  expect(enregistre.status).toBe(200);
  const version: unknown = (await etat.base!.collection('editions').doc(editionId).get()).get('version');
  expect((await routeOuvrir.POST(requete(`/editions/${editionId}/ouvrir`, { versionLue: version }), edition(editionId))).status).toBe(200);
  return editionId;
}

/** Une édition close par Justine dont le rapport de clôture n'a pas pu s'établir, puis réparée. */
async function closeSansRapport(): Promise<string> {
  const editionId = await ouverte();
  const reference = etat.base!.collection('editions').doc(editionId);
  await reference.update({ effectifConcerne: null });
  const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await routeClore.POST(requete(`/editions/${editionId}/clore`), edition(editionId))).status).toBe(204);
  } finally {
    bruit.mockRestore();
  }
  // La donnée réparée, directement en base : une édition close ne se modifie plus par l'outil.
  await reference.update({ effectifConcerne: 12 });
  return editionId;
}

const modifierEffectif = (editionId: string) =>
  routeEffectif.POST(requete(`/editions/${editionId}/effectif`, { effectif: 15 }), edition(editionId));
const produireRapportFinal = (editionId: string) =>
  routeRapportFinal.POST(requete(`/editions/${editionId}/rapport-final`), edition(editionId));

describe('Les routes de l’effectif et du rapport final, jugées par la vraie garde', () => {
  it('Harry, administrateur et qualité, franchit les deux', async () => {
    const ouverteId = await ouverte();
    const closeId = await closeSansRapport();
    connecte(HARRY);

    const effectif = await modifierEffectif(ouverteId);
    expect(effectif.status).toBe(200);
    expect(await effectif.json()).toEqual({ effectifConcerne: 15 });
    const journal = await etat.base!.collection('journalAudit').where('action', '==', 'effectif').get();
    expect(journal.docs.map((entree) => entree.get('par'))).toEqual(['harry@medere.fr']);

    expect((await produireRapportFinal(closeId)).status).toBe(204);
    expect((await etat.base!.collection('envois').doc(`${closeId}_rapport_cloture`).get()).exists).toBe(true);
  });

  it('Noémie, administratrice seule, reçoit 403 sur les deux, et rien ne s’écrit', async () => {
    const ouverteId = await ouverte();
    const closeId = await closeSansRapport();
    etat.apres = [];
    connecte(NOEMIE);

    const effectif = await modifierEffectif(ouverteId);
    expect(effectif.status).toBe(403);
    expect(await effectif.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    const rapport = await produireRapportFinal(closeId);
    expect(rapport.status).toBe(403);
    expect(await rapport.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });

    expect((await etat.base!.collection('journalAudit').where('action', '==', 'effectif').get()).size).toBe(0);
    expect((await etat.base!.collection('editions').doc(ouverteId).get()).get('effectifConcerne')).toBe(12);
    expect((await etat.base!.collection('envois').doc(`${closeId}_rapport_cloture`).get()).exists).toBe(false);
    expect(etat.apres).toEqual([]);
  });
});

/** Un questionnaire créé par Justine par la vraie route. */
async function questionnaireCree(): Promise<string> {
  connecte(JUSTINE);
  const cree = await routeQuestionnaires.POST(
    new Request(`${URL_BASE}/questionnaires`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ titre: 'Hygiène des mains' }),
    }),
  );
  expect(cree.status).toBe(201);
  return ((await cree.json()) as { questionnaireId: string }).questionnaireId;
}

const modifierDestinataires = (questionnaireId: string, corps: unknown) =>
  routeDestinataires.POST(requete(`/questionnaires/${questionnaireId}/destinataires`, corps), {
    params: Promise.resolve({ questionnaireId }),
  });

describe('La route des destinataires du rapport d’état, jugée par la vraie garde', () => {
  it('Harry, administrateur et qualité, la franchit, et le journal le nomme', async () => {
    const questionnaireId = await questionnaireCree();
    connecte(HARRY);

    const reponse = await modifierDestinataires(questionnaireId, { adresses: ['direction@medere.fr'] });
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ destinatairesRapport: ['direction@medere.fr'] });
    const journal = await etat.base!.collection('journalAudit').where('action', '==', 'destinatairesRapport').get();
    expect(journal.docs.map((entree) => entree.get('par'))).toEqual(['harry@medere.fr']);
  });

  it('Noémie, administratrice seule, reçoit 403, avant tout 400 ou 422, et rien ne s’écrit', async () => {
    const questionnaireId = await questionnaireCree();
    connecte(NOEMIE);

    for (const corps of [{ adresses: ['direction@medere.fr'] }, { adresses: ['x@gmail.com'] }, { adresses: 'x' }, {}]) {
      const reponse = await modifierDestinataires(questionnaireId, corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }

    expect((await etat.base!.collection('journalAudit').where('action', '==', 'destinatairesRapport').get()).size).toBe(0);
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('destinatairesRapport')).toEqual([
      'justine@medere.fr',
      'harry@medere.fr',
      'dethie@medere.fr',
    ]);
  });
});

const supprimer = (questionnaireId: string) =>
  routeQuestionnaire.DELETE(
    new Request(`${URL_BASE}/questionnaires/${questionnaireId}`, { method: 'DELETE' }),
    { params: Promise.resolve({ questionnaireId }) },
  );

describe('La suppression d’un questionnaire, jugée par la vraie garde', () => {
  it('Noémie, administratrice seule, reçoit 403, et rien n’est supprimé', async () => {
    const questionnaireId = await questionnaireCree();
    connecte(NOEMIE);

    const reponse = await supprimer(questionnaireId);
    expect(reponse.status).toBe(403);
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).exists).toBe(true);
    expect((await etat.base!.collection('editions').get()).size).toBe(1);
  });

  it('Harry supprime un questionnaire jamais ouvert (204), et reçoit 409 sur un questionnaire dont une édition est ouverte', async () => {
    const jamaisOuvert = await questionnaireCree();
    connecte(HARRY);
    expect((await supprimer(jamaisOuvert)).status).toBe(204);
    expect((await etat.base!.collection('questionnaires').doc(jamaisOuvert).get()).exists).toBe(false);

    const editionId = await ouverte();
    const questionnaireId: unknown = (await etat.base!.collection('editions').doc(editionId).get()).get('questionnaireId');
    connecte(HARRY);
    const refus = await supprimer(String(questionnaireId));
    expect(refus.status).toBe(409);
    expect(await refus.json()).toEqual({
      erreur:
        'Ce questionnaire ne peut pas être supprimé : 1 de ses éditions a été ouverte. Une édition ouverte est la ' +
        'trace de ce qui a été diffusé, et elle porte les résultats des salariés qui y ont répondu : elle ne ' +
        's’efface pas.',
    });
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('statut')).toBe('ouverte');
  });
});

const archiver = (questionnaireId: string) =>
  routeArchive.POST(new Request(`${URL_BASE}/questionnaires/${questionnaireId}/archive`, { method: 'POST' }), {
    params: Promise.resolve({ questionnaireId }),
  });
const desarchiver = (questionnaireId: string) =>
  routeArchive.DELETE(new Request(`${URL_BASE}/questionnaires/${questionnaireId}/archive`, { method: 'DELETE' }), {
    params: Promise.resolve({ questionnaireId }),
  });

describe('L’archive d’un questionnaire, jugée par la vraie garde', () => {
  it('Noémie, administratrice seule, reçoit 403 dans les deux sens, et rien ne s’écrit', async () => {
    const questionnaireId = await questionnaireCree();
    connecte(NOEMIE);

    for (const reponse of [await archiver(questionnaireId), await desarchiver(questionnaireId)]) {
      expect(reponse.status).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('archive')).toBeUndefined();
    expect((await etat.base!.collection('journalAudit').where('action', 'in', ['archivage', 'desarchivage']).get()).size).toBe(0);
  });

  it('une édition ouverte : 409, qui la nomme et la porte ; close, Justine archive, Harry désarchive, le journal dit qui', async () => {
    const editionId = await ouverte();
    const questionnaireId = String((await etat.base!.collection('editions').doc(editionId).get()).get('questionnaireId'));

    connecte(JUSTINE);
    const refus = await archiver(questionnaireId);
    expect(refus.status).toBe(409);
    expect(await refus.json()).toEqual({
      erreur:
        'L’édition n° 1 est encore ouverte. Un questionnaire ne s’archive qu’une fois toutes ses éditions closes : ' +
        'clôturez-la depuis ses résultats, puis revenez archiver le questionnaire.',
      edition: { id: editionId, numero: 1 },
    });
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('archive')).toBeUndefined();

    expect((await routeClore.POST(requete(`/editions/${editionId}/clore`), edition(editionId))).status).toBe(204);
    const archive = await archiver(questionnaireId);
    expect(archive.status).toBe(200);
    expect(await archive.json()).toEqual({ archive: { leMs: expect.any(Number), par: 'justine@medere.fr' } });
    // Une seconde fois : refusé, le premier archivage fait foi.
    expect((await archiver(questionnaireId)).status).toBe(409);

    connecte(HARRY);
    expect((await desarchiver(questionnaireId)).status).toBe(204);
    expect((await desarchiver(questionnaireId)).status).toBe(409);
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('archive')).toBeNull();

    const journal = await etat.base!.collection('journalAudit').where('questionnaireId', '==', questionnaireId).get();
    const gestes = journal.docs
      .filter((entree) => ['archivage', 'desarchivage'].includes(String(entree.get('action'))))
      .map((entree) => ({ action: entree.get('action') as unknown, par: entree.get('par') as unknown }));
    expect(gestes.sort((a, b) => String(a.action).localeCompare(String(b.action)))).toEqual([
      { action: 'archivage', par: 'justine@medere.fr' },
      { action: 'desarchivage', par: 'harry@medere.fr' },
    ]);
    // Rien n'a été effacé : l'édition et ses traces sont là.
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('statut')).toBe('close');
  });
});
