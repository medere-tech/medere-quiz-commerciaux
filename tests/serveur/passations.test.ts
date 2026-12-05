import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { empreinteDe } from '@/lib/questionnaires/empreinte';
import { dateDuMail } from '@/lib/questionnaires/mail';
import type { ContenuEdition } from '@/lib/questionnaires/modele';
import { ajouterJoursParis } from '@/lib/questionnaires/rattrapage';

/**
 * La passation d'un questionnaire, côté serveur, sur l'émulateur : le module et
 * ses routes, par les vraies transactions. Seule la session est simulée —
 * c'est l'entrée du module, pas le monde qu'il interroge.
 *
 * Les éditions sont posées directement dans la base, telles que l'éditeur les
 * laisse à l'ouverture : la passation ne passe pas par `exigerQualite`, ses
 * tests non plus.
 */

type SessionDeTest = { uid: string; email: string; nom: string };

/**
 * L'échéance de §13.3 : quinze jours du calendrier de Paris, à la même heure
 * locale. Ces tests datent leurs tentatives par rapport à maintenant : une
 * addition de 15 × 24 h tomberait à faux dès qu'un changement d'heure se glisse
 * entre les deux. La règle, valeurs écrites en dur, est éprouvée par
 * `tests/questionnaires/rattrapage.test.ts`.
 */
const quinzeJoursApres = (ms: number) => ajouterJoursParis(ms, 15);

const CAMILLE: SessionDeTest = { uid: 'uid-camille', email: 'camille.durand@medere.fr', nom: 'Camille Durand' };
const BRUNO: SessionDeTest = { uid: 'uid-bruno', email: 'bruno@medere.fr', nom: 'Bruno Martin' };

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  session: null as { uid: string; email: string; nom: string } | null,
  // Les tâches confiées à `after()` par la route, et les envois qu'elles demandent.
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

// L'envoi a ses propres tests (`envois.test.ts`) : ici, on vérifie seulement
// que la route le demande, et pour quel envoi.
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
    adressesQualite: [],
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

// Un salarié du domaine, sans aucun rôle : c'est tout ce que la passation exige.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  const session = () =>
    etat.session && {
      ...etat.session,
      admin: false,
      qualite: false,
      commercial: false,
      renouvellementConseille: false,
    };
  return {
    ...vrai,
    lireSession: async () => session(),
    // La même règle que la vraie : pas de session, `ErreurAcces` 401.
    exigerSession: async () => {
      const courante = session();
      if (!courante) throw new vrai.ErreurAcces('Vous devez être connecté pour accéder à cette page.', 401);
      return courante;
    },
    exigerQualite: async () => {
      throw new Error('La passation ne doit jamais exiger la qualité.');
    },
  };
});

const { commencer, editionsOuvertesPourMoi, lirePassation, repondre, terminer } = await import(
  '@/lib/serveur/passations'
);
const { ErreurDejaTerminee, ErreurEnvoiResiduel, ErreurEtat, ErreurIntrouvable, ErreurRequete, ErreurValidation } = await import(
  '@/lib/serveur/erreurs-questionnaires'
);
const routeCommencer = await import('@/app/api/questionnaires/[editionId]/commencer/route');
const routeReponse = await import('@/app/api/questionnaires/[editionId]/reponse/route');
const routeTerminer = await import('@/app/api/questionnaires/[editionId]/terminer/route');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'passations');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.session = CAMILLE;
  etat.apres = [];
  etat.envoyes = [];
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'envois']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

/** Le plan de réussite de Justine (§13.11), tel qu'elle le tape. */
const PLAN_REUSSITE = [
  'Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous.',
  '',
  '# Cette semaine',
  '- Relire la fiche réflexe',
  '- Repérer la personne référente',
  '',
  "# D'ici un mois",
  "- Partager un repère en réunion d'équipe",
  '',
  "# Toute l'année",
  '- Signaler toute situation préoccupante',
].join('\n');

const PLAN_CONSOLIDATION = [
  'Vous avez de bonnes bases et quelques repères à consolider.',
  '',
  '# Cette semaine',
  '- Relire le protocole',
  '- Refaire le questionnaire sous quinze jours',
].join('\r\n');

/** Les deux plans tels que l'écran les reçoit, écrits en dur. */
const PLAN_REUSSITE_REMIS = {
  nature: 'reussite',
  blocs: [
    {
      type: 'paragraphe',
      texte: 'Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous.',
    },
    { type: 'intertitre', texte: 'Cette semaine' },
    { type: 'liste', elements: ['Relire la fiche réflexe', 'Repérer la personne référente'] },
    { type: 'intertitre', texte: "D'ici un mois" },
    { type: 'liste', elements: ["Partager un repère en réunion d'équipe"] },
    { type: 'intertitre', texte: "Toute l'année" },
    { type: 'liste', elements: ['Signaler toute situation préoccupante'] },
  ],
};

const PLAN_CONSOLIDATION_REMIS = {
  nature: 'consolidation',
  blocs: [
    { type: 'paragraphe', texte: 'Vous avez de bonnes bases et quelques repères à consolider.' },
    { type: 'intertitre', texte: 'Cette semaine' },
    { type: 'liste', elements: ['Relire le protocole', 'Refaire le questionnaire sous quinze jours'] },
  ],
};

/** Aucun des deux plans ne part par mail : ils sont remis à l'écran. */
function sansPlan(texte: unknown): void {
  for (const fragment of ['Relire la fiche réflexe', 'Relire le protocole', 'Cette semaine', 'repères']) {
    expect(String(texte)).not.toContain(fragment);
  }
}

