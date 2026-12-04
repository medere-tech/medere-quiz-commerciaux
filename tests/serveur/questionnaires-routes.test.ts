import { createHash } from 'node:crypto';

import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * Les routes de l'éditeur, sur l'émulateur : de la requête HTTP à la base, par
 * le vrai module. Seule la session est simulée.
 *
 * Ce qu'on y éprouve, c'est la traduction : chaque refus nommé devient
 * `{ erreur, problemes? }` avec son statut, un corps mal formé un 400 avant
 * toute lecture — et une panne, elle, **remonte** au lieu de devenir un 409.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  qualite: true,
  // Les tâches confiées à `after()` par la route de clôture, et les envois qu'elles demandent.
  apres: [] as Array<Promise<unknown> | (() => unknown)>,
  envoyes: [] as string[],
}));

// `after()` lève hors d'une requête servie par Next : le faux garde la tâche,
// que le test exécute lui-même, comme Next le ferait une fois la réponse partie.
vi.mock(import('next/server'), async (original) => ({
  ...(await original()),
  after: (tache: Promise<unknown> | (() => unknown)) => {
    etat.apres.push(tache);
  },
}));

// L'envoi a ses propres tests (`envois.test.ts`) : ici, seulement lequel la route demande.
vi.mock(import('@/lib/serveur/envois'), async (original) => ({
  ...(await original()),
  envoyer: async (envoiId: string) => {
    etat.envoyes.push(envoiId);
    return 'envoye' as const;
  },
}));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    adressesQualite: ['justine@medere.fr'],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  const session = () => ({
    uid: 'uid-justine',
    email: 'justine@medere.fr',
    nom: 'Justine',
    admin: false,
    qualite: etat.qualite,
    commercial: false,
    renouvellementConseille: false,
  });
  return {
    ...vrai,
    lireSession: async () => session(),
    exigerSession: async () => session(),
    // La même règle que la vraie : le claim, ou `ErreurAcces` 403.
    exigerQualite: async () => {
      if (!etat.qualite) throw new vrai.ErreurAcces("Cet espace est réservé à l'équipe qualité.", 403);
      return session();
    },
  };
});

const routeQuestionnaires = await import('@/app/api/qualite/questionnaires/route');
const routeEdition = await import('@/app/api/qualite/editions/[editionId]/route');
const routeOuvrir = await import('@/app/api/qualite/editions/[editionId]/ouvrir/route');
const routeClore = await import('@/app/api/qualite/editions/[editionId]/clore/route');
const routeExport = await import('@/app/api/qualite/editions/[editionId]/export/route');
const routeNouvelleEdition = await import('@/app/api/qualite/questionnaires/[questionnaireId]/editions/route');
const routeEchange = await import('@/app/api/qualite/editions/[editionId]/suivis/[uid]/echange/route');
const routeEffectif = await import('@/app/api/qualite/editions/[editionId]/effectif/route');
const routeRapportFinal = await import('@/app/api/qualite/editions/[editionId]/rapport-final/route');
const routeDestinataires = await import('@/app/api/qualite/questionnaires/[questionnaireId]/destinataires/route');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'questionnaires-routes');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.qualite = true;
  etat.apres = [];
  etat.envoyes = [];
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'envois', 'journalAudit']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

const URL_BASE = 'http://localhost/api/qualite';

function requete(chemin: string, methode: string, corps?: unknown): Request {
  return new Request(`${URL_BASE}${chemin}`, {
    method: methode,
    headers: { 'content-type': 'application/json' },
    body: corps === undefined ? undefined : typeof corps === 'string' ? corps : JSON.stringify(corps),
  });
}

const edition = (editionId: string) => ({ params: Promise.resolve({ editionId }) });
const questionnaire = (questionnaireId: string) => ({ params: Promise.resolve({ questionnaireId }) });

