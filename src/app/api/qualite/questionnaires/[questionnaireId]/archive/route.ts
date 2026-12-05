import { NextResponse } from 'next/server';

import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { archiverQuestionnaire, desarchiverQuestionnaire } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * L'archive d'un questionnaire : `POST` l'archive, `DELETE` le désarchive.
 * **Rien n'est effacé** dans un sens ni dans l'autre : le questionnaire sort de
 * la liste courante, ou y revient (`archiverQuestionnaire`).
 *
 * - `POST` : 200 `{ archive: { leMs, par } }`. 409 si une édition n'est pas
 *   close, avec l'édition en cause (`{ erreur, edition: { id, numero } }`), ou
 *   s'il est déjà archivé.
 * - `DELETE` : 204. 409 s'il n'est pas archivé.
 * - 404 sur un questionnaire inconnu ; 401 ou 403 sans le rôle qualité, avant
 *   tout le reste.
 */

type Contexte = { params: Promise<{ questionnaireId: string }> };

export async function POST(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { questionnaireId } = await params;
  try {
    const archive = await archiverQuestionnaire(questionnaireId);
    return NextResponse.json({ archive });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}

export async function DELETE(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { questionnaireId } = await params;
  try {
    await desarchiverQuestionnaire(questionnaireId);
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
