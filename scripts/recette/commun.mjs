/**
 * Le harnais de recette, **sur les émulateurs et nulle part ailleurs**.
 *
 * Reconstruit et versionné le 4 décembre 2026 (tâche 16 du lot
 * questionnaires) : les outils des tâches précédentes vivaient dans un dossier
 * temporaire, et ils disparaissaient avec lui. README, « Le harnais de
 * recette ».
 *
 * Ce module porte ce que tous les scripts partagent :
 *
 * - **la garde** : rien ne tourne sans `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`
 *   et `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`. Le SDK Admin lit ces deux
 *   variables tout seul : posées, il ne parle qu'aux émulateurs ;
 * - **les comptes jetables** : un utilisateur de l'émulateur Auth, ses claims,
 *   et un cookie de session écrit dans un fichier **hors du dépôt**
 *   (`<tmp>/medere-recette/`), jamais imprimé, posé dans le navigateur par le
 *   protocole DevTools. CLAUDE.md, « Ne jamais demander de secret » ;
 * - **le navigateur** : le Chromium sans interface de Playwright, dans un
 *   profil jetable. Jamais le Chrome ni les onglets de quelqu'un ;
 * - **les mesures** : chevauchement de frères, remplissage, débordement
 *   (`.claude/rules/interface.md`), poids transféré et délais.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEPOT = fileURLToPath(new URL('../../', import.meta.url));
export const SERVEUR = 'http://localhost:3100';
export const LARGEURS = [360, 375, 1280];

/** Hors du dépôt : les cookies et l'état d'un passage. Supprimé par `ranger`. */
export const DOSSIER = join(tmpdir(), 'medere-recette');

/* ----------------------------------------------------------------- garde */

// Par construction : le harnais pose lui-même les deux adresses, en écrasant
// toute autre valeur. Le SDK Admin ne peut alors parler qu'aux émulateurs.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

export function exigerEmulateurs() {
  if (
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099'
  ) {
    throw new Error(
      'Refusé : le harnais ne tourne que contre les émulateurs locaux. Posez ' +
        'FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 et FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099.',
    );
  }
}

/**
 * Les seules valeurs que le harnais lit dans `.env.local` : aucune n'est un
 * secret. Le serveur lit le reste lui-même ; le harnais n'en a pas besoin.
 */
const LISIBLES = new Set(['NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'ALLOWED_EMAIL_DOMAIN', 'MAIL_EXPEDITEUR']);

export function variable(nom) {
  if (!LISIBLES.has(nom)) throw new Error(`Le harnais ne lit pas ${nom} : ce n'est pas une valeur publique.`);
  const ligne = readFileSync(join(DEPOT, '.env.local'), 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${nom}=`));
  if (!ligne) throw new Error(`${nom} absente de .env.local`);
  return ligne.slice(nom.length + 1).trim().replace(/^"|"$/g, '');
}

/* --------------------------------------------------------- SDK Admin */

let admin = null;

/** Le SDK Admin, sur les émulateurs (garde vérifiée d'abord). */
export function sdkAdmin() {
  exigerEmulateurs();
  if (admin) return admin;
  const exiger = createRequire(join(DEPOT, 'package.json'));
  const { initializeApp } = exiger('firebase-admin/app');
  const { getAuth } = exiger('firebase-admin/auth');
  const { getFirestore, Timestamp, FieldValue } = exiger('firebase-admin/firestore');
  const app = initializeApp({ projectId: variable('NEXT_PUBLIC_FIREBASE_PROJECT_ID') }, 'harnais-recette');
  admin = { auth: getAuth(app), base: getFirestore(app), Timestamp, FieldValue };
  return admin;
}

/* ----------------------------------------------------- comptes jetables */

/**
 * Crée (ou retrouve) un compte de l'émulateur Auth, lui pose ses claims, et
 * écrit son cookie de session dans `DOSSIER`. Rend le chemin du fichier, pas
 * sa valeur. Les claims sont ceux du compte, pas ceux des listes de
 * `.env.local` : le serveur lit les rôles dans le jeton (`lireSession`).
 */
export async function compteJetable({ uid, email, nom, claims }) {
  const { auth } = sdkAdmin();
  await auth
    .createUser({ uid, email, emailVerified: true, displayName: nom })
    .catch((e) => {
      if (e?.code !== 'auth/uid-already-exists') throw e;
    });
  await auth.updateUser(uid, { email, displayName: nom });
  await auth.setCustomUserClaims(uid, { admin: false, qualite: false, commercial: false, ...claims });
  const jeton = await auth.createCustomToken(uid);
  const reponse = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=recette`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: jeton, returnSecureToken: true }),
    },
  );
  const { idToken } = await reponse.json();
  mkdirSync(DOSSIER, { recursive: true, mode: 0o700 });
  const fichier = join(DOSSIER, `${uid}.cookie`);
  writeFileSync(fichier, await auth.createSessionCookie(idToken, { expiresIn: 3600 * 1000 }), { mode: 0o600 });
  return fichier;
}

