import 'server-only';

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
