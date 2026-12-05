import { inspect } from 'node:util';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { FieldValue, getFirestore, Query, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { empreinteDe } from '@/lib/questionnaires/empreinte';
import { dateDuMail } from '@/lib/questionnaires/mail';
import { ajouterJoursParis } from '@/lib/questionnaires/rattrapage';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

import { erreurSmtp, type RefusPartiel } from '../aide/faux';

/**
 * L'envoi du mail de fin, sa reprise et sa relance, puis la planification du
 * rappel à l'échéance et du rapport d'état à la qualité, et leur envoi, sur l'émulateur, par les
 * vraies transactions et le vrai module SMTP. Seuls la session et le transport
 * de Nodemailer sont simulés : la session est l'entrée du module, le transport
 * le monde d'en face — un vrai `streamTransport` de Nodemailer, qui compose le
 * vrai message sans réseau (`fauxCreerTransport`), et dont les refus ont la
 * forme exacte des erreurs de Nodemailer (`erreurSmtp`).
 *
 * **Les envois sont créés par le vrai `terminer`** (CLAUDE.md : une fixture qui
 * imite un document écrit par le serveur est construite par le code du
 * serveur). Les états de départ — un échec à deux tentatives, un bail expiré —
 * s'obtiennent ensuite en modifiant ce document-là.
 */

const CAMILLE = { uid: 'uid-camille', email: 'camille.durand@medere.fr', nom: 'Camille Durand' };
const EXPEDITEUR = 'qualite@medere.fr';
// Factice : seize lettres minuscules, la forme qu'exige la validation.
const MOT_DE_PASSE = 'motdepassefactic';

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  session: null as { uid: string; email: string; nom: string } | null,
  qualite: false,
  // `QUALITE_EMAILS` : la liste initiale des destinataires d'un questionnaire
  // créé, et celle d'un questionnaire qui n'en porte pas.
  qualiteEmails: [] as string[],
}));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    // Deux adresses par défaut : le rapport d'état part à toute la liste, en un
    // seul message. Un accesseur, pour qu'un test puisse la changer, comme un
    // déploiement qui change la variable.
    get adressesQualite() {
      return etat.qualiteEmails;
    },
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: EXPEDITEUR, motDePasseApplication: MOT_DE_PASSE },
  },
}));

// Chaque message composé est noté, puis consomme un sort de `suite` : rendre,
// et l'envoi réussit (aux destinataires que le sort ne refuse pas) ; lever, et
// il échoue comme sur le réseau.
vi.mock(import('nodemailer'), async (original) => {
  const vrai = await original();
  const { fauxCreerTransport } = await import('../aide/faux');
  const createTransport = fauxCreerTransport(vrai, async (_options, mime) => {
    envoisSmtp.push(mime);
    const sort = suite.shift();
    if (!sort) throw new Error('Aucun sort prévu pour cet envoi SMTP.');
    return sort();
  });
  return { ...vrai, createTransport, default: { ...vrai.default, createTransport } };
});

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

// La même règle que les vraies gardes : 401 sans session, 403 sans le rôle.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  const session = () =>
    etat.session && {
      ...etat.session,
      admin: false,
      qualite: etat.qualite,
      commercial: false,
      renouvellementConseille: false,
    };
  const exigerSession = async () => {
    const courante = session();
    if (!courante) throw new vrai.ErreurAcces('Vous devez être connecté pour accéder à cette page.', 401);
    return courante;
  };
  return {
    ...vrai,
    lireSession: async () => session(),
    exigerSession,
    exigerQualite: async () => {
      const courante = await exigerSession();
      if (!courante.qualite) throw new vrai.ErreurAcces("Cet espace est réservé à l'équipe qualité.", 403);
      return courante;
    },
  };
});

const { commencer, repondre, terminer } = await import('@/lib/serveur/passations');
const { envoyer, planifierRappels, planifierRapports, relancerEnvoi, reprendreEnvois } = await import(
  '@/lib/serveur/envois'
);
const { ErreurEtat, ErreurIntrouvable } = await import('@/lib/serveur/erreurs-questionnaires');
const { DETAIL_SANS_ADRESSE, MESSAGE_SANS_ADRESSE, MESSAGE_SANS_ADRESSE_RAPPORT_FINAL } = await import(
  '@/lib/serveur/rapports'
);
const { ErreurAcces } = await import('@/lib/auth/session-serveur');
const routeRelancer = await import('@/app/api/qualite/envois/[envoiId]/relancer/route');
const {
  cloreEdition,
  creerQuestionnaire,
  listerQuestionnaires,
  modifierDestinatairesRapport,
  modifierEffectif,
  produireRapportFinal,
  resultatsEdition,
} = await import('@/lib/serveur/questionnaires');

/* ------------------------------------------------------------------ SMTP */

type Reponse = () => void | RefusPartiel | Promise<void | RefusPartiel>;

/** Les messages MIME composés, dans l'ordre, partis ou refusés. */
let envoisSmtp: string[];
let suite: Reponse[];

const accepte: Reponse = () => {};
// Un refus de Gmail à la commande RCPT TO, tel que Nodemailer le lève.
const refuse: Reponse = () => {
  throw erreurSmtp(
    "Can't send mail - all recipients were rejected",
    'EENVELOPE',
    '550 5.1.1 The email account that you tried to reach does not exist.',
    'RCPT TO',
  );
};

/** Le corps d'un message, décodé selon son `Content-Transfer-Encoding`, en fins de ligne CRLF. */
function corpsDe(raw: string): string {
  const brut = raw.slice(raw.indexOf('\r\n\r\n') + 4);
  if (/^Content-Transfer-Encoding: base64$/m.test(raw.slice(0, raw.indexOf('\r\n\r\n')).replace(/\r/g, ''))) {
    return Buffer.from(brut.replace(/\r\n/g, ''), 'base64').toString('utf8');
  }
  return brut.replace(/\r\n$/, '');
}

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'envois');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.session = CAMILLE;
  etat.qualite = false;
  etat.qualiteEmails = ['justine@medere.fr', 'harry@medere.fr'];
  envoisSmtp = [];
  suite = [];
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'envois', 'journalAudit']) {
    await base.recursiveDelete(base.collection(collection));
  }
  await questionnairePose();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------- fixtures */

const JUSTINE = { uid: 'uid-justine', email: 'justine@medere.fr', nom: 'Justine' };

/**
 * Le questionnaire `q-hygiene`, auquel les éditions des fixtures se
 * rattachent, **tel que `creerQuestionnaire` le crée** (CLAUDE.md : une fixture
 * qui imite un document écrit par le serveur est construite par le code du
 * serveur) : le vrai `creerQuestionnaire`, dont le document est recopié sous
 * l'identifiant attendu. Ses destinataires valent donc `QUALITE_EMAILS`.
 */
async function questionnairePose(): Promise<void> {
  const avant = { session: etat.session, qualite: etat.qualite };
  etat.session = JUSTINE;
  etat.qualite = true;
  try {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    const base = etat.base!;
    const cree = await base.collection('questionnaires').doc(questionnaireId).get();
    await base.collection('questionnaires').doc('q-hygiene').set(cree.data()!);
    await cree.ref.delete();
    await base.collection('editions').doc(editionId).delete();
  } finally {
    etat.session = avant.session;
    etat.qualite = avant.qualite;
  }
}

function contenu(): ContenuEdition {
  return {
    titre: 'Hygiène des mains',
    description: 'Les cinq moments.',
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
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}, vous avez obtenu {score}.' },
    mailRappel: {
      objet: 'Rappel : {questionnaire} avant le {echeance}',
      corps: 'Bonjour {prenom} ({nom}), le {date} vous avez obtenu {score} pour {seuil}. Refaites-le avant le {echeance}.',
    },
    mailRapport: {
      objet: 'Rapport : {questionnaire}, {termines} sur {concernes}',
      corps:
        'Ouvert le {ouverteLe}, clôture prévue : {cloturePrevue}.\n' +
        'Concernés (effectif déclaré) : {concernes}\nTerminés : {termines} ({pourcentageTermines})\n' +
        'Réussis au premier passage : {reussisPremierPassage}\nEn rattrapage : {enRattrapage}\n' +
        'Dont délai dépassé : {delaiDepasse}\nPas commencé : {pasCommence}\n{lien}',
    },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

/**
 * Un envoi tel que la fin d'une passation le laisse : édition ouverte posée
 * comme l'éditeur la laisse, puis `commencer` et `terminer` réels.
 */
async function envoiPrepare(
  editionId: string,
  uid = CAMILLE.uid,
  identite: { email: string; nom: string } = CAMILLE,
  edition: ContenuEdition = contenu(),
): Promise<string> {
  const maintenant = Timestamp.now();
  await etat.base!.collection('editions').doc(editionId).set({
    questionnaireId: 'q-hygiene',
    numero: 1,
    statut: 'ouverte',
    ...edition,
    empreinte: empreinteDe(edition),
    version: 2,
    creeLe: maintenant,
    modifieLe: maintenant,
    ouverteLe: maintenant,
    closeLe: null,
    ouvertePar: 'justine@medere.fr',
    closePar: null,
  });
  const avant = etat.session;
  etat.session = { ...identite, uid };
  await commencer(editionId);
  await terminer(editionId);
  etat.session = avant;
  // Le mail de fin de la tentative 1 : `envois/{editionId}_{uid}_{numero}`.
  return `${editionId}_${uid}_1`;
}

const doc = (id: string) => etat.base!.collection('envois').doc(id);

async function rejet(promesse: Promise<unknown>): Promise<unknown> {
  return promesse.then(
    () => new Error('La promesse a été tenue alors qu’un refus était attendu.'),
    (erreur: unknown) => erreur,
  );
}

const ilYA = (ms: number) => Timestamp.fromMillis(Date.now() - ms);
const dans = (ms: number) => Timestamp.fromMillis(Date.now() + ms);

/* ---------------------------------------------------------------- envoyer */

describe('envoyer', () => {
  it('succès : envoye, envoyeLe et idMessage posés, bail levé, le texte rendu à la fin est celui qui part', async () => {
    const id = await envoiPrepare('e1');
    suite.push(accepte);

    expect(await envoyer(id)).toBe('envoye');

    const apres = (await doc(id).get()).data()!;
    expect(apres).toMatchObject({
      statut: 'envoye',
      // Le Message-ID que compose Nodemailer, au domaine de l'expéditeur.
      idMessage: expect.stringMatching(/^<.+@medere\.fr>$/),
      envoyeLe: expect.any(Timestamp),
      reserveJusquA: null,
      tentatives: 0,
      derniereErreur: null,
    });
    const raw = envoisSmtp[0]!;
    expect(raw).toContain(`From: ${EXPEDITEUR}`);
    expect(raw).toContain('To: camille.durand@medere.fr');
    expect(raw).toContain(`Message-ID: ${apres.idMessage as string}`);
    expect(corpsDe(raw).replace(/\r\n/g, '\n')).toBe(apres.corps);
  });

  it('refus du serveur SMTP : echec, une tentative, le code et la réponse du serveur', async () => {
    const id = await envoiPrepare('e1');
    suite.push(refuse);

    expect(await envoyer(id)).toBe('echec');

    const apres = (await doc(id).get()).data()!;
    expect(apres).toMatchObject({ statut: 'echec', tentatives: 1, reserveJusquA: null, idMessage: null, envoyeLe: null });
    expect(apres.derniereErreur).toMatch(/550/);
    expect(apres.derniereErreur).toContain('does not exist');
    expect(apres.derniereErreur).not.toContain(MOT_DE_PASSE);
  });

  it('tronque le message d’erreur à 500 caractères', async () => {
    const id = await envoiPrepare('e1');
    suite.push(() => {
      throw erreurSmtp('Message failed', 'EMESSAGE', `552 ${'x'.repeat(2000)}`, 'DATA');
    });

    await envoyer(id);

    expect(((await doc(id).get()).get('derniereErreur') as string).length).toBe(500);
  });

  it('deux envois simultanés du même mail : un seul part, l’autre rend dejaPris', async () => {
    const id = await envoiPrepare('e1');
    // Le serveur répond lentement : sans réservation, le second appel lirait encore
    // « aEnvoyer » et enverrait à son tour.
    suite.push(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      return accepte();
    }, accepte);

    const issues = await Promise.all([envoyer(id), envoyer(id)]);

    expect(issues.sort()).toEqual(['dejaPris', 'envoye']);
    expect(envoisSmtp).toHaveLength(1);
    expect((await doc(id).get()).get('statut')).toBe('envoye');
  });

  it('ne renvoie pas un mail déjà parti, ni un échec à bout de tentatives, ni un envoi au bail valide', async () => {
    const parti = await envoiPrepare('e1');
    suite.push(accepte);
    await envoyer(parti);
    expect(await envoyer(parti)).toBe('dejaPris');

    const epuise = await envoiPrepare('e2');
    await doc(epuise).update({ statut: 'echec', tentatives: 3 });
    expect(await envoyer(epuise)).toBe('dejaPris');

    const tenu = await envoiPrepare('e3');
    await doc(tenu).update({ statut: 'enCours', reserveJusquA: dans(60_000) });
    expect(await envoyer(tenu)).toBe('dejaPris');

    expect(envoisSmtp).toHaveLength(1);
  });

  it('un envoi inconnu, ou un identifiant qui sortirait de la collection, est introuvable', async () => {
    expect(await rejet(envoyer('absent_uid'))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(envoyer('envois/x'))).toBeInstanceOf(ErreurIntrouvable);
    expect(envoisSmtp).toEqual([]);
  });
});