function contenuComplet(titre = 'Hygiène des mains, édition de décembre'): ContenuEdition {
  return {
    titre,
    description: 'Les cinq moments de l’hygiène des mains.',
    questions: [
      {
        id: 'q1',
        type: 'vf',
        enonce: 'La friction hydroalcoolique remplace le lavage sur des mains visiblement sales.',
        options: [
          { id: 'v', libelle: 'Vrai' },
          { id: 'f', libelle: 'Faux' },
        ],
        bonnesReponses: ['f'],
        explication: 'Des mains souillées se lavent à l’eau et au savon.',
      },
      {
        id: 'q2',
        type: 'choixMultiple',
        enonce: 'Quand se frictionner les mains ?',
        options: [
          { id: 'a', libelle: 'Avant le contact patient' },
          { id: 'b', libelle: 'Après le contact patient' },
          { id: 'c', libelle: 'Une fois par jour' },
        ],
        bonnesReponses: ['a', 'b'],
        explication: 'Avant et après chaque contact.',
      },
      {
        id: 'q3',
        type: 'choixUnique',
        enonce: 'Combien de temps dure une friction ?',
        options: [
          { id: 'x', libelle: '5 secondes' },
          { id: 'y', libelle: '30 secondes' },
        ],
        bonnesReponses: ['y'],
        explication: 'Vingt à trente secondes, jusqu’à séchage complet.',
      },
    ],
    seuil: 90,
    plansAction: { reussite: PLAN_REUSSITE, consolidation: PLAN_CONSOLIDATION },
    mail: {
      objet: 'Votre résultat : {questionnaire}',
      corps:
        'Bonjour {prenom},\n{nom}, le {date}, vous avez obtenu {score} à « {questionnaire} » (seuil : {seuil}).',
    },
    mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Bonjour {prenom}, refaites-le avant le {echeance}.' },
    mailRapport: { objet: 'Rapport : {questionnaire}', corps: 'Terminés : {termines} sur {concernes}.\n{lien}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

type Statut = 'brouillon' | 'ouverte' | 'close';

/** Une édition telle que l'éditeur la laisse : ouverte, son empreinte posée. */
async function poserEdition(
  editionId: string,
  { statut = 'ouverte' as Statut, contenu = contenuComplet(), questionnaireId = 'q-hygiene' } = {},
): Promise<void> {
  const maintenant = Timestamp.now();
  await etat.base!
    .collection('editions')
    .doc(editionId)
    .set({
      questionnaireId,
      numero: 1,
      statut,
      ...contenu,
      empreinte: statut === 'brouillon' ? null : empreinteDe(contenu),
      version: 2,
      creeLe: maintenant,
      modifieLe: maintenant,
      ouverteLe: statut === 'brouillon' ? null : maintenant,
      closeLe: statut === 'close' ? maintenant : null,
      ouvertePar: statut === 'brouillon' ? null : 'justine@medere.fr',
      closePar: statut === 'close' ? 'justine@medere.fr' : null,
    });
}

async function clore(editionId: string): Promise<void> {
  await etat.base!.collection('editions').doc(editionId).update({ statut: 'close', closeLe: Timestamp.now() });
}

/** La tentative `numero` (1 par défaut) : `editions/{editionId}/passations/{uid}_{numero}`. */
function passation(editionId: string, numero = 1, uid = CAMILLE.uid) {
  return etat.base!.collection('editions').doc(editionId).collection('passations').doc(`${uid}_${numero}`);
}

/** Le mail de fin de la tentative `numero` : `envois/{editionId}_{uid}_{numero}`. */
function envoi(editionId: string, numero = 1, uid = CAMILLE.uid) {
  return etat.base!.collection('envois').doc(`${editionId}_${uid}_${numero}`);
}

async function tentativesEnBase(editionId: string) {
  return (await etat.base!.collection('editions').doc(editionId).collection('passations').get()).docs;
}

/** Les réponses qui réussissent `contenuComplet()`. */
async function toutJuste(editionId: string): Promise<void> {
  await repondre(editionId, 'q1', ['f']);
  await repondre(editionId, 'q2', ['a', 'b']);
  await repondre(editionId, 'q3', ['y']);
}

/** Les clés d'un objet JSON, à toute profondeur. */
function clesDe(valeur: unknown): Set<string> {
  const cles = new Set<string>();
  const parcourir = (noeud: unknown): void => {
    if (Array.isArray(noeud)) noeud.forEach(parcourir);
    else if (typeof noeud === 'object' && noeud !== null) {
      for (const [cle, enfant] of Object.entries(noeud)) {
        cles.add(cle);
        parcourir(enfant);
      }
    }
  };
  parcourir(valeur);
  return cles;
}

/**
 * Ce qu'un échec ne montre jamais (§13.2), cherché dans le JSON tel qu'il part :
 * ni bonnes réponses, ni explications, ni options choisies, ni ce qui était
 * juste — ni la correction ni les réponses, qui le diraient autrement.
 */
function sansCorrection(json: string): void {
  const cles = clesDe(JSON.parse(json));
  for (const interdite of ['bonnesReponses', 'explication', 'optionsChoisies', 'correcte', 'correction', 'reponses']) {
    expect(cles, `la clé « ${interdite} » est sortie`).not.toContain(interdite);
  }
  // Le texte de **chaque** explication, sous quelque nom qu'il sorte — pas seulement deux d'entre elles.
  for (const question of contenuComplet().questions) {
    expect(json, `l'explication de ${question.id} est sortie`).not.toContain(question.explication);
  }
}

async function rejet(promesse: Promise<unknown>): Promise<unknown> {
  return promesse.then(
    () => new Error('La promesse a été tenue alors qu’un refus était attendu.'),
    (erreur: unknown) => erreur,
  );
}

/** Ce qui ne doit jamais sortir du serveur avant la fin. */
function sansCorrige(json: string): void {
  expect(json).not.toContain('bonnesReponses');
  expect(json).not.toContain('explication');
  // Le texte des explications non plus, sous un autre nom.
  expect(json).not.toContain('Des mains souillées se lavent');
}

describe('commencer', () => {
  it('crée la passation de la session, et ne la touche plus au second appel', async () => {
    await poserEdition('e1');
    await commencer('e1');

    const premiere = await passation('e1').get();
    expect(premiere.ref.id).toBe(`${CAMILLE.uid}_1`);
    expect(premiere.data()).toEqual({
      uid: CAMILLE.uid,
      numero: 1,
      email: CAMILLE.email,
      nom: CAMILLE.nom,
      statut: 'enCours',
      reponses: {},
      commenceLe: expect.any(Timestamp),
    });

    await new Promise((resolve) => setTimeout(resolve, 5));
    await commencer('e1');
    const seconde = await passation('e1').get();
    expect(seconde.get('commenceLe').toMillis()).toBe(premiere.get('commenceLe').toMillis());
    expect(await tentativesEnBase('e1')).toHaveLength(1);
  });

  it('tentative 1 échouée, tentative 2 réussie : deux documents numérotés, deux mails distincts', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const echec = await terminer('e1');
    expect(echec).toMatchObject({ numero: 1, reussi: false });

    await commencer('e1');
    const deuxieme = await passation('e1', 2).get();
    expect(deuxieme.data()).toMatchObject({ uid: CAMILLE.uid, numero: 2, statut: 'enCours', reponses: {} });
    await toutJuste('e1');
    const reussite = await terminer('e1');
    expect(reussite).toMatchObject({ numero: 2, reussi: true, pourcentage: 100 });

    expect((await tentativesEnBase('e1')).map((document) => document.id).sort()).toEqual([
      `${CAMILLE.uid}_1`,
      `${CAMILLE.uid}_2`,
    ]);
    const envois = await etat.base!.collection('envois').where('editionId', '==', 'e1').get();
    expect(envois.docs.map((document) => document.id).sort()).toEqual([`e1_${CAMILLE.uid}_1`, `e1_${CAMILLE.uid}_2`]);
    expect((await envoi('e1', 1).get()).data()).toMatchObject({ numero: 1, statut: 'aEnvoyer' });
    expect((await envoi('e1', 2).get()).data()).toMatchObject({ numero: 2, statut: 'aEnvoyer' });
    expect((await envoi('e1', 1).get()).get('corps')).toContain('33\u202f%');
    expect((await envoi('e1', 2).get()).get('corps')).toContain('100\u202f%');
    // Le même modèle pour tous : seuls le score et la date changent.
    expect((await envoi('e1', 1).get()).get('objet')).toBe((await envoi('e1', 2).get()).get('objet'));
  });

  it('refuse une nouvelle tentative après une réussite, sans rien créer', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await toutJuste('e1');
    await terminer('e1');

    const refus = await rejet(commencer('e1'));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/réussi/);
    expect(await tentativesEnBase('e1')).toHaveLength(1);
  });

  it('trois « Refaire » simultanés après un échec : une seule tentative 2', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');

    const issues = await Promise.allSettled([commencer('e1'), commencer('e1'), commencer('e1')]);
    expect(issues.map((issue) => issue.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);

    const tentatives = await tentativesEnBase('e1');
    expect(tentatives.map((document) => document.id).sort()).toEqual([`${CAMILLE.uid}_1`, `${CAMILLE.uid}_2`]);
    expect((await passation('e1', 2).get()).get('statut')).toBe('enCours');
  });

  it('la tentative 1, terminée, ne change plus quand la 2 se joue', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await terminer('e1');
    const avant = await passation('e1', 1).get();

    await commencer('e1');
    await repondre('e1', 'q2', ['a', 'b']);
    await repondre('e1', 'q1', ['v']);
    await terminer('e1');

    const apres = await passation('e1', 1).get();
    expect(apres.updateTime?.toMillis()).toBe(avant.updateTime?.toMillis());
    expect(apres.data()).toEqual(avant.data());
    expect(apres.get('reponses')).toEqual({ q1: ['f'] });
    expect((await passation('e1', 2).get()).get('reponses')).toEqual({ q1: ['v'], q2: ['a', 'b'] });
  });

  it('après un échec, une édition close refuse la tentative suivante', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    await clore('e1');

    const refus = await rejet(commencer('e1'));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/clos/);
    expect(await tentativesEnBase('e1')).toHaveLength(1);
  });

  it('refuse une édition close ou un brouillon, et ne crée rien', async () => {
    await poserEdition('close', { statut: 'close' });
    await poserEdition('brouillon', { statut: 'brouillon' });

    const surClose = await rejet(commencer('close'));
    expect(surClose).toBeInstanceOf(ErreurEtat);
    expect((surClose as Error).message).toMatch(/clos/);

    const surBrouillon = await rejet(commencer('brouillon'));
    expect(surBrouillon).toBeInstanceOf(ErreurEtat);
    expect((surBrouillon as Error).message).toMatch(/pas encore ouvert/);

    expect((await passation('close').get()).exists).toBe(false);
    expect((await passation('brouillon').get()).exists).toBe(false);
  });

  it('sur une passation existante dont l’édition a été close : sans effet, sans refus', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const avant = await passation('e1').get();
    await clore('e1');

    await commencer('e1');
    const apres = await passation('e1').get();
    expect(apres.updateTime?.toMillis()).toBe(avant.updateTime?.toMillis());
    expect(apres.get('statut')).toBe('enCours');
  });

  it('sans nom Google : l’adresse est copiée comme nom', async () => {
    etat.session = { ...CAMILLE, nom: '  ' };
    await poserEdition('e1');
    await commencer('e1');
    expect((await passation('e1').get()).get('nom')).toBe(CAMILLE.email);
  });

  it('404 sur une édition absente, ou un identifiant qui sortirait du document visé', async () => {
    expect(await rejet(commencer('absente'))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(commencer('e1/passations/uid-bruno'))).toBeInstanceOf(ErreurIntrouvable);
  });
});

