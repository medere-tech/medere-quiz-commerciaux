import { after, NextResponse } from 'next/server';

import { envoyer } from '@/lib/serveur/envois';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { cloreEdition } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Clôt une édition ouverte. 204 ; 409 si elle n'est pas ouverte.
 *
 * Le rapport d'état de la clôture, créé par `cloreEdition` dans la même
 * transaction, part **après** la réponse, par `after()`, comme le mail de fin
 * d'une tentative (`terminer`) : la clôture n'en dépend pas, et un échec de
 * l'envoi SMTP se rattrape (reprise de 8 h UTC, après le bail de cinq minutes ;
 * « Relancer » de l'espace qualité).
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    const { rapportCloture } = await cloreEdition(editionId);
    // Sans rapport (édition illisible, journalisée), rien à confier.
    if (rapportCloture !== null) {
      after(async () => {
        await envoyer(rapportCloture);
      });
    }
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
