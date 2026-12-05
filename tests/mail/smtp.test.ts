import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SMTPTransportOptions } from 'nodemailer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { erreurSmtp, type RefusPartiel } from '../aide/faux';

/**
 * L'envoi par le SMTP de Gmail, **Nodemailer imité par Nodemailer** :
 * `createTransport` note les options SMTP demandées et rend un vrai
 * `streamTransport`, qui compose le vrai message MIME sans réseau
 * (`fauxCreerTransport`). Les refus sont des erreurs de la forme exacte de
 * celles de Nodemailer (`erreurSmtp`), pas de celle qui arrangerait le code.
 *
 * Le mot de passe est factice : seize lettres minuscules, la forme qu'exige la
 * validation.
 */

const EXPEDITEUR = 'qualite@medere.fr';
const MOT_DE_PASSE = 'motdepassefactic';

const etat = vi.hoisted(() => ({
  options: [] as SMTPTransportOptions[],
  mimes: [] as string[],
  // Le sort de chaque envoi, dans l'ordre : rendre (avec, au besoin, les
  // destinataires refusés), ou lever.
  suite: [] as Array<() => void | RefusPartiel>,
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
    mail: { expediteur: EXPEDITEUR, motDePasseApplication: MOT_DE_PASSE },
  },
}));

vi.mock(import('nodemailer'), async (original) => {
  const vrai = await original();
  const { fauxCreerTransport } = await import('../aide/faux');
  const createTransport = fauxCreerTransport(vrai, (options, mime) => {
    etat.options.push(options);
    etat.mimes.push(mime);
    const sort = etat.suite.shift();
    if (!sort) throw new Error('Aucun sort prévu pour cet envoi.');
    return sort();
  });
  return { ...vrai, createTransport, default: { ...vrai.default, createTransport } };
});

const accepte = () => {};

