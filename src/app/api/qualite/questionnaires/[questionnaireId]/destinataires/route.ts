import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { modifierDestinatairesRapport } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Les destinataires du rapport d'état d'un questionnaire (conception, §13.8) :
 * `{ adresses }`, une liste d'adresses du domaine. 200, avec la liste en place
 * après le geste — `{ destinatairesRapport }` —, même quand elle était déjà
 * celle-là (rien n'est alors écrit ni journalisé). 422 sur une liste vide, ou
 * dès qu'une seule adresse est vide, mal formée ou hors du domaine : rien
 * n'est écrit ; 404 sur un questionnaire inconnu ou un identifiant impossible ;
 * 400 sur un corps sans liste de textes `adresses` ; 401 ou 403 sans le rôle
 * qualité — **avant** tout 400 : le corps part brut au module, qui vérifie le
 * rôle d'abord.
 */

type Contexte = { params: Promise<{ questionnaireId: string }> };

export async function POST(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { questionnaireId } = await params;
  const corps = await corpsJson(requete);
  try {
    return NextResponse.json(await modifierDestinatairesRapport(questionnaireId, champ(corps, 'adresses')), {
      status: 200,
    });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