describe('lirePassation', () => {
  it('donne la règle chiffrée de l’édition elle-même : seuil, délai et rappel', async () => {
    await poserEdition('e1', {
      contenu: { ...contenuComplet(), seuil: 80, delaiRattrapageJours: 30, rappelAvantEcheanceJours: 7 },
    });
    expect((await lirePassation('e1'))?.edition).toMatchObject({
      seuil: 80,
      delaiRattrapageJours: 30,
      rappelAvantEcheanceJours: 7,
    });
  });

  it('en cours : énoncés et options, réponses enregistrées, aucune bonne réponse ni explication', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q2', ['a']);

    const vue = await lirePassation('e1');
    expect(vue).toMatchObject({
      edition: {
        id: 'e1',
        // « Édition 1 » : le numéro de l'édition, pas celui d'une tentative.
        numero: 1,
        titre: 'Hygiène des mains, édition de décembre',
        description: 'Les cinq moments de l’hygiène des mains.',
        nombreQuestions: 3,
        statut: 'ouverte',
        // La règle chiffrée de l'introduction, figée à l'ouverture.
        seuil: 90,
        delaiRattrapageJours: 15,
        rappelAvantEcheanceJours: 5,
      },
      etat: 'enCours',
      echeanceMs: null,
      historique: [],
      tentative: { numero: 1, statut: 'enCours', reponses: { q2: ['a'] }, commenceLeMs: expect.any(Number) },
    });
    expect(vue?.questions.map((question) => question.id)).toEqual(['q1', 'q2', 'q3']);
    expect(vue?.questions[1]).toEqual({
      id: 'q2',
      type: 'choixMultiple',
      enonce: 'Quand se frictionner les mains ?',
      options: [
        { id: 'a', libelle: 'Avant le contact patient' },
        { id: 'b', libelle: 'Après le contact patient' },
        { id: 'c', libelle: 'Une fois par jour' },
      ],
    });
    sansCorrige(JSON.stringify(vue));
  });

  it('avant de commencer : « à faire », sans rien révéler non plus', async () => {
    await poserEdition('e1');
    const vue = await lirePassation('e1');
    expect(vue).toMatchObject({ etat: 'aFaire', echeanceMs: null, historique: [], tentative: null });
    sansCorrige(JSON.stringify(vue));
  });

  it('un brouillon, une édition absente ou un identifiant impossible rendent null', async () => {
    await poserEdition('brouillon', { statut: 'brouillon' });
    expect(await lirePassation('brouillon')).toBeNull();
    expect(await lirePassation('absente')).toBeNull();
    expect(await lirePassation('a/b')).toBeNull();
  });

  it('ne lit que la passation de la session : aucun uid ne se passe en paramètre', async () => {
    // La signature d'abord : un seul paramètre, l'édition.
    expect(lirePassation.length).toBe(1);

    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await terminer('e1');

    etat.session = BRUNO;
    const vueDeBruno = await lirePassation('e1');
    expect(vueDeBruno).toMatchObject({ etat: 'aFaire', historique: [], tentative: null });
    const json = JSON.stringify(vueDeBruno);
    expect(json).not.toContain(CAMILLE.email);
    sansCorrige(json);
  });

  it('échouée : le score, les questions ratées par leur énoncé, le plan de consolidation — et rien de la correction', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await repondre('e1', 'q2', ['a']);
    const fin = await terminer('e1');

    const vue = await lirePassation('e1');
    expect(vue).toMatchObject({
      etat: 'rattrapageAttendu',
      // Un échec seul : aucune date de réussite.
      reussiLeMs: null,
      echeanceMs: quinzeJoursApres(fin.termineLeMs),
      historique: [{ numero: 1, bonnes: 1, total: 3, pourcentage: 33, reussi: false, termineLeMs: fin.termineLeMs }],
    });
    expect(vue?.tentative).toEqual({
      numero: 1,
      statut: 'terminee',
      commenceLeMs: expect.any(Number),
      resultat: {
        numero: 1,
        bonnes: 1,
        total: 3,
        pourcentage: 33,
        reussi: false,
        seuil: 90,
        questionsRatees: [
          { id: 'q2', enonce: 'Quand se frictionner les mains ?' },
          { id: 'q3', enonce: 'Combien de temps dure une friction ?' },
        ],
        plan: PLAN_CONSOLIDATION_REMIS,
        termineLeMs: fin.termineLeMs,
        // La même que celle de la vue : une seule règle, un seul calcul.
        echeanceMs: quinzeJoursApres(fin.termineLeMs),
      },
      mail: { statut: 'aEnvoyer', destinataire: CAMILLE.email, envoyeLeMs: null, definitif: false },
    });
    sansCorrection(JSON.stringify(vue));
  });

  it('réussie : la correction complète et le plan de réussite ; l’échec d’avant reste un score', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const echec = await terminer('e1');
    await commencer('e1');
    await toutJuste('e1');
    const reussite = await terminer('e1');

    const vue = await lirePassation('e1');
    // La date de réussite est celle de la tentative 2, pas celle de l'échec d'avant.
    expect(reussite.termineLeMs).not.toBe(echec.termineLeMs);
    expect(vue).toMatchObject({ etat: 'reussi', reussiLeMs: reussite.termineLeMs, echeanceMs: null });
    // La tentative échouée, relue après la réussite, ne montre pas davantage qu'un score.
    expect(vue?.historique[0]).toEqual({
      numero: 1,
      bonnes: 1,
      total: 3,
      pourcentage: 33,
      reussi: false,
      termineLeMs: echec.termineLeMs,
    });
    // Le nombre de bonnes réponses, et non le seul pourcentage : c'est lui que la règle compte.
    expect(vue?.historique[1]).toMatchObject({ numero: 2, bonnes: 3, total: 3, pourcentage: 100, reussi: true });
    const tentative = vue?.tentative;
    if (tentative?.statut !== 'terminee' || !tentative.resultat.reussi) throw new Error('Une réussite était attendue.');
    expect(tentative.numero).toBe(2);
    // Le plan de sa propre issue : la réussite, pas la consolidation de l'échec d'avant.
    expect(tentative.resultat.plan).toEqual(PLAN_REUSSITE_REMIS);
    expect(tentative.resultat).not.toHaveProperty('questionsRatees');
    expect(tentative.resultat.correction[1]).toEqual({
      id: 'q2',
      type: 'choixMultiple',
      enonce: 'Quand se frictionner les mains ?',
      options: [
        { id: 'a', libelle: 'Avant le contact patient' },
        { id: 'b', libelle: 'Après le contact patient' },
        { id: 'c', libelle: 'Une fois par jour' },
      ],
      bonnesReponses: ['a', 'b'],
      explication: 'Avant et après chaque contact.',
      optionsChoisies: ['a', 'b'],
      correcte: true,
    });
    expect(tentative.mail).toEqual({
      statut: 'aEnvoyer',
      destinataire: CAMILLE.email,
      envoyeLeMs: null,
      definitif: false,
    });
    // Une réussite n'a pas d'échéance : la clé n'existe pas.
    expect(tentative.resultat).not.toHaveProperty('echeanceMs');
  });

  it('une tentative échouée relue plus tard garde le format de l’échec', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const auMoment = await terminer('e1');

    const plusTard = await lirePassation('e1');
    const tentative = plusTard?.tentative;
    if (tentative?.statut !== 'terminee') throw new Error('Une tentative terminée était attendue.');
    expect(tentative.resultat).toEqual(auMoment);
    sansCorrection(JSON.stringify(plusTard));
  });

  it('au-delà de quinze jours après l’échec : délai dépassé, une tentative reste possible', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    const ilYaSeizeJours = Timestamp.fromMillis(Date.now() - 16 * 24 * 60 * 60 * 1000);
    await passation('e1').update({ termineLe: ilYaSeizeJours });

    expect(await lirePassation('e1')).toMatchObject({
      etat: 'delaiDepasse',
      echeanceMs: quinzeJoursApres(ilYaSeizeJours.toMillis()),
    });
    await commencer('e1');
    expect(await lirePassation('e1')).toMatchObject({ etat: 'enCours', tentative: { numero: 2 } });
  });

  it('une édition close montre toujours son résultat à qui l’a terminée', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    await clore('e1');

    const vue = await lirePassation('e1');
    expect(vue?.edition.statut).toBe('close');
    expect(vue?.tentative).toMatchObject({ statut: 'terminee', resultat: { pourcentage: 0 } });
  });

  it('un échec le 1er, une clôture le 3 : la vue ne donne plus d’échéance, le rattrapage est clos', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    // L'échec date d'il y a deux jours : son échéance courrait encore treize jours.
    const ilYaDeuxJours = Timestamp.fromMillis(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await passation('e1').update({ termineLe: ilYaDeuxJours });
    expect(await lirePassation('e1')).toMatchObject({
      etat: 'rattrapageAttendu',
      echeanceMs: quinzeJoursApres(ilYaDeuxJours.toMillis()),
    });

    await clore('e1');

    const vue = await lirePassation('e1');
    expect(vue).toMatchObject({ etat: 'rattrapageClos', echeanceMs: null });
    // Le résultat de l'échec ne garde pas l'échéance de son instant : la clôture l'a coupée.
    expect(vue?.tentative).toMatchObject({ statut: 'terminee', resultat: { reussi: false, echeanceMs: null } });
    expect(await rejet(commencer('e1'))).toBeInstanceOf(ErreurEtat);
  });

  it('un second échec ouvre un nouveau délai : l’échéance suit la tentative la plus récente', async () => {
    await poserEdition('e1');
    await commencer('e1');
    const premier = await terminer('e1');
    await commencer('e1');
    const second = await terminer('e1');
    if (premier.reussi || second.reussi) throw new Error('Deux échecs étaient attendus.');

    expect(second.echeanceMs).toBe(quinzeJoursApres(second.termineLeMs));
    const vue = await lirePassation('e1');
    expect(vue?.echeanceMs).toBe(second.echeanceMs);
    expect(vue?.tentative).toMatchObject({ numero: 2, resultat: { echeanceMs: second.echeanceMs } });
  });

  it('le numéro de l’édition est le sien, pas celui de la tentative', async () => {
    await poserEdition('e1');
    await etat.base!.collection('editions').doc('e1').update({ numero: 3 });
    await commencer('e1');
    await terminer('e1');
    await commencer('e1');

    const vue = await lirePassation('e1');
    expect(vue?.edition.numero).toBe(3);
    expect(vue?.tentative?.numero).toBe(2);
  });

  it('intitulé et mise en situation : posés pendant la passation, rappelés sur les questions ratées', async () => {
    const contenu = contenuComplet();
    contenu.questions[2] = {
      ...contenu.questions[2]!,
      intitule: 'Durée',
      contexte: 'Vous sortez d’une chambre et allez directement dans la suivante.',
    };
    await poserEdition('e1', { contenu });
    await commencer('e1');

    const pendant = await lirePassation('e1');
    expect(pendant?.questions[2]).toEqual({
      id: 'q3',
      type: 'choixUnique',
      intitule: 'Durée',
      contexte: 'Vous sortez d’une chambre et allez directement dans la suivante.',
      enonce: 'Combien de temps dure une friction ?',
      options: [
        { id: 'x', libelle: '5 secondes' },
        { id: 'y', libelle: '30 secondes' },
      ],
    });
    // Une question qui n'en a pas ne porte pas la clé, même vide.
    expect(pendant?.questions[0]).not.toHaveProperty('intitule');
    expect(pendant?.questions[0]).not.toHaveProperty('contexte');

    await repondre('e1', 'q1', ['f']);
    const resultat = await terminer('e1');
    if (resultat.reussi) throw new Error('Un échec était attendu.');
    expect(resultat.questionsRatees).toEqual([
      { id: 'q2', enonce: 'Quand se frictionner les mains ?' },
      {
        id: 'q3',
        intitule: 'Durée',
        contexte: 'Vous sortez d’une chambre et allez directement dans la suivante.',
        enonce: 'Combien de temps dure une friction ?',
      },
    ]);
    // Ce que le salarié a lu, jamais ce qu'il a répondu.
    sansCorrection(JSON.stringify(resultat));
  });
});