function contenuComplet(titre = 'Hygiène des mains'): ContenuEdition {
  return {
    titre,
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

/** Un questionnaire créé par la route, et son édition n° 1. */
async function creer(titre = 'Hygiène des mains'): Promise<{ questionnaireId: string; editionId: string }> {
  const reponse = await routeQuestionnaires.POST(requete('/questionnaires', 'POST', { titre }));
  expect(reponse.status).toBe(201);
  return (await reponse.json()) as { questionnaireId: string; editionId: string };
}

async function enregistrer(editionId: string, contenu: unknown, versionLue: unknown): Promise<Response> {
  return routeEdition.PUT(requete(`/editions/${editionId}`, 'PUT', { contenu, versionLue }), edition(editionId));
}

/** Ouvre avec la version en base, sauf version précisée : l'auteur a relu la dernière. */
async function ouvrir(editionId: string, versionLue?: unknown): Promise<Response> {
  const version: unknown =
    versionLue === undefined
      ? (await etat.base!.collection('editions').doc(editionId).get()).get('version')
      : versionLue;
  return routeOuvrir.POST(
    requete(`/editions/${editionId}/ouvrir`, 'POST', { versionLue: version }),
    edition(editionId),
  );
}

describe('/api/qualite/questionnaires', () => {
  it('POST crée, GET liste', async () => {
    const { questionnaireId, editionId } = await creer();

    const reponse = await routeQuestionnaires.GET();
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({
      questionnaires: [
        {
          id: questionnaireId,
          titre: 'Hygiène des mains',
          editionCourante: { id: editionId, numero: 1, statut: 'brouillon', titre: 'Hygiène des mains' },
          salariesAyantTermine: 0,
          envoisEnEchec: 0,
          envoisEnAttenteDeReprise: 0,
          destinatairesRapport: ['justine@medere.fr'],
          historiqueDestinataires: [],
          archive: null,
        },
      ],
    });
  });

  it('POST : 400 sur un corps illisible ou sans titre', async () => {
    for (const corps of ['pas du json', { autre: 'x' }, { titre: 12 }]) {
      const reponse = await routeQuestionnaires.POST(requete('/questionnaires', 'POST', corps));
      expect(reponse.status).toBe(400);
      expect(await reponse.json()).toEqual({ erreur: 'Requête illisible.' });
    }
  });

  it('POST : 422 sur un titre vide, avec le problème', async () => {
    const reponse = await routeQuestionnaires.POST(requete('/questionnaires', 'POST', { titre: '  ' }));
    expect(reponse.status).toBe(422);
    expect(await reponse.json()).toMatchObject({ problemes: [{ champ: 'titre' }] });
  });

  it('403 sans le rôle qualité, sur GET comme sur POST', async () => {
    etat.qualite = false;
    const liste = await routeQuestionnaires.GET();
    expect(liste.status).toBe(403);
    expect(await liste.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });

    const creation = await routeQuestionnaires.POST(requete('/questionnaires', 'POST', { titre: 'x' }));
    expect(creation.status).toBe(403);
    expect((await etat.base!.collection('questionnaires').get()).size).toBe(0);
  });
});

describe('Le rôle se juge avant la forme du corps', () => {
  it('sans le rôle qualité, un corps mal formé reçoit 403, pas 400', async () => {
    const { editionId } = await creer();
    etat.qualite = false;

    const reponses = [
      await routeQuestionnaires.POST(requete('/questionnaires', 'POST', 'pas du json')),
      await routeQuestionnaires.POST(requete('/questionnaires', 'POST', { titre: 12 })),
      await routeEdition.PUT(requete(`/editions/${editionId}`, 'PUT', '{'), edition(editionId)),
      await enregistrer(editionId, { seuil: 'x' }, 'x'),
      await routeOuvrir.POST(requete(`/editions/${editionId}/ouvrir`, 'POST', '{'), edition(editionId)),
    ];
    for (const reponse of reponses) {
      expect(reponse.status).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }
  });
});

describe('Un identifiant d’adresse qui sortirait du document visé', () => {
  it('rend 404, encodé ou décodé', async () => {
    const { editionId, questionnaireId } = await creer();
    for (const detourne of [`${editionId}%2Fpassations%2Fuid`, `${editionId}/passations/uid`]) {
      const chemin = `/editions/${encodeURIComponent(detourne)}`;
      expect((await routeEdition.GET(requete(chemin, 'GET'), edition(detourne))).status).toBe(404);
      expect((await enregistrer(detourne, contenuComplet(), 1)).status).toBe(404);
      expect((await routeEdition.DELETE(requete(chemin, 'DELETE'), edition(detourne))).status).toBe(404);
      expect((await ouvrir(detourne, 1)).status).toBe(404);
      expect((await routeClore.POST(requete(`${chemin}/clore`, 'POST'), edition(detourne))).status).toBe(404);
    }
    const nouvelle = await routeNouvelleEdition.POST(
      requete(`/questionnaires/${questionnaireId}%2Fx/editions`, 'POST'),
      questionnaire(`${questionnaireId}/x`),
    );
    expect(nouvelle.status).toBe(404);
    // Rien n'a été écrit à côté de l'édition.
    expect((await etat.base!.collection('editions').doc(editionId).collection('passations').get()).size).toBe(0);
  });
});

describe('/api/qualite/editions/[editionId]', () => {
  it('GET rend l’édition, 404 si elle n’existe pas', async () => {
    const { editionId } = await creer();

    const reponse = await routeEdition.GET(requete(`/editions/${editionId}`, 'GET'), edition(editionId));
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toMatchObject({ edition: { id: editionId, numero: 1, version: 1 } });

    const absente = await routeEdition.GET(requete('/editions/absente', 'GET'), edition('absente'));
    expect(absente.status).toBe(404);
  });

  it('PUT enregistre et rend la version suivante', async () => {
    const { editionId } = await creer();
    const reponse = await enregistrer(editionId, contenuComplet(), 1);
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ version: 2 });
  });

  it('PUT : 400 sur un contenu mal formé, sans rien écrire', async () => {
    const { editionId } = await creer();
    const malFormes = [
      [{ ...contenuComplet(), seuil: '90' }, 1],
      [{ ...contenuComplet(), questions: [{ id: 'q1' }] }, 1],
      [contenuComplet(), '1'],
      [contenuComplet(), 1.5],
    ];
    for (const [contenu, versionLue] of malFormes) {
      expect((await enregistrer(editionId, contenu, versionLue)).status).toBe(400);
    }
    const illisible = await routeEdition.PUT(requete(`/editions/${editionId}`, 'PUT', '{'), edition(editionId));
    expect(illisible.status).toBe(400);
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('version')).toBe(1);
  });

  it('PUT : les clés inconnues ne s’écrivent pas', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, { ...contenuComplet(), statut: 'ouverte', intrus: true }, 1);
    const document = await etat.base!.collection('editions').doc(editionId).get();
    expect(document.get('statut')).toBe('brouillon');
    expect(document.get('intrus')).toBeUndefined();
  });

  it('PUT : 409 sur une version périmée, 409 sur une édition ouverte, 404 sur une absente', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);

    const conflit = await enregistrer(editionId, contenuComplet('Autre'), 1);
    expect(conflit.status).toBe(409);
    expect(await conflit.json()).toEqual({
      erreur:
        'Ce brouillon a été enregistré depuis une autre fenêtre ouverte avec votre compte pendant que vous le ' +
        "modifiiez. Votre enregistrement n'a pas été fait, pour ne pas écraser le sien.",
    });

    expect((await ouvrir(editionId)).status).toBe(200);
    const ouverte = await enregistrer(editionId, contenuComplet('Autre'), 3);
    expect(ouverte.status).toBe(409);

    expect((await enregistrer('absente', contenuComplet(), 1)).status).toBe(404);
  });

  it('DELETE supprime un brouillon (204), refuse une édition ouverte (409)', async () => {
    const { editionId } = await creer();
    const suppression = await routeEdition.DELETE(requete(`/editions/${editionId}`, 'DELETE'), edition(editionId));
    expect(suppression.status).toBe(204);

    const { editionId: autre } = await creer('Autre');
    await enregistrer(autre, contenuComplet(), 1);
    await ouvrir(autre);
    const refus = await routeEdition.DELETE(requete(`/editions/${autre}`, 'DELETE'), edition(autre));
    expect(refus.status).toBe(409);
  });

  it('une panne remonte : elle ne devient pas un refus', async () => {
    // Un document que le module n'a pas écrit : un statut inconnu.
    await etat.base!.collection('editions').doc('abimee').set({ questionnaireId: 'q', numero: 1, statut: 'publiee' });
    await expect(routeEdition.GET(requete('/editions/abimee', 'GET'), edition('abimee'))).rejects.toThrow(
      'statut inconnu',
    );
    await expect(enregistrer('abimee', contenuComplet(), 1)).rejects.toThrow('statut inconnu');
  });
});

