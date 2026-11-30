import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { marquerEchange } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * L'échange avec Vanessa d'un salarié, dans une édition (conception, §13.4) :
 * `{ fait: true }` coche, `{ fait: false }` décoche. 200, avec l'état en place
 * après le geste — `{ echangeFaitLe, echangePar }`, en millisecondes et en
 * adresse, ou les deux à `null` —, même quand le geste était sans effet : l'écran
 * voit qui a coché, et quand. 409 si le salarié
 * n'a aucune tentative échouée dans l'édition ; 404 sur une édition inconnue
 * ou un identifiant impossible ; 400 sur un corps sans `fait` booléen ; 401 ou
 * 403 sans le rôle qualité — **avant** tout 400 : le corps part brut au module,
 * qui vérifie le rôle d'abord.
 */

type Contexte = { params: Promise<{ editionId: string; uid: string }> };

export async function POST(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId, uid } = await params;
  const corps = await corpsJson(requete);
  try {
    return NextResponse.json(await marquerEchange(editionId, uid, champ(corps, 'fait')), { status: 200 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