/* ------------------------------------------------------------ la reprise */

describe('reprendreEnvois', () => {
  it('reprend un échec à deux tentatives et un bail expiré ; laisse un échec à trois et un bail valide', async () => {
    const aDeux = await envoiPrepare('e1');
    await doc(aDeux).update({ statut: 'echec', tentatives: 2, derniereErreur: 'Serveur SMTP injoignable (ECONNECTION).' });
    const expire = await envoiPrepare('e2');
    await doc(expire).update({ statut: 'enCours', reserveJusquA: ilYA(1_000) });
    const aTrois = await envoiPrepare('e3');
    await doc(aTrois).update({ statut: 'echec', tentatives: 3 });
    const tenu = await envoiPrepare('e4');
    await doc(tenu).update({ statut: 'enCours', reserveJusquA: dans(4 * 60_000) });
    suite.push(accepte, refuse);

    const rapport = await reprendreEnvois();

    expect(rapport).toEqual({ repris: 2, envoyes: 1, echecs: 1, pannes: 0, restants: 0, caducs: 0 });
    const statuts = await Promise.all([aDeux, expire, aTrois, tenu].map(async (id) => (await doc(id).get()).data()!));
    // Les deux repris : l'un est parti, l'autre a échoué — l'ordre dépend de la base.
    expect(statuts.slice(0, 2).map((s) => s.statut).sort()).toEqual(['echec', 'envoye']);
    expect(statuts[2]).toMatchObject({ statut: 'echec', tentatives: 3 });
    expect(statuts[3]).toMatchObject({ statut: 'enCours' });
    expect(envoisSmtp).toHaveLength(2);
  });

  it('reprend un « aEnvoyer » que l’envoi direct n’a jamais pris, passé le délai du bail, et pas avant', async () => {
    const oublie = await envoiPrepare('e1');
    await doc(oublie).update({ creeLe: ilYA(6 * 60_000) });
    const recent = await envoiPrepare('e2');
    suite.push(accepte);

    expect(await reprendreEnvois()).toEqual({ repris: 1, envoyes: 1, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
    expect((await doc(oublie).get()).get('statut')).toBe('envoye');
    expect((await doc(recent).get()).get('statut')).toBe('aEnvoyer');
  });

  it('n’a jamais plus de cinq envois en vol à la fois', async () => {
    for (let index = 0; index < 12; index += 1) {
      const id = await envoiPrepare(`e${index}`);
      await doc(id).update({ statut: 'echec', tentatives: 1 });
    }
    let enVol = 0;
    let maximum = 0;
    for (let index = 0; index < 12; index += 1) {
      suite.push(async () => {
        enVol += 1;
        maximum = Math.max(maximum, enVol);
        await new Promise((resolve) => setTimeout(resolve, 20));
        enVol -= 1;
        return accepte();
      });
    }

    expect(await reprendreEnvois()).toEqual({ repris: 12, envoyes: 12, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
    expect(maximum).toBeLessThanOrEqual(5);
    expect(maximum).toBeGreaterThan(1);
  });

  it('une file vide rend des zéros', async () => {
    expect(await reprendreEnvois()).toEqual({ repris: 0, envoyes: 0, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
  });

  it('un envoi en panne n’arrête pas la file : les autres partent, la panne est comptée et journalisée', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const id = await envoiPrepare(`e${index}`);
      await doc(id).update({ statut: 'echec', tentatives: 1 });
      ids.push(id);
    }
    // Le dernier disparaît pendant la première vague : après la requête, avant
    // sa propre réservation. Sa transaction lève `ErreurIntrouvable`.
    const disparu = ids.at(-1)!;
    let supprime = false;
    for (let index = 0; index < 6; index += 1) {
      suite.push(async () => {
        if (!supprime) {
          supprime = true;
          await doc(disparu).delete();
        }
        return accepte();
      });
    }
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await reprendreEnvois()).toEqual({ repris: 7, envoyes: 6, echecs: 0, pannes: 1, restants: 0, caducs: 0 });
      expect(bruit).toHaveBeenCalledWith(expect.stringContaining(disparu), expect.any(ErreurIntrouvable));
    } finally {
      bruit.mockRestore();
    }
    for (const id of ids.slice(0, 6)) expect((await doc(id).get()).get('statut')).toBe('envoye');
  });

  it('le budget de temps épuisé, aucune vague ne part, et le rapport dit ce qui reste', async () => {
    for (let index = 0; index < 3; index += 1) {
      const id = await envoiPrepare(`e${index}`);
      await doc(id).update({ statut: 'echec', tentatives: 1 });
    }

    expect(await reprendreEnvois({ budgetMs: 0 })).toEqual({
      repris: 0,
      envoyes: 0,
      echecs: 0,
      pannes: 0,
      restants: 3,
      caducs: 0,
    });
    expect(envoisSmtp).toEqual([]);
  });

  it('reprendre un bail expiré compte une tentative ; à la troisième, l’envoi passe en échec sans repartir', async () => {
    const interrompu = await envoiPrepare('e1');
    await doc(interrompu).update({ statut: 'enCours', tentatives: 0, reserveJusquA: ilYA(1_000) });
    const recidive = await envoiPrepare('e2');
    await doc(recidive).update({ statut: 'enCours', tentatives: 2, reserveJusquA: ilYA(1_000) });
    suite.push(refuse);

    expect(await reprendreEnvois()).toEqual({ repris: 2, envoyes: 0, echecs: 1, pannes: 0, restants: 0, caducs: 0 });

    // L'interruption compte, puis le refus du serveur : deux tentatives.
    expect((await doc(interrompu).get()).data()).toMatchObject({ statut: 'echec', tentatives: 2 });
    // La troisième interruption : plus d'envoi, l'espace qualité le verra.
    expect((await doc(recidive).get()).data()).toMatchObject({
      statut: 'echec',
      tentatives: 3,
      reserveJusquA: null,
      derniereErreur: expect.stringMatching(/interrompu/),
    });
    expect(envoisSmtp).toHaveLength(1);
  });
});

/* ------------------------------------------------- la trace d'un échec */

describe('la trace d’un échec hors de la base', () => {
  // Une réponse de Gmail à un mot de passe d'application révoqué, plus longue
  // que ce que la base garde : le journal la prend entière.
  const reponseRevoque = `535 5.7.8 Username and Password not accepted. ${'Learn more at support. '.repeat(30)}`;
  const revoque: Reponse = () => {
    throw erreurSmtp('Invalid login', 'EAUTH', reponseRevoque, 'AUTH PLAIN');
  };

  it('chaque échec écrit une ligne : un avertissement tant qu’une reprise viendra, une erreur au définitif', async () => {
    const avertissements = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const id = await envoiPrepare('e1');
      suite.push(revoque);
      expect(await envoyer(id)).toBe('echec');

      expect((await doc(id).get()).data()).toMatchObject({ statut: 'echec', tentatives: 1, natureErreur: 'authentification' });
      expect(erreurs).not.toHaveBeenCalled();
      expect(avertissements).toHaveBeenCalledTimes(1);
      const premiere = String(avertissements.mock.calls[0]?.[0]);
      expect(premiere).toContain(`Envoi ${id} (fin) en échec, tentative 1/3.`);
      expect(premiere).toContain('Nature : authentification.');
      // Le motif entier, au-delà des 500 caractères gardés en base.
      expect(premiere).toContain('authentification (535)');
      expect(premiere).toContain(reponseRevoque.trim().replace(/\s+/g, ' ').slice(-60));
      expect(((await doc(id).get()).get('derniereErreur') as string).length).toBe(500);

      // Les deux reprises suivantes : la troisième est définitive, et le dit.
      await doc(id).update({ tentatives: 2 });
      suite.push(revoque);
      expect(await reprendreEnvois()).toMatchObject({ echecs: 1 });
      expect((await doc(id).get()).data()).toMatchObject({ tentatives: 3, natureErreur: 'authentification' });
      expect(avertissements).toHaveBeenCalledTimes(1);
      expect(erreurs).toHaveBeenCalledTimes(1);
      const definitive = String(erreurs.mock.calls[0]?.[0]);
      expect(definitive).toContain(`Envoi ${id} (fin) en échec, tentative 3/3, définitif`);
      expect(definitive).toContain('Nature : authentification.');
      expect(definitive).toContain('authentification (535)');
      // Aucune adresse : l'identifiant porte un uid.
      expect(definitive).not.toContain(CAMILLE.email);
    } finally {
      avertissements.mockRestore();
      erreurs.mockRestore();
    }
  });

  it('un envoi interrompu trois fois : natureErreur « interrompu », et une erreur au journal', async () => {
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const id = await envoiPrepare('e1');
      await doc(id).update({ statut: 'enCours', tentatives: 2, reserveJusquA: ilYA(1_000) });

      expect(await envoyer(id)).toBe('dejaPris');

      expect((await doc(id).get()).data()).toMatchObject({ statut: 'echec', tentatives: 3, natureErreur: 'interrompu' });
      expect(erreurs).toHaveBeenCalledTimes(1);
      expect(String(erreurs.mock.calls[0]?.[0])).toMatch(
        new RegExp(`^Envoi ${id} \\(fin\\) en échec, tentative 3/3, définitif.*Nature : interrompu\\. Motif : Envoi interrompu`),
      );
    } finally {
      erreurs.mockRestore();
    }
  });

  it('un envoi reparti efface la nature de son échec', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = await envoiPrepare('e1');
    suite.push(revoque);
    await envoyer(id);
    suite.push(accepte);
    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1 });
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'envoye', derniereErreur: null, natureErreur: null });
  });

  it('chaque refus du module SMTP porte sa nature', async () => {
    const { envoyerMail, ErreurEnvoi } = await import('@/lib/mail/smtp');
    const nature = async (sort: Reponse | null, a: string | string[] = CAMILLE.email) => {
      if (sort) suite.push(sort);
      const erreur = await rejet(envoyerMail({ a, objet: 'Objet', corps: 'Corps' }));
      if (!(erreur instanceof ErreurEnvoi)) throw new Error(`ErreurEnvoi attendue : ${String(erreur)}`);
      return erreur.nature;
    };
    expect(await nature(revoque)).toBe('authentification');
    expect(await nature(refuse)).toBe('refusServeur');
    expect(
      await nature(() => {
        throw erreurSmtp('Message failed', 'EMESSAGE', '552 trop gros', 'DATA');
      }),
    ).toBe('refusServeur');
    expect(
      await nature(() => {
        throw erreurSmtp('Connection timeout', 'ETIMEDOUT', false, 'CONN');
      }),
    ).toBe('injoignable');
    expect(
      await nature(() => {
        throw erreurSmtp('connect ECONNREFUSED', 'ECONNECTION', false, 'CONN');
      }),
    ).toBe('injoignable');
    expect(await nature(null, [])).toBe('adresse');
    expect(await nature(null, 'pas une adresse')).toBe('adresse');
  });
});