describe('/api/qualite/editions/[editionId]/ouvrir', () => {
  it('rend l’empreinte', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);

    const reponse = await ouvrir(editionId);
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ empreinte: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it('422 avec les problèmes sur un contenu incomplet', async () => {
    const { editionId } = await creer();
    const reponse = await ouvrir(editionId);
    expect(reponse.status).toBe(422);
    const corps = (await reponse.json()) as { erreur: string; problemes: { champ: string }[] };
    expect(corps.erreur).toBeTruthy();
    expect(corps.problemes.map((probleme) => probleme.champ)).toContain('questions');
  });

  it('409 quand une autre édition du questionnaire est ouverte', async () => {
    const { questionnaireId, editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    const nouvelle = await routeNouvelleEdition.POST(
      requete(`/questionnaires/${questionnaireId}/editions`, 'POST'),
      questionnaire(questionnaireId),
    );
    const { editionId: seconde } = (await nouvelle.json()) as { editionId: string };

    const reponse = await ouvrir(seconde);
    expect(reponse.status).toBe(409);
    expect(((await reponse.json()) as { erreur: string }).erreur).toMatch(/n° 1 .* encore ouverte/);
  });

  it('409 sur une version relue périmée, 400 sans version', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);

    const perimee = await ouvrir(editionId, 1);
    expect(perimee.status).toBe(409);
    expect(await perimee.json()).toEqual({
      erreur: "Ce brouillon a été modifié depuis que vous l'avez relu. Relisez-le avant de l'ouvrir.",
    });
    expect((await ouvrir(editionId, null)).status).toBe(400);
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('statut')).toBe('brouillon');
  });

  it('403 sans le rôle qualité', async () => {
    const { editionId } = await creer();
    etat.qualite = false;
    expect((await ouvrir(editionId, 1)).status).toBe(403);
  });
});

