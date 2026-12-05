import { NextResponse } from 'next/server';

import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { commencer, lirePassation } from '@/lib/serveur/passations';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Commence une tentative — la première, ou la suivante après un échec — ou
 * reprend celle qui est en cours. Rend la vue de la passation : énoncés et
 * options, **sans** bonnes réponses ni explications. 409 sur une édition close
 * ou pas encore ouverte, et après une réussite ; 404 sur une édition absente.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    await commencer(editionId);
    return NextResponse.json(await lirePassation(editionId));
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
