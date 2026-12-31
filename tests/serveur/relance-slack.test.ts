import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import {
  CollectionReference,
  DocumentReference,
  FieldValue,
  getFirestore,
  Timestamp,
  type Firestore,
} from 'firebase-admin/firestore';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { documentUtilisateurNeuf } from '@/lib/auth/document-utilisateur';
import { TEXTES_RELANCE } from '@/lib/relance/textes';

/**
 * La relance du mardi, sur l'émulateur, par le vrai module d'envoi. Seul
 * `fetch` est remplacé : il note ce qui serait parti chez Slack et rend de
 * vraies `Response`. **Aucun appel réel ne peut sortir d'ici.**
 */

const etat = vi.hoisted(() => ({ base: undefined as Firestore | undefined }));

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

// `annuaire` tire la synchronisation, qui valide l'environnement au chargement.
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

const { BUDGET_RELANCE_MS, envoyerRelances, RESERVE_PAR_PERSONNE_MS } = await import('@/lib/serveur/relance-slack');

const JOUR_MS = 24 * 3_600_000;
/** Le mardi 5 janvier 2027 à 9 h 12, à Paris. */
const MARDI = Date.UTC(2027, 0, 5, 8, 12);
const JETON = 'xoxb-000-factice';
const PRODUCTION = {
  VERCEL_ENV: 'production',
  NODE_ENV: 'production',
  VERCEL_PROJECT_PRODUCTION_URL: 'quiz.medere.fr',
  SLACK_BOT_TOKEN: JETON,
};

const RIEN = {
  arret: null,
  envoyees: 0,
  echecs: 0,
  inconnues: 0,
  dejaReservees: 0,
  dejaJoue: 0,
  sansIdentifiant: 0,
  lecturesEnEchec: 0,
  nonAtteints: 0,
};

type Envoi = { channel: string; text: string };
let app: App;
let partis: Envoi[];
let sort: (envoi: Envoi) => Response | Promise<Response>;
let erreurs: ReturnType<typeof vi.spyOn>;
let avertissements: ReturnType<typeof vi.spyOn>;

const base = () => etat.base!;
const journal = (espion: ReturnType<typeof vi.spyOn>) => espion.mock.calls.map((ligne: unknown[]) => ligne.map(String).join(' ')).join('\n');

/** Le miroir, de la forme que la synchronisation écrit. */
async function annuaire(...membres: { cle: string; slack?: string | null }[]): Promise<void> {
  await base()
    .doc('annuaire/commerciaux')
    .set({
      membres: membres.map(({ cle, slack }) => ({
        airtableId: `rec${cle}`,
        email: `${cle}@medere.fr`,
        nom: `Nom de ${cle}`,
        ...(slack === undefined ? {} : { slack }),
      })),
      ecartees: [],
      syncLe: FieldValue.serverTimestamp(),
    });
}

/** Un compte tel que la connexion le crée. */
async function compte(cle: string, uid = `uid-${cle}`): Promise<string> {
  await base()
    .doc(`users/${uid}`)
    .set(
      documentUtilisateurNeuf(
        { email: `${cle}@medere.fr`, nom: `Nom de ${cle}`, photoURL: '', admin: false, commercial: true },
        FieldValue.serverTimestamp(),
      ),
    );
  return uid;
}

async function reponse(uid: string, ilYaMs: number, origine: 'entrainement' | 'session' = 'entrainement'): Promise<void> {
  await base()
    .collection(`users/${uid}/reponses`)
    .add({
      questionId: 'question-1',
      correcte: false,
      optionsChoisies: ['a'],
      origine,
      repondueLe: Timestamp.fromMillis(MARDI - ilYaMs),
    });
}

async function reservations(): Promise<Record<string, FirebaseFirestore.DocumentData>> {
  const { docs } = await base().collection('relancesSlack').get();
  return Object.fromEntries(docs.map((document) => [document.id, document.data()]));
}

