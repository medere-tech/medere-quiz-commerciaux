import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { ouvrirEdition } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Ouvre la diffusion d'un brouillon. Attend `{ versionLue }` : la version que
 * l'auteur a relue, sans quoi l'ouverture figerait ce qu'il n'a pas vu (409).
 * Rend `{ empreinte }` ; un contenu incomplet rend 422 avec `problemes`, une
 * autre édition encore ouverte 409.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  // Le corps part brut : le module vérifie le rôle, puis la forme.
  const versionLue = champ(await corpsJson(requete), 'versionLue');
  try {
    return NextResponse.json(await ouvrirEdition(editionId, versionLue));
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