describe('/api/qualite/editions/[editionId]/clore', () => {
  it('clôt une édition ouverte (204), refuse de la clore deux fois (409)', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);

    const clore = () => routeClore.POST(requete(`/editions/${editionId}/clore`, 'POST'), edition(editionId));
    expect((await clore()).status).toBe(204);
    expect((await clore()).status).toBe(409);
  });

  it('confie à after() l’envoi du rapport d’état de la clôture, une fois', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);

    const clore = () => routeClore.POST(requete(`/editions/${editionId}/clore`, 'POST'), edition(editionId));
    expect((await clore()).status).toBe(204);
    // Rien ne part avant la réponse : la tâche attend d'être exécutée.
    expect(etat.envoyes).toEqual([]);
    expect((await clore()).status).toBe(409);
    expect(etat.apres).toHaveLength(1);

    const tache = etat.apres[0]!;
    await (typeof tache === 'function' ? tache() : tache);
    expect(etat.envoyes).toEqual([`${editionId}_rapport_cloture`]);
    const rapport = await etat.base!.collection('envois').doc(`${editionId}_rapport_cloture`).get();
    expect(rapport.get('type')).toBe('rapport');
    expect(rapport.get('statut')).toBe('aEnvoyer');
  });

  it('404 sur une édition absente', async () => {
    const reponse = await routeClore.POST(requete('/editions/absente/clore', 'POST'), edition('absente'));
    expect(reponse.status).toBe(404);
  });
});