const relancer = (options: Partial<Parameters<typeof envoyerRelances>[0]> = {}) =>
  envoyerRelances({ maintenantMs: MARDI, env: PRODUCTION, ...options });

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Émulateur Firestore requis.');
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'relance-slack');
  etat.base = getFirestore(app);
});

beforeEach(async () => {
  for (const collection of ['annuaire', 'users', 'relancesSlack', 'envois']) {
    await base().recursiveDelete(base().collection(collection));
  }
  partis = [];
  sort = () => new Response(JSON.stringify({ ok: true, channel: 'D0', ts: '1.2' }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_adresse: string, init: RequestInit) => {
      const envoi = JSON.parse(String(init.body)) as Envoi;
      partis.push(envoi);
      return sort(envoi);
    }),
  );
  erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
  avertissements = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await deleteApp(app);
});

describe('Qui est relancé', () => {
  it('sept jours glissants : joué il y a 6 jours, non ; il y a 8 jours, oui', async () => {
    await annuaire({ cle: 'six', slack: 'U0SIX' }, { cle: 'huit', slack: 'U0HUIT' });
    await reponse(await compte('six'), 6 * JOUR_MS);
    await reponse(await compte('huit'), 8 * JOUR_MS);

    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, dejaJoue: 1 });
    expect(partis.map((envoi) => envoi.channel)).toEqual(['U0HUIT']);
  });

  it('la limite est à l’instant près : sept jours moins une minute, non ; plus une minute, oui', async () => {
    await annuaire({ cle: 'dedans', slack: 'U0DEDANS' }, { cle: 'dehors', slack: 'U0DEHORS' });
    await reponse(await compte('dedans'), 7 * JOUR_MS - 60_000);
    await reponse(await compte('dehors'), 7 * JOUR_MS + 60_000);
    await relancer();
    expect(partis.map((envoi) => envoi.channel)).toEqual(['U0DEHORS']);
  });

  it('une seule réponse donnée en séance suffit', async () => {
    await annuaire({ cle: 'seance', slack: 'U0SEANCE' });
    await reponse(await compte('seance'), 5 * JOUR_MS, 'session');
    expect(await relancer()).toEqual({ ...RIEN, dejaJoue: 1 });
    expect(partis).toEqual([]);
  });

  it('jamais connecté (aucun document users) : relancé', async () => {
    await annuaire({ cle: 'jamais', slack: 'U0JAMAIS' });
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1 });
    expect(partis[0]!.channel).toBe('U0JAMAIS');
  });

  it('connecté sans avoir jamais répondu : relancé', async () => {
    await annuaire({ cle: 'neuf', slack: 'U0NEUF' });
    await compte('neuf');
    expect((await relancer()).envoyees).toBe(1);
  });

  it('une adresse qui ne diffère que par la casse est bien la même personne', async () => {
    await annuaire({ cle: 'Casse', slack: 'U0CASSE' });
    await reponse(await compte('casse'), JOUR_MS);
    expect((await relancer()).dejaJoue).toBe(1);
  });

  it('deux comptes à la même adresse : une réponse sur l’un des deux suffit', async () => {
    await annuaire({ cle: 'double', slack: 'U0DOUBLE' });
    await compte('double', 'uid-ancien');
    await reponse(await compte('double', 'uid-nouveau'), JOUR_MS);
    expect((await relancer()).dejaJoue).toBe(1);
  });

  it('une lecture en échec n’est pas « n’a pas joué » : personne ne la relance, et les autres le sont', async () => {
    await annuaire({ cle: 'illisible', slack: 'U0ILLISIBLE' }, { cle: 'autre', slack: 'U0AUTRE' });
    await compte('illisible');
    await compte('autre');
    // Le vrai appel, sauf pour ce seul compte : la base refuse de répondre.
    const vrai = CollectionReference.prototype.where;
    vi.spyOn(CollectionReference.prototype, 'where').mockImplementation(function (
      this: CollectionReference,
      ...arguments_: unknown[]
    ) {
      if (this.path === 'users/uid-illisible/reponses') throw new Error('14 UNAVAILABLE');
      return Reflect.apply(vrai, this, arguments_);
    });

    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, lecturesEnEchec: 1 });
    expect(partis.map((envoi) => envoi.channel)).toEqual(['U0AUTRE']);
    expect(Object.keys(await reservations())).toEqual(['2027-01-05_U0AUTRE']);
    expect(journal(erreurs)).toMatch(/recillisible/);
    expect(journal(erreurs)).toMatch(/UNAVAILABLE/);
  });

  it('sans identifiant (null, ou miroir écrit avant le champ) : rien ne part, un avertissement le dit', async () => {
    await annuaire({ cle: 'eric', slack: null }, { cle: 'ancien' }, { cle: 'autre', slack: 'U0AUTRE' });
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, sansIdentifiant: 2 });
    expect(partis.map((envoi) => envoi.channel)).toEqual(['U0AUTRE']);
    expect(journal(avertissements)).toMatch(/receric/);
    expect(journal(avertissements)).toMatch(/recancien/);
    expect(erreurs).not.toHaveBeenCalled();
  });

  it('un identifiant qui n’est pas celui d’une personne ne sert jamais de destination', async () => {
    await annuaire({ cle: 'canal', slack: 'C0GENERAL' });
    expect(await relancer()).toEqual({ ...RIEN, sansIdentifiant: 1 });
    expect(partis).toEqual([]);
    expect(journal(avertissements)).toMatch(/mal formé/);
  });
});

