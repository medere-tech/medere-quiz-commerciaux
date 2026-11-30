import { vi } from 'vitest';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import type { FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';
import type { Auth as AuthAdmin } from 'firebase-admin/auth';
import type { ReadonlyURLSearchParams } from 'next/navigation';
import type {
  ErrorCode,
  NodemailerError,
  SendMailOptions,
  SMTPSentMessageInfo,
  SMTPTransportOptions,
} from 'nodemailer';

/**
 * Les faux des surfaces qu'on ne possède pas.
 *
 * **Pourquoi ce fichier existe.** Depuis qu'on passe `vi.mock(import('…'))`, un
 * faux doit satisfaire le type du module qu'il remplace : TypeScript refuse
 * désormais un objet qui promet moins, ou autre chose, que le vrai. C'est ce
 * qu'on veut pour **nos** modules — un écart y est un défaut, et il est apparu
 * dès la première conversion.
 *
 * Deux surfaces tierces ne s'y plient pas raisonnablement : `Auth` de Firebase
 * porte une vingtaine de membres, et le routeur de Next en porte sept dont
 * nous n'appelons que trois. Les imiter en entier à chaque fichier de test
 * ferait plus de bruit que de garantie.
 *
 * **La règle qu'on se donne : les conversions de type vivent ici, nommées et
 * justifiées, et on les compte.** Il y en a cinq. Pas une par fichier. Le
 * jour où Firebase ajoute un membre que notre code appelle, c'est ce fichier qu'on corrige, et tous les tests en
 * profitent. Une conversion dispersée, au contraire, se multiplie sans que
 * personne ne la recompte.
 */

/**
 * Le routeur de Next, **en entier et sans conversion**.
 *
 * Sept membres : c'est peu, et les implémenter tous vaut mieux qu'un `as`. Le
 * jour où Next en ajoute un, le compilateur le dira ici plutôt que de laisser
 * un test passer sur un routeur incomplet.
 */
export function fauxRouteur(gestes: Partial<AppRouterInstance> = {}): AppRouterInstance {
  return {
    back: () => {},
    forward: () => {},
    refresh: () => {},
    push: () => {},
    replace: () => {},
    prefetch: () => {},
    bfcacheId: 'test',
    ...gestes,
  };
}

/**
 * `authentification()` de Firebase.
 *
 * **Première des cinq conversions de type de la suite de tests, et elle est ici.** `Auth`
 * porte une vingtaine de membres — `app`, `name`, `config`, `setPersistence`,
 * `tenantId`, `languageCode`… — dont notre code n'appelle jamais que deux :
 * `currentUser` et `onAuthStateChanged`. Les écrire tous serait recopier le
 * SDK ; les taire sans conversion ne compile pas.
 *
 * Ce qu'on perd en la faisant : si un écran se mettait à appeler
 * `authentification().signOut()`, le test ne le verrait pas et planterait à
 * l'exécution. Ce qu'on gagne : un seul endroit à corriger, et un compte exact
 * de ce qu'on a laissé passer — un.
 */
export function fausseAuth(utilisateur: Partial<User> | null): Auth {
  return {
    currentUser: utilisateur as User | null,
    onAuthStateChanged: (suite: unknown) => {
      /* Le vrai crochet appelle tout de suite avec l'état connu, puis à chaque
         changement, et rend une fonction de désabonnement. Un faux qui
         n'appellerait jamais laisserait tous les écrans en chargement. */
      if (typeof suite === 'function') (suite as (u: unknown) => void)(utilisateur);
      else if (suite && typeof (suite as { next?: unknown }).next === 'function') {
        (suite as { next: (u: unknown) => void }).next(utilisateur);
      }
      return () => {};
    },
  } as unknown as Auth;
}

/**
 * L'application Firebase, **et elle n'est là que pour exister**.
 *
 * `@/lib/firebase/firestore` importe `applicationFirebase` depuis le module
 * client : un test d'écran qui remplace ce module sans fournir ce nom échoue
 * au chargement, avant même d'avoir rendu quoi que ce soit — le message parle
 * d'un export manquant, pas du test.
 *
 * **Elle n'est jamais appelée, et c'est vérifiable :** tout écran qui
 * atteindrait vraiment Firestore passe par un dépôt, et les dépôts sont
 * remplacés dans ces tests. Si l'un d'eux y arrivait quand même, la levée
 * ci-dessous le dirait tout de suite plutôt que de laisser un test réussir sur
 * une base fantôme.
 *
 * Seconde conversion de ce fichier.
 */
export function fausseApplication(): FirebaseApp {
  return new Proxy(
    {},
    {
      get() {
        throw new Error(
          'Un écran a tenté d’atteindre Firebase pour de vrai : le dépôt n’était pas remplacé.',
        );
      },
    },
  ) as FirebaseApp;
}

/**
 * Les crochets de préchargement, **de la forme exacte du vrai module**.
 *
 * `useIntentionDeNavigation` rend une fonction qui rend trois gestionnaires
 * d'événement ; les écrans étalent ce résultat sur un élément du DOM. Le faux
 * rendait `{}` : il aurait suffi qu'un écran l'appelle comme il est écrit pour
 * que le test tombe sur une erreur obscure au lieu d'une garantie.
 */
export function fausseIntention(): typeof import('@/lib/navigation/intention') {
  return {
    usePrechargementCertain: () => {},
    useIntentionDeNavigation: () => () => ({
      onMouseEnter: () => {},
      onTouchStart: () => {},
      onFocus: () => {},
    }),
  };
}

/**
 * Ce que rend `useSearchParams`.
 *
 * **Le vrai rend `ReadonlyURLSearchParams`, pas `URLSearchParams`** : la même
 * chose à l'exécution, mais dont les mutateurs sont interdits au type. Un
 * `URLSearchParams` nu ne s'y assigne donc pas — et c'est une bonne nouvelle,
 * puisque cela signale qu'un test qui écrirait dans la requête ne
 * reproduirait pas le vrai.
 *
 * Troisième conversion de ce fichier. Elle est sûre au sens où le
 * constructeur rend exactement l'objet que Next enveloppe.
 */
export function fausseRequete(chaine = ''): ReadonlyURLSearchParams {
  return new URLSearchParams(chaine) as unknown as ReadonlyURLSearchParams;
}

/**
 * `authAdmin()` du SDK Admin, **réduit aux gestes que le test fournit**.
 *
 * `Auth` du SDK Admin porte une trentaine de méthodes — gestion des
 * utilisateurs, des locataires, des fournisseurs, des liens d'action — dont la
 * connexion n'appelle que quatre : `verifyIdToken`, `setCustomUserClaims`,
 * `createSessionCookie`, `revokeRefreshTokens`, et la lecture de session une
 * cinquième, `verifySessionCookie`. Les gestes fournis sont typés contre le
 * vrai `Auth` : un faux qui rendrait autre chose que le vrai ne compile pas.
 *
 * **Un geste non fourni lève**, comme `fausseApplication` : si la route se
 * mettait à appeler `getUser`, le test le dirait au lieu de passer sur un
 * `undefined`.
 *
 * Quatrième conversion de ce fichier.
 */
export function fausseAuthAdmin(gestes: Partial<AuthAdmin>): AuthAdmin {
  return new Proxy(gestes, {
    get(cible, nom) {
      if (nom in cible) return cible[nom as keyof AuthAdmin];
      // `then` est sondé par `await` : y répondre `undefined` est le vrai comportement.
      if (nom === 'then') return undefined;
      throw new Error(`Le faux Auth Admin n'imite pas « ${String(nom)} » : le test ne l'a pas fourni.`);
    },
  }) as AuthAdmin;
}

/**
 * `createTransport` de Nodemailer, **rendu par Nodemailer lui-même**.
 *
 * Le module d'envoi demande un transport SMTP ; le faux note les options
 * reçues et rend à la place un vrai transport `streamTransport`, qui compose
 * le vrai message MIME — en-têtes, objet encodé, corps — sans ouvrir de
 * connexion. Chaque message composé passe ensuite par `surEnvoi`, avec les
 * options SMTP demandées : le test le lit, et décide du sort de l'envoi — il
 * rend, et l'envoi réussit ; il lève (`erreurSmtp`), et l'envoi échoue comme
 * il échouerait sur le réseau.
 *
 * Le résultat d'un envoi réussi a les champs que rend le vrai transport SMTP
 * (`SMTPSentMessageInfo`) : `accepted`, `rejected`, `rejectedErrors`,
 * `response`. Par défaut, le serveur accepte toute l'enveloppe. `surEnvoi`
 * peut rendre les refusés et leurs erreurs (un refus partiel, `RCPT TO` en
 * `550` sur une adresse) : les acceptés sont alors le reste de l'enveloppe,
 * comme les calcule `SMTPConnection` (`_actionRCPT`).
 *
 * **Cinquième conversion de type de la suite, et elle est ici.**
 * `createTransport` porte dix surcharges, une par transport ; une fonction
 * qui n'en accepte qu'une — les options SMTP — ne s'y assigne pas sans
 * conversion. Ce qu'on perd : si le module d'envoi demandait un autre
 * transport (un pool, sendmail), le faux le prendrait pour du SMTP. Le test
 * vérifie donc les options reçues, hôte et port compris.
 */
export function fauxCreerTransport(
  vrai: typeof import('nodemailer'),
  surEnvoi: (
    options: SMTPTransportOptions,
    mime: string,
  ) => void | RefusPartiel | Promise<void | RefusPartiel>,
): typeof import('nodemailer').createTransport {
  const fabrique = (options: SMTPTransportOptions) => {
    const transport = vrai.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
    const composer = transport.sendMail.bind(transport);
    return Object.assign(transport, {
      sendMail: async (message: SendMailOptions) => {
        const info = await composer(message);
        if (!Buffer.isBuffer(info.message)) throw new Error('Le transport de test devait rendre le message entier.');
        const refus = (await surEnvoi(options, info.message.toString('utf8'))) ?? { rejected: [] };
        const resultat: Pick<SMTPSentMessageInfo, 'accepted' | 'rejected' | 'rejectedErrors' | 'response'> = {
          accepted: info.envelope.to.filter((adresse) => !refus.rejected.includes(adresse)),
          rejected: [...refus.rejected],
          ...(refus.rejectedErrors ? { rejectedErrors: [...refus.rejectedErrors] } : {}),
          response: '250 2.0.0 OK  1764500000 a1b2c3d4e5f6-12345678.9 - gsmtp',
        };
        return { ...info, ...resultat };
      },
    });
  };
  return fabrique as unknown as typeof import('nodemailer').createTransport;
}

/** Ce qu'un test peut faire refuser par le faux serveur, destinataire par destinataire. */
export type RefusPartiel = { rejected: string[]; rejectedErrors?: NodemailerError[] };

/**
 * Une erreur SMTP **de la forme exacte de celles de Nodemailer** :
 * `SMTPConnection._formatError` (`node_modules/nodemailer/dist/cjs/smtp-connection/index.js`)
 * part d'un `Error`, pose `code`, ajoute `': ' + response` au message, pose
 * `response`, puis `responseCode` — le nombre en tête de la réponse — et
 * `permanent` quand il y en a un, enfin `command`. Aucune conversion : c'est un
 * `NodemailerError` au sens du type livré avec Nodemailer.
 */
export function erreurSmtp(
  message: string,
  code: ErrorCode,
  response: string | false,
  command: string,
): NodemailerError {
  const erreur: NodemailerError = new Error(response ? `${message}: ${response}` : message);
  erreur.code = code;
  if (response) {
    erreur.response = response;
    const responseCode = Number(/^\d+/.exec(response)?.[0] ?? 0);
    if (responseCode) {
      erreur.responseCode = responseCode;
      // 5yz sauf 503 : un refus définitif (`isPermanentResponseCode`).
      erreur.permanent = responseCode >= 500 && responseCode !== 503;
    }
  }
  erreur.command = command;
  return erreur;
}

/** Un espion vide, pour un geste dont on ne vérifie que l'appel. */
export const geste = () => vi.fn();