describe('/api/qualite/editions/[editionId]/effectif', () => {
  const modifier = (editionId: string, corps: unknown) =>
    routeEffectif.POST(requete(`/editions/${editionId}/effectif`, 'POST', corps), edition(editionId));
  const gestes = async () => (await etat.base!.collection('journalAudit').where('action', '==', 'effectif').get()).size;

  async function ouverte(): Promise<string> {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    return editionId;
  }

  it('modifie (200, avec l’effectif en place) et journalise ; la même valeur rend 200 sans rien écrire', async () => {
    const editionId = await ouverte();

    const reponse = await modifier(editionId, { effectif: 15 });
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ effectifConcerne: 15 });
    const encore = await modifier(editionId, { effectif: 15 });
    expect(encore.status).toBe(200);
    expect(await encore.json()).toEqual({ effectifConcerne: 15 });
    expect(await gestes()).toBe(1);
  });

  it('400 sur un corps illisible ou sans effectif numérique, 422 sur 0 ou un non-entier, sans rien écrire', async () => {
    const editionId = await ouverte();
    for (const corps of ['{', {}, { effectif: 'douze' }, { effectif: null }, [15]]) {
      const reponse = await modifier(editionId, corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(400);
      expect(await reponse.json()).toEqual({ erreur: 'Requête illisible.' });
    }
    for (const effectif of [0, -1, 2.5]) {
      const reponse = await modifier(editionId, { effectif });
      expect(reponse.status, String(effectif)).toBe(422);
      expect(((await reponse.json()) as { problemes: { champ: string }[] }).problemes).toEqual([
        expect.objectContaining({ champ: 'effectifConcerne' }),
      ]);
    }
    expect(await gestes()).toBe(0);
  });

  it('403 sans le rôle qualité, même sur un corps mal formé : le rôle se juge avant la forme', async () => {
    const editionId = await ouverte();
    etat.qualite = false;
    for (const corps of ['{', {}, { effectif: 'douze' }, { effectif: 0 }, { effectif: 15 }]) {
      const reponse = await modifier(editionId, corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }
    expect((await modifier('a%2Fb', '{')).status).toBe(403);
    expect(await gestes()).toBe(0);
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('effectifConcerne')).toBe(12);
  });

  it('409 sur une édition close ou un brouillon, 404 sur une édition absente', async () => {
    const brouillon = await creer('Brouillon');
    expect((await modifier(brouillon.editionId, { effectif: 15 })).status).toBe(409);
    const editionId = await ouverte();
    await routeClore.POST(requete(`/editions/${editionId}/clore`, 'POST'), edition(editionId));
    expect((await modifier(editionId, { effectif: 15 })).status).toBe(409);
    expect((await modifier('absente', { effectif: 15 })).status).toBe(404);
    expect(await gestes()).toBe(0);
  });
});