describe('Quand et où', () => {
  it.each([
    ['le lundi 4', Date.UTC(2027, 0, 4, 8, 12)],
    ['le mercredi 6', Date.UTC(2027, 0, 6, 8, 12)],
    // Mardi en temps universel, déjà mercredi à Paris.
    ['le mardi 5 à 23 h 30 UTC', Date.UTC(2027, 0, 5, 23, 30)],
  ])('un autre jour que mardi à Paris (%s) : rien ne part, rien n’est réservé', async (_nom, maintenantMs) => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    expect(await relancer({ maintenantMs })).toEqual({ ...RIEN, arret: 'autreJour' });
    expect(partis).toEqual([]);
    expect(await reservations()).toEqual({});
  });

  it('le jour est celui de Paris : lundi 23 h 30 UTC, c’est mardi', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    await relancer({ maintenantMs: Date.UTC(2027, 0, 4, 23, 30) });
    expect(Object.keys(await reservations())).toEqual(['2027-01-05_U0A']);
  });

  it.each([undefined, 'preview', 'development', ''])('hors production (VERCEL_ENV = %j) : rien', async (VERCEL_ENV) => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    expect(await relancer({ env: { ...PRODUCTION, VERCEL_ENV } })).toEqual({ ...RIEN, arret: 'horsProduction' });
    expect(partis).toEqual([]);
    expect(await reservations()).toEqual({});
  });

  it.each([undefined, 'xoxp-un-autre-jeton'])('jeton absent ou mal formé (%j) : rien ne part, rien n’est réservé', async (jeton) => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    expect(await relancer({ env: { ...PRODUCTION, SLACK_BOT_TOKEN: jeton } })).toEqual({ ...RIEN, arret: 'reglages' });
    expect(partis).toEqual([]);
    expect(await reservations()).toEqual({});
    expect(journal(erreurs)).toMatch(/Nature : reglages.*SLACK_BOT_TOKEN/);
    if (jeton) expect(journal(erreurs)).not.toContain(jeton);
  });

  it('adresse de l’application inconnue : aucun message ne part avec un lien local', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    const env = { ...PRODUCTION, VERCEL_PROJECT_PRODUCTION_URL: undefined };
    expect(await relancer({ env })).toEqual({ ...RIEN, arret: 'reglages' });
    expect(partis).toEqual([]);
    expect(await reservations()).toEqual({});
    expect(journal(erreurs)).toMatch(/VERCEL_PROJECT_PRODUCTION_URL/);
  });
});