/* ------------------------------------------------------------ la relance */

describe('relancerEnvoi', () => {
  it('remet les tentatives à zéro, puis envoie', async () => {
    const id = await envoiPrepare('e1');
    await doc(id).update({ statut: 'echec', tentatives: 3, derniereErreur: 'Serveur SMTP injoignable (ECONNECTION).' });
    etat.qualite = true;
    suite.push(refuse);

    // Un échec relancé qui échoue encore repart de zéro : une tentative, pas quatre.
    expect(await relancerEnvoi(id)).toBe('echec');
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'echec', tentatives: 1 });

    await doc(id).update({ tentatives: 3 });
    suite.push(accepte);
    expect(await relancerEnvoi(id)).toBe('envoye');
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'envoye', tentatives: 0, derniereErreur: null });
  });

  it('inscrit chaque relance au journal : qui, quand, quel envoi, rien de plus', async () => {
    const id = await envoiPrepare('e1');
    await doc(id).update({ statut: 'echec', tentatives: 3 });
    etat.qualite = true;
    suite.push(refuse);
    const avant = Date.now();
    await relancerEnvoi(id);
    await doc(id).update({ tentatives: 3 });
    suite.push(accepte);
    await relancerEnvoi(id);

    const entrees = (await etat.base!.collection('journalAudit').where('action', '==', 'relance').get()).docs.map(
      (d) => d.data(),
    );
    // Deux relances, deux traces : celle qui a encore échoué compte autant que l'autre.
    expect(entrees).toHaveLength(2);
    for (const entree of entrees) {
      expect(Object.keys(entree).sort()).toEqual(['action', 'envoiId', 'le', 'par']);
      expect(entree).toMatchObject({ action: 'relance', envoiId: id, par: CAMILLE.email });
      expect((entree.le as Timestamp).toMillis()).toBeGreaterThanOrEqual(avant - 1000);
    }
  });

  it('une relance refusée ne laisse aucune trace', async () => {
    etat.qualite = true;
    const parti = await envoiPrepare('e1');
    suite.push(accepte);
    await envoyer(parti);
    await rejet(relancerEnvoi(parti));
    const tenu = await envoiPrepare('e2');
    await doc(tenu).update({ statut: 'enCours', reserveJusquA: dans(60_000) });
    await rejet(relancerEnvoi(tenu));
    etat.qualite = false;
    const echoue = await envoiPrepare('e3');
    await doc(echoue).update({ statut: 'echec', tentatives: 3 });
    await rejet(relancerEnvoi(echoue));

    expect((await etat.base!.collection('journalAudit').where('action', '==', 'relance').get()).size).toBe(0);
  });

  it('refuse un mail déjà parti, et un envoi en cours ailleurs', async () => {
    etat.qualite = true;
    const parti = await envoiPrepare('e1');
    suite.push(accepte);
    await envoyer(parti);
    expect(await rejet(relancerEnvoi(parti))).toBeInstanceOf(ErreurEtat);

    const tenu = await envoiPrepare('e2');
    await doc(tenu).update({ statut: 'enCours', reserveJusquA: dans(60_000) });
    expect(await rejet(relancerEnvoi(tenu))).toBeInstanceOf(ErreurEtat);
    expect(envoisSmtp).toHaveLength(1);
  });

  it('exige la qualité avant tout, même sur un identifiant mal formé', async () => {
    const id = await envoiPrepare('e1');
    await doc(id).update({ statut: 'echec', tentatives: 3 });

    const refus = await rejet(relancerEnvoi(id));
    expect(refus).toBeInstanceOf(ErreurAcces);
    expect((refus as InstanceType<typeof ErreurAcces>).statut).toBe(403);
    expect(await rejet(relancerEnvoi('a/b'))).toBeInstanceOf(ErreurAcces);
    expect((await doc(id).get()).get('tentatives')).toBe(3);
    expect(envoisSmtp).toEqual([]);
  });

  it('la route : 200 avec le statut, 409 sur un mail parti, 403 sans la qualité, 404 sur un inconnu', async () => {
    const id = await envoiPrepare('e1');
    await doc(id).update({ statut: 'echec', tentatives: 3 });
    const appel = (envoiId: string) =>
      routeRelancer.POST(new Request(`http://localhost/api/qualite/envois/${envoiId}/relancer`, { method: 'POST' }), {
        params: Promise.resolve({ envoiId }),
      });

    expect((await appel(id)).status).toBe(403);

    etat.qualite = true;
    suite.push(accepte);
    const reponse = await appel(id);
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ statut: 'envoye' });

    const encore = await appel(id);
    expect(encore.status).toBe(409);
    expect(await encore.json()).toEqual({ erreur: expect.any(String) });

    expect((await appel('inconnu_uid')).status).toBe(404);
  });

  it('un refus qui porterait le mot de passe et l’adresse expéditrice : ni dans l’erreur, ni en base, ni dans la réponse de « Relancer », ni au journal', async () => {
    // Gmail ne les renvoie pas ; le module les retire quand même, par prudence.
    const jetonPlain = Buffer.from(`\0${EXPEDITEUR}\0${MOT_DE_PASSE}`).toString('base64');
    const reponseBavarde = `535 5.7.8 ${MOT_DE_PASSE} refused for ${EXPEDITEUR.toUpperCase()} (${jetonPlain}) <${EXPEDITEUR}>`;
    const fuite: Reponse = () => {
      throw erreurSmtp('Invalid login', 'EAUTH', reponseBavarde, 'AUTH PLAIN');
    };
    // Une erreur que le module ne sait pas nommer : elle remonte en panne, et la reprise la journalise.
    const panne: Reponse = () => {
      throw erreurSmtp(`Unexpected ${MOT_DE_PASSE} for ${EXPEDITEUR}`, 'ECONFIG', false, 'API');
    };
    const secrets = [MOT_DE_PASSE, EXPEDITEUR, jetonPlain];
    const propre = (texte: string) => {
      for (const secret of secrets) expect(texte.toLowerCase()).not.toContain(secret.toLowerCase());
    };
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    const avertissements = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // 1. Le message de l'`ErreurEnvoi`, au plus près du module.
      const { envoyerMail, ErreurEnvoi } = await import('@/lib/mail/smtp');
      suite.push(fuite);
      const erreur = await rejet(envoyerMail({ a: CAMILLE.email, objet: 'Objet', corps: 'Corps' }));
      expect(erreur).toBeInstanceOf(ErreurEnvoi);
      expect((erreur as Error).message).toMatch(/535/);
      propre((erreur as Error).message);

      // 2. `derniereErreur`, après un envoi direct refusé.
      const id = await envoiPrepare('e1');
      suite.push(fuite);
      expect(await envoyer(id)).toBe('echec');
      const derniere = (await doc(id).get()).get('derniereErreur') as string;
      expect(derniere).toMatch(/authentification \(535\)/);
      propre(derniere);

      // 3. La réponse de « Relancer », et `derniereErreur` après elle.
      etat.qualite = true;
      suite.push(fuite);
      const reponse = await routeRelancer.POST(
        new Request(`http://localhost/api/qualite/envois/${id}/relancer`, { method: 'POST' }),
        { params: Promise.resolve({ envoiId: id }) },
      );
      expect(reponse.status).toBe(200);
      const texte = await reponse.text();
      expect(JSON.parse(texte)).toEqual({ statut: 'echec' });
      propre(texte);
      propre((await doc(id).get()).get('derniereErreur') as string);

      // 4. Le journal : une panne pendant la reprise y part, masquée.
      await doc(id).update({ tentatives: 3 });
      const enPanne = await envoiPrepare('e2');
      await doc(enPanne).update({ statut: 'echec', tentatives: 1 });
      suite.push(panne);
      expect(await reprendreEnvois()).toMatchObject({ pannes: 1 });
      expect(journal).toHaveBeenCalledWith(expect.stringContaining(enPanne), expect.any(Error));
      for (const appel of journal.mock.calls) propre(inspect(appel, { depth: 5 }));
      // Les lignes de chaque échec, elles aussi : le motif entier, et masqué.
      expect(avertissements).toHaveBeenCalled();
      for (const appel of avertissements.mock.calls) propre(inspect(appel, { depth: 5 }));
    } finally {
      journal.mockRestore();
      avertissements.mockRestore();
    }
  });
});

/* ------------------------------------------------- le rappel à l'échéance */

