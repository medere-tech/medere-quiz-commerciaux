import { after, NextResponse } from 'next/server';

import { exigerSession } from '@/lib/auth/session-serveur';
import { envoyer } from '@/lib/serveur/envois';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { identifiantEnvoi } from '@/lib/serveur/lecture-edition';
import { terminer } from '@/lib/serveur/passations';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Termine la tentative en cours de la session et rend son résultat. Réussie :
 * score et correction complète. Échouée : score, énoncé des questions ratées et
 * plan d'action, **sans** bonnes réponses ni explications. Le mail de la
 * tentative, préparé par `terminer`, part
 * **après** la réponse, par `after()` : le résultat n'en dépend pas, et un échec
 * du serveur SMTP se rattrape (reprise de 8 h UTC, « Relancer » de l'espace qualité).
 * Déjà terminée : 409 avec `{ erreur, resultat }`, le résultat de la tentative
 * la plus récente. Édition close : 409, la tentative reste en cours.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    const resultat = await terminer(editionId);
    // `after()` s'exécute après l'envoi de la réponse, sous la même requête :
    // `cookies()` y reste lisible dans un gestionnaire de route
    // (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md).
    // La session est relue là plutôt qu'avant la réponse : son contrôle de
    // révocation ne retarde pas l'affichage du résultat. Seul le chemin réussi
    // confie l'envoi : un second « Terminer » (409) n'en confie aucun. Le
    // numéro est celui de la tentative que `terminer` vient de clore.
    after(async () => {
      const session = await exigerSession();
      await envoyer(identifiantEnvoi(editionId, session.uid, resultat.numero));
    });
    return NextResponse.json(resultat);
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
