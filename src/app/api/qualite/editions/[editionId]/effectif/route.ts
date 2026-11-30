import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { modifierEffectif } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * L'effectif concerné d'une édition ouverte (conception, §13.9) : `{ effectif }`,
 * un entier d'au moins 1. 200, avec l'effectif en place après le geste —
 * `{ effectifConcerne }` —, même quand il était déjà celui-là (rien n'est alors
 * écrit ni journalisé). 409 sur un brouillon ou une édition close ; 422 sur un
 * entier inférieur à 1 ou un nombre non entier ; 404 sur une édition inconnue
 * ou un identifiant impossible ; 400 sur un corps sans `effectif` numérique ;
 * 401 ou 403 sans le rôle qualité — **avant** tout 400 : le corps part brut au
 * module, qui vérifie le rôle d'abord.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  const corps = await corpsJson(requete);
  try {
    return NextResponse.json(await modifierEffectif(editionId, champ(corps, 'effectif')), { status: 200 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
