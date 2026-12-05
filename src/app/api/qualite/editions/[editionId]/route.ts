import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { MESSAGE_EDITION_INTROUVABLE, reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { enregistrerBrouillon, lireEdition, supprimerBrouillon } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Une édition : la lire (`GET`), enregistrer son brouillon (`PUT`), supprimer
 * un brouillon jamais ouvert (`DELETE`).
 *
 * `PUT` attend `{ contenu, versionLue }`, passés bruts au module : il vérifie
 * le rôle d'abord, la forme ensuite (400, sans aucune lecture). Ce qui est
 * ouvrable ou non se juge à l'ouverture, pas à l'enregistrement : un brouillon
 * a le droit d'être incomplet. Il n'a pas celui d'être mal écrit : une variable
 * qu'un mail n'a pas, ou une accolade isolée, est refusée dès l'enregistrement
 * (422, `problemes` sur le champ en cause).
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function GET(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    const edition = await lireEdition(editionId);
    if (!edition) {
      return NextResponse.json({ erreur: MESSAGE_EDITION_INTROUVABLE }, { status: 404 });
    }
    return NextResponse.json({ edition });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}

export async function PUT(requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  // Le corps part brut : le module vérifie le rôle, puis la forme.
  const corps = await corpsJson(requete);
  try {
    const enregistre = await enregistrerBrouillon(editionId, champ(corps, 'contenu'), champ(corps, 'versionLue'));
    return NextResponse.json(enregistre);
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}

export async function DELETE(_requete: Request, { params }: Contexte): Promise<NextResponse> {
  const { editionId } = await params;
  try {
    await supprimerBrouillon(editionId);
    return new NextResponse(null, { status: 204 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