describe('état du mail de fin', () => {
  it('un échec définitif se dit comme tel : la reprise automatique ne le retentera plus', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');

    await envoi('e1').update({ statut: 'echec', tentatives: 2 });
    let vue = await lirePassation('e1');
    expect(vue?.tentative).toMatchObject({ mail: { statut: 'echec', definitif: false } });

    await envoi('e1').update({ tentatives: 3 });
    vue = await lirePassation('e1');
    expect(vue?.tentative).toMatchObject({ mail: { statut: 'echec', definitif: true } });
  });

  it('un mail de fin caduc est journalisé comme une anomalie, sans bloquer la lecture', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    await envoi('e1').update({ statut: 'caduc' });

    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const vue = await lirePassation('e1');
      expect(vue?.tentative).toMatchObject({ mail: { statut: 'caduc' } });
      expect(journal).toHaveBeenCalledTimes(1);
      expect(String(journal.mock.calls[0]?.[0])).toMatch(/^Anomalie : le mail de fin .+ est caduc/);
    } finally {
      journal.mockRestore();
    }
  });
});

describe('repondre', () => {
  it('enregistre la réponse dédupliquée ; une liste vide l’efface', async () => {
    await poserEdition('e1');
    await commencer('e1');

    await repondre('e1', 'q2', ['b', 'a', 'b']);
    expect((await passation('e1').get()).get('reponses')).toEqual({ q2: ['b', 'a'] });
    expect((await passation('e1').get()).get('majLe')).toBeInstanceOf(Timestamp);

    await repondre('e1', 'q1', ['v']);
    await repondre('e1', 'q1', ['f']);
    await repondre('e1', 'q2', []);
    expect((await passation('e1').get()).get('reponses')).toEqual({ q1: ['f'] });
  });

  it('refuse une question inconnue ou une option qui n’appartient pas à la question', async () => {
    await poserEdition('e1');
    await commencer('e1');

    expect(await rejet(repondre('e1', 'q9', ['a']))).toBeInstanceOf(ErreurValidation);
    // `a` est une option de q2, pas de q1.
    expect(await rejet(repondre('e1', 'q1', ['a']))).toBeInstanceOf(ErreurValidation);
    expect((await passation('e1').get()).get('reponses')).toEqual({});
  });

  it('un vrai/faux ou un choix unique n’accepte qu’une option', async () => {
    await poserEdition('e1');
    await commencer('e1');

    expect(await rejet(repondre('e1', 'q1', ['v', 'f']))).toBeInstanceOf(ErreurValidation);
    expect(await rejet(repondre('e1', 'q3', ['x', 'y']))).toBeInstanceOf(ErreurValidation);
    await repondre('e1', 'q2', ['a', 'b', 'c']);
    expect((await passation('e1').get()).get('reponses')).toEqual({ q2: ['a', 'b', 'c'] });
  });

  it('une requête mal formée lève ErreurRequete', async () => {
    await poserEdition('e1');
    await commencer('e1');

    expect(await rejet(repondre('e1', undefined, ['a']))).toBeInstanceOf(ErreurRequete);
    expect(await rejet(repondre('e1', 'q1', 'f'))).toBeInstanceOf(ErreurRequete);
    expect(await rejet(repondre('e1', 'q1', [1]))).toBeInstanceOf(ErreurRequete);
  });

  it('refuse sur un brouillon, même si une passation y traîne', async () => {
    await poserEdition('brouillon', { statut: 'brouillon' });
    expect(await rejet(repondre('brouillon', 'q1', ['f']))).toBeInstanceOf(ErreurEtat);
    await passation('brouillon').set({ ...CAMILLE, numero: 1, statut: 'enCours', reponses: {}, commenceLe: Timestamp.now() });
    const refus = await rejet(repondre('brouillon', 'q1', ['f']));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/pas encore ouvert/);
    expect((await passation('brouillon').get()).get('reponses')).toEqual({});
  });

  it('refuse sans passation commencée, après terminer, et sur une édition close', async () => {
    await poserEdition('e1');
    expect(await rejet(repondre('e1', 'q1', ['f']))).toBeInstanceOf(ErreurEtat);

    await commencer('e1');
    await terminer('e1');
    const apresFin = await rejet(repondre('e1', 'q1', ['f']));
    expect(apresFin).toBeInstanceOf(ErreurEtat);
    expect((apresFin as Error).message).toMatch(/tentative est terminée/);
    expect((await passation('e1').get()).get('reponses')).toEqual({});

    await poserEdition('e2');
    await commencer('e2');
    await clore('e2');
    const refus = await rejet(repondre('e2', 'q1', ['f']));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/clos/);
  });
});