describe('planifierRappels', () => {
  // La fin de l'échec, posée en base : 26 novembre 2026, 10 h à Paris (UTC+1).
  // Aucun changement d'heure avant mars : J+n tombe à FIN + n × 24 h, écrit en dur.
  const FIN = Date.UTC(2026, 10, 26, 9, 0);
  const JOUR = 24 * 60 * 60 * 1000;
  const ZERO = '0 %';
  const NEUF_DIX = '90 %';

  /** Un échec de Camille, terminé par le vrai `terminer`, puis daté de `finMs` (FIN par défaut). */
  async function echecPose(
    editionId: string,
    uid = CAMILLE.uid,
    finMs = FIN,
    edition: ContenuEdition = contenu(),
  ): Promise<string> {
    await envoiPrepare(editionId, uid, CAMILLE, edition);
    await etat.base!
      .collection('editions')
      .doc(editionId)
      .collection('passations')
      .doc(`${uid}_1`)
      .update({ termineLe: Timestamp.fromMillis(finMs) });
    return `${editionId}_${uid}_1_rappel`;
  }

  it('le mail de fin porte le type « fin »', async () => {
    const id = await envoiPrepare('e1');
    expect((await doc(id).get()).get('type')).toBe('fin');
  });

  it('J+9 : rien', async () => {
    const id = await echecPose('e1');
    expect(await planifierRappels({ maintenantMs: FIN + 9 * JOUR })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 0 });
    expect((await doc(id).get()).exists).toBe(false);
  });

  it('J+10 : un rappel, en aEnvoyer, le mail déjà rendu avec son échéance', async () => {
    const id = await echecPose('e1');
    expect(await planifierRappels({ maintenantMs: FIN + 10 * JOUR })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 0 });

    expect((await doc(id).get()).data()).toEqual({
      questionnaireId: 'q-hygiene',
      editionId: 'e1',
      uid: CAMILLE.uid,
      numero: 1,
      type: 'rappel',
      destinataire: CAMILLE.email,
      objet: 'Rappel : Hygiène des mains avant le 11 décembre 2026',
      corps:
        `Bonjour Camille (Camille Durand), le 26 novembre 2026 vous avez obtenu ${ZERO} pour ${NEUF_DIX}. ` +
        'Refaites-le avant le 11 décembre 2026.',
      statut: 'aEnvoyer',
      tentatives: 0,
      derniereErreur: null,
      reserveJusquA: null,
      idMessage: null,
      creeLe: expect.any(Timestamp),
      envoyeLe: null,
    });
  });

  it('un second passage le même jour : dejaLa, et le rappel reste tel quel', async () => {
    const id = await echecPose('e1');
    await planifierRappels({ maintenantMs: FIN + 10 * JOUR });
    const avant = await doc(id).get();

    expect(await planifierRappels({ maintenantMs: FIN + 10 * JOUR + 60_000 })).toEqual({
      planifies: 0,
      dejaLa: 1,
      erreurs: 0,
    });
    expect((await doc(id).get()).updateTime).toEqual(avant.updateTime);
  });

  it('J+16 sans rappel (tâche planifiée en panne) : rien, on ne relance pas après l’échéance', async () => {
    const id = await echecPose('e1');
    expect(await planifierRappels({ maintenantMs: FIN + 16 * JOUR })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 0 });
    expect((await doc(id).get()).exists).toBe(false);
  });

  it('une tentative plus récente : rien', async () => {
    const id = await echecPose('e1');
    await commencer('e1');
    expect(await planifierRappels({ maintenantMs: FIN + 11 * JOUR })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 0 });
    expect((await doc(id).get()).exists).toBe(false);
  });

  it('une édition close : rien', async () => {
    const id = await echecPose('e1');
    await etat.base!.collection('editions').doc('e1').update({ statut: 'close' });
    expect(await planifierRappels({ maintenantMs: FIN + 11 * JOUR })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 0 });
    expect((await doc(id).get()).exists).toBe(false);
  });

  it('une édition illisible n’arrête pas les autres : comptée en erreur et journalisée', async () => {
    const bon = await echecPose('e1');
    await echecPose('e2');
    await etat.base!.collection('editions').doc('e2').update({ mailRappel: FieldValue.delete() });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRappels({ maintenantMs: FIN + 10 * JOUR })).toEqual({
        planifies: 1,
        dejaLa: 0,
        erreurs: 1,
      });
      expect(bruit).toHaveBeenCalledWith("Rappels de l'édition e2 non planifiés", expect.any(Error));
    } finally {
      bruit.mockRestore();
    }
    expect((await doc(bon).get()).exists).toBe(true);
  });

  it('un délai de 30 jours et un rappel à 5 (§13.10) : rien à J+24, un rappel le matin de J+25, échéance à J+30', async () => {
    const id = await echecPose('e1', CAMILLE.uid, FIN, { ...contenu(), delaiRattrapageJours: 30 });
    // Au matin de J+10, ce qu'un J+10 figé aurait fait partir : rien.
    expect(await planifierRappels({ maintenantMs: Date.UTC(2026, 11, 6, 8, 0) })).toEqual({
      planifies: 0,
      dejaLa: 0,
      erreurs: 0,
    });
    // 20 décembre, 9 h à Paris : J+24.
    expect(await planifierRappels({ maintenantMs: Date.UTC(2026, 11, 20, 8, 0) })).toEqual({
      planifies: 0,
      dejaLa: 0,
      erreurs: 0,
    });
    expect((await doc(id).get()).exists).toBe(false);
    // 21 décembre, 9 h à Paris : J+25, cinq jours avant l'échéance du 26.
    expect(await planifierRappels({ maintenantMs: Date.UTC(2026, 11, 21, 8, 0) })).toEqual({
      planifies: 1,
      dejaLa: 0,
      erreurs: 0,
    });
    expect((await doc(id).get()).get('objet')).toBe('Rappel : Hygiène des mains avant le 26 décembre 2026');
  });

  it('un rappel à 1 jour : la veille de l’échéance, pas avant', async () => {
    const id = await echecPose('e1', CAMILLE.uid, FIN, { ...contenu(), rappelAvantEcheanceJours: 1 });
    expect(await planifierRappels({ maintenantMs: Date.UTC(2026, 11, 9, 8, 0) })).toMatchObject({ planifies: 0 });
    // 10 décembre, 9 h à Paris : la veille de l'échéance du 11 à 10 h.
    expect(await planifierRappels({ maintenantMs: Date.UTC(2026, 11, 10, 8, 0) })).toMatchObject({ planifies: 1 });
    expect((await doc(id).get()).get('objet')).toBe('Rappel : Hygiène des mains avant le 11 décembre 2026');
  });

  it('une édition ouverte sans délai : une panne nommée, comptée en erreur, sans rappel à 15 jours', async () => {
    const bon = await echecPose('e1');
    const sansDelai = await echecPose('e2');
    await etat.base!.collection('editions').doc('e2').update({ delaiRattrapageJours: FieldValue.delete() });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRappels({ maintenantMs: FIN + 10 * JOUR })).toEqual({
        planifies: 1,
        dejaLa: 0,
        erreurs: 1,
      });
      expect(bruit).toHaveBeenCalledWith(
        "Rappels de l'édition e2 non planifiés",
        expect.objectContaining({ name: 'ErreurReglagesRattrapage' }),
      );
    } finally {
      bruit.mockRestore();
    }
    expect((await doc(bon).get()).exists).toBe(true);
    expect((await doc(sansDelai).get()).exists).toBe(false);
  });

  it('une tentative illisible écarte son salarié, comptée en erreur ; les autres salariés passent', async () => {
    const bon = await echecPose('e1');
    const ecarte = await echecPose('e1', 'uid-bruno');
    await etat.base!
      .collection('editions')
      .doc('e1')
      .collection('passations')
      .doc('uid-bruno_1')
      .update({ reussi: 'peut-être' });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRappels({ maintenantMs: FIN + 10 * JOUR })).toEqual({
        planifies: 1,
        dejaLa: 0,
        erreurs: 1,
      });
      expect(bruit).toHaveBeenCalledWith(
        'Tentative editions/e1/passations/uid-bruno_1 illisible : rappel non planifié',
        expect.any(Error),
      );
    } finally {
      bruit.mockRestore();
    }
    expect((await doc(bon).get()).exists).toBe(true);
    expect((await doc(ecarte).get()).exists).toBe(false);
  });
});

/**
 * Le rappel se revérifie au moment de partir, dans la transaction qui le
 * réserve. Ces tests passent par l'horloge réelle (`reprendreEnvois`,
 * `relancerEnvoi`) : l'échec est donc daté par rapport à maintenant.
 */
describe('le rappel au moment de partir', () => {
  const JOUR = 24 * 60 * 60 * 1000;

  /** Un échec de Camille terminé il y a `jours` jours, et son rappel planifié au dixième jour. */
  async function rappelPlanifie(jours: number): Promise<{ id: string; finMs: number }> {
    const finMs = Date.now() - jours * JOUR;
    await envoiPrepare('e1');
    await etat.base!
      .collection('editions')
      .doc('e1')
      .collection('passations')
      .doc(`${CAMILLE.uid}_1`)
      .update({ termineLe: Timestamp.fromMillis(finMs) });
    expect(await planifierRappels({ maintenantMs: finMs + 10 * JOUR + 60_000 })).toMatchObject({ planifies: 1 });
    return { id: `e1_${CAMILLE.uid}_1_rappel`, finMs };
  }

  it('part par reprendreEnvois, dans la même exécution, avec {echeance} rendue', async () => {
    const { id, finMs } = await rappelPlanifie(11);
    const fin = `e1_${CAMILLE.uid}_1`;
    suite.push(accepte);

    // Le mail de fin, tout juste créé, attend encore son `after()` ; le rappel n'en a pas.
    expect(await reprendreEnvois()).toEqual({ repris: 1, envoyes: 1, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'envoye', type: 'rappel' });
    expect((await doc(fin).get()).get('statut')).toBe('aEnvoyer');

    const raw = envoisSmtp[0]!;
    expect(raw).toContain('To: camille.durand@medere.fr');
    const corps = corpsDe(raw);
    // La date dépend de maintenant ; sa forme exacte est figée par le test « J+10 » plus haut.
    expect(corps).toContain(`Refaites-le avant le ${dateDuMail(new Date(ajouterJoursParis(finMs, 15)))}.`);
  });

  it('se revérifie sur le délai de l’édition : à 30 jours, un rappel encore dû à J+26 part', async () => {
    // Avec un délai lu à 15 jours, il serait caduc : « L'échéance est passée ».
    const finMs = Date.now() - 26 * JOUR;
    await envoiPrepare('e1', CAMILLE.uid, CAMILLE, { ...contenu(), delaiRattrapageJours: 30 });
    await etat.base!
      .collection('editions')
      .doc('e1')
      .collection('passations')
      .doc(`${CAMILLE.uid}_1`)
      .update({ termineLe: Timestamp.fromMillis(finMs) });
    expect(await planifierRappels({ maintenantMs: finMs + 25 * JOUR + 60_000 })).toMatchObject({ planifies: 1 });
    const id = `e1_${CAMILLE.uid}_1_rappel`;
    suite.push(accepte);

    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1, caducs: 0 });
    expect((await doc(id).get()).get('statut')).toBe('envoye');
  });

  it('un rappel en échec, puis une réussite : la reprise ne l’envoie pas, il passe en caduc', async () => {
    const { id } = await rappelPlanifie(11);
    await doc(id).update({ statut: 'echec', tentatives: 1, derniereErreur: 'Serveur SMTP injoignable (ECONNECTION).' });
    await commencer('e1');
    await etat.base!
      .collection('editions')
      .doc('e1')
      .collection('passations')
      .doc(`${CAMILLE.uid}_2`)
      .update({ statut: 'terminee', reussi: true, termineLe: Timestamp.now() });

    expect(await reprendreEnvois()).toEqual({ repris: 1, envoyes: 0, echecs: 0, pannes: 0, restants: 0, caducs: 1 });
    expect(envoisSmtp).toEqual([]);
    expect((await doc(id).get()).data()).toMatchObject({
      statut: 'caduc',
      motifCaduc: 'Le salarié a réussi le questionnaire depuis.',
      caducLe: expect.any(Timestamp),
      reserveJusquA: null,
    });

    // Terminal : le passage suivant ne le reprend plus.
    expect(await reprendreEnvois()).toEqual({ repris: 0, envoyes: 0, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
  });

  it('une édition close entre la planification et l’envoi : la reprise ne l’envoie pas', async () => {
    const { id } = await rappelPlanifie(11);
    await etat.base!.collection('editions').doc('e1').update({ statut: 'close' });

    expect(await reprendreEnvois()).toMatchObject({ repris: 1, envoyes: 0, caducs: 1 });
    expect(envoisSmtp).toEqual([]);
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'caduc', motifCaduc: "L'édition est close." });
  });

  it('un rappel planifié, puis la vraie clôture sur une tentative 2 en cours : interrompue, le rappel devient caduc', async () => {
    const { id } = await rappelPlanifie(11);
    await commencer('e1');
    etat.qualite = true;
    await cloreEdition('e1');
    etat.qualite = false;
    const tentative2 = etat.base!.collection('editions').doc('e1').collection('passations').doc(`${CAMILLE.uid}_2`);
    expect((await tentative2.get()).get('statut')).toBe('interrompue');
    expect((await doc(id).get()).get('statut')).toBe('aEnvoyer');

    expect(await reprendreEnvois()).toMatchObject({ repris: 1, envoyes: 0, caducs: 1 });
    expect(envoisSmtp).toEqual([]);
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'caduc', motifCaduc: "L'édition est close." });
    // Et la planification suivante n'en crée pas d'autre.
    expect(await planifierRappels({ maintenantMs: Date.now() })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 0 });
  });

  it('une tentative commencée après la planification (la course du cron) : la reprise ne l’envoie pas', async () => {
    const { id } = await rappelPlanifie(11);
    await commencer('e1');

    expect(await reprendreEnvois()).toMatchObject({ repris: 1, envoyes: 0, caducs: 1 });
    expect(envoisSmtp).toEqual([]);
    expect((await doc(id).get()).get('statut')).toBe('caduc');
  });

  it('un rappel en échec définitif se relance tant qu’il est dû', async () => {
    const { id } = await rappelPlanifie(11);
    await doc(id).update({ statut: 'echec', tentatives: 3 });
    etat.qualite = true;
    suite.push(accepte);
    expect(await relancerEnvoi(id)).toBe('envoye');
  });

  it('Relancer après l’échéance : 409, rien ne part, et la route le dit', async () => {
    const { id } = await rappelPlanifie(16);
    await doc(id).update({ statut: 'echec', tentatives: 3, derniereErreur: 'Boîte pleine' });
    etat.qualite = true;

    const erreur = await rejet(relancerEnvoi(id));
    expect(erreur).toBeInstanceOf(ErreurEtat);
    expect((erreur as Error).message).toBe("Ce rappel n’a plus d’objet : L'échéance est passée. Il ne se relance pas.");
    expect(envoisSmtp).toEqual([]);
    // Rien n'est parti : la relance refusée n'est pas inscrite.
    expect((await etat.base!.collection('journalAudit').where('action', '==', 'relance').get()).size).toBe(0);
    // Refusé, mais écrit : il sort de la file, et des envois en échec.
    expect((await doc(id).get()).data()).toMatchObject({ statut: 'caduc', motifCaduc: "L'échéance est passée." });

    // Le second clic tombe sur l'envoi déjà caduc.
    const reponse = await routeRelancer.POST(new Request(`http://localhost/api/qualite/envois/${id}/relancer`, { method: 'POST' }), {
      params: Promise.resolve({ envoiId: id }),
    });
    expect(reponse.status).toBe(409);
  });

  it('Relancer un rappel à trois échecs dont le salarié a réussi : 409, il passe en caduc et sort du compteur', async () => {
    const { id } = await rappelPlanifie(11);
    await doc(id).update({ statut: 'echec', tentatives: 3, derniereErreur: 'Boîte pleine' });
    await commencer('e1');
    await etat.base!
      .collection('editions')
      .doc('e1')
      .collection('passations')
      .doc(`${CAMILLE.uid}_2`)
      .update({ statut: 'terminee', reussi: true, termineLe: Timestamp.now() });
    await etat.base!
      .collection('questionnaires')
      .doc('q-hygiene')
      .set({ titre: 'Hygiène des mains', description: '', creeLe: Timestamp.now() });
    etat.qualite = true;
    const enEchec = async () => (await listerQuestionnaires()).find((q) => q.id === 'q-hygiene')?.envoisEnEchec;
    expect(await enEchec()).toBe(1);

    const erreur = await rejet(relancerEnvoi(id));
    expect(erreur).toBeInstanceOf(ErreurEtat);
    expect((erreur as Error).message).toBe(
      'Ce rappel n’a plus d’objet : Le salarié a réussi le questionnaire depuis. Il ne se relance pas.',
    );
    expect(envoisSmtp).toEqual([]);
    expect((await doc(id).get()).data()).toMatchObject({
      statut: 'caduc',
      motifCaduc: 'Le salarié a réussi le questionnaire depuis.',
      caducLe: expect.any(Timestamp),
    });
    expect(await enEchec()).toBe(0);
  });

  it('un rappel dont l’édition a perdu ses réglages : un échec compté, sans connexion SMTP, qui le dit ; « Relancer » aussi', async () => {
    const { id } = await rappelPlanifie(11);
    await etat.base!.collection('editions').doc('e1').update({ delaiRattrapageJours: FieldValue.delete() });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await reprendreEnvois()).toMatchObject({ repris: 1, envoyes: 0, echecs: 1, pannes: 0, caducs: 0 });
      expect(bruit).toHaveBeenCalledWith(
        `Rappel ${id} non parti : réglages de l'édition illisibles`,
        expect.objectContaining({ name: 'ErreurReglagesRattrapage' }),
      );
      expect(envoisSmtp).toEqual([]);
      expect((await doc(id).get()).data()).toMatchObject({
        statut: 'echec',
        tentatives: 1,
        reserveJusquA: null,
        natureErreur: 'reglages',
        derniereErreur:
          'Le délai de rattrapage ou le rappel de l’édition sont illisibles : ce rappel n’est pas parti, faute de ' +
          'pouvoir vérifier qu’il est encore dû. Ces valeurs sont figées à l’ouverture : signalez-le, elles ont été ' +
          'modifiées hors de l’outil.',
      });

      etat.qualite = true;
      expect(await relancerEnvoi(id)).toBe('echec');
      expect(envoisSmtp).toEqual([]);
      expect((await doc(id).get()).data()).toMatchObject({ statut: 'echec', tentatives: 1 });
    } finally {
      bruit.mockRestore();
    }
  });

  it('Relancer un rappel déjà caduc : 409', async () => {
    const { id } = await rappelPlanifie(11);
    await etat.base!.collection('editions').doc('e1').update({ statut: 'close' });
    await reprendreEnvois();
    etat.qualite = true;

    const erreur = await rejet(relancerEnvoi(id));
    expect(erreur).toBeInstanceOf(ErreurEtat);
    expect((erreur as Error).message).toMatch(/^Ce rappel n’a plus d’objet : L'édition est close\./);
  });

  it('un mail de fin part toujours, même après une réussite ou sur une édition close', async () => {
    const fin = await envoiPrepare('e1');
    await doc(fin).update({ creeLe: Timestamp.fromMillis(Date.now() - 6 * 60_000) });
    await etat.base!.collection('editions').doc('e1').update({ statut: 'close' });
    suite.push(accepte);
    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1, caducs: 0 });
  });
});