describe('La réservation', () => {
  it('porte le mardi, la personne, le texte et l’issue, sans nom ni adresse', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    await relancer({ hasard: () => 0.5 });
    const { '2027-01-05_U0A': document } = await reservations();
    expect(document).toEqual({
      mardi: '2027-01-05',
      slack: 'U0A',
      texte: 3,
      issue: 'envoyee',
      nature: null,
      code: null,
      reserveeLe: expect.any(Timestamp),
      termineeLe: expect.any(Timestamp),
    });
    expect(partis[0]!.text).toBe(
      TEXTES_RELANCE[2]!.replace('{mention}', '<@U0A>').replace('{lien}', 'https://quiz.medere.fr'),
    );
    // La file des mails n'est jamais touchée.
    expect((await base().collection('envois').get()).empty).toBe(true);
  });

  it('existe déjà au moment où le message part', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    let pendant: unknown;
    sort = async () => {
      pendant = (await reservations())['2027-01-05_U0A']?.issue;
      return new Response(JSON.stringify({ ok: true }));
    };
    await relancer();
    expect(pendant).toBe('reservee');
  });

  it('un double passage du cron, l’un après l’autre, n’envoie qu’une fois', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    await relancer();
    expect(await relancer()).toEqual({ ...RIEN, dejaReservees: 1 });
    expect(partis).toHaveLength(1);
  });

  it('un double passage simultané n’envoie qu’une fois', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' });
    const rapports = await Promise.all([relancer(), relancer()]);
    expect(partis.map((envoi) => envoi.channel).sort()).toEqual(['U0A', 'U0B']);
    expect(rapports[0]!.envoyees + rapports[1]!.envoyees).toBe(2);
    expect(rapports[0]!.dejaReservees + rapports[1]!.dejaReservees).toBe(2);
  });

  it('une réservation impossible n’envoie rien : elle est comptée en échec, et les autres partent', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' });
    const vrai = DocumentReference.prototype.create;
    vi.spyOn(DocumentReference.prototype, 'create').mockImplementation(function (
      this: DocumentReference,
      ...arguments_: unknown[]
    ) {
      if (this.id.endsWith('_U0A')) return Promise.reject(new Error('14 UNAVAILABLE'));
      return Reflect.apply(vrai, this, arguments_);
    });
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, echecs: 1 });
    expect(partis.map((envoi) => envoi.channel)).toEqual(['U0B']);
  });

  it('le texte du mardi précédent est exclu pour la même personne, et pour elle seule', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' });
    await base().doc('relancesSlack/2026-12-29_U0A').set({ texte: 1 });
    await relancer({ hasard: () => 0 });
    const documents = await reservations();
    expect(documents['2027-01-05_U0A']?.texte).toBe(2);
    expect(documents['2027-01-05_U0B']?.texte).toBe(1);
  });
});