describe('repondre, sur une tentative suivante', () => {
  it('écrit dans la tentative en cours, jamais dans celle qui a échoué', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['v']);
    await terminer('e1');
    await commencer('e1');

    await repondre('e1', 'q1', ['f']);
    expect((await passation('e1', 2).get()).get('reponses')).toEqual({ q1: ['f'] });
    expect((await passation('e1', 1).get()).get('reponses')).toEqual({ q1: ['v'] });
  });
});

describe('terminer', () => {
  it('corrige, pose l’empreinte, et prépare un mail sans le plan, remis à l’écran', async () => {
    const contenu = contenuComplet();
    await poserEdition('e1', { contenu });
    // Le questionnaire porte un autre titre : le mail prend celui de l'édition.
    await etat.base!.collection('questionnaires').doc('q-hygiene').set({ titre: 'Titre du questionnaire' });
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await repondre('e1', 'q2', ['b', 'a']);

    const resultat = await terminer('e1');
    expect(resultat).toEqual({
      numero: 1,
      bonnes: 2,
      total: 3,
      // Tronqué (§13.11) : 66,67 % s'affiche 66 %.
      pourcentage: 66,
      reussi: false,
      seuil: 90,
      questionsRatees: [{ id: 'q3', enonce: 'Combien de temps dure une friction ?' }],
      plan: PLAN_CONSOLIDATION_REMIS,
      termineLeMs: expect.any(Number),
      echeanceMs: expect.any(Number),
    });
    // L'échéance rendue par `terminer` elle-même : la fin de cet échec, plus le délai.
    if (resultat.reussi) throw new Error('Un échec était attendu.');
    expect(resultat.echeanceMs).toBe(quinzeJoursApres(resultat.termineLeMs));
    sansCorrection(JSON.stringify(resultat));

    const finie = await passation('e1').get();
    expect(finie.data()).toMatchObject({
      uid: CAMILLE.uid,
      numero: 1,
      statut: 'terminee',
      bonnes: 2,
      total: 3,
      pourcentage: 66,
      reussi: false,
      planRemis: 'consolidation',
      empreinteEdition: empreinteDe(contenu),
      correction: [
        { questionId: 'q1', optionsChoisies: ['f'], correcte: true },
        { questionId: 'q2', optionsChoisies: ['b', 'a'], correcte: true },
        { questionId: 'q3', optionsChoisies: [], correcte: false },
      ],
    });
    const termineLe: Timestamp = finie.get('termineLe');
    expect(resultat.termineLeMs).toBe(termineLe.toMillis());

    const mail = await envoi('e1').get();
    // Le format lui-même est figé en dur par `tests/questionnaires/mail.test.ts`.
    const date = dateDuMail(termineLe.toDate());
    expect(mail.data()).toEqual({
      questionnaireId: 'q-hygiene',
      editionId: 'e1',
      uid: CAMILLE.uid,
      numero: 1,
      type: 'fin',
      destinataire: CAMILLE.email,
      objet: 'Votre résultat : Hygiène des mains, édition de décembre',
      corps:
        `Bonjour Camille,\nCamille Durand, le ${date}, vous avez obtenu 66\u202f% à « Hygiène des mains, édition de décembre » (seuil : 90\u202f%).`,
      statut: 'aEnvoyer',
      tentatives: 0,
      derniereErreur: null,
      reserveJusquA: null,
      idMessage: null,
      creeLe: expect.any(Timestamp),
      envoyeLe: null,
    });
    expect(date).toMatch(/^\d{1,2}(er)? [a-zéû]+ \d{4}$/);
    // Le plan est remis à l’écran, jamais par le mail.
    sansPlan(mail.get('corps'));
  });

  it('sous le seuil : le plan de consolidation est dans le résultat renvoyé, et absent du mail', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);

    const resultat = await terminer('e1');
    expect(resultat).toMatchObject({ reussi: false, plan: PLAN_CONSOLIDATION_REMIS });
    expect((await passation('e1').get()).get('planRemis')).toBe('consolidation');

    const mail = await envoi('e1').get();
    sansPlan(mail.get('corps'));
    sansPlan(mail.get('objet'));
  });

  it('au seuil ou au-dessus : la correction et le plan de réussite dans le résultat, rien dans le mail', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await repondre('e1', 'q2', ['a', 'b']);
    await repondre('e1', 'q3', ['y']);

    const resultat = await terminer('e1');
    expect(resultat).toMatchObject({ numero: 1, pourcentage: 100, reussi: true });
    expect(resultat.plan).toEqual(PLAN_REUSSITE_REMIS);
    expect(resultat.reussi && resultat.correction.map((ligne) => ligne.correcte)).toEqual([true, true, true]);
    expect((await passation('e1').get()).get('planRemis')).toBe('reussite');
    sansPlan((await envoi('e1').get()).get('corps'));
  });

  it('une tentative relue dont le plan remis contredit l’issue est une panne nommée, comme dans les résultats', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await toutJuste('e1');
    await terminer('e1');
    // Altérée à la main : seul `terminer` écrit ce champ, toujours selon l'issue.
    await passation('e1').update({ planRemis: 'consolidation' });

    const erreur = await rejet(lirePassation('e1'));
    expect(erreur).toBeInstanceOf(Error);
    expect((erreur as Error).message).toBe(
      `Passation editions/e1/passations/${CAMILLE.uid}_1 terminée mais mal formée : plan remis consolidation.`,
    );
    // Le second « Terminer » relit la même tentative : même panne, pas un plan de réussite.
    expect(((await rejet(terminer('e1'))) as Error).message).toMatch(/plan remis consolidation/);
  });

  it('deux « Terminer » simultanés : un résultat, un refus qui le porte, un seul mail', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);

    const issues = await Promise.allSettled([terminer('e1'), terminer('e1')]);

    const tenues = issues.flatMap((issue) => (issue.status === 'fulfilled' ? [issue.value] : []));
    const refusees = issues.flatMap((issue) => (issue.status === 'rejected' ? [issue.reason as unknown] : []));
    expect(tenues).toHaveLength(1);
    expect(refusees).toHaveLength(1);
    expect(refusees[0]).toBeInstanceOf(ErreurDejaTerminee);
    expect(refusees[0] instanceof ErreurDejaTerminee ? refusees[0].resultat : null).toEqual(tenues[0]);

    const envois = await etat.base!.collection('envois').where('editionId', '==', 'e1').get();
    expect(envois.size).toBe(1);
    expect((await passation('e1').get()).get('statut')).toBe('terminee');
  });

  it('une seconde fin, plus tard, rend le même résultat sans rien réécrire', async () => {
    await poserEdition('e1');
    await commencer('e1');
    const premier = await terminer('e1');
    const avant = (await envoi('e1').get()).updateTime?.toMillis();
    const passationAvant = (await passation('e1').get()).updateTime?.toMillis();
    expect(avant).toEqual(expect.any(Number));

    const refus = await rejet(terminer('e1'));
    expect(refus).toBeInstanceOf(ErreurDejaTerminee);
    expect(refus instanceof ErreurDejaTerminee ? refus.resultat : null).toEqual(premier);
    expect((await envoi('e1').get()).updateTime?.toMillis()).toBe(avant);
    expect((await passation('e1').get()).updateTime?.toMillis()).toBe(passationAvant);
  });

  it('une édition close entre la réponse et la fin : refus clair, passation toujours en cours, aucun mail', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    await clore('e1');

    const refus = await rejet(terminer('e1'));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/^Ce questionnaire est clos/);

    const restee = await passation('e1').get();
    expect(restee.get('statut')).toBe('enCours');
    expect(restee.get('reponses')).toEqual({ q1: ['f'] });
    expect((await envoi('e1').get()).exists).toBe(false);
    expect((await etat.base!.collection('envois').get()).size).toBe(0);
  });

  it('refuse sans passation commencée', async () => {
    await poserEdition('e1');
    expect(await rejet(terminer('e1'))).toBeInstanceOf(ErreurEtat);
    expect((await etat.base!.collection('envois').get()).size).toBe(0);
  });

  it('refuse sur un brouillon, même si une passation y traîne', async () => {
    await poserEdition('brouillon', { statut: 'brouillon' });
    expect(await rejet(terminer('brouillon'))).toBeInstanceOf(ErreurEtat);
    await passation('brouillon').set({ ...CAMILLE, numero: 1, statut: 'enCours', reponses: {}, commenceLe: Timestamp.now() });
    const refus = await rejet(terminer('brouillon'));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/pas encore ouvert/);
    expect((await passation('brouillon').get()).get('statut')).toBe('enCours');
    expect((await etat.base!.collection('envois').get()).size).toBe(0);
  });

  it('terminée, puis l’édition close : une nouvelle fin rend le résultat, pas « clos »', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const premier = await terminer('e1');
    await clore('e1');

    const refus = await rejet(terminer('e1'));
    expect(refus).toBeInstanceOf(ErreurDejaTerminee);
    if (premier.reussi) throw new Error('Un échec était attendu.');
    expect(premier.echeanceMs).toBe(quinzeJoursApres(premier.termineLeMs));
    // Le même résultat, sauf l'échéance : la clôture a coupé le rattrapage, comme
    // dans la vue (`lirePassation`), qui ne donne plus d'échéance non plus.
    expect(refus instanceof ErreurDejaTerminee ? refus.resultat : null).toEqual({ ...premier, echeanceMs: null });
    expect((await lirePassation('e1'))?.echeanceMs).toBeNull();
  });

  it('un envoi résiduel pour une passation en cours : une panne nommée, rien n’est écrasé', async () => {
    await poserEdition('e1');
    await commencer('e1');
    const residuel = { editionId: 'e1', uid: CAMILLE.uid, statut: 'envoye', corps: 'Ancien mail' };
    await envoi('e1').set(residuel);

    const panne = await rejet(terminer('e1'));
    expect(panne).toBeInstanceOf(ErreurEnvoiResiduel);
    expect((panne as Error).message).toBe(
      `Un envoi existe déjà pour cette passation en cours (envois/e1_${CAMILLE.uid}_1) : il ne devrait pas exister. Signalez-le.`,
    );
    // Pas un refus : la route ne la traduit pas, elle remonte (500, journalisée).
    await expect(routeTerminer.POST(requete('/e1/terminer'), contexte('e1'))).rejects.toBeInstanceOf(
      ErreurEnvoiResiduel,
    );
    expect((await passation('e1').get()).get('statut')).toBe('enCours');
    expect((await envoi('e1').get()).data()).toEqual(residuel);
  });

  it('après un échec, sans nouvelle tentative : le résultat de l’échec, au format de l’échec', async () => {
    await poserEdition('e1');
    await commencer('e1');
    const echec = await terminer('e1');

    const refus = await rejet(terminer('e1'));
    expect(refus).toBeInstanceOf(ErreurDejaTerminee);
    const porte = refus instanceof ErreurDejaTerminee ? refus.resultat : null;
    expect(porte).toEqual(echec);
    sansCorrection(JSON.stringify(porte));
    expect(await tentativesEnBase('e1')).toHaveLength(1);
  });

  it('sans nom Google : le mail salue le prénom tiré de l’adresse, et la nomme', async () => {
    etat.session = { ...CAMILLE, nom: '' };
    await poserEdition('e1');
    await commencer('e1');
    await terminer('e1');
    const corps: string = (await envoi('e1').get()).get('corps');
    expect(corps).toMatch(/^Bonjour Camille,\ncamille\.durand@medere\.fr, le /);
  });
});