/* -------------------------------------------- le récapitulatif à la qualité */

describe('planifierRapports', () => {
  // Fin des échecs le 26 novembre 2026 à 10 h, Paris (UTC+1), sans changement
  // d'heure avant mars. Le lundi 14 décembre à 9 h (Paris), soit le passage de
  // 8 h UTC : l'échéance d'un échec du 26 novembre (11 décembre) est passée.
  const FIN = Date.UTC(2026, 10, 26, 9, 0);
  const JOUR = 24 * 60 * 60 * 1000;
  const LUNDI = Date.UTC(2026, 11, 14, 8, 0);
  const MARDI = LUNDI + JOUR;
  const ID_LUNDI = 'e1_rapport_2026-12-14';
  const RIEN = { planifies: 0, dejaLa: 0, erreurs: 0 };

  // Cinq salariés aux noms, adresses et uids distincts : aucun ne doit sortir dans le rapport.
  const BRUNO = { uid: 'uid-bruno-7f3', email: 'bruno.martin@medere.fr', nom: 'Bruno Martin' };
  const AWA = { uid: 'uid-awa-91c', email: 'awa.diop@medere.fr', nom: 'Awa Diop' };
  const LEON = { uid: 'uid-leon-4d2', email: 'leon.petit@medere.fr', nom: 'Léon Petit' };
  const ZOE = { uid: 'uid-zoe-0b8', email: 'zoe.bernard@medere.fr', nom: 'Zoé Bernard' };
  const SALARIES = [CAMILLE, BRUNO, AWA, LEON, ZOE];
  // La personne de la qualité qui modifie l'effectif : le rapport ne la nomme pas davantage.
  const MODIFICATRICE = { uid: 'uid-sylvie-q5e', email: 'sylvie.renaud@medere.fr', nom: 'Sylvie Renaud' };

  const edition = (id = 'e1') => etat.base!.collection('editions').doc(id);

  /** Une tentative terminée par les vraies fonctions, juste (`f`) ou non, puis datée de `finMs`. */
  async function tentativeTerminee(
    salarie: { uid: string; email: string; nom: string },
    finMs: number,
    juste = false,
    editionId = 'e1',
  ): Promise<void> {
    if (!(await edition(editionId).get()).exists) await envoiPrepare(editionId, 'uid-amorce', { email: 'x@medere.fr', nom: 'X' });
    const avant = etat.session;
    etat.session = salarie;
    await commencer(editionId);
    if (juste) await repondre(editionId, 'q1', ['f']);
    await terminer(editionId);
    etat.session = avant;
    const siennes = await edition(editionId).collection('passations').where('uid', '==', salarie.uid).get();
    const numero = Math.max(...siennes.docs.map((document) => document.get('numero') as number));
    await edition(editionId)
      .collection('passations')
      .doc(`${salarie.uid}_${numero}`)
      .update({ termineLe: Timestamp.fromMillis(finMs) });
  }

  async function commencee(salarie: { uid: string; email: string; nom: string }, editionId = 'e1'): Promise<void> {
    const avant = etat.session;
    etat.session = salarie;
    await commencer(editionId);
    etat.session = avant;
  }

  /**
   * Le jeu nominatif. L'édition est posée par une amorce qu'on retire ensuite,
   * pour que les cinq salariés soient les seuls à avoir des tentatives :
   *
   * - Camille échoue 18 jours avant `reference` : délai dépassé ;
   * - Bruno échoue 2 jours avant : en rattrapage, dans le délai ;
   * - Awa réussit au premier passage ;
   * - Léon échoue 18 jours avant, rouvre une tentative et la laisse : rattrapage abandonné ;
   * - Zoé a commencé, sans rien terminer.
   *
   * `reference` : le lundi du passage, ou l'instant réel d'une clôture.
   */
  async function jeuNominatif(reference = LUNDI): Promise<void> {
    await envoiPrepare('e1', 'uid-amorce', { email: 'amorce@medere.fr', nom: 'Amorce' });
    await edition().collection('passations').doc('uid-amorce_1').delete();
    await doc('e1_uid-amorce_1').delete();
    await tentativeTerminee(CAMILLE, reference - 18 * JOUR);
    await tentativeTerminee(BRUNO, reference - 2 * JOUR);
    await tentativeTerminee(AWA, reference - 18 * JOUR, true);
    await tentativeTerminee(LEON, reference - 18 * JOUR);
    await commencee(LEON);
    await commencee(ZOE);
  }

  const CHIFFRES_DU_JEU = {
    concernes: 12,
    termines: 4,
    pourcentageTermines: 33,
    reussisPremierPassage: 1,
    enRattrapage: 3,
    delaiDepasse: 2,
    pasCommence: 7,
  };

  /**
   * Ce qui, d'un salarié, figure dans `texte` : nom, prénom, nom de famille,
   * adresse, partie locale de l'adresse (et ses morceaux), uid. Sans égard à la casse.
   */
  function fuites(texte: string): string[] {
    const bas = texte.toLocaleLowerCase('fr-FR');
    const traces = [...SALARIES, MODIFICATRICE].flatMap((salarie) => {
      const locale = salarie.email.split('@')[0]!;
      return [salarie.nom, ...salarie.nom.split(' '), salarie.email, locale, ...locale.split('.'), salarie.uid];
    });
    return [...new Set(traces)].filter((trace) => bas.includes(trace.toLocaleLowerCase('fr-FR')));
  }

  function mimeEnvoye(index: number): { raw: string; corps: string } {
    const raw = envoisSmtp[index]!;
    return { raw, corps: corpsDe(raw).replace(/\r\n/g, '\n') };
  }

  it('le détecteur de fuite voit un nom, une adresse ou un uid glissé dans le texte', () => {
    expect(fuites('Rapport : 4 sur 12')).toEqual([]);
    expect(fuites('Relancez camille')).toEqual(expect.arrayContaining(['Camille']));
    expect(fuites('voir LEON.PETIT@medere.fr')).toEqual(expect.arrayContaining([LEON.email, 'leon.petit']));
    expect(fuites(`(${ZOE.uid})`)).toEqual(expect.arrayContaining([ZOE.uid]));
    expect(fuites('modifié par sylvie.renaud@medere.fr')).toEqual(
      expect.arrayContaining([MODIFICATRICE.email, 'sylvie.renaud', 'Sylvie']),
    );
  });

  it('le lundi : un rapport par édition ouverte, sans aucun nom, qui part dans la même exécution', async () => {
    await jeuNominatif();
    const ouverteLe = (await edition().get()).get('ouverteLe') as Timestamp;

    expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 0 });

    const objet = 'Rapport : Hygiène des mains, 4 sur 12';
    const corps =
      `Ouvert le ${dateDuMail(ouverteLe.toDate())}, clôture prévue : non fixée.\n` +
      'Concernés (effectif déclaré) : 12\nTerminés : 4 (33\u202f%)\n' +
      'Réussis au premier passage : 1\nEn rattrapage : 3\n' +
      'Dont délai dépassé : 2\nPas commencé : 7\nhttp://localhost:3000/qualite/editions/e1';
    expect((await doc(ID_LUNDI).get()).data()).toEqual({
      questionnaireId: 'q-hygiene',
      editionId: 'e1',
      type: 'rapport',
      moment: 'hebdomadaire',
      jour: '2026-12-14',
      chiffres: CHIFFRES_DU_JEU,
      objet,
      corps,
      statut: 'aEnvoyer',
      tentatives: 0,
      derniereErreur: null,
      reserveJusquA: null,
      idMessage: null,
      creeLe: expect.any(Timestamp),
      // L'instant du rapport : le suivant annonce les changements d'effectif depuis lui.
      instantMs: LUNDI,
      envoyeLe: null,
    });
    // La chaîne entière, objet et corps : aucun nom, prénom, adresse, partie locale ni uid.
    expect(fuites(`${objet}\n${corps}`)).toEqual([]);
    // Ni dans le document entier : aucun champ ne porte un salarié.
    expect(fuites(JSON.stringify((await doc(ID_LUNDI).get()).data()))).toEqual([]);

    // La reprise le fait partir tout de suite, en un message, aux deux adresses de
    // QUALITE_EMAILS. Les mails de fin du jeu, tout juste créés, attendent leur `after()`.
    suite.push(accepte);
    expect(await reprendreEnvois()).toEqual({ repris: 1, envoyes: 1, echecs: 0, pannes: 0, restants: 0, caducs: 0 });
    const { raw, corps: corpsEnvoye } = mimeEnvoye(0);
    expect(raw.split('\r\n').filter((entete) => entete.startsWith('To:'))).toEqual([
      'To: justine@medere.fr, harry@medere.fr',
    ]);
    expect(corpsEnvoye).toBe(corps);
    expect((await doc(ID_LUNDI).get()).data()).toMatchObject({
      statut: 'envoye',
      destinatairesServis: ['justine@medere.fr', 'harry@medere.fr'],
    });
  });

  it('le rapport de clôture ne nomme personne non plus, et compte comme juste avant la fermeture', async () => {
    // La clôture se juge à l'instant réel : le jeu est daté par rapport à lui.
    await jeuNominatif(Date.now());
    etat.qualite = true;
    expect(await cloreEdition('e1')).toEqual({ rapportCloture: 'e1_rapport_cloture' });

    const rapport = (await doc('e1_rapport_cloture').get()).data()!;
    // Les tentatives de Léon et de Zoé sont interrompues : elles comptent, et Léon
    // reste en rattrapage, délai dépassé, comme juste avant la fermeture.
    expect(rapport).toMatchObject({ type: 'rapport', moment: 'cloture', chiffres: CHIFFRES_DU_JEU });
    const chaine = `${String(rapport.objet)}\n${String(rapport.corps)}`;
    expect(chaine).toContain('Dont délai dépassé : 2\nPas commencé : 7\n');
    expect(fuites(chaine)).toEqual([]);
    expect(fuites(JSON.stringify(rapport))).toEqual([]);
  });

  it('le mardi : aucun rapport', async () => {
    await jeuNominatif();
    expect(await planifierRapports({ maintenantMs: MARDI })).toEqual(RIEN);
    // Ni le dimanche.
    expect(await planifierRapports({ maintenantMs: LUNDI - JOUR })).toEqual(RIEN);
    expect((await etat.base!.collection('envois').where('type', '==', 'rapport').get()).size).toBe(0);
    // Le jour se lit à Paris : dimanche 20 décembre à 23 h 30 UTC, c'est lundi 21 à 0 h 30.
    expect(await planifierRapports({ maintenantMs: Date.UTC(2026, 11, 20, 23, 30) })).toMatchObject({ planifies: 1 });
    expect((await doc('e1_rapport_2026-12-21').get()).exists).toBe(true);
  });

  it('un second passage le même lundi : dejaLa, et le rapport reste tel quel', async () => {
    await jeuNominatif();
    await planifierRapports({ maintenantMs: LUNDI });
    const avant = (await doc(ID_LUNDI).get()).updateTime!;

    expect(await planifierRapports({ maintenantMs: LUNDI + 60_000 })).toEqual({ planifies: 0, dejaLa: 1, erreurs: 0 });
    expect((await doc(ID_LUNDI).get()).updateTime!.isEqual(avant)).toBe(true);
    // Le lundi suivant, un nouveau rapport.
    expect(await planifierRapports({ maintenantMs: LUNDI + 7 * JOUR })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 0 });
  });

  it('une édition close : aucun rapport hebdomadaire, seul celui de la clôture', async () => {
    await jeuNominatif();
    etat.qualite = true;
    await cloreEdition('e1');
    expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual(RIEN);
    const rapports = await etat.base!.collection('envois').where('type', '==', 'rapport').get();
    expect(rapports.docs.map((envoi) => envoi.id)).toEqual(['e1_rapport_cloture']);
  });

  it('une édition close entre la requête et la création ne reçoit rien : la transaction la relit', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    // La clôture tombe juste après la lecture des tentatives, avant la création du rapport.
    const vraiGet = Query.prototype.get;
    let closeEntreTemps = false;
    const espion = vi.spyOn(Query.prototype, 'get').mockImplementation(async function (this: Query) {
      const lu = await vraiGet.call(this);
      if (!closeEntreTemps && lu.docs.some((document) => document.ref.path.includes('/passations/'))) {
        closeEntreTemps = true;
        await edition().update({ statut: 'close' });
      }
      return lu;
    });
    try {
      expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual(RIEN);
    } finally {
      espion.mockRestore();
    }
    expect(closeEntreTemps).toBe(true);
    expect((await doc(ID_LUNDI).get()).exists).toBe(false);
  });

  it('un questionnaire archivé ne déclenche aucun rapport, même sur une édition rouverte hors de l’outil', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    // L'archivage exige toutes les éditions closes : cet état ne s'obtient qu'en écrivant la base directement.
    await etat.base!.collection('questionnaires').doc('q-hygiene').update({
      archive: { le: Timestamp.now(), par: 'justine@medere.fr' },
    });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual({ planifies: 0, dejaLa: 0, erreurs: 1 });
      expect(bruit).toHaveBeenCalledWith(expect.stringMatching(/^Rapport d'état de l'édition e1 non créé : .*archivé/));
    } finally {
      bruit.mockRestore();
    }
    expect((await etat.base!.collection('envois').where('type', '==', 'rapport').get()).size).toBe(0);
  });

  it('une édition illisible n’arrête pas les autres : comptée en erreur et journalisée', async () => {
    await tentativeTerminee(CAMILLE, FIN, false, 'e1');
    await tentativeTerminee(BRUNO, FIN, false, 'e2');
    await edition('e2').update({ effectifConcerne: null });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 1 });
      expect(bruit).toHaveBeenCalledWith(
        "Rapport d'état de l'édition e2 non créé",
        expect.objectContaining({ name: 'RapportIllisible' }),
      );
    } finally {
      bruit.mockRestore();
    }
    expect((await doc(ID_LUNDI).get()).exists).toBe(true);
    expect((await doc('e2_rapport_2026-12-14').get()).exists).toBe(false);
  });

  it('une édition sans délai de rattrapage : aucun rapport, une erreur comptée qui le dit, les autres passent', async () => {
    await tentativeTerminee(CAMILLE, FIN, false, 'e1');
    await tentativeTerminee(BRUNO, FIN, false, 'e2');
    await edition('e2').update({ delaiRattrapageJours: FieldValue.delete() });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 1 });
      expect(bruit).toHaveBeenCalledWith(
        "Rapport d'état de l'édition e2 non créé",
        expect.objectContaining({
          name: 'RapportIllisible',
          motif:
            "L'édition n'a pas de délai de rattrapage ou de rappel valables : les échéances ne peuvent pas être jugées.",
          cause: expect.objectContaining({ name: 'ErreurReglagesRattrapage' }),
        }),
      );
    } finally {
      bruit.mockRestore();
    }
    expect((await doc(ID_LUNDI).get()).exists).toBe(true);
    expect((await doc('e2_rapport_2026-12-14').get()).exists).toBe(false);
  });

  it('le rapport part à la liste du questionnaire, relue à chaque départ : la changer après sa création change ses destinataires', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    // Créé par `creerQuestionnaire` : la liste vaut QUALITE_EMAILS.
    expect((await etat.base!.collection('questionnaires').doc('q-hygiene').get()).get('destinatairesRapport')).toEqual([
      'justine@medere.fr',
      'harry@medere.fr',
    ]);

    // Premier départ refusé par le serveur, puis la qualité change la liste dans son espace.
    suite.push(refuse);
    expect(await reprendreEnvois()).toMatchObject({ echecs: 1 });
    etat.session = JUSTINE;
    etat.qualite = true;
    await modifierDestinatairesRapport('q-hygiene', ['direction@medere.fr', 'justine@medere.fr']);
    // QUALITE_EMAILS n'y est pour rien : seule la liste du questionnaire compte.
    etat.qualiteEmails = ['harry@medere.fr'];
    suite.push(accepte);
    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1 });
    const enTeteTo = (index: number) =>
      mimeEnvoye(index).raw.split('\r\n').filter((entete) => entete.startsWith('To:'));
    expect(enTeteTo(0)).toEqual(['To: justine@medere.fr, harry@medere.fr']);
    expect(enTeteTo(1)).toEqual(['To: direction@medere.fr, justine@medere.fr']);
    expect((await doc(ID_LUNDI).get()).get('destinatairesServis')).toEqual(['direction@medere.fr', 'justine@medere.fr']);

    // « Relancer » relit aussi la liste.
    await doc(ID_LUNDI).update({ statut: 'echec', tentatives: 3 });
    await modifierDestinatairesRapport('q-hygiene', ['harry@medere.fr']);
    suite.push(accepte);
    expect(await relancerEnvoi(ID_LUNDI)).toBe('envoye');
    expect(enTeteTo(2)).toEqual(['To: harry@medere.fr']);
    expect((await doc(ID_LUNDI).get()).get('destinatairesServis')).toEqual(['harry@medere.fr']);
  });

  /** Le refus d'une adresse à `RCPT TO`, tel que `_actionRCPT` de Nodemailer le pose sur le destinataire. */
  const refusRcpt = (adresse: string) =>
    Object.assign(
      erreurSmtp(
        'Recipient command failed',
        'EENVELOPE',
        `550 5.1.1 The email account that you tried to reach does not exist. ${MOT_DE_PASSE} - gsmtp`,
        'RCPT TO',
      ),
      { recipient: adresse },
    );

  it('un refus partiel en 550 5.1.1 : envoye, servis = les acceptés, refusés avec leur code, montrés dans les résultats', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    etat.session = JUSTINE;
    etat.qualite = true;
    await modifierDestinatairesRapport('q-hygiene', ['justine@medere.fr', 'harry@medere.fr', 'ancien@medere.fr']);
    suite.push(() => ({ rejected: ['ancien@medere.fr'], rejectedErrors: [refusRcpt('ancien@medere.fr')] }));

    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1, echecs: 0 });

    const apres = (await doc(ID_LUNDI).get()).data()!;
    expect(apres).toMatchObject({
      statut: 'envoye',
      tentatives: 0,
      derniereErreur: null,
      destinatairesServis: ['justine@medere.fr', 'harry@medere.fr'],
      destinatairesRefuses: [{ adresse: 'ancien@medere.fr', codeSmtp: 550 }],
    });
    // Le code, jamais le texte du serveur.
    expect(JSON.stringify(apres.destinatairesRefuses)).not.toMatch(/does not exist|motdepasse/);
    const { rapports } = await resultatsEdition('e1');
    expect(rapports.find((rapport) => rapport.envoiId === ID_LUNDI)).toMatchObject({
      statut: 'envoye',
      destinatairesRefuses: [{ adresse: 'ancien@medere.fr', codeSmtp: 550 }],
    });
    // Un envoi parti ne se relance pas : les acceptés ne le recevront pas deux fois.
    expect(await rejet(relancerEnvoi(ID_LUNDI))).toBeInstanceOf(ErreurEtat);
  });

  it('un refus total : un échec compté, ni servis ni refusés écrits', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    const liste = ['justine@medere.fr', 'harry@medere.fr'];
    suite.push(() => {
      // `_envelopeError` : tous les `RCPT TO` refusés, l'envoi échoue avant DATA.
      throw Object.assign(
        erreurSmtp(
          "Can't send mail - all recipients were rejected",
          'EENVELOPE',
          '550 5.1.1 The email account that you tried to reach does not exist.',
          'RCPT TO',
        ),
        { rejected: liste, rejectedErrors: liste.map(refusRcpt) },
      );
    });

    expect(await reprendreEnvois()).toMatchObject({ envoyes: 0, echecs: 1 });

    const apres = (await doc(ID_LUNDI).get()).data()!;
    expect(apres).toMatchObject({ statut: 'echec', tentatives: 1, idMessage: null, envoyeLe: null });
    expect(apres.derniereErreur).toMatch(/destinataires \(550\)/);
    expect(apres.destinatairesServis).toBeUndefined();
    expect(apres.destinatairesRefuses).toBeUndefined();
    etat.session = JUSTINE;
    etat.qualite = true;
    expect((await resultatsEdition('e1')).rapports.find((rapport) => rapport.envoiId === ID_LUNDI)).toMatchObject({
      statut: 'echec',
      destinatairesRefuses: [],
    });
  });

  it('une liste corrompue en base — hors domaine, mal formée ou vide — fait échouer l’envoi sans appeler le serveur SMTP', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    const questionnaire = etat.base!.collection('questionnaires').doc('q-hygiene');

    // Écrite par un autre chemin que `modifierDestinatairesRapport`, qui la refuserait.
    await questionnaire.update({ destinatairesRapport: ['justine@medere.fr', 'x@gmail.com'] });
    expect(await reprendreEnvois()).toMatchObject({ echecs: 1, envoyes: 0 });
    expect(envoisSmtp).toHaveLength(0);
    expect((await doc(ID_LUNDI).get()).data()).toMatchObject({
      statut: 'echec',
      tentatives: 1,
      natureErreur: 'destinataires',
      derniereErreur:
        'La liste des destinataires du rapport d’état contient une adresse mal formée ou hors du domaine : il ' +
        'n’est pas parti. Corrigez la liste dans l’espace qualité, puis relancez-le.',
    });
    expect((await doc(ID_LUNDI).get()).get('destinatairesServis')).toBeUndefined();

    etat.qualite = true;
    await questionnaire.update({ destinatairesRapport: ['justine@medere.fr', 'justine@medere.fr\r\nBcc: x@gmail.com'] });
    expect(await relancerEnvoi(ID_LUNDI)).toBe('echec');
    await questionnaire.update({ destinatairesRapport: [] });
    expect(await relancerEnvoi(ID_LUNDI)).toBe('echec');
    expect(envoisSmtp).toHaveLength(0);
    expect((await doc(ID_LUNDI).get()).get('derniereErreur')).toBe(
      'Le questionnaire n’a aucun destinataire pour son rapport d’état. Corrigez la liste dans l’espace qualité, ' +
        'puis relancez-le.',
    );

    // Corrigée dans l'espace qualité, elle repart.
    etat.session = JUSTINE;
    await modifierDestinatairesRapport('q-hygiene', ['justine@medere.fr']);
    suite.push(accepte);
    expect(await relancerEnvoi(ID_LUNDI)).toBe('envoye');
    expect(mimeEnvoye(0).raw.split('\r\n').filter((entete) => entete.startsWith('To:'))).toEqual([
      'To: justine@medere.fr',
    ]);
  });

  it('un champ destinatairesRapport illisible : échec compté, sans connexion SMTP ; « Relancer » rend echec, pas une 500', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    await etat.base!.collection('questionnaires').doc('q-hygiene').update({ destinatairesRapport: 'justine@medere.fr' });
    const message =
      'La liste des destinataires du rapport d’état est illisible : il n’est pas parti. Corrigez la liste dans ' +
      'l’espace qualité, puis relancez-le.';

    expect(await reprendreEnvois()).toEqual({ repris: 1, envoyes: 0, echecs: 1, pannes: 0, restants: 0, caducs: 0 });
    expect(envoisSmtp).toHaveLength(0);
    expect((await doc(ID_LUNDI).get()).data()).toMatchObject({ statut: 'echec', tentatives: 1, derniereErreur: message });

    etat.session = JUSTINE;
    etat.qualite = true;
    const reponse = await routeRelancer.POST(
      new Request(`http://localhost/api/qualite/envois/${ID_LUNDI}/relancer`, { method: 'POST' }),
      { params: Promise.resolve({ envoiId: ID_LUNDI }) },
    );
    expect(reponse.status).toBe(200);
    expect(await reponse.json()).toEqual({ statut: 'echec' });
    expect(envoisSmtp).toHaveLength(0);
    expect((await doc(ID_LUNDI).get()).data()).toMatchObject({ statut: 'echec', tentatives: 1, derniereErreur: message });

    // Réparée par l'espace qualité, elle repart.
    await modifierDestinatairesRapport('q-hygiene', ['justine@medere.fr']);
    suite.push(accepte);
    expect(await relancerEnvoi(ID_LUNDI)).toBe('envoye');
  });

  it('une adresse à caractère invisible relue en base fait échouer l’envoi sans appeler le serveur SMTP', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    await etat.base!.collection('questionnaires').doc('q-hygiene').update({ destinatairesRapport: ['harry\u200b@medere.fr'] });

    expect(await reprendreEnvois()).toMatchObject({ echecs: 1, envoyes: 0, pannes: 0 });
    expect(envoisSmtp).toHaveLength(0);
    expect((await doc(ID_LUNDI).get()).get('derniereErreur')).toBe(
      'La liste des destinataires du rapport d’état contient une adresse mal formée ou hors du domaine : il ' +
        'n’est pas parti. Corrigez la liste dans l’espace qualité, puis relancez-le.',
    );
  });

  it('un questionnaire sans destinatairesRapport : le rapport part à QUALITE_EMAILS', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    await etat.base!.collection('questionnaires').doc('q-hygiene').update({ destinatairesRapport: FieldValue.delete() });

    suite.push(accepte);
    expect(await reprendreEnvois()).toMatchObject({ envoyes: 1 });
    expect(mimeEnvoye(0).raw.split('\r\n').filter((entete) => entete.startsWith('To:'))).toEqual([
      'To: justine@medere.fr, harry@medere.fr',
    ]);
  });

  it('le rapport de clôture attend son after() : la reprise ne le prend qu’après le bail de cinq minutes', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    etat.qualite = true;
    await cloreEdition('e1');
    expect(await reprendreEnvois()).toMatchObject({ repris: 0 });

    // Six minutes plus tard, `after()` n'est pas passé : la reprise est le filet.
    await doc('e1_rapport_cloture').update({ creeLe: ilYA(6 * 60_000) });
    suite.push(accepte);
    expect(await reprendreEnvois()).toMatchObject({ repris: 1, envoyes: 1 });
    expect((await doc('e1_rapport_cloture').get()).get('statut')).toBe('envoye');
  });

  it('l’effectif modifié : le rapport du lundi suivant porte le nouveau, celui d’avant garde l’ancien', async () => {
    await jeuNominatif();
    await planifierRapports({ maintenantMs: LUNDI });
    etat.qualite = true;
    expect(await modifierEffectif('e1', 20)).toEqual({ effectifConcerne: 20 });

    expect(await planifierRapports({ maintenantMs: LUNDI + 7 * JOUR })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 0 });

    expect((await doc(ID_LUNDI).get()).get('chiffres')).toEqual(CHIFFRES_DU_JEU);
    const suivant = (await doc('e1_rapport_2026-12-21').get()).data()!;
    // Bruno, échoué neuf jours plus tôt, reste dans son délai ; seuls l'effectif,
    // le pourcentage et ceux qui n'ont pas commencé bougent.
    expect(suivant.chiffres).toEqual({ ...CHIFFRES_DU_JEU, concernes: 20, pourcentageTermines: 20, pasCommence: 15 });
    expect(suivant.objet).toBe('Rapport : Hygiène des mains, 4 sur 20');
    expect(suivant.corps).toContain('Concernés (effectif déclaré) : 20\nTerminés : 4 (20\u202f%)\n');
  });

  it('l’effectif modifié entre la requête et la création : le rapport porte celui de l’instant', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    etat.qualite = true;
    const vraiGet = Query.prototype.get;
    let modifieEntreTemps = false;
    const espion = vi.spyOn(Query.prototype, 'get').mockImplementation(async function (this: Query) {
      const lu = await vraiGet.call(this);
      if (!modifieEntreTemps && lu.docs.some((document) => document.ref.path.includes('/passations/'))) {
        modifieEntreTemps = true;
        await modifierEffectif('e1', 30);
      }
      return lu;
    });
    try {
      expect(await planifierRapports({ maintenantMs: LUNDI })).toMatchObject({ planifies: 1 });
    } finally {
      espion.mockRestore();
    }
    expect(modifieEntreTemps).toBe(true);
    expect((await doc(ID_LUNDI).get()).get('chiffres')).toMatchObject({ concernes: 30 });
  });

  it('le rapport final produit après coup donne exactement le rapport de la clôture, sans aucun nom', async () => {
    await jeuNominatif(Date.now());
    etat.qualite = true;
    expect(await cloreEdition('e1')).toEqual({ rapportCloture: 'e1_rapport_cloture' });
    const aLaCloture = (await doc('e1_rapport_cloture').get()).data()!;
    expect(aLaCloture.chiffres).toEqual(CHIFFRES_DU_JEU);
    // Le même jeu sans son rapport : celui que la clôture aurait perdu.
    await doc('e1_rapport_cloture').delete();
    const closeLeMs = ((await edition().get()).get('closeLe') as Timestamp).toMillis();

    // Produit un mois après la clôture : Bruno, dans son délai ce jour-là, l'a
    // dépassé depuis, et Léon et Zoé sont interrompus. Les chiffres restent ceux de la clôture.
    const horloge = vi.spyOn(Date, 'now').mockReturnValue(closeLeMs + 30 * JOUR);
    try {
      expect(await produireRapportFinal('e1')).toEqual({ rapportCloture: 'e1_rapport_cloture' });
    } finally {
      horloge.mockRestore();
    }

    const apres = (await doc('e1_rapport_cloture').get()).data()!;
    // Les chiffres d'abord : c'est eux que le rapport final doit retrouver.
    for (const champ of ['chiffres', 'objet', 'corps', 'jour', 'questionnaireId', 'editionId', 'type', 'moment', 'statut']) {
      expect(apres[champ], champ).toEqual(aLaCloture[champ]);
    }
    expect(apres.chiffres).toEqual(CHIFFRES_DU_JEU);
    const chaine = `${String(apres.objet)}\n${String(apres.corps)}`;
    expect(fuites(chaine)).toEqual([]);
    expect(fuites(JSON.stringify(apres))).toEqual([]);
    // Ni les résultats, qui disent seulement qu'il existe et où en est son envoi.
    expect(fuites(JSON.stringify((await resultatsEdition('e1')).rapportFinal))).toEqual([]);
  });

  it('en production sans adresse de l’application : clôture faite, aucun rapport, un motif qui dit quoi faire', async () => {
    await jeuNominatif(Date.now());
    etat.qualite = true;
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '');
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // Aucun mail avec un lien local : le rapport échoue, la clôture se fait.
      expect(await cloreEdition('e1')).toEqual({ rapportCloture: null });
      expect((await doc('e1_rapport_cloture').get()).exists).toBe(false);
      const marqueur = (await edition().get()).get('rapportClotureEnEchec');
      expect(marqueur.motif).toBe(MESSAGE_SANS_ADRESSE);
      expect((await resultatsEdition('e1')).rapportClotureEnEchec?.motif).toBe(MESSAGE_SANS_ADRESSE);
      // Le détail technique part dans les journaux, à côté.
      expect(bruit).toHaveBeenCalledWith(
        "Rapport de l'édition e1 : adresse de l'application absente",
        expect.objectContaining({ message: DETAIL_SANS_ADRESSE }),
      );

      // « Produire le rapport final » refuse de même tant que la configuration manque.
      const refus = await rejet(produireRapportFinal('e1'));
      expect(refus).toBeInstanceOf(ErreurEtat);
      // Sans renvoyer au bouton qu'on vient de cliquer.
      expect((refus as Error).message).toBe(MESSAGE_SANS_ADRESSE_RAPPORT_FINAL);
      expect((refus as Error).message).not.toContain('« Produire le rapport final »');
      expect((refus as Error).message).not.toMatch(/VERCEL/);
      expect((await doc('e1_rapport_cloture').get()).exists).toBe(false);
    } finally {
      bruit.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  /**
   * L'effectif modifié par la qualité (`MODIFICATRICE`), par le vrai
   * `modifierEffectif`, puis l'entrée de journal datée de `leMs` : l'horloge
   * de l'émulateur ne sait pas être le 8 décembre.
   */
  async function effectifModifie(effectif: number, leMs: number): Promise<void> {
    const journal = () =>
      etat.base!.collection('journalAudit').where('editionId', '==', 'e1').where('action', '==', 'effectif').get();
    const avant = new Set((await journal()).docs.map((entree) => entree.id));
    const session = etat.session;
    etat.session = MODIFICATRICE;
    etat.qualite = true;
    expect(await modifierEffectif('e1', effectif)).toEqual({ effectifConcerne: effectif });
    etat.session = session;
    const nouvelles = (await journal()).docs.filter((entree) => !avant.has(entree.id));
    expect(nouvelles).toHaveLength(1);
    // Écrite par la vraie fonction, avec son auteur : c'est le rapport qui ne doit pas le dire.
    expect(nouvelles[0]!.get('par')).toBe(MODIFICATRICE.email);
    await nouvelles[0]!.ref.update({ le: Timestamp.fromMillis(leMs) });
  }

  /** Le lien termine le modèle : ce qui le suit, ce sont les lignes ajoutées. */
  const LIEN = 'http://localhost:3000/qualite/editions/e1';
  const ajout = (corps: string) => corps.slice(corps.indexOf(LIEN) + LIEN.length);

  // Le mardi 8 décembre à 10 h et le jeudi 10 décembre à 15 h, Paris : la semaine du lundi 14.
  const MARDI_8 = Date.UTC(2026, 11, 8, 9, 0);
  const JEUDI_10 = Date.UTC(2026, 11, 10, 14, 0);

  it('l’effectif changé dans la semaine : le rapport du lundi le dit en une ligne, sans nommer qui', async () => {
    await jeuNominatif();
    await effectifModifie(14, MARDI_8);

    expect(await planifierRapports({ maintenantMs: LUNDI })).toEqual({ planifies: 1, dejaLa: 0, erreurs: 0 });

    const rapport = (await doc(ID_LUNDI).get()).data()!;
    expect(rapport.chiffres).toMatchObject({ concernes: 14 });
    // Après le corps du modèle, séparée par une ligne vide, sans variable à placer.
    expect(ajout(rapport.corps as string)).toBe('\n\nEffectif porté de 12 à 14 le 8 décembre.');
    expect(rapport.objet).toBe('Rapport : Hygiène des mains, 4 sur 14');
    // Ni l'adresse de la personne de la qualité qui l'a modifié, ni aucun nom.
    expect(fuites(`${String(rapport.objet)}\n${String(rapport.corps)}`)).toEqual([]);
    expect(fuites(JSON.stringify(rapport))).toEqual([]);

    // Et le mail parti dit la même chose.
    suite.push(accepte);
    await reprendreEnvois();
    expect(mimeEnvoye(0).corps).toBe(rapport.corps);
  });

  it('un changement validé pendant le passage du lundi : sa ligne est dans ce rapport, pas dans le suivant', async () => {
    await jeuNominatif();
    // Daté juste après l'instant du passage : validé entre l'horloge du cron et sa transaction.
    const PENDANT = LUNDI + 1_000;
    await effectifModifie(14, PENDANT);

    await planifierRapports({ maintenantMs: LUNDI });
    const rapport = (await doc(ID_LUNDI).get()).data()!;
    expect(rapport.chiffres).toMatchObject({ concernes: 14 });
    expect(ajout(rapport.corps as string)).toBe('\n\nEffectif porté de 12 à 14 le 14 décembre.');
    // La fenêtre suivante part du dernier changement lu, postérieur à l'instant des chiffres.
    expect(rapport.instantMs).toBe(PENDANT);

    await planifierRapports({ maintenantMs: LUNDI + 7 * JOUR });
    expect(ajout((await doc('e1_rapport_2026-12-21').get()).get('corps') as string)).toBe('');
  });

  it('le lundi suivant, sans changement depuis le rapport précédent : aucune ligne', async () => {
    await jeuNominatif();
    await effectifModifie(14, MARDI_8);
    await planifierRapports({ maintenantMs: LUNDI });

    expect(await planifierRapports({ maintenantMs: LUNDI + 7 * JOUR })).toMatchObject({ planifies: 1 });

    const suivant = (await doc('e1_rapport_2026-12-21').get()).data()!;
    expect(suivant.chiffres).toMatchObject({ concernes: 14 });
    expect(ajout(suivant.corps as string)).toBe('');
    expect(suivant.corps as string).not.toContain('Effectif porté');
  });

  it('deux changements dans la semaine : deux lignes, dans l’ordre, le retour en arrière compris', async () => {
    await jeuNominatif();
    await effectifModifie(14, MARDI_8);
    await effectifModifie(12, JEUDI_10);

    await planifierRapports({ maintenantMs: LUNDI });

    const rapport = (await doc(ID_LUNDI).get()).data()!;
    // Revenu à 12 : les chiffres sont ceux d'avant, et les deux gestes restent écrits.
    expect(rapport.chiffres).toEqual(CHIFFRES_DU_JEU);
    expect(ajout(rapport.corps as string)).toBe(
      '\n\nEffectif porté de 12 à 14 le 8 décembre.\nEffectif porté de 14 à 12 le 10 décembre.',
    );
  });

  it('un changement le premier du mois, à Paris : « le 1er »', async () => {
    await jeuNominatif();
    // Lundi 30 novembre à 23 h 30 UTC : mardi 1er décembre à 0 h 30, à Paris.
    await effectifModifie(15, Date.UTC(2026, 10, 30, 23, 30));

    // Le lundi 7 décembre.
    expect(await planifierRapports({ maintenantMs: LUNDI - 7 * JOUR })).toMatchObject({ planifies: 1 });

    const rapport = (await doc('e1_rapport_2026-12-07').get()).data()!;
    expect(ajout(rapport.corps as string)).toBe('\n\nEffectif porté de 12 à 15 le 1er décembre.');
  });

  it('le rapport de clôture et le rapport final produit après coup donnent la même ligne, sans nommer qui', async () => {
    await jeuNominatif(Date.now());
    // Avant la clôture, qui se juge à l'instant réel, et sans rapport hebdomadaire avant elle.
    await effectifModifie(14, Date.UTC(2026, 10, 20, 9, 0));
    etat.qualite = true;
    expect(await cloreEdition('e1')).toEqual({ rapportCloture: 'e1_rapport_cloture' });

    const aLaCloture = (await doc('e1_rapport_cloture').get()).data()!;
    const ligne = '\n\nEffectif porté de 12 à 14 le 20 novembre.';
    expect(ajout(aLaCloture.corps as string)).toBe(ligne);
    const closeLeMs = ((await edition().get()).get('closeLe') as Timestamp).toMillis();
    expect(aLaCloture.instantMs).toBe(closeLeMs);
    expect(fuites(`${String(aLaCloture.objet)}\n${String(aLaCloture.corps)}`)).toEqual([]);
    expect(fuites(JSON.stringify(aLaCloture))).toEqual([]);

    // Perdu, puis produit un mois plus tard : la fenêtre se juge à `closeLe`.
    await doc('e1_rapport_cloture').delete();
    const horloge = vi.spyOn(Date, 'now').mockReturnValue(closeLeMs + 30 * JOUR);
    try {
      expect(await produireRapportFinal('e1')).toEqual({ rapportCloture: 'e1_rapport_cloture' });
    } finally {
      horloge.mockRestore();
    }
    const apres = (await doc('e1_rapport_cloture').get()).data()!;
    expect(ajout(apres.corps as string)).toBe(ligne);
    expect(apres.corps).toBe(aLaCloture.corps);
    expect(apres.objet).toBe(aLaCloture.objet);
    expect(apres.instantMs).toBe(closeLeMs);
    expect(fuites(JSON.stringify(apres))).toEqual([]);
  });

  it('le rapport de clôture ne répète pas un changement déjà annoncé par un rapport du lundi', async () => {
    await jeuNominatif(Date.now());
    const maintenant = Date.now();
    await effectifModifie(14, maintenant - 3 * JOUR);
    await effectifModifie(16, maintenant - JOUR);
    // Un rapport hebdomadaire d'il y a deux jours a déjà dit le premier : seul
    // son instant compte pour la fenêtre.
    await doc('e1_rapport_ancien').set({ editionId: 'e1', type: 'rapport', instantMs: maintenant - 2 * JOUR });
    etat.qualite = true;
    await cloreEdition('e1');

    const corps = (await doc('e1_rapport_cloture').get()).get('corps') as string;
    expect(corps).not.toContain('de 12 à 14');
    expect(corps).toContain('\n\nEffectif porté de 14 à 16 le ');
    expect(corps.match(/Effectif porté/g)).toHaveLength(1);
  });

  it('les résultats de l’édition listent ses rapports : date et sort d’envoi, celui de la clôture en dernier', async () => {
    await tentativeTerminee(CAMILLE, FIN);
    await planifierRapports({ maintenantMs: LUNDI });
    await planifierRapports({ maintenantMs: LUNDI + 7 * JOUR });
    suite.push(accepte);
    expect(await envoyer(ID_LUNDI)).toBe('envoye');
    const envoyeLe = ((await doc(ID_LUNDI).get()).get('envoyeLe') as Timestamp).toMillis();
    etat.qualite = true;
    await cloreEdition('e1');
    const jourCloture = (await doc('e1_rapport_cloture').get()).get('jour') as string;

    const { rapports } = await resultatsEdition('e1');
    expect(rapports).toEqual([
      {
        envoiId: ID_LUNDI,
        moment: 'hebdomadaire',
        jour: '2026-12-14',
        statut: 'envoye',
        envoyeLeMs: envoyeLe,
        definitif: false,
        natureErreur: null,
        destinatairesRefuses: [],
      },
      {
        envoiId: 'e1_rapport_2026-12-21',
        moment: 'hebdomadaire',
        jour: '2026-12-21',
        statut: 'aEnvoyer',
        envoyeLeMs: null,
        definitif: false,
        natureErreur: null,
        destinatairesRefuses: [],
      },
      {
        envoiId: 'e1_rapport_cloture',
        moment: 'cloture',
        jour: jourCloture,
        statut: 'aEnvoyer',
        envoyeLeMs: null,
        definitif: false,
        natureErreur: null,
        destinatairesRefuses: [],
      },
    ]);
    expect(fuites(JSON.stringify(rapports))).toEqual([]);
  });
});
