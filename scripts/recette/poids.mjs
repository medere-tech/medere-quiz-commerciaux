/**
 * Le JavaScript et le CSS que charge chaque route, **lus dans le manifeste de
 * la route**, compressés en brotli comme les sert Vercel. Jamais le total du
 * build : il additionne des fragments qu'aucun écran ne charge ensemble.
 *
 *   npm run build
 *   npm run recette:poids
 *
 * Ne touche à rien d'autre que `.next/` : ni base, ni réseau.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';

const DEPOT = fileURLToPath(new URL('../../', import.meta.url));

const ROUTES = {
  '/ (accueil commercial)': '(parcours)/page',
  '/qualite (B1)': 'qualite/(espace)/page',
  '/qualite/questionnaires/[id] (B2)': 'qualite/(espace)/questionnaires/[questionnaireId]/page',
  '/qualite/editions/[id] (B3 à B6)': 'qualite/(espace)/editions/[editionId]/page',
  '/qualite/editions/[id]/attestation (B7)': 'qualite/(impression)/editions/[editionId]/attestation/page',
  '/questionnaires (A, accueil)': 'questionnaires/(accueil)/page',
  '/questionnaires/[edition] (A, introduction)': 'questionnaires/[edition]/page',
  '/questionnaires/[edition]/passation': 'questionnaires/[edition]/passation/page',
  '/questionnaires/[edition]/recapitulatif': 'questionnaires/[edition]/recapitulatif/page',
  '/questionnaires/[edition]/resultat': 'questionnaires/[edition]/resultat/page',
};

const brotli = (octets) => brotliCompressSync(octets).length;
const ko = (n) => (n / 1024).toFixed(1);

for (const [nom, route] of Object.entries(ROUTES)) {
  const manifeste = join(DEPOT, '.next/server/app', `${route}_client-reference-manifest.js`);
  if (!existsSync(manifeste)) {
    console.log(`${nom} : manifeste absent (${route}) — lancer npm run build`);
    continue;
  }
  const texte = readFileSync(manifeste, 'utf8');
  const fichiers = (ext) => new Set([...texte.matchAll(new RegExp(`static/chunks/[^"']+?\\.${ext}`, 'g'))].map((m) => m[0]));
  const somme = (liste) =>
    [...liste].reduce((total, f) => total + (existsSync(join(DEPOT, '.next', f)) ? brotli(readFileSync(join(DEPOT, '.next', f))) : 0), 0);
  const js = fichiers('js');
  const css = fichiers('css');
  console.log(`${nom.padEnd(46)} JS ${String(js.size).padStart(2)} fichiers, ${ko(somme(js)).padStart(6)} ko · CSS ${ko(somme(css))} ko`);
}
