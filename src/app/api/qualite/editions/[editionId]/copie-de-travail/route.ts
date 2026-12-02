import { NextResponse } from 'next/server';

import { abandonnerCopieDeTravail, ecrireCopieDeTravail } from '@/lib/serveur/copies-de-travail';
import { champ, corpsJsonCompressible } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * La copie de travail de la personne connectée sur un brouillon
 * (`copies-de-travail.ts`).
 *
 * - `PUT` attend `{ contenu, versionDeBase }`, passés bruts au module : 204.
 *   Le corps arrive compressé (`application/gzip`) : un questionnaire de
 *   trente questions dépasse en clair les 64 ko d'un envoi `keepalive`.
 *   409 si l'édition n'est plus un brouillon, 404 si elle n'existe pas, 400
 *   sur une forme fausse, 401 ou 403 sans le rôle qualité — **avant** tout
 *   400. L'éditeur l'appelle aussi en quittant la page (`keepalive`).
 * - `DELETE` abandonne sa copie : 204, qu'elle ait existé ou non.
 *
 * **Aucune lecture ici** : la copie revient à son auteur par la page de
 * l'éditeur (`lireEditeur`), et celles des autres n'en sortent que réduites à
 * un nom et un instant.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function PUT(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  const corps = await corpsJsonCompressible(requete);
  try {
    await ecrireCopieDeTravail(editionId, champ(corps, 'contenu'), champ(corps, 'versionDeBase'));
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}

export async function DELETE(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    await abandonnerCopieDeTravail(editionId);
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