beforeEach(() => {
  etat.options = [];
  etat.mimes = [];
  etat.suite = [];
  // Le transport est gardé en mémoire du module : chaque test repart d'un module neuf.
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function module() {
  return import('@/lib/mail/smtp');
}

const MESSAGE = {
  a: 'camille.durand@medere.fr',
  objet: 'Votre résultat : Hygiène des mains, édition de décembre',
  corps: 'Bonjour Camille,\nvous avez obtenu 67 % (seuil : 90 %).\n\nRelire le protocole, refaire sous quinze jours.',
};

function enTetes(mime: string): string[] {
  return mime.slice(0, mime.indexOf('\r\n\r\n')).split('\r\n');
}

function enTete(mime: string, nom: string): string | undefined {
  const lignes = enTetes(mime);
  const debut = lignes.findIndex((ligne) => ligne.toLowerCase().startsWith(`${nom.toLowerCase()}: `));
  if (debut === -1) return undefined;
  const repli = [lignes[debut]!.slice(nom.length + 2)];
  for (let i = debut + 1; i < lignes.length && /^[ \t]/.test(lignes[i]!); i += 1) repli.push(lignes[i]!);
  return repli.join(' ');
}

/** Le texte d'un en-tête replié en mots encodés RFC 2047 (base64), rendu à l'UTF-8. */
function decoderMotsEncodes(valeur: string): string {
  return valeur
    .trim()
    .split(/\s+/)
    .map((mot) => {
      const trouve = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/i.exec(mot);
      if (!trouve) throw new Error(`Mot encodé illisible : ${mot}`);
      return Buffer.from(trouve[1]!, 'base64');
    })
    .reduce((acc, octets) => Buffer.concat([acc, octets]), Buffer.alloc(0))
    .toString('utf8');
}

/** Le corps, décodé selon son `Content-Transfer-Encoding`. */
function corpsDe(mime: string): string {
  const brut = mime.slice(mime.indexOf('\r\n\r\n') + 4);
  const encodage = enTete(mime, 'Content-Transfer-Encoding');
  if (encodage === 'base64') return Buffer.from(brut.replace(/\r\n/g, ''), 'base64').toString('utf8');
  expect(encodage).toBe('7bit');
  return brut.replace(/\r\n$/, '');
}

async function rejet(promesse: Promise<unknown>): Promise<unknown> {
  return promesse.then(
    () => new Error('La promesse a été tenue alors qu’un refus était attendu.'),
    (erreur: unknown) => erreur,
  );
}

describe('Garanties lues dans le code', () => {
  const source = readFileSync('src/lib/mail/smtp.ts', 'utf8');

  it('le module est server-only, et seul src/lib/serveur/envois.ts l’importe', () => {
    expect(source).toMatch(/^import 'server-only';/m);
    const importeurs = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((chemin) => /\.tsx?$/.test(chemin))
      .map((chemin) => join('src', chemin).replace(/\\/g, '/'))
      .filter((chemin) => /lib\/mail\/smtp['"]/.test(readFileSync(chemin, 'utf8')));
    expect(importeurs).toEqual(['src/lib/serveur/envois.ts']);
  });

  it('n’écrit rien de sa configuration : ni console, ni logger, ni debug', () => {
    expect(source).not.toMatch(/console\.|logger|debug/);
  });
});

describe('envoyerMail', () => {
  it('crée le transport au premier envoi seulement, puis le garde', async () => {
    etat.suite.push(accepte, accepte);
    const { envoyerMail } = await module();

    await envoyerMail(MESSAGE);
    await envoyerMail(MESSAGE);

    // Les options sont un littéral neuf à chaque création : les mêmes, à
    // l'identité près, pour deux envois, c'est un seul transport.
    expect(etat.options).toHaveLength(2);
    expect(etat.options[1]).toBe(etat.options[0]);
  });

  it('se connecte à smtp.gmail.com:587 en STARTTLS exigé, au nom de l’expéditeur, délais bornés', async () => {
    etat.suite.push(accepte);
    const { envoyerMail } = await module();

    await envoyerMail(MESSAGE);

    const [options] = etat.options;
    expect(options).toMatchObject({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: EXPEDITEUR, pass: MOT_DE_PASSE },
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    // Ni pool, ni journal, ni débogage : un transport SMTP simple et muet.
    expect(options).not.toHaveProperty('pool');
    expect(options).not.toHaveProperty('logger');
    expect(options).not.toHaveProperty('debug');
    // Le bail d'un envoi est de cinq minutes : chaque attente est bornée bien en deçà.
    for (const delai of ['connectionTimeout', 'greetingTimeout', 'socketTimeout'] as const) {
      expect(options![delai]).toBeGreaterThan(0);
      expect(options![delai]).toBeLessThanOrEqual(20_000);
    }
  });

  it('envoie un message text/plain UTF-8, objet encodé, accents intacts, et rend le Message-ID', async () => {
    etat.suite.push(accepte);
    const { envoyerMail } = await module();

    const { id, acceptes, refuses } = await envoyerMail(MESSAGE);

    expect(acceptes).toEqual(['camille.durand@medere.fr']);
    expect(refuses).toEqual([]);
    const mime = etat.mimes[0]!;
    expect(id).toMatch(/^<.+@medere\.fr>$/);
    expect(enTete(mime, 'Message-ID')).toBe(id);
    expect(enTetes(mime)).toContain(`From: ${EXPEDITEUR}`);
    expect(enTetes(mime)).toContain('To: camille.durand@medere.fr');
    expect(enTetes(mime)).toContain('MIME-Version: 1.0');
    expect(enTetes(mime)).toContain('Content-Type: text/plain; charset=utf-8');
    // L'objet n'est jamais en clair : il porte des accents.
    expect(enTete(mime, 'Subject')).toMatch(/^=\?UTF-8\?B\?/);
    expect(decoderMotsEncodes(enTete(mime, 'Subject')!)).toBe(MESSAGE.objet);
    // Le texte brut voyage en fins de ligne CRLF, forme canonique de text/plain.
    expect(corpsDe(mime)).toBe(MESSAGE.corps.replace(/\n/g, '\r\n'));
    expect(corpsDe(mime)).toContain('67 %');
    expect(enTetes(mime).some((ligne) => /^bcc:/i.test(ligne))).toBe(false);
  });

  it('replie un objet long en mots encodés entiers, sans ligne de plus de 76 caractères', async () => {
    const objet = `Votre résultat : ${'Prévention des infections associées aux soins — '.repeat(4)}édition n° 2`;
    etat.suite.push(accepte);
    const { envoyerMail } = await module();

    await envoyerMail({ ...MESSAGE, objet });

    const mime = etat.mimes[0]!;
    for (const ligne of mime.split('\r\n')) expect(ligne.length).toBeLessThanOrEqual(76);
    // Chaque mot se décode seul : aucun caractère multi-octet coupé en deux.
    expect(decoderMotsEncodes(enTete(mime, 'Subject')!)).toBe(objet);
  });

  it('plusieurs destinataires : un seul message, un seul en-tête To:, adresses séparées par des virgules', async () => {
    etat.suite.push(accepte);
    const { envoyerMail } = await module();

    await envoyerMail({ ...MESSAGE, a: ['justine@medere.fr', 'harry@medere.fr', 'dethie@medere.fr'] });

    expect(etat.mimes).toHaveLength(1);
    expect(enTetes(etat.mimes[0]!).filter((ligne) => /^to:/i.test(ligne))).toEqual([
      'To: justine@medere.fr, harry@medere.fr, dethie@medere.fr',
    ]);
  });

  it('refuse un destinataire qui injecterait un en-tête, avant toute connexion', async () => {
    const { envoyerMail, ErreurEnvoi } = await module();

    for (const a of ['camille@medere.fr\r\nBcc: tous@medere.fr', 'pas une adresse', '']) {
      await expect(envoyerMail({ ...MESSAGE, a })).rejects.toBeInstanceOf(ErreurEnvoi);
    }
    expect(etat.options).toEqual([]);
    expect(etat.mimes).toEqual([]);
  });

  it('une liste vide, ou une adresse fausse dans la liste, est refusée avant toute connexion', async () => {
    const { envoyerMail, ErreurEnvoi } = await module();

    for (const a of [
      [],
      ['justine@medere.fr', 'harry@medere.fr, tous@medere.fr'],
      ['justine@medere.fr', ''],
      ['justine@medere.fr', 'harry@medere.fr\r\nBcc: tous@medere.fr'],
      ['justine@medere.fr', 'harry@medere.fr\nBcc: tous@medere.fr'],
    ]) {
      await expect(envoyerMail({ ...MESSAGE, a })).rejects.toBeInstanceOf(ErreurEnvoi);
    }
    await expect(envoyerMail({ ...MESSAGE, a: [] })).rejects.toThrow('Aucun destinataire');
    expect(etat.mimes).toEqual([]);
  });
});

describe('envoyerMail : les erreurs SMTP', () => {
  // La réponse de Gmail à un mot de passe refusé, en deux lignes, comme
  // Nodemailer la joint.
  const REFUS_AUTHENTIFICATION =
    '535-5.7.8 Username and Password not accepted. For more information, go to\n' +
    '535 5.7.8  https://support.google.com/mail/?p=BadCredentials 5b1f17b1804b1-42a6a4c3d0asm1234567f8.12 - gsmtp';

  it('un mot de passe refusé : ErreurEnvoi nommée, avec le code et la réponse du serveur', async () => {
    etat.suite.push(() => {
      throw erreurSmtp('Invalid login', 'EAUTH', REFUS_AUTHENTIFICATION, 'AUTH PLAIN');
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail(MESSAGE));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    const { message, codeSmtp } = erreur as InstanceType<typeof ErreurEnvoi>;
    expect(codeSmtp).toBe(535);
    expect(message).toMatch(
      /^Le serveur SMTP a refusé l'authentification \(535\) : vérifiez MAIL_EXPEDITEUR et le mot de passe d'application\./,
    );
    expect(message).toContain('Username and Password not accepted');
  });

  it('ni le mot de passe ni l’adresse expéditrice ne passent dans le message, même renvoyés par le serveur', async () => {
    const jetonPlain = Buffer.from(`\0${EXPEDITEUR}\0${MOT_DE_PASSE}`).toString('base64');
    etat.suite.push(() => {
      throw erreurSmtp(
        'Invalid login',
        'EAUTH',
        `535 5.7.8 Rejected ${MOT_DE_PASSE} for ${EXPEDITEUR.toUpperCase()} (${jetonPlain}) <${EXPEDITEUR}>`,
        'AUTH PLAIN',
      );
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail(MESSAGE));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    const message = (erreur as Error).message;
    expect(message).toContain('535');
    expect(message).toContain('[masqué]');
    expect(message).not.toContain(MOT_DE_PASSE);
    expect(message.toLowerCase()).not.toContain(EXPEDITEUR);
    expect(message).not.toContain(jetonPlain);
  });

  it('un destinataire refusé : ErreurEnvoi, avec le code', async () => {
    etat.suite.push(() => {
      throw erreurSmtp(
        "Can't send mail - all recipients were rejected",
        'EENVELOPE',
        '550 5.1.1 The email account that you tried to reach does not exist.',
        'RCPT TO',
      );
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail(MESSAGE));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    expect((erreur as InstanceType<typeof ErreurEnvoi>).codeSmtp).toBe(550);
    expect((erreur as Error).message).toMatch(/destinataires \(550\)[\s\S]*does not exist/);
  });

  /** Le refus d'une adresse à `RCPT TO`, tel que `_actionRCPT` le pose sur le destinataire. */
  const refusRcpt = (adresse: string, reponse: string) =>
    Object.assign(erreurSmtp('Recipient command failed', 'EENVELOPE', reponse, 'RCPT TO'), { recipient: adresse });
  const BOITE_INCONNUE = `550-5.1.1 The email account that you tried to reach does not exist. Please try\n550 5.1.1 double-checking the recipient's email address. ${MOT_DE_PASSE} - gsmtp`;
  const LISTE = ['justine@medere.fr', 'harry@medere.fr', 'ancien@medere.fr'];

  it('un refus partiel : le message part aux acceptés, et les refusés sont rendus avec leur code, sans le texte du serveur', async () => {
    etat.suite.push(() => ({
      rejected: ['ancien@medere.fr'],
      rejectedErrors: [refusRcpt('ancien@medere.fr', BOITE_INCONNUE)],
    }));
    const { envoyerMail } = await module();

    const fait = await envoyerMail({ ...MESSAGE, a: LISTE });

    expect(fait.acceptes).toEqual(['justine@medere.fr', 'harry@medere.fr']);
    expect(fait.refuses).toEqual([{ adresse: 'ancien@medere.fr', codeSmtp: 550 }]);
    expect(JSON.stringify(fait)).not.toContain('does not exist');
    expect(JSON.stringify(fait)).not.toContain(MOT_DE_PASSE);
  });

  it('un refus sans erreur rattachée garde l’adresse, avec un code inconnu', async () => {
    etat.suite.push(() => ({ rejected: ['ancien@medere.fr'] }));
    const { envoyerMail } = await module();

    expect((await envoyerMail({ ...MESSAGE, a: LISTE })).refuses).toEqual([{ adresse: 'ancien@medere.fr', codeSmtp: null }]);
  });

  it('un refus total : ErreurEnvoi, rien n’est parti', async () => {
    // `_envelopeError` : tous les `RCPT TO` refusés, l'envoi échoue avant DATA.
    etat.suite.push(() => {
      throw Object.assign(
        erreurSmtp("Can't send mail - all recipients were rejected", 'EENVELOPE', BOITE_INCONNUE, 'RCPT TO'),
        { rejected: LISTE, rejectedErrors: LISTE.map((adresse) => refusRcpt(adresse, BOITE_INCONNUE)) },
      );
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail({ ...MESSAGE, a: LISTE }));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    expect((erreur as InstanceType<typeof ErreurEnvoi>).codeSmtp).toBe(550);
    expect((erreur as Error).message).not.toContain(MOT_DE_PASSE);
  });

  it('une réponse sans aucun destinataire accepté est un échec, pas un envoi', async () => {
    etat.suite.push(() => ({ rejected: [...LISTE] }));
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail({ ...MESSAGE, a: LISTE }));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    expect((erreur as Error).message).toMatch(/aucun destinataire/);
  });

  // Chaque cas tombe si sa branche disparaît : l'erreur remonterait en panne, hors ErreurEnvoi.
  it.each([
    {
      cas: 'refus de connexion (ESOCKET, ECONNREFUSED en originalCode)',
      panne: Object.assign(erreurSmtp('connect ECONNREFUSED 142.250.0.0:587', 'ESOCKET', false, 'CONN'), {
        originalCode: 'ECONNREFUSED',
      }),
      attendu: /^Serveur SMTP injoignable \(ESOCKET, ECONNREFUSED\)\.$/,
    },
    {
      cas: 'nom introuvable (EDNS, ENOTFOUND en originalCode)',
      panne: Object.assign(erreurSmtp('getaddrinfo ENOTFOUND smtp.gmail.com', 'EDNS', false, 'CONN'), {
        originalCode: 'ENOTFOUND',
      }),
      attendu: /^Serveur SMTP injoignable \(EDNS, ENOTFOUND\)\.$/,
    },
    {
      cas: 'STARTTLS en échec (ETLS)',
      panne: erreurSmtp('Error initiating TLS', 'ETLS', false, 'STARTTLS'),
      attendu: /^Serveur SMTP injoignable \(ETLS\)\.$/,
    },
    {
      cas: 'connexion coupée (ECONNECTION)',
      panne: erreurSmtp('Connection closed unexpectedly', 'ECONNECTION', false, 'CONN'),
      attendu: /^Serveur SMTP injoignable \(ECONNECTION\)\.$/,
    },
    {
      cas: 'délai de connexion (ETIMEDOUT)',
      panne: Object.assign(erreurSmtp('Connection timeout', 'ETIMEDOUT', false, 'CONN'), {
        timeoutType: 'CONNECT_TIMEOUT' as const,
      }),
      attendu: /aucune réponse dans les délais \(CONNECT_TIMEOUT\)/,
    },
    {
      // `createAbortError` (errors.js) : le délai d'ensemble passé à `sendMail`.
      cas: 'délai d’ensemble dépassé (EABORT)',
      panne: Object.assign(
        new Error('Message sending aborted', { cause: new DOMException('The operation timed out.', 'TimeoutError') }),
        { name: 'AbortError', code: 'EABORT' },
      ),
      attendu: /^Serveur SMTP injoignable : envoi inachevé en 20 secondes\.$/,
    },
  ])('le serveur injoignable ou muet — $cas : ErreurEnvoi nommée, pas une panne anonyme', async ({ panne, attendu }) => {
    etat.suite.push(() => {
      throw panne;
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail(MESSAGE));

    expect(erreur).toBeInstanceOf(ErreurEnvoi);
    expect((erreur as Error).message).toMatch(attendu);
  });

  it('une erreur qu’il ne sait pas nommer remonte, hors ErreurEnvoi, et masquée', async () => {
    etat.suite.push(() => {
      throw erreurSmtp(`Unexpected ${MOT_DE_PASSE} for ${EXPEDITEUR}`, 'ECONFIG', false, 'API');
    });
    const { envoyerMail, ErreurEnvoi } = await module();

    const erreur = await rejet(envoyerMail(MESSAGE));

    expect(erreur).toBeInstanceOf(Error);
    expect(erreur).not.toBeInstanceOf(ErreurEnvoi);
    expect((erreur as Error).message).toMatch(/ECONFIG/);
    expect((erreur as Error).message).not.toContain(MOT_DE_PASSE);
    expect((erreur as Error).message).not.toContain(EXPEDITEUR);
    expect((erreur as Error).cause).toBeUndefined();
  });

  it('une exception qui ne vient pas de Nodemailer remonte telle quelle', async () => {
    const panne = new TypeError('Panne étrangère');
    etat.suite.push(() => {
      throw panne;
    });
    const { envoyerMail } = await module();

    expect(await rejet(envoyerMail(MESSAGE))).toBe(panne);
  });
});

describe('RECETTE_SANS_SMTP, la garde du harnais de recette', () => {
  it('compose le message sans ouvrir de connexion, et compte chaque destinataire accepté', async () => {
    vi.doMock(import('@/lib/env/recette'), () => ({ recetteSansSmtp: true, jugerRecetteSansSmtp: () => true }));
    etat.suite.push(accepte);
    const { envoyerMail } = await module();

    const fait = await envoyerMail({ ...MESSAGE, a: ['camille.durand@medere.fr', 'karim.diallo@medere.fr'] });

    expect(etat.options).toHaveLength(1);
    // Un transport à flux : ni hôte, ni port, ni identifiants.
    expect(etat.options[0]).not.toHaveProperty('host');
    expect(etat.options[0]).not.toHaveProperty('auth');
    expect(fait.acceptes).toEqual(['camille.durand@medere.fr', 'karim.diallo@medere.fr']);
    expect(fait.refuses).toEqual([]);
    expect(fait.id).toMatch(/^<.+@.+>$/);
    vi.doUnmock('@/lib/env/recette');
  });

  it('sans elle, la connexion SMTP est bien demandée', async () => {
    etat.suite.push(accepte);
    const { envoyerMail } = await module();
    await envoyerMail(MESSAGE);
    expect(etat.options[0]).toMatchObject({ host: 'smtp.gmail.com', port: 587 });
  });
});
