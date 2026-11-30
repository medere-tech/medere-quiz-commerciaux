import { after, NextResponse } from 'next/server';

import { envoyer } from '@/lib/serveur/envois';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { produireRapportFinal } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Produit le rapport final d'une édition close qui ne l'a pas (conception,
 * §13.9) : le rapport de clôture, avec les chiffres de l'instant de la clôture.
 * 204. 409 si l'édition n'est pas close, si le rapport final existe déjà, ou
 * s'il ne peut toujours pas s'établir — le message dit pourquoi, sans aucun
 * nom ; 404 sur une édition inconnue ; 401 ou 403 sans le rôle qualité.
 *
 * L'envoi part **après** la réponse, par `after()`, comme celui de la clôture
 * (`clore`) : la reprise de 8 h UTC est le filet, après le bail de cinq
 * minutes, et « Relancer » reste offert.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    const { rapportCloture } = await produireRapportFinal(editionId);
    after(async () => {
      await envoyer(rapportCloture);
    });
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
