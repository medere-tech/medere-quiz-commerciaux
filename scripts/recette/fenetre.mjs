/**
 * Une fenêtre Chromium **avec interface**, déjà connectée au serveur de
 * recette, pour naviguer soi-même sur les émulateurs. Elle se laisse ouverte :
 * la commande rend la main aussitôt.
 *
 *   npm run recette:fenetre                      → la qualité, sur /qualite
 *   npm run recette:fenetre -- --salarie         → un salarié, sur /questionnaires
 *   npm run recette:fenetre -- --chemin=/qualite/editions/…
 *
 * **Pourquoi pas son propre Chrome.** Se connecter par Google passerait par le
 * vrai projet Firebase : l'émulateur ne connaît pas ce compte, et une page qui
 * ouvrirait le SDK client parlerait à la production. Ici, le compte est un
 * compte jetable de l'émulateur Auth (`compteJetable`), son cookie est posé
 * dans la fenêtre par le protocole DevTools, et il n'est ni affiché ni
 * valable ailleurs : un cookie de l'émulateur n'est pas signé.
 *
 * Profil jetable, distinct de celui de Déthié : `%TEMP%\medere-recette-fenetre-*`,
 * à effacer une fois la fenêtre fermée. Le cookie vaut une heure ; au-delà,
 * relancer la commande.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { attendre, compteJetable, NOM_COOKIE, SERVEUR, variable } from './commun.mjs';

const salarie = process.argv.includes('--salarie');
const optionChemin = process.argv.find((a) => a.startsWith('--chemin='));
const chemin = optionChemin ? optionChemin.slice('--chemin='.length) : salarie ? '/questionnaires' : '/qualite';
if (!chemin.startsWith('/')) throw new Error('--chemin commence par « / ».');

const domaine = variable('ALLOWED_EMAIL_DOMAIN');
// Les comptes de la recette : `recette:parcours -- --ranger` les efface, avec ce qu'ils ont créé.
const compte = salarie
  ? { uid: 'recette-salarie', email: `recette-salarie@${domaine}`, nom: 'Camille Recette', claims: {} }
  : { uid: 'recette-qualite', email: `recette-qualite@${domaine}`, nom: 'Recette Qualité', claims: { qualite: true } };
const fichierCookie = await compteJetable(compte);

function chromiumAvecInterface() {
  if (process.env.CHROMIUM_FENETRE) return process.env.CHROMIUM_FENETRE;
  const racine = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  const dossier = existsSync(racine) ? readdirSync(racine).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1) : undefined;
  const binaire = dossier && join(racine, dossier, 'chrome-win64', 'chrome.exe');
  if (!binaire || !existsSync(binaire)) throw new Error('Chromium introuvable : `npx playwright install chromium`, ou CHROMIUM_FENETRE.');
  return binaire;
}

const port = salarie ? 9341 : 9340;
const profil = mkdtempSync(join(tmpdir(), 'medere-recette-fenetre-'));
const processus = spawn(
  chromiumAvecInterface(),
  [`--remote-debugging-port=${port}`, `--user-data-dir=${profil}`, '--no-first-run', '--no-default-browser-check', 'about:blank'],
  { stdio: 'ignore', detached: true },
);
processus.unref();

let page;
for (let i = 0; i < 50 && !page; i++) {
  await attendre(200);
  const cibles = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
  page = cibles.find((c) => c.type === 'page');
}
if (!page) throw new Error('La fenêtre ne répond pas.');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let suivant = 0;
const cdp = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++suivant;
    const ecoute = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener('message', ecoute);
      if (m.error) reject(new Error(`${method} : ${m.error.message}`));
      else resolve(m.result);
    };
    ws.addEventListener('message', ecoute);
    ws.send(JSON.stringify({ id, method, params }));
  });

await cdp('Network.enable');
await cdp('Network.setCookie', {
  name: NOM_COOKIE,
  value: readFileSync(fichierCookie, 'utf8').trim(),
  domain: 'localhost',
  path: '/',
  httpOnly: true,
});
await cdp('Page.navigate', { url: SERVEUR + chemin });
ws.close();

console.log(`Fenêtre ouverte : ${SERVEUR}${chemin}`);
console.log(`Connecté comme : ${compte.nom} (${compte.email})${salarie ? '' : ', rôle qualité'}`);
console.log(`Profil jetable, à effacer après fermeture : ${profil}`);
