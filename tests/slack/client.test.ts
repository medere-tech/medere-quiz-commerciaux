import { afterEach, describe, expect, it, vi } from 'vitest';

import { envoyerMessageSlack, ErreurSlack, estIdentifiantSlack, lireJetonSlack } from '@/lib/slack/client';

/**
 * L'appel à Slack, sans en émettre un seul : `fetch` est remplacé, et rend de
 * vraies `Response`, de la forme que l'API rend — un refus de Slack est un
 * HTTP 200 avec `ok: false`.
 */

// Factice : la forme d'un jeton de bot, aucun compte derrière.
const JETON = 'xoxb-000-factice';
const json = (corps: unknown, init?: ResponseInit) => new Response(JSON.stringify(corps), init);

function feindre(reponse: (init: RequestInit) => Response | Promise<Response>) {
  const appels: { adresse: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (adresse: string | URL, init: RequestInit = {}) => {
      appels.push({ adresse: String(adresse), init });
      return reponse(init);
    }),
  );
  return appels;
}

async function echec(delaiMs?: number): Promise<ErreurSlack> {
  try {
    await envoyerMessageSlack({ jeton: JETON, slack: 'U0TEST001', texte: 'Bonjour', delaiMs });
  } catch (erreur) {
    if (erreur instanceof ErreurSlack) return erreur;
    throw erreur;
  }
  throw new Error('L’envoi a réussi alors qu’un échec était attendu.');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Le jeton', () => {
  it('se lit dans SLACK_BOT_TOKEN, espaces de bord retirés', () => {
    expect(lireJetonSlack({ SLACK_BOT_TOKEN: ` ${JETON}\n` })).toBe(JETON);
  });

  it.each([undefined, '', '   ', 'xoxp-un-jeton-utilisateur', 'xoxb-', 'xoxb-avec espace', 'xoxb-a\nb'])(
    'absent ou mal formé (%j) : l’échec est nommé, sans citer la valeur',
    (valeur) => {
      let erreur: unknown;
      try {
        lireJetonSlack({ SLACK_BOT_TOKEN: valeur });
      } catch (levee) {
        erreur = levee;
      }
      expect(erreur).toBeInstanceOf(ErreurSlack);
      const { nature, message } = erreur as ErreurSlack;
      expect(nature).toBe('reglages');
      expect(message).toContain('SLACK_BOT_TOKEN');
      // « xoxb- » seul est le préfixe que le message rappelle, pas une valeur.
      if (valeur?.trim() && valeur !== 'xoxb-') expect(message).not.toContain(valeur.trim());
    },
  );
});

describe('L’identifiant', () => {
  it('est celui d’une personne, jamais un canal ni un nom', () => {
    expect(estIdentifiantSlack('U0TEST001')).toBe(true);
    expect(estIdentifiantSlack('W0TEST001')).toBe(true);
    // Un canal : le message partirait devant tout le monde.
    expect(estIdentifiantSlack('C0TEST001')).toBe(false);
    expect(estIdentifiantSlack('#general')).toBe(false);
    expect(estIdentifiantSlack('@camille')).toBe(false);
    expect(estIdentifiantSlack('U0/TEST')).toBe(false);
    expect(estIdentifiantSlack('')).toBe(false);
  });
});

describe('L’envoi', () => {
  it('appelle chat.postMessage, l’identifiant de la personne en channel', async () => {
    const appels = feindre(() => json({ ok: true, channel: 'D0TEST001', ts: '1.2' }));
    await envoyerMessageSlack({ jeton: JETON, slack: 'U0TEST001', texte: 'Bonjour é' });

    expect(appels).toHaveLength(1);
    const { adresse, init } = appels[0]!;
    expect(adresse).toBe('https://slack.com/api/chat.postMessage');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${JETON}`);
    expect(new Headers(init.headers).get('content-type')).toBe('application/json; charset=utf-8');
    expect(JSON.parse(String(init.body))).toEqual({ channel: 'U0TEST001', text: 'Bonjour é' });
  });

  it.each([
    ['invalid_auth', 'authentification'],
    ['not_authed', 'authentification'],
    ['account_inactive', 'authentification'],
    ['token_revoked', 'authentification'],
    ['token_expired', 'authentification'],
    ['missing_scope', 'authentification'],
    ['channel_not_found', 'adresse'],
    ['msg_too_long', 'refusServeur'],
  ])('un HTTP 200 avec ok:false et %s est un échec de nature %s', async (code, nature) => {
    feindre(() => json({ ok: false, error: code }));
    const erreur = await echec();
    expect(erreur.nature).toBe(nature);
    expect(erreur.code).toBe(code);
    expect(erreur.issueInconnue).toBe(false);
  });

  it('un 429 est un échec « injoignable », sans second appel', async () => {
    const appels = feindre(() => json({ ok: false, error: 'ratelimited' }, { status: 429, headers: { 'Retry-After': '30' } }));
    const erreur = await echec();
    expect(erreur.nature).toBe('injoignable');
    expect(erreur.message).toContain('30');
    expect(erreur.issueInconnue).toBe(false);
    expect(appels).toHaveLength(1);
  });

  it('un délai dépassé laisse l’issue inconnue : le message est peut-être parti', async () => {
    feindre(
      (init) =>
        new Promise((_, rejeter) => {
          init.signal!.addEventListener('abort', () => rejeter(init.signal!.reason));
        }),
    );
    const erreur = await echec(30);
    expect(erreur.nature).toBe('injoignable');
    expect(erreur.issueInconnue).toBe(true);
  });

  it('un délai dépassé pendant la lecture du corps laisse aussi l’issue inconnue', async () => {
    feindre(
      (init) =>
        new Response(
          new ReadableStream({
            start(controle) {
              init.signal!.addEventListener('abort', () => controle.error(init.signal!.reason));
            },
          }),
        ),
    );
    expect((await echec(30)).issueInconnue).toBe(true);
  });

  it('une panne du réseau est « injoignable »', async () => {
    feindre(() => {
      throw new TypeError('fetch failed');
    });
    const erreur = await echec();
    expect(erreur.nature).toBe('injoignable');
    expect(erreur.issueInconnue).toBe(false);
  });

  it('une réponse qui n’est pas celle de Slack est un refus, avec son statut', async () => {
    feindre(() => new Response('<html>502</html>', { status: 502 }));
    const erreur = await echec();
    expect(erreur.nature).toBe('refusServeur');
    expect(erreur.message).toContain('502');
  });

  it('aucun message d’échec ne porte le jeton', async () => {
    feindre(() => {
      throw new TypeError(`Bearer ${JETON} is an invalid header value`);
    });
    expect((await echec()).message).not.toContain(JETON);
    feindre(() => json({ ok: false, error: `refus ${JETON}` }));
    const erreur = await echec();
    expect(`${erreur.message} ${erreur.code}`).not.toContain(JETON);
  });
});