describe('Les échecs', () => {
  it('ok:false : l’échec est écrit, journalisé, et jamais repris', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' });
    sort = ({ channel }) =>
      new Response(JSON.stringify(channel === 'U0A' ? { ok: false, error: 'channel_not_found' } : { ok: true }));

    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, echecs: 1 });
    expect((await reservations())['2027-01-05_U0A']).toMatchObject({
      issue: 'echec',
      nature: 'adresse',
      code: 'channel_not_found',
    });
    expect(journal(erreurs)).toMatch(/2027-01-05_U0A.*Nature : adresse.*channel_not_found/);
    expect(journal(erreurs)).not.toMatch(/medere\.fr|Nom de|xoxb/);

    await relancer();
    expect(partis).toHaveLength(2);
  });

  it('un 429 est un échec : ni reprise, ni arrêt de la boucle', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' });
    sort = ({ channel }) =>
      channel === 'U0A'
        ? new Response('{"ok":false,"error":"ratelimited"}', { status: 429, headers: { 'Retry-After': '1' } })
        : new Response('{"ok":true}');
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, echecs: 1 });
    expect(partis).toHaveLength(2);
  });

  it('un délai dépassé : issue inconnue, qui ne se renvoie pas', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    sort = () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    expect(await relancer()).toEqual({ ...RIEN, inconnues: 1 });
    expect((await reservations())['2027-01-05_U0A']).toMatchObject({ issue: 'inconnue', nature: 'injoignable' });
    expect(erreurs).toHaveBeenCalled();

    sort = () => new Response('{"ok":true}');
    expect(await relancer()).toEqual({ ...RIEN, dejaReservees: 1 });
    expect(partis).toHaveLength(1);
  });

  it('un refus d’authentification arrête la boucle : les suivants ne sont pas réservés, et sont comptés', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' }, { cle: 'b', slack: 'U0B' }, { cle: 'c', slack: 'U0C' });
    sort = () => new Response(JSON.stringify({ ok: false, error: 'invalid_auth' }));
    expect(await relancer()).toEqual({ ...RIEN, arret: 'authentification', echecs: 1, nonAtteints: 2 });
    expect(partis).toHaveLength(1);
    expect(Object.keys(await reservations())).toHaveLength(1);
  });

  it('un message parti dont l’issue ne peut pas s’écrire reste réservé, et compté comme parti', async () => {
    await annuaire({ cle: 'a', slack: 'U0A' });
    vi.spyOn(DocumentReference.prototype, 'update').mockRejectedValue(new Error('14 UNAVAILABLE'));
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1 });
    expect((await reservations())['2027-01-05_U0A']?.issue).toBe('reservee');
    expect(journal(erreurs)).toMatch(/issue.*envoyee/);
  });

  it('un annuaire jamais synchronisé est une panne, pas « personne à relancer »', async () => {
    await expect(relancer()).rejects.toThrow(/jamais été synchronisée/);
  });
});

describe('Le budget', () => {
  it('épuisé, il n’entame plus personne : les restants ne sont pas réservés, et sont comptés', async () => {
    await annuaire(...['a', 'b', 'c', 'd'].map((cle) => ({ cle, slack: `U0${cle.toUpperCase()}` })));
    let heure = 0;
    // Chaque envoi mange la moitié de ce qui sépare le départ de la dernière chance de partir.
    sort = () => {
      heure += (BUDGET_RELANCE_MS - RESERVE_PAR_PERSONNE_MS) / 2 + 1;
      return new Response('{"ok":true}');
    };
    expect(await relancer({ horloge: () => heure })).toEqual({ ...RIEN, envoyees: 2, nonAtteints: 2 });
    expect(Object.keys(await reservations()).sort()).toEqual(['2027-01-05_U0A', '2027-01-05_U0B']);
    expect(journal(erreurs)).toMatch(/2 .*non atteint/);
  });

  it('une lecture qui ne répond pas est abandonnée, sans emporter les autres', async () => {
    await annuaire({ cle: 'lent', slack: 'U0LENT' }, { cle: 'autre', slack: 'U0AUTRE' });
    await compte('lent');
    const vrai = CollectionReference.prototype.where;
    vi.spyOn(CollectionReference.prototype, 'where').mockImplementation(function (
      this: CollectionReference,
      ...arguments_: unknown[]
    ) {
      const requete = Reflect.apply(vrai, this, arguments_);
      if (this.path === 'users/uid-lent/reponses') {
        vi.spyOn(requete, 'limit').mockReturnValue(Object.assign(requete, { get: () => new Promise(() => {}) }));
      }
      return requete;
    });
    expect(await relancer()).toEqual({ ...RIEN, envoyees: 1, lecturesEnEchec: 1 });
  });
});
