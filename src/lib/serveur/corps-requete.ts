import 'server-only';

import { gunzipSync } from 'node:zlib';

/**
 * Le corps JSON d'une requête, **brut** : la route ne le juge pas, elle le
 * passe au module, qui vérifie le rôle d'abord et la forme ensuite. Un corps
 * qui n'est pas du JSON devient `undefined`, que le module refusera par
 * `ErreurRequete` — après la garde.
 *
 * Le `catch` n'absorbe qu'une cause : un corps illisible. C'est la seule que
 * `Request.json()` lève.
 */
export async function corpsJson(requete: Request): Promise<unknown> {
  return requete.json().catch(() => undefined);
}

/** Un champ d'un corps inconnu, ou `undefined`. */
export function champ(corps: unknown, nom: string): unknown {
  if (typeof corps !== 'object' || corps === null || Array.isArray(corps)) return undefined;
  // Propriétés propres seulement : `__proto__` ou `constructor` ne sont pas des champs.
  return Object.hasOwn(corps, nom) ? Reflect.get(corps, nom) : undefined;
}

/** Le type d'un corps JSON compressé par le navigateur (`CompressionStream('gzip')`). */
export const TYPE_JSON_COMPRESSE = 'application/gzip';

/**
 * Au-delà, un corps décompressé est refusé : c'est la taille d'un document
 * Firestore, et la copie n'y tiendrait de toute façon pas. La borne protège
 * aussi d'un petit corps qui se décompresserait en un énorme.
 */
const TAILLE_DECOMPRESSEE_MAXIMUM = 1024 * 1024;

/**
 * Le corps JSON d'une requête, **brut**, qu'il arrive compressé
 * (`application/gzip`, la copie de travail de l'éditeur) ou non.
 *
 * Le `catch` n'absorbe qu'une cause : un corps illisible — compression
 * invalide, trop grand une fois décompressé, ou pas du JSON. Le module le
 * refusera par `ErreurRequete`, après la garde, comme un corps JSON illisible.
 */
export async function corpsJsonCompressible(requete: Request): Promise<unknown> {
  if (requete.headers.get('content-type') !== TYPE_JSON_COMPRESSE) return corpsJson(requete);
  try {
    const octets = Buffer.from(await requete.arrayBuffer());
    return JSON.parse(gunzipSync(octets, { maxOutputLength: TAILLE_DECOMPRESSEE_MAXIMUM }).toString('utf8'));
  } catch {
    return undefined;
  }
}
