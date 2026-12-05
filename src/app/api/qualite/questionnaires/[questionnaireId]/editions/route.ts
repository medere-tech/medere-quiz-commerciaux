import { NextResponse } from 'next/server';

import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { nouvelleEdition } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Une nouvelle édition du questionnaire : copie de la plus récente, en
 * brouillon, au numéro suivant. Rend 201 et `{ editionId }`.
 */

type Contexte = { params: Promise<{ questionnaireId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { questionnaireId } = await params;
  try {
    return NextResponse.json(await nouvelleEdition(questionnaireId), { status: 201 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