describe('/api/qualite/questionnaires/[questionnaireId]/destinataires', () => {
  const modifier = (questionnaireId: string, corps: unknown) =>
    routeDestinataires.POST(
      requete(`/questionnaires/${questionnaireId}/destinataires`, 'POST', corps),
      questionnaire(questionnaireId),
    );
  const gestes = async () =>
    (await etat.base!.collection('journalAudit').where('action', '==', 'destinatairesRapport').get()).size;
  const enBase = async (questionnaireId: string) =>
    (await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('destinatairesRapport') as unknown;

  it('modifie (200, avec la liste en place) et journalise ; la même liste rend 200 sans rien écrire', async () => {
    const { questionnaireId } = await creer();

    const reponse = await modifier(questionnaireId, { adresses: ['Direction@medere.fr', 'justine@medere.fr'] });
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ destinatairesRapport: ['direction@medere.fr', 'justine@medere.fr'] });
    const encore = await modifier(questionnaireId, { adresses: ['justine@medere.fr', 'direction@medere.fr'] });
    expect(encore.status).toBe(200);
    expect(await encore.json()).toEqual({ destinatairesRapport: ['direction@medere.fr', 'justine@medere.fr'] });
    expect(await gestes()).toBe(1);
  });

  it('422 sur une adresse hors domaine, mal formée ou vide, ou une liste vide ; 400 sur un corps mal formé ; rien d’écrit', async () => {
    const { questionnaireId } = await creer();
    for (const adresses of [['justine@medere.fr', 'x@gmail.com'], ['justine@'], [''], []]) {
      const reponse = await modifier(questionnaireId, { adresses });
      expect(reponse.status, JSON.stringify(adresses)).toBe(422);
      const corps = (await reponse.json()) as { erreur: string; problemes: { champ: string; message: string }[] };
      expect(corps.erreur).toBe("Les destinataires du rapport d'état n'ont pas été modifiés.");
      expect(corps.problemes).toEqual([
        { champ: 'destinatairesRapport', message: expect.stringContaining('du domaine medere.fr') },
      ]);
    }
    const horsDomaine = await modifier(questionnaireId, { adresses: ['x@gmail.com'] });
    expect(((await horsDomaine.json()) as { problemes: { message: string }[] }).problemes[0]!.message).toBe(
      'L\'adresse « x@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées.',
    );
    for (const corps of ['{', {}, { adresses: 'justine@medere.fr' }, { adresses: [1] }, [['justine@medere.fr']]]) {
      const reponse = await modifier(questionnaireId, corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(400);
      expect(await reponse.json()).toEqual({ erreur: 'Requête illisible.' });
    }
    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr']);
    expect(await gestes()).toBe(0);
  });

  it('403 sans le rôle qualité, même sur un corps mal formé : le rôle se juge avant la forme', async () => {
    const { questionnaireId } = await creer();
    etat.qualite = false;
    for (const corps of ['{', {}, { adresses: [] }, { adresses: ['x@gmail.com'] }, { adresses: ['harry@medere.fr'] }]) {
      const reponse = await modifier(questionnaireId, corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }
    expect((await modifier('a%2Fb', '{')).status).toBe(403);
    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr']);
    expect(await gestes()).toBe(0);
  });

  it('404 sur un questionnaire absent', async () => {
    expect((await modifier('absent', { adresses: ['justine@medere.fr'] })).status).toBe(404);
  });
});

describe('/api/qualite/editions/[editionId]/rapport-final', () => {
  const produire = (editionId: string) =>
    routeRapportFinal.POST(requete(`/editions/${editionId}/rapport-final`, 'POST'), edition(editionId));

  /** Une édition close dont le rapport de clôture n'a pas pu s'établir : l'effectif manquait. */
  async function closeSansRapport(): Promise<string> {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    const reference = etat.base!.collection('editions').doc(editionId);
    await reference.update({ effectifConcerne: null });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await routeClore.POST(requete(`/editions/${editionId}/clore`, 'POST'), edition(editionId))).status).toBe(204);
    } finally {
      bruit.mockRestore();
    }
    // Rien à confier : le rapport n'existe pas.
    expect(etat.apres).toEqual([]);
    return editionId;
  }

  it('produit le rapport (204) et en confie l’envoi à after(), une fois ; 409 au second appel', async () => {
    const editionId = await closeSansRapport();
    // La donnée réparée, directement en base : une édition close ne se modifie plus par l'outil.
    await etat.base!.collection('editions').doc(editionId).update({ effectifConcerne: 12 });

    expect((await produire(editionId)).status).toBe(204);
    expect(etat.envoyes).toEqual([]);
    const second = await produire(editionId);
    expect(second.status).toBe(409);
    expect(((await second.json()) as { erreur: string }).erreur).toMatch(/^Le rapport final existe déjà/);
    expect(etat.apres).toHaveLength(1);

    const tache = etat.apres[0]!;
    await (typeof tache === 'function' ? tache() : tache);
    expect(etat.envoyes).toEqual([`${editionId}_rapport_cloture`]);
  });

  it('409 tant que la donnée est illisible, avec un motif, et rien à confier', async () => {
    const editionId = await closeSansRapport();
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    let reponse: Response;
    try {
      reponse = await produire(editionId);
    } finally {
      bruit.mockRestore();
    }
    expect(reponse.status).toBe(409);
    expect(await reponse.json()).toEqual({
      erreur: "Le rapport final ne peut toujours pas être établi. L'édition n'a pas d'effectif concerné.",
    });
    expect(etat.apres).toEqual([]);
  });

  it('409 sur une édition ouverte, 404 sur une absente, 403 sans la qualité, et rien à confier', async () => {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    expect((await produire(editionId)).status).toBe(409);
    expect((await produire('absente')).status).toBe(404);
    etat.qualite = false;
    const refus = await produire(editionId);
    expect(refus.status).toBe(403);
    expect(await refus.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    expect(etat.apres).toEqual([]);
  });
});

