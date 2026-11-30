import { NextResponse } from 'next/server';

import { champ, corpsJson } from '@/lib/serveur/corps-requete';
import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { creerQuestionnaire, listerQuestionnaires } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Les questionnaires de l'espace qualité : la liste (`GET`), et la création
 * d'un questionnaire avec son édition n° 1 en brouillon (`POST`).
 *
 * Le rôle se vérifie dans le module (`exigerQualite()`), pas ici, **et avant
 * la forme du corps** : la route passe le corps brut, et ne fait que traduire. Les refus nommés deviennent `{ erreur, problemes? }` avec
 * leur statut ; **toute autre erreur remonte** et se lit dans les journaux.
 */

export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json({ questionnaires: await listerQuestionnaires() });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}

export async function POST(requete: Request): Promise<NextResponse> {
  // Le corps part brut : le module vérifie le rôle, puis la forme.
  const titre = champ(await corpsJson(requete), 'titre');
  try {
    return NextResponse.json(await creerQuestionnaire(titre), { status: 201 });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