/** Le nom du cookie de session (`NOM_COOKIE_SESSION`, `src/lib/auth`). */
export const NOM_COOKIE = 'session_medere';

/** Un appel à une route de l'application, au nom du compte dont on donne le fichier de cookie. */
export async function appel(fichierCookie, methode, chemin, corps) {
  const reponse = await fetch(SERVEUR + chemin, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      Origin: SERVEUR,
      Cookie: `${NOM_COOKIE}=${readFileSync(fichierCookie, 'utf8').trim()}`,
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const texte = await reponse.text();
  if (!reponse.ok) throw new Error(`${methode} ${chemin} : ${reponse.status} ${texte.slice(0, 300)}`);
  return texte ? JSON.parse(texte) : null;
}

/** L'état d'un passage (identifiants créés), pour les mesures et le rangement. */
export function ecrireEtat(etat) {
  mkdirSync(DOSSIER, { recursive: true, mode: 0o700 });
  writeFileSync(join(DOSSIER, 'etat.json'), JSON.stringify(etat, null, 1));
}

export function lireEtat() {
  const fichier = join(DOSSIER, 'etat.json');
  if (!existsSync(fichier)) throw new Error('Aucun passage enregistré : lancez d’abord `npm run recette:parcours`.');
  return JSON.parse(readFileSync(fichier, 'utf8'));
}

export function rangerDossier() {
  rmSync(DOSSIER, { recursive: true, force: true });
}

/* ---------------------------------------------------------- navigateur */

/** Le Chromium sans interface installé par Playwright, ou `CHROMIUM_RECETTE`. */
function binaireChromium() {
  if (process.env.CHROMIUM_RECETTE) return process.env.CHROMIUM_RECETTE;
  const racine = join(process.env.LOCALAPPDATA ?? join(process.env.HOME ?? '', '.cache'), 'ms-playwright');
  const dossier = existsSync(racine)
    ? readdirSync(racine).filter((d) => d.startsWith('chromium_headless_shell-')).sort().at(-1)
    : undefined;
  if (!dossier) {
    throw new Error('Chromium sans interface introuvable : `npx playwright install chromium-headless-shell`, ou CHROMIUM_RECETTE.');
  }
  const candidats = [
    join(racine, dossier, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
    join(racine, dossier, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
    join(racine, dossier, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
  ];
  const trouve = candidats.find((c) => existsSync(c));
  if (!trouve) throw new Error(`Chromium sans interface introuvable dans ${join(racine, dossier)}.`);
  return trouve;
}

export const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Un Chromium sans interface dans un profil jetable, piloté par le protocole
 * DevTools. Rend les gestes dont la recette a besoin ; `fermer` tue le
 * processus et supprime le profil.
 */
export async function navigateur(port = 9335) {
  const profil = mkdtempSync(join(tmpdir(), 'medere-recette-profil-'));
  const processus = spawn(
    binaireChromium(),
    [`--remote-debugging-port=${port}`, `--user-data-dir=${profil}`, '--no-first-run', 'about:blank'],
    { stdio: 'ignore' },
  );
  let cibles = [];
  for (let i = 0; i < 50 && !cibles.some((c) => c.type === 'page'); i++) {
    await attendre(200);
    cibles = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
  }
  const page = cibles.find((c) => c.type === 'page');
  if (!page) throw new Error('Le navigateur de recette ne répond pas.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let suivant = 0;
  const enAttente = new Map();
  const ecouteurs = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && enAttente.has(m.id)) {
      enAttente.get(m.id)(m);
      enAttente.delete(m.id);
    } else if (m.method) {
      for (const f of ecouteurs.get(m.method) ?? []) f(m.params);
    }
  });
  const ecouter = (methode, f) => ecouteurs.set(methode, [...(ecouteurs.get(methode) ?? []), f]);
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++suivant;
      enAttente.set(id, (m) => (m.error ? reject(new Error(`${method} : ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluer = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  /** Attend une condition, jamais un délai fixe. Rend le temps écoulé, ou lève. */
  const attendreQue = async (condition, delaiMs = 15000) => {
    const debut = Date.now();
    while (Date.now() - debut < delaiMs) {
      if (await evaluer(`Boolean(${condition})`).catch(() => false)) return Date.now() - debut;
      await attendre(50);
    }
    throw new Error(`Délai dépassé en attendant : ${condition}`);
  };
  await cdp('Page.enable');
  await cdp('Network.enable');

  // Le poids se compte au réseau, pas par `performance` : un tiers sans
  // `Timing-Allow-Origin` y pèse zéro, et c'est l'erreur qui faisait valoir
  // « 310,8 ko » ce qui en valait 903,9 (CLAUDE.md, « La règle de méthode »).
  const requetes = new Map();
  ecouter('Network.responseReceived', (p) => requetes.set(p.requestId, { url: p.response.url, octets: 0 }));
  ecouter('Network.loadingFinished', (p) => {
    const r = requetes.get(p.requestId);
    if (r) r.octets = p.encodedDataLength;
  });

  return {
    cdp,
    /** Repart d'un compteur vide : à appeler juste avant une navigation à peser. */
    commencerPesee() {
      requetes.clear();
    },
    /** Ce qui a transité depuis `commencerPesee`, document et tiers compris. */
    pesee() {
      const toutes = [...requetes.values()];
      const site = toutes.filter((r) => r.url.startsWith(SERVEUR));
      const ko = (liste) => +(liste.reduce((s, r) => s + r.octets, 0) / 1024).toFixed(1);
      return { totalKo: ko(toutes), siteKo: ko(site), tiersKo: ko(toutes.filter((r) => !r.url.startsWith(SERVEUR))), requetes: toutes.length };
    },
    evaluer,
    attendreQue,
    /** Pose le cookie d'un compte jetable : la valeur ne passe que du fichier au navigateur. */
    async seConnecterComme(fichierCookie) {
      await cdp('Network.clearBrowserCookies');
      await cdp('Network.setCookie', {
        name: NOM_COOKIE,
        value: readFileSync(fichierCookie, 'utf8').trim(),
        domain: 'localhost',
        path: '/',
        httpOnly: true,
      });
    },
    async largeur(px) {
      await cdp('Emulation.setDeviceMetricsOverride', { width: px, height: 800, deviceScaleFactor: 1, mobile: px < 720 });
    },
    /** Navigue, attend la condition, masque la barre de défilement (elle mange 15 px qu'un téléphone n'a pas). */
    async allerA(chemin, pret, delaiMs = 30000) {
      await cdp('Page.navigate', { url: SERVEUR + chemin });
      await attendreQue(`document.readyState === 'complete' && (${pret})`, delaiMs);
      await evaluer(
        `(() => { const s = document.createElement('style'); s.textContent = 'html { scrollbar-width: none }'; document.head.append(s); })()`,
      );
    },
    /**
     * Clique le premier élément cliquable dont le texte contient `texte`,
     * **une fois React branché dessus**. Un clic scripté avant l'hydratation
     * tombe sur du HTML inerte : une case se coche à l'œil et rien ne part
     * (constaté le 4 décembre 2026 sur la case de l'échange avec Vanessa).
     */
    async cliquer(texte) {
      const t = JSON.stringify(texte);
      const trouver = `[...document.querySelectorAll('button, a')]
        .filter((e) => e.getBoundingClientRect().width > 0 && !e.disabled)
        .find((e) => e.textContent.replace(/\\s+/g, ' ').includes(${t}))`;
      await attendreQue(`(() => { const e = ${trouver}; return e && Object.keys(e).some((k) => k.startsWith('__reactProps')); })()`);
      await evaluer(`(${trouver}).click()`);
    },
    /** Clique l'élément que désigne une expression, une fois React branché dessus. */
    async cliquerSur(expression) {
      await attendreQue(`(() => { const e = ${expression}; return e && Object.keys(e).some((k) => k.startsWith('__reactProps')); })()`);
      await evaluer(`(${expression}).click()`);
    },
    texte: () => evaluer(`document.body.innerText`),
    async fermer() {
      ws.close();
      processus.kill();
      // Windows garde les fichiers du profil verrouillés le temps que Chromium
      // et ses enfants sortent : quatre cents millisecondes ne suffisent pas
      // toujours (EPERM, 4 décembre 2026). On réessaie, et un profil qui
      // résiste se signale au lieu d'emporter le passage avec lui.
      try {
        rmSync(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
      } catch (erreur) {
        console.error(`Profil jetable non effacé, à effacer à la main : ${profil} (${erreur.code})`);
      }
    },
  };
}

/* -------------------------------------------------------------- mesures */

/**
 * Les mesures d'un écran, sous `racine` (un sélecteur) : `.claude/rules/interface.md`.
 * - chevauchements : deux **frères** visibles qui s'intersectent (positionnés
 *   en absolu ou fixes exclus : un voile, un pied fixe recouvrent par
 *   construction) ;
 * - débordement horizontal de la page ;
 * - éléments qui sortent de la fenêtre à droite ou à gauche ;
 * - blocs enfants directs de `remplir` qui ne remplissent pas sa largeur utile.
 */
export function mesuresEcran(racine, remplir = null) {
  return String.raw`(() => {
    const r = (e) => e.getBoundingClientRect();
    const nom = (e) => e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '');
    const visible = (e) => { const b = r(e); const s = getComputedStyle(e); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && !['absolute', 'fixed'].includes(s.position); };
    const chevauchements = [];
    const parcourir = (noeud) => {
      const enfants = [...noeud.children].filter(visible);
      for (let i = 0; i < enfants.length; i++) for (let j = i + 1; j < enfants.length; j++) {
        const a = r(enfants[i]), b = r(enfants[j]);
        if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) chevauchements.push(nom(enfants[i]) + ' × ' + nom(enfants[j]));
      }
      for (const e of noeud.children) parcourir(e);
    };
    const base = document.querySelector(${JSON.stringify(racine)});
    if (!base) return { erreur: 'racine absente : ' + ${JSON.stringify(racine)} };
    parcourir(base);
    const horsFenetre = [...base.querySelectorAll('*')].filter((e) => visible(e) && (r(e).right > innerWidth + 0.5 || r(e).left < -0.5)).map(nom);
    let nonRemplis = [];
    const conteneur = ${remplir ? `document.querySelector(${JSON.stringify(remplir)})` : 'null'};
    if (conteneur) {
      const c = r(conteneur), s = getComputedStyle(conteneur);
      const gauche = c.left + parseFloat(s.paddingLeft), droite = c.right - parseFloat(s.paddingRight);
      nonRemplis = [...conteneur.children].filter(visible).filter((b) => Math.abs(r(b).left - gauche) > 1 || Math.abs(r(b).right - droite) > 1).map(nom);
    }
    return {
      debordement: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      chevauchements: [...new Set(chevauchements)],
      horsFenetre: [...new Set(horsFenetre)].slice(0, 8),
      nonRemplis,
    };
  })()`;
}