describe('/api/qualite/questionnaires/[questionnaireId]/editions', () => {
  it('crée l’édition suivante (201), 404 sur un questionnaire absent', async () => {
    const { questionnaireId } = await creer();
    const reponse = await routeNouvelleEdition.POST(
      requete(`/questionnaires/${questionnaireId}/editions`, 'POST'),
      questionnaire(questionnaireId),
    );
    expect(reponse.status).toBe(201);
    const { editionId } = (await reponse.json()) as { editionId: string };
    expect((await etat.base!.collection('editions').doc(editionId).get()).get('numero')).toBe(2);

    const absent = await routeNouvelleEdition.POST(
      requete('/questionnaires/absent/editions', 'POST'),
      questionnaire('absent'),
    );
    expect(absent.status).toBe(404);
  });
});

describe('/api/qualite/editions/[editionId]/export', () => {
  it('rend le CSV en pièce jointe, nommé d’après le titre, sans mise en cache, et journalise', async () => {
    const { editionId } = await creer('Hygiène des mains');
    await enregistrer(editionId, contenuComplet('Hygiène des mains'), 1);
    await ouvrir(editionId);

    const reponse = await routeExport.GET(requete(`/editions/${editionId}/export`, 'GET'), edition(editionId));

    expect(reponse.status).toBe(200);
    expect(reponse.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(reponse.headers.get('cache-control')).toBe('no-store');
    const disposition = reponse.headers.get('content-disposition') ?? '';
    expect(disposition).toMatch(/^attachment; filename="hygiene-des-mains-edition-1-[0-9]{4}-[0-9]{2}-[0-9]{2}[.]csv"$/);
    // `text()` avalerait le BOM : on lit les octets.
    const octets = new Uint8Array(await reponse.arrayBuffer());
    expect([...octets.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [provenance, entetes] = new TextDecoder('utf-8', { ignoreBOM: true }).decode(octets).slice(1).split('\r\n');
    expect(provenance).toMatch(/^Résultats nominatifs du questionnaire de conformité « Hygiène des mains », édition n° 1,/);
    expect(entetes).toMatch(/^Nom;Adresse;/);

    const journal = await etat.base!.collection('journalAudit').where('action', '==', 'export').get();
    expect(journal.size).toBe(1);

    // L'empreinte annoncée est celle des octets reçus, et celle que le journal a inscrite.
    const empreinte = createHash('sha256').update(octets).digest('hex');
    expect(reponse.headers.get('x-empreinte-fichier')).toBe(empreinte);
    expect(journal.docs[0]?.get('details.empreinteFichier')).toBe(empreinte);
  });

  it('409 pour un brouillon, 404 pour une édition absente, 403 sans la qualité, et rien de journalisé', async () => {
    const { editionId } = await creer();
    expect((await routeExport.GET(requete(`/editions/${editionId}/export`, 'GET'), edition(editionId))).status).toBe(409);
    expect((await routeExport.GET(requete('/editions/absente/export', 'GET'), edition('absente'))).status).toBe(404);

    etat.qualite = false;
    expect((await routeExport.GET(requete(`/editions/${editionId}/export`, 'GET'), edition(editionId))).status).toBe(403);
    expect((await etat.base!.collection('journalAudit').get()).size).toBe(0);
  });
});

describe('/api/qualite/editions/[editionId]/suivis/[uid]/echange', () => {
  const suivi = (editionId: string, uid: string) => ({ params: Promise.resolve({ editionId, uid }) });
  const marquer = (editionId: string, uid: string, corps: unknown) =>
    routeEchange.POST(requete(`/editions/${editionId}/suivis/${uid}/echange`, 'POST', corps), suivi(editionId, uid));

  /** Une édition ouverte, où Carla a échoué sa tentative 1 et Alice a réussi la sienne. */
  async function avecUnEchec(): Promise<string> {
    const { editionId } = await creer();
    await enregistrer(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    const passations = etat.base!.collection('editions').doc(editionId).collection('passations');
    await passations.doc('carla_1').set({ uid: 'carla', numero: 1, statut: 'terminee', reussi: false });
    await passations.doc('alice_1').set({ uid: 'alice', numero: 1, statut: 'terminee', reussi: true });
    return editionId;
  }

  const gestes = async () => (await etat.base!.collection('journalAudit').where('action', '==', 'echange').get()).size;

  it('coche et décoche (200, avec l’état en place), chaque geste au journal', async () => {
    const editionId = await avecUnEchec();

    const coche = await marquer(editionId, 'carla', { fait: true });
    expect(coche.status).toBe(200);
    const suiviCarla = etat.base!.collection('editions').doc(editionId).collection('suivis').doc('carla');
    const enBase = await suiviCarla.get();
    expect(enBase.get('echangePar')).toBe('justine@medere.fr');
    expect(await coche.json()).toEqual({
      echangeFaitLe: (enBase.get('echangeFaitLe') as Timestamp).toMillis(),
      echangePar: 'justine@medere.fr',
    });

    // Recocher ne change rien, mais dit toujours qui a coché, et quand.
    const encore = await marquer(editionId, 'carla', { fait: true });
    expect(encore.status).toBe(200);
    expect((await encore.json()) as unknown).toMatchObject({ echangePar: 'justine@medere.fr' });

    const decoche = await marquer(editionId, 'carla', { fait: false });
    expect(decoche.status).toBe(200);
    expect(await decoche.json()).toEqual({ echangeFaitLe: null, echangePar: null });
    expect((await suiviCarla.get()).data()).toEqual({ echangeFaitLe: null, echangePar: null });
    expect(await gestes()).toBe(2);
  });

  it('400 sur un corps illisible ou sans `fait` booléen, sans rien écrire', async () => {
    const editionId = await avecUnEchec();
    for (const corps of ['{', {}, { fait: 'oui' }, { fait: 1 }, [true]]) {
      const reponse = await marquer(editionId, 'carla', corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(400);
      expect(await reponse.json()).toEqual({ erreur: 'Requête illisible.' });
    }
    expect(await gestes()).toBe(0);
  });

  it('403 sans le rôle qualité, même sur un corps mal formé : le rôle se juge avant la forme', async () => {
    const editionId = await avecUnEchec();
    etat.qualite = false;
    for (const corps of ['{', {}, { fait: 'oui' }, { fait: true }]) {
      const reponse = await marquer(editionId, 'carla', corps);
      expect(reponse.status, JSON.stringify(corps)).toBe(403);
      expect(await reponse.json()).toEqual({ erreur: "Cet espace est réservé à l'équipe qualité." });
    }
    expect((await marquer('a%2Fb', 'x%2Fy', '{')).status).toBe(403);
    expect(await gestes()).toBe(0);
  });

  it('409 sans tentative échouée, 404 sur une édition absente ou un identifiant impossible', async () => {
    const editionId = await avecUnEchec();

    const reussi = await marquer(editionId, 'alice', { fait: true });
    expect(reussi.status).toBe(409);
    expect(((await reussi.json()) as { erreur: string }).erreur).toMatch(/ne se coche qu'après un échec/);
    expect((await marquer(editionId, 'inconnu', { fait: true })).status).toBe(409);

    expect((await marquer('absente', 'carla', { fait: true })).status).toBe(404);
    const detourne = await routeEchange.POST(
      requete(`/editions/${editionId}/suivis/carla%2Fx/echange`, 'POST', { fait: true }),
      suivi(editionId, 'carla/x'),
    );
    expect(detourne.status).toBe(404);
    expect(await gestes()).toBe(0);
  });
});
