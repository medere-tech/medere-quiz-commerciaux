import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { repondre } from '@/lib/serveur/passations';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Enregistre la réponse de la session à une question de sa tentative en cours. Attend
 * `{ questionId, options }` ; une liste vide efface la réponse. 204, sans
 * corps : aucune correction ne sort avant la fin. 400 sur un corps mal formé,
 * 422 sur une question ou une option étrangère, 409 sur une tentative terminée
 * ou une édition close.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  // Le corps part brut : le module vérifie la session, puis la forme.
  const corps = await corpsJson(requete);
  try {
    await repondre(editionId, champ(corps, 'questionId'), champ(corps, 'options'));
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