describe('editionsOuvertesPourMoi', () => {
  it('les éditions ouvertes seulement, chacune avec l’état de la session', async () => {
    await poserEdition('a-faire');
    await poserEdition('en-cours');
    await poserEdition('faite');
    await poserEdition('reussie');
    await poserEdition('depassee');
    await poserEdition('close', { statut: 'close' });
    await poserEdition('brouillon', { statut: 'brouillon' });

    await commencer('en-cours');
    await repondre('en-cours', 'q1', ['f']);
    await repondre('en-cours', 'q3', ['x']);
    await commencer('faite');
    await repondre('faite', 'q1', ['f']);
    const fin = await terminer('faite');
    await commencer('reussie');
    const echecAvantReussite = await terminer('reussie');
    await commencer('reussie');
    await toutJuste('reussie');
    const reussite = await terminer('reussie');
    await commencer('depassee');
    await terminer('depassee');
    const ilYaSeizeJours = Timestamp.fromMillis(Date.now() - 16 * 24 * 60 * 60 * 1000);
    await passation('depassee').update({ termineLe: ilYaSeizeJours });

    // Bruno a commencé « a-faire » : cela ne change rien pour Camille.
    etat.session = BRUNO;
    await commencer('a-faire');
    etat.session = CAMILLE;

    const liste = await editionsOuvertesPourMoi();
    const parId = new Map(liste.map((ligne) => [ligne.editionId, ligne]));
    expect([...parId.keys()].sort()).toEqual(['a-faire', 'depassee', 'en-cours', 'faite', 'reussie']);
    expect(parId.get('a-faire')).toEqual({
      editionId: 'a-faire',
      titre: 'Hygiène des mains, édition de décembre',
      total: 3,
      etat: 'aFaire',
      reussiLeMs: null,
      echeanceMs: null,
      numero: null,
      repondues: null,
      dernierPourcentage: null,
    });
    expect(parId.get('en-cours')).toMatchObject({
      etat: 'enCours',
      numero: 1,
      repondues: 2,
      reussiLeMs: null,
      echeanceMs: null,
    });
    expect(parId.get('faite')).toMatchObject({
      etat: 'rattrapageAttendu',
      // Un échec seul : aucune date de réussite.
      reussiLeMs: null,
      numero: 1,
      repondues: null,
      dernierPourcentage: 33,
      echeanceMs: quinzeJoursApres(fin.termineLeMs),
    });
    // Réussie à la tentative 2 : la date de la tentative 2, pas celle de l'échec d'avant.
    expect(reussite.termineLeMs).not.toBe(echecAvantReussite.termineLeMs);
    expect(parId.get('reussie')).toMatchObject({
      etat: 'reussi',
      numero: 2,
      dernierPourcentage: 100,
      reussiLeMs: reussite.termineLeMs,
      echeanceMs: null,
    });
    expect(parId.get('depassee')).toMatchObject({
      etat: 'delaiDepasse',
      echeanceMs: quinzeJoursApres(ilYaSeizeJours.toMillis()),
    });
    sansCorrige(JSON.stringify(liste));
  });

  it('une édition ouverte sans titre lisible est une panne, pas un titre vide', async () => {
    await poserEdition('e1');
    await etat.base!.collection('editions').doc('e1').update({ titre: 42 });
    await expect(editionsOuvertesPourMoi()).rejects.toThrow(/titre/);
  });

  it('l’échéance de chaque édition suit son propre délai, figé à l’ouverture (§13.10)', async () => {
    await poserEdition('quinze');
    await poserEdition('trente', { contenu: { ...contenuComplet(), delaiRattrapageJours: 30 } });
    const ilYaVingtJours = Timestamp.fromMillis(Date.now() - 20 * 24 * 60 * 60 * 1000);
    for (const editionId of ['quinze', 'trente']) {
      await commencer(editionId);
      await terminer(editionId);
      await passation(editionId).update({ termineLe: ilYaVingtJours });
    }

    const parId = new Map((await editionsOuvertesPourMoi()).map((ligne) => [ligne.editionId, ligne]));
    expect(parId.get('quinze')).toMatchObject({
      etat: 'delaiDepasse',
      echeanceMs: quinzeJoursApres(ilYaVingtJours.toMillis()),
    });
    expect(parId.get('trente')).toMatchObject({
      etat: 'rattrapageAttendu',
      echeanceMs: ajouterJoursParis(ilYaVingtJours.toMillis(), 30),
    });
    expect(await lirePassation('trente')).toMatchObject({
      etat: 'rattrapageAttendu',
      echeanceMs: ajouterJoursParis(ilYaVingtJours.toMillis(), 30),
    });
  });

  it('une édition ouverte sans rappel lisible : écartée de la liste et journalisée, les autres s’affichent', async () => {
    await poserEdition('e1');
    await poserEdition('e2');
    await etat.base!.collection('editions').doc('e1').update({ rappelAvantEcheanceJours: FieldValue.delete() });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await editionsOuvertesPourMoi()).map((ligne) => ligne.editionId)).toEqual(['e2']);
      expect(bruit).toHaveBeenCalledWith(
        'Édition e1 écartée de la liste du salarié : réglages illisibles',
        expect.objectContaining({ name: 'ErreurReglagesRattrapage' }),
      );
    } finally {
      bruit.mockRestore();
    }
    // Ouverte directement, c'est la panne nommée : jamais un retour à 5 jours.
    await expect(lirePassation('e1')).rejects.toMatchObject({ name: 'ErreurReglagesRattrapage' });
  });

  it('aucune édition ouverte : une liste vide', async () => {
    await poserEdition('close', { statut: 'close' });
    expect(await editionsOuvertesPourMoi()).toEqual([]);
  });
});

