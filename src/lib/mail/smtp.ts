import 'server-only';

import { createTransport, type NodemailerError, type SMTPSentMessageInfo, type Transporter } from 'nodemailer';

import { estAdresseSimple } from '@/lib/auth/domaine';
import { recetteSansSmtp } from '@/lib/env/recette';
import { envServeur } from '@/lib/env/serveur';
import type { DestinataireRefuse, NatureEchec } from '@/lib/questionnaires/envoi';

/**
 * L'envoi d'un mail par le SMTP de Gmail, de `MAIL_EXPEDITEUR`, authentifié
 * par un mot de passe d'application de cette boîte (Nodemailer).
 *
 * **Importé par `src/lib/serveur/envois.ts`, et par lui seul.** Le mot de passe
 * ne quitte jamais le serveur (`server-only`), et il n'ouvre qu'une boîte : la
 * sienne. Il remplace, depuis le 30 novembre 2026, l'API Gmail et son compte
 * de service (conception, §6).
 *
 * L'hôte, le port et le chiffrement sont des constantes, pas des variables :
 * changer de fournisseur serait un lot, pas un réglage.
 *
 * Sources consultées le 30 novembre 2026 :
 * - les options du transport SMTP — `secure: false` puis STARTTLS sur le port
 *   587, `requireTLS` pour refuser une session restée en clair,
 *   `connectionTimeout`, `greetingTimeout`, `socketTimeout` — et la forme des
 *   erreurs (`code`, `response`, `responseCode`, `command`) :
 *   `node_modules/nodemailer/dist/cjs/smtp-connection/index.js` (commentaire
 *   de tête et `_formatError`) et `node_modules/nodemailer/dist/cjs/errors.d.ts`
 *   (`NodemailerError`, `ERROR_CODES`), version 10.6.0 ; le `signal` de
 *   `sendMail`, qui échoue en `EABORT` : `dist/cjs/mailer/mail-message.d.ts`
 *   et `dist/cjs/smtp-transport/index.js` ;
 * - `smtp.gmail.com`, port 587 en STARTTLS, avec un mot de passe
 *   d'application : https://support.google.com/mail/answer/7126229 et
 *   https://support.google.com/accounts/answer/185833.
 */

const HOTE = 'smtp.gmail.com';
const PORT = 587;

/**
 * Les délais du transport. Le bail d'un envoi est de cinq minutes : une
 * session pendue ne doit jamais le dépasser, sinon la reprise enverrait le
 * même mail une seconde fois. Dix secondes pour se connecter et pour la
 * salutation, vingt d'inactivité — et vingt pour l'envoi entier, comme
 * l'ancien appel à l'API Gmail : sans cette borne d'ensemble, une session qui
 * répond lentement à chaque commande durerait autant de fois vingt secondes.
 */
const DELAI_CONNEXION_MS = 10_000;
const DELAI_SALUTATION_MS = 10_000;
const DELAI_INACTIVITE_MS = 20_000;
const DELAI_ENVOI_MS = 20_000;

/**
 * L'envoi n'a pas eu lieu, pour une raison qu'on sait nommer : un refus du
 * serveur SMTP, le serveur injoignable, un destinataire inutilisable. Son
 * message dit le code SMTP et ce que le serveur a répondu — **jamais** le mot
 * de passe ni l'adresse expéditrice : il est écrit dans
 * `envois/…/derniereErreur`.
 */
export class ErreurEnvoi extends Error {
  /** Ce qui ne va pas, rangé pour l'écran de la qualité (`phraseEchec`) ; le message reste au journal. */
  readonly nature: NatureEchec;
  /** Le code de réponse SMTP (`535`, `550`…), quand le serveur en a rendu un. */
  readonly codeSmtp: number | null;

  constructor(message: string, nature: NatureEchec, codeSmtp: number | null = null) {
    super(message);
    this.name = 'ErreurEnvoi';
    this.nature = nature;
    this.codeSmtp = codeSmtp;
  }
}

/**
 * `a` : un destinataire, ou plusieurs — le rapport d’état à la qualité part à
 * toute sa liste de destinataires en un seul message. Plusieurs adresses
 * s'écrivent dans un seul en-tête `To:`, séparées par des virgules
 * (RFC 5322, §3.6.3 et §3.4).
 */
export type MessageAEnvoyer = { a: string | readonly string[]; objet: string; corps: string };

/**
 * Ce qu'un envoi a fait. Le serveur SMTP juge chaque destinataire à part
 * (`RCPT TO`) : il peut en accepter certains et refuser les autres, et le
 * message part alors aux seuls acceptés. Un refus de **tous** lève
 * `ErreurEnvoi` : rien n'est parti.
 */
export type EnvoiFait = { id: string; acceptes: string[]; refuses: DestinataireRefuse[] };

