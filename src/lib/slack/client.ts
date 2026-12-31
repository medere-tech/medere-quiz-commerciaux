import 'server-only';

import type { NatureEchec } from '../questionnaires/envoi.ts';

/**
 * L'envoi d'un message privé par l'application Slack « Quiz Medere », avec sa
 * seule portée, `chat:write`.
 *
 * `chat.postMessage` accepte un identifiant de personne comme `channel`, et
 * Slack ouvre la conversation lui-même : `im:write` est inutile (vérifié par un
 * envoi réel le 30 décembre 2026).
 *
 * **Un refus de Slack est un HTTP 200** : c'est `ok`, dans le corps, qui dit si
 * le message est parti.
 *
 * **Un seul essai, jamais de reprise.** `chat.postMessage` n'offre rien contre
 * les doublons : après un délai dépassé, on ne sait pas si le message est parti.
 *
 * Imports relatifs avec extension : `scripts/controler-relance.ts` envoie ses
 * essais par ce module-ci, sous `node --conditions=react-server`, qui rend
 * `server-only` inerte comme le fait Next.
 *
 * Sources, consultées le 30 décembre 2026 :
 * https://docs.slack.dev/reference/methods/chat.postMessage et
 * https://docs.slack.dev/apis/web-api/rate-limits.
 */

const ADRESSE = 'https://slack.com/api/chat.postMessage';

/** Le temps laissé à un appel, lecture de la réponse comprise. */
export const DELAI_APPEL_SLACK_MS = 3_000;

/** Slack refuse l'identité de l'application : aucun autre message ne partirait. */
const REFUS_AUTHENTIFICATION: ReadonlySet<string> = new Set([
  'invalid_auth',
  'not_authed',
  'account_inactive',
  'token_revoked',
  'token_expired',
  'missing_scope',
  'no_permission',
  'not_allowed_token_type',
  'org_login_required',
  'ekm_access_denied',
]);

/**
 * Un message que Slack n'a pas pris, ou dont on ignore le sort. Son message va
 * au journal : il ne porte **jamais** le jeton, ni le texte brut d'une
 * exception, où il pourrait se trouver.
 */
export class ErreurSlack extends Error {
  readonly nature: NatureEchec;
  /** Le code de Slack (`channel_not_found`…), quand il en a donné un. */
  readonly code: string | null;
  /** Délai dépassé : le message est peut-être parti. */
  readonly issueInconnue: boolean;

  constructor(
    message: string,
    nature: NatureEchec,
    { code = null, issueInconnue = false }: { code?: string | null; issueInconnue?: boolean } = {},
  ) {
    super(message);
    this.name = 'ErreurSlack';
    this.nature = nature;
    this.code = code;
    this.issueInconnue = issueInconnue;
  }
}

/**
 * Le jeton, lu **au moment de l'envoi** et jamais au démarrage : une variable
 * absente doit empêcher une relance, pas l'application de répondre
 * (`exigerVariables` ne la connaît pas, et c'est voulu).
 */
export function lireJetonSlack(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const jeton = env.SLACK_BOT_TOKEN?.trim();
  if (!jeton) throw new ErreurSlack('SLACK_BOT_TOKEN est absente de ce déploiement.', 'reglages');
  if (!/^xoxb-[A-Za-z0-9-]+$/.test(jeton)) {
    throw new ErreurSlack("SLACK_BOT_TOKEN n'a pas la forme d'un jeton de bot (« xoxb-… »).", 'reglages');
  }
  return jeton;
}

/**
 * L'identifiant d'une personne (`U…`, ou `W…`). Un canal (`C…`) serait accepté
 * par Slack comme destination, et le message partirait devant tout le monde.
 */
export function estIdentifiantSlack(valeur: string): boolean {
  return /^[UW][A-Z0-9]+$/.test(valeur);
}

/** Le code d'erreur de Slack, seulement s'il en a la forme : rien d'autre n'atteint un journal. */
function codeDe(corps: unknown): string | null {
  const code = (corps as { error?: unknown } | null)?.error;
  return typeof code === 'string' && /^[a-z0-9_]{1,80}$/.test(code) ? code : null;
}

function natureDuRefus(code: string | null): NatureEchec {
  if (code === null) return 'refusServeur';
  if (REFUS_AUTHENTIFICATION.has(code)) return 'authentification';
  if (code === 'channel_not_found') return 'adresse';
  return code === 'ratelimited' ? 'injoignable' : 'refusServeur';
}

function delaiDepasse(erreur: unknown): boolean {
  return erreur instanceof Error && erreur.name === 'TimeoutError';
}

/** Envoie `texte` à la personne `slack`. Rend la main si Slack a dit `ok`, lève `ErreurSlack` sinon. */
export async function envoyerMessageSlack({
  jeton,
  slack,
  texte,
  delaiMs = DELAI_APPEL_SLACK_MS,
}: {
  jeton: string;
  slack: string;
  texte: string;
  delaiMs?: number | undefined;
}): Promise<void> {
  const inconnue = () =>
    new ErreurSlack(
      `Slack n'a pas répondu en ${delaiMs} ms : le message est peut-être parti, il ne sera pas renvoyé.`,
      'injoignable',
      { issueInconnue: true },
    );

  let reponse: Response;
  try {
    reponse = await fetch(ADRESSE, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ channel: slack, text: texte }),
      signal: AbortSignal.timeout(delaiMs),
      cache: 'no-store',
    });
  } catch (erreur) {
    if (delaiDepasse(erreur)) throw inconnue();
    throw new ErreurSlack("Slack est injoignable : la requête n'a pas abouti.", 'injoignable');
  }

  if (reponse.status === 429) {
    const attente = Number(reponse.headers.get('retry-after'));
    throw new ErreurSlack(
      `Slack limite les envois (HTTP 429)${attente > 0 ? `, et demande ${attente} s d'attente` : ''}.`,
      'injoignable',
      { code: 'ratelimited' },
    );
  }

  let corps: unknown;
  try {
    corps = await reponse.json();
  } catch (erreur) {
    if (delaiDepasse(erreur)) throw inconnue();
    throw new ErreurSlack(`Réponse illisible de Slack (HTTP ${reponse.status}).`, 'refusServeur');
  }

  if ((corps as { ok?: unknown } | null)?.ok === true) return;
  const code = codeDe(corps);
  throw new ErreurSlack(
    `Slack a refusé le message : ${code ?? 'aucun code lisible'} (HTTP ${reponse.status}).`,
    natureDuRefus(code),
    { code },
  );
}
