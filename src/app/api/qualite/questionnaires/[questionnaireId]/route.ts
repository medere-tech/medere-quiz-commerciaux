import { NextResponse } from 'next/server';

import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { supprimerQuestionnaire } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Supprimer un questionnaire (`DELETE`), avec ses brouillons : 204. **Seulement
 * si aucune de ses éditions n'a jamais été ouverte** : sinon 409, avec le
 * nombre d'éditions en cause, et rien n'est supprimé. 404 sur un questionnaire
 * inconnu ou un identifiant impossible ; 401 ou 403 sans le rôle qualité.
 *
 * La page (B2) se lit côté serveur, sans passer par une route : pas de `GET`.
 */

type Contexte = { params: Promise<{ questionnaireId: string }> };

export async function DELETE(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { questionnaireId } = await params;
  try {
    await supprimerQuestionnaire(questionnaireId);
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
