import 'server-only';

import { lireSession, type Session } from '@/lib/auth/session-serveur';

/**
 * Qui entre dans l'espace qualité (`/qualite`) : **le claim `qualite`, et lui
 * seul.** L'administration n'y donne rien — Noémie, administratrice sans la
 * qualité, est refusée ; Harry et Déthié, qui ont les deux, entrent par le
 * second.
 *
 * **Un seul endroit décide**, et trois s'en servent :
 *
 * 1. la disposition `src/app/qualite/(espace)/layout.tsx` — et celle de
 *    `(impression)`, sans coquille, pour l'attestation —, qui rend l'écran de refus à
 *    la place de la coquille ;
 * 2. **chaque page** de `src/app/qualite/`, avant toute lecture. Une
 *    disposition qui remplace ses enfants ne les empêche ni de s'exécuter ni
 *    d'entrer dans la charge RSC (Next 16,
 *    `node_modules/next/dist/docs/01-app/02-guides/authentication.md`,
 *    « Layouts and auth checks »), et elle ne se rejoue pas à une navigation
 *    entre deux pages de l'espace. La garde de la disposition est donc un
 *    écran, pas une barrière ;
 * 3. sous les deux, `exigerQualite()` en tête de chaque fonction de
 *    `questionnaires.ts` : la seule barrière qui tienne quel que soit le
 *    chemin, celle des routes `/api/qualite/…`.
 *
 * Prouvé par `tests/ecrans/qualite-acces.test.tsx`, sur la vraie
 * `lireSession` : il tombe si l'on y accepte `admin`.
 */
export type AccesQualite =
  | { statut: 'anonyme' }
  | { statut: 'refuse'; session: Session }
  | { statut: 'ouvert'; session: Session };

export async function accesQualite(): Promise<AccesQualite> {
  const session = await lireSession();
  if (!session) return { statut: 'anonyme' };
  if (!session.qualite) return { statut: 'refuse', session };
  return { statut: 'ouvert', session };
}