/* ------------------------------------------------------------- transport */

/**
 * Le transport, créé au premier envoi et gardé en mémoire de l'instance. Il
 * n'ouvre aucune connexion par lui-même : chaque envoi ouvre la sienne.
 */
let transport: Transporter<SMTPSentMessageInfo> | null = null;

function transportSmtp(): Transporter<SMTPSentMessageInfo> {
  transport ??= createTransport({
    host: HOTE,
    port: PORT,
    // STARTTLS : la session commence en clair et passe en TLS. `requireTLS`
    // refuse de s'authentifier si le serveur ne propose pas STARTTLS.
    secure: false,
    requireTLS: true,
    auth: { user: envServeur.mail.expediteur, pass: envServeur.mail.motDePasseApplication },
    connectionTimeout: DELAI_CONNEXION_MS,
    greetingTimeout: DELAI_SALUTATION_MS,
    socketTimeout: DELAI_INACTIVITE_MS,
    // Le message n'est que du texte rendu : aucune pièce jointe, aucun fichier
    // ni adresse à aller chercher.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return transport;
}

/**
 * **Recette sur l'émulateur seulement** (`RECETTE_SANS_SMTP`, `env/recette.ts`) :
 * le message est composé comme il le serait — mêmes en-têtes, même encodage —
 * par un transport à flux de Nodemailer, qui n'ouvre aucune connexion, puis
 * jeté. Chaque destinataire est compté accepté : l'envoi passe à `envoye`,
 * et le parcours continue comme en production. Rien n'est parti.
 */
async function composerSansEnvoyer(
  expediteur: string,
  liste: readonly string[],
  message: MessageAEnvoyer,
): Promise<EnvoiFait> {
  const flux = createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  const info = await flux.sendMail({
    from: expediteur,
    to: [...liste],
    subject: message.objet,
    text: message.corps.replace(/\r?\n/g, '\r\n'),
    textEncoding: 'base64',
  });
  return { id: info.messageId, acceptes: [...liste], refuses: [] };
}

/* ---------------------------------------------------------------- erreurs */

/** Ce que Nodemailer lève est un `Error` portant au moins un `code` texte. */
function estErreurNodemailer(erreur: unknown): erreur is NodemailerError {
  return erreur instanceof Error && 'code' in erreur && typeof erreur.code === 'string';
}

/**
 * Retire le mot de passe et l'adresse expéditrice d'un texte venu du serveur,
 * par prudence : Gmail ne les renvoie pas, mais ce texte est écrit en base et
 * peut partir en journal. L'adresse se cherche sans égard à la casse, et le
 * jeton `AUTH PLAIN` (`\0utilisateur\0mot de passe` en base64) avec elle.
 */
function masque(texte: string): string {
  const { expediteur, motDePasseApplication } = envServeur.mail;
  const secrets = [
    motDePasseApplication,
    Buffer.from(`\0${expediteur}\0${motDePasseApplication}`, 'utf8').toString('base64'),
    expediteur,
  ].filter((secret) => secret !== '');
  let resultat = texte;
  for (const secret of secrets) {
    const motif = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    resultat = resultat.replace(new RegExp(motif, 'gi'), '[masqué]');
  }
  return resultat;
}

/** La réponse du serveur, sur une ligne, masquée. */
function reponseDe(erreur: NodemailerError): string {
  return masque((erreur.response ?? '').replace(/\s+/g, ' ').trim());
}

const INJOIGNABLE = new Set(['ECONNECTION', 'ESOCKET', 'EDNS', 'ETLS', 'EPROTOCOL']);

/**
 * Une erreur de Nodemailer devenue `ErreurEnvoi` quand on sait la nommer ;
 * `null` sinon, et l'appelant la fait remonter.
 */
function erreurEnvoiDe(erreur: NodemailerError): ErreurEnvoi | null {
  const code = erreur.responseCode ?? null;
  const reponse = reponseDe(erreur);
  const suite = reponse ? ` Réponse du serveur : ${reponse}` : '';
  const entre = code === null ? '' : ` (${code})`;

  switch (erreur.code) {
    case 'EAUTH':
    case 'ENOAUTH':
      return new ErreurEnvoi(
        `Le serveur SMTP a refusé l'authentification${entre} : vérifiez MAIL_EXPEDITEUR ` +
          `et le mot de passe d'application.${suite}`,
        'authentification',
        code,
      );
    case 'EENVELOPE':
      return new ErreurEnvoi(
        `Le serveur SMTP a refusé l'expéditeur ou les destinataires${entre}.${suite}`,
        'refusServeur',
        code,
      );
    case 'EMESSAGE':
      return new ErreurEnvoi(`Le serveur SMTP a refusé le message${entre}.${suite}`, 'refusServeur', code);
    case 'ETIMEDOUT':
      return new ErreurEnvoi(
        `Serveur SMTP injoignable : aucune réponse dans les délais (${erreur.timeoutType ?? 'délai dépassé'}).`,
        'injoignable',
        code,
      );
    // Le seul signal passé à `sendMail` est le délai d'ensemble.
    case 'EABORT':
      return new ErreurEnvoi(
        `Serveur SMTP injoignable : envoi inachevé en ${DELAI_ENVOI_MS / 1000} secondes.`,
        'injoignable',
      );
    default:
      if (INJOIGNABLE.has(erreur.code ?? '')) {
        return new ErreurEnvoi(
          `Serveur SMTP injoignable (${erreur.code}${erreur.originalCode ? `, ${erreur.originalCode}` : ''})${entre}.${suite}`,
          'injoignable',
          code,
        );
      }
      return null;
  }
}

/* ----------------------------------------------------------------- envoi */

/** Les destinataires d'un message, en liste. */
function destinataires(a: MessageAEnvoyer['a']): readonly string[] {
  return typeof a === 'string' ? [a] : a;
}

/**
 * Envoie un mail en `text/plain`, UTF-8, de `MAIL_EXPEDITEUR` à `a` (une
 * adresse, ou une liste). Rend l'identifiant du message (`Message-ID`), les
 * destinataires acceptés et ceux que le serveur a refusés, avec leur code ; lève
 * `ErreurEnvoi` avec le code et la réponse du serveur quand l'envoi n'a pas eu
 * lieu, et avant toute connexion quand un destinataire est inutilisable ou
 * qu'il n'y en a aucun.
 */
export async function envoyerMail(message: MessageAEnvoyer): Promise<EnvoiFait> {
  const liste = destinataires(message.a);
  if (liste.length === 0) throw new ErreurEnvoi('Aucun destinataire : le message ne peut pas partir.', 'adresse');
  for (const adresse of liste) {
    if (!estAdresseSimple(adresse)) {
      throw new ErreurEnvoi(`Adresse du destinataire inutilisable : « ${adresse.slice(0, 100)} ».`, 'adresse');
    }
  }

  const { expediteur } = envServeur.mail;
  if (recetteSansSmtp) return composerSansEnvoyer(expediteur, liste, message);
  let info: SMTPSentMessageInfo;
  try {
    info = await transportSmtp().sendMail({
      from: expediteur,
      // Chaque adresse a passé `estAdresseSimple`, qui refuse virgule, espace
      // et fin de ligne : la liste ne peut ni se couper ni injecter un en-tête.
      to: [...liste],
      envelope: { from: expediteur, to: [...liste] },
      subject: message.objet,
      // Le texte brut voyage en fins de ligne CRLF, forme canonique de
      // text/plain ; un corps accentué part en base64, l'objet en mots
      // encodés base64 (RFC 2047).
      text: message.corps.replace(/\r?\n/g, '\r\n'),
      textEncoding: 'base64',
      signal: AbortSignal.timeout(DELAI_ENVOI_MS),
    });
  } catch (erreur) {
    if (!estErreurNodemailer(erreur)) throw erreur;
    const nommee = erreurEnvoiDe(erreur);
    if (nommee) throw nommee;
    // Une panne qu'on ne sait pas nommer remonte — mais masquée, sans sa cause :
    // la réponse brute du serveur ne doit pas atteindre un journal.
    throw new Error(`Envoi SMTP en panne (${erreur.code}) : ${masque(erreur.message)}`);
  }

  if (typeof info.messageId !== 'string' || info.messageId === '') {
    // Le serveur a accepté : le mail est peut-être parti. On ne le dit pas en
    // échec, qui le ferait renvoyer — c'est une panne, elle remonte.
    throw new Error('Le serveur SMTP a accepté le message sans identifiant.');
  }

  const acceptes = [...info.accepted];
  if (acceptes.length === 0) {
    // Nodemailer lève quand tous les destinataires sont refusés ; une réponse
    // sans aucun accepté est lue de même : rien n'est parti, c'est un échec.
    throw new ErreurEnvoi(
      'Le serveur SMTP n’a accepté aucun destinataire : le message n’est pas parti.',
      'refusServeur',
    );
  }
  // Le code de chaque refus vient de l'erreur que Nodemailer pose sur le
  // destinataire (`rejectedErrors`, `recipient`) ; son texte n'est pas gardé.
  const refuses = info.rejected.map((adresse) => {
    const erreur = info.rejectedErrors?.find((rejet) => rejet.recipient === adresse);
    return { adresse, codeSmtp: erreur?.responseCode ?? null };
  });
  return { id: info.messageId, acceptes, refuses };
}
