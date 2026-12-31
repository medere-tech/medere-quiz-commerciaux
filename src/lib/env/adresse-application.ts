/**
 * L'adresse publique de l'application, pour les liens des messages qui en
 * sortent : rapports d'état, relance Slack.
 *
 * Module pur, partagé avec `scripts/controler-relance.ts` : ni `@/`, ni
 * `server-only`.
 */

/** Le repli du développement local, celui de `npm run dev`. */
const ADRESSE_LOCALE = 'http://localhost:3000';

/** Le détail technique, pour les journaux du serveur seulement (`console.error`). */
export const DETAIL_SANS_ADRESSE =
  'VERCEL_PROJECT_PRODUCTION_URL est absente en production : le rapport d’état et la relance Slack ne peuvent ' +
  'pas donner leur lien, et rien ne part avec un lien local. Exposez les variables système dans les réglages du projet ' +
  'Vercel (« Automatically expose System Environment Variables »), puis redéployez.';

/**
 * L'adresse publique de l'application, sans barre finale.
 *
 * Sur Vercel, `VERCEL_PROJECT_PRODUCTION_URL` : disponible à la construction
 * **et à l'exécution**, toujours le domaine de production — le plus court des
 * domaines personnalisés, sinon le `vercel.app` —, même sur une prévisualisation,
 * et sans le protocole (documentation Vercel, « System environment variables »,
 * relue le 28 novembre 2026). Elle n'existe que si le projet expose les
 * variables système.
 *
 * **En production (`NODE_ENV === 'production'`), elle est obligatoire** : sans
 * elle, l'appel lève (`DETAIL_SANS_ADRESSE`, le détail technique), et aucun
 * rapport ne se rend ; le rapport porte alors le motif lisible
 * `MESSAGE_SANS_ADRESSE`. La relance Slack, elle, n'envoie rien.
 * Le garde porte sur `NODE_ENV`, que Next pose lui-même, et non sur `VERCEL` :
 * celle-ci est aussi une variable système, et disparaît avec le même réglage.
 * **Le repli `http://localhost:3000` ne vaut qu'hors production.**
 */
export function adresseApplication(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const production = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (production) return `https://${production.replace(/\/+$/, '')}`;
  if (env.NODE_ENV === 'production') throw new Error(DETAIL_SANS_ADRESSE);
  return ADRESSE_LOCALE;
}
