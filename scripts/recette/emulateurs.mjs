/**
 * Les émulateurs Firestore et Auth, sous l'identifiant de projet de
 * `.env.local` : le serveur Next refuse un SDK Admin et un client qui ne
 * désignent pas le même projet. Les émulateurs ne parlent à rien ; leurs
 * données disparaissent avec eux.
 *
 *   npm run recette:emulateurs
 *
 * **Jamais pendant `npm test`** : la suite démarre son propre émulateur sur le
 * même port (CLAUDE.md, « Jamais deux suites Vitest… »). Arrêter celui-ci
 * avant, et vérifier ensuite qu'aucune JVM d'émulateur ne survit.
 */
import { spawn } from 'node:child_process';

import { DEPOT, variable } from './commun.mjs';

const projet = variable('NEXT_PUBLIC_FIREBASE_PROJECT_ID');
const enfant = spawn('npx', ['firebase', 'emulators:start', '--only', 'firestore,auth', '--project', projet], {
  cwd: DEPOT,
  shell: true,
  stdio: 'inherit',
});
enfant.on('exit', (code) => process.exit(code ?? 0));
