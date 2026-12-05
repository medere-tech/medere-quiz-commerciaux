import { NextResponse } from 'next/server';

import { relancerEnvoi } from '@/lib/serveur/envois';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';

// Le SDK Admin et la clé du compte de service exigent l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * « Relancer », dans l'espace qualité : remet le compteur de tentatives à zéro
 * et tente l'envoi aussitôt. 200 avec `{ statut: 'envoye' | 'echec' }` ; 409 si
 * le mail est déjà parti ou en cours d'envoi ; 404 sur un envoi inconnu ;
 * 401 ou 403 sans le rôle qualité.
 */

type Contexte = { params: Promise<{ envoiId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { envoiId } = await params;
  try {
    return NextResponse.json({ statut: await relancerEnvoi(envoiId) });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
