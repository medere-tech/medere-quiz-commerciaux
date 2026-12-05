/**
 * Le serveur de recette : le build de production (`next start`), sur le port
 * 3100, **branché sur les émulateurs**, et **sans SMTP** : `RECETTE_SANS_SMTP=1`
 * fait composer chaque mail puis le jeter (`src/lib/env/recette.ts`). Sans
 * cette garde, chaque passation terminée enverrait un vrai mail de fin.
 *
 *   npm run build
 *   npm run recette:serveur
 *
 * **`--envoi-reel`** retire la garde, pour un passage unique et voulu : les
 * mails partent alors par le vrai SMTP de `.env.local`. À n'utiliser qu'avec
 * `parcours.mjs --envoi-reel=<adresse>`, qui ne termine qu'une tentative et
 * ne clôt rien, et vers une adresse dont le titulaire l'a autorisé.
 *
 * Arrêter ce serveur ne tue pas toujours `next start` (constaté le
 * 4 décembre 2026) : vérifier ensuite que le port 3100 est libre.
 */
import { spawn } from 'node:child_process';

import { DEPOT } from './commun.mjs';

const reel = process.argv.includes('--envoi-reel');
const env = {
  ...process.env,
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  // Le lien des rapports d'état : une adresse qui ne mène nulle part de réel.
  VERCEL_PROJECT_PRODUCTION_URL: 'recette.localhost',
};
if (reel) {
  delete env.RECETTE_SANS_SMTP;
  console.log('ENVOI RÉEL : les mails de ce serveur partiront par le vrai SMTP.');
} else {
  env.RECETTE_SANS_SMTP = '1';
}

const enfant = spawn('npx', ['next', 'start', '-p', '3100'], { cwd: DEPOT, shell: true, stdio: 'inherit', env });
enfant.on('exit', (code) => process.exit(code ?? 0));