/* ------------------------------------------------------------------ routes */

function requete(chemin: string, corps?: unknown): Request {
  return new Request(`http://localhost/api/questionnaires${chemin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: corps === undefined ? undefined : typeof corps === 'string' ? corps : JSON.stringify(corps),
  });
}

const contexte = (editionId: string) => ({ params: Promise.resolve({ editionId }) });

describe('/api/questionnaires/[editionId]/…', () => {
  it('commencer rend la vue de la passation, sans bonne réponse ni explication', async () => {
    await poserEdition('e1');
    const reponse = await routeCommencer.POST(requete('/e1/commencer'), contexte('e1'));
    expect(reponse.status).toBe(200);
    const texte = await reponse.text();
    sansCorrige(texte);
    expect(JSON.parse(texte)).toMatchObject({
      etat: 'enCours',
      tentative: { numero: 1, statut: 'enCours' },
      edition: { id: 'e1', nombreQuestions: 3 },
    });
  });

  it('commencer après une réussite : 409, rien n’est créé', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await toutJuste('e1');
    await terminer('e1');
    const reponse = await routeCommencer.POST(requete('/e1/commencer'), contexte('e1'));
    expect(reponse.status).toBe(409);
    expect(await reponse.json()).toEqual({ erreur: expect.stringMatching(/réussi/) });
    expect(await tentativesEnBase('e1')).toHaveLength(1);
  });

  it('terminer sur un échec : la réponse ne porte aucune clé de correction', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await repondre('e1', 'q1', ['f']);
    const reponse = await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    expect(reponse.status).toBe(200);
    const texte = await reponse.text();
    sansCorrection(texte);
    expect(JSON.parse(texte)).toMatchObject({ numero: 1, reussi: false, plan: PLAN_CONSOLIDATION_REMIS });
  });

  it('reponse enregistre (204, sans corps) ; 400 sur un corps illisible ; 422 sur une option étrangère', async () => {
    await poserEdition('e1');
    await commencer('e1');

    const enregistree = await routeReponse.POST(
      requete('/e1/reponse', { questionId: 'q1', options: ['f'] }),
      contexte('e1'),
    );
    expect(enregistree.status).toBe(204);
    const texte = await enregistree.text();
    expect(texte).toBe('');
    sansCorrige(texte);

    const illisible = await routeReponse.POST(requete('/e1/reponse', '{pas du json'), contexte('e1'));
    expect(illisible.status).toBe(400);
    expect(await illisible.json()).toEqual({ erreur: 'Requête illisible.' });

    const etrangere = await routeReponse.POST(
      requete('/e1/reponse', { questionId: 'q1', options: ['a'] }),
      contexte('e1'),
    );
    expect(etrangere.status).toBe(422);
    expect(await etrangere.json()).toMatchObject({ erreur: expect.any(String), problemes: expect.any(Array) });
  });

  it('terminer rend le résultat, puis 409 avec le même résultat', async () => {
    await poserEdition('e1');
    await commencer('e1');

    const premiere = await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    expect(premiere.status).toBe(200);
    const resultat: unknown = await premiere.json();
    expect(resultat).toMatchObject({ pourcentage: 0, reussi: false, plan: PLAN_CONSOLIDATION_REMIS });

    const seconde = await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    expect(seconde.status).toBe(409);
    expect(await seconde.json()).toEqual({ erreur: expect.any(String), resultat });
  });

  it('terminer confie l’envoi du mail à after(), une fois, pour l’envoi de la session', async () => {
    await poserEdition('e1');
    await commencer('e1');

    await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    // Rien ne part avant la réponse : la tâche est seulement confiée.
    expect(etat.envoyes).toEqual([]);
    expect(etat.apres).toHaveLength(1);

    // Le second « Terminer » ne confie rien : un mail par passation.
    await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    expect(etat.apres).toHaveLength(1);

    const tache = etat.apres[0]!;
    await (typeof tache === 'function' ? tache() : tache);
    expect(etat.envoyes).toEqual([`e1_${CAMILLE.uid}_1`]);
    expect((await envoi('e1').get()).exists).toBe(true);
  });

  it('une seconde tentative confie l’envoi de son propre mail', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    await commencer('e1');
    await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));

    for (const tache of etat.apres) await (typeof tache === 'function' ? tache() : tache);
    expect(etat.envoyes).toEqual([`e1_${CAMILLE.uid}_1`, `e1_${CAMILLE.uid}_2`]);
  });

  it('terminer refusé (édition close) ne confie aucun envoi', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await clore('e1');
    expect((await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'))).status).toBe(409);
    expect(etat.apres).toEqual([]);
  });

  it('terminer sur une édition close : 409 avec le message', async () => {
    await poserEdition('e1');
    await commencer('e1');
    await clore('e1');
    const reponse = await routeTerminer.POST(requete('/e1/terminer'), contexte('e1'));
    expect(reponse.status).toBe(409);
    expect(await reponse.json()).toEqual({ erreur: expect.stringMatching(/^Ce questionnaire est clos/) });
  });

  it('sans session : 401 partout, même sur un corps mal formé, et rien n’est écrit', async () => {
    await poserEdition('e1');
    etat.session = null;

    for (const reponse of [
      await routeCommencer.POST(requete('/e1/commencer'), contexte('e1')),
      await routeReponse.POST(requete('/e1/reponse', '{pas du json'), contexte('e1')),
      await routeReponse.POST(requete('/a%2Fb/reponse', { questionId: 3 }), contexte('a/b')),
      await routeTerminer.POST(requete('/e1/terminer'), contexte('e1')),
    ]) {
      expect(reponse.status).toBe(401);
    }
    expect((await etat.base!.collection('editions').doc('e1').collection('passations').get()).size).toBe(0);
  });

  it('404 sur une édition absente', async () => {
    const reponse = await routeCommencer.POST(requete('/absente/commencer'), contexte('absente'));
    expect(reponse.status).toBe(404);
  });

  it('une panne remonte : elle ne devient pas un refus', async () => {
    await etat.base!.collection('editions').doc('abimee').set({ questionnaireId: 'q', numero: 1, statut: 'publiee' });
    await expect(routeCommencer.POST(requete('/abimee/commencer'), contexte('abimee'))).rejects.toThrow(
      'statut inconnu',
    );
    await expect(
      routeReponse.POST(requete('/abimee/reponse', { questionId: 'q1', options: [] }), contexte('abimee')),
    ).rejects.toThrow('statut inconnu');
    await expect(routeTerminer.POST(requete('/abimee/terminer'), contexte('abimee'))).rejects.toThrow(
      'statut inconnu',
    );
  });
});
