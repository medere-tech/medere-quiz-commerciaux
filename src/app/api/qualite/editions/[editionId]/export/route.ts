import { NextResponse } from 'next/server';

import { reponseDeRefus } from '@/lib/serveur/erreurs-questionnaires';
import { exporterCsv } from '@/lib/serveur/questionnaires';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Le CSV des passations d'une édition, en pièce jointe. Le module vérifie le
 * rôle d'abord, journalise l'export **avant** de rendre le fichier, et refuse
 * un brouillon (409) ou une édition inconnue (404).
 *
 * C'est la seule sortie de noms de l'outil. Le fichier se reconnaît seul : son
 * nom dit le questionnaire, l'édition et le jour
 * (`respect-et-egalite-edition-2-2026-12-04.csv`), et sa première ligne dit
 * qu'il porte des résultats nominatifs, destinés à la seule équipe qualité.
 * Le nom est en ASCII minuscule, sûr tel quel dans l'en-tête : pas de
 * `filename*`, dont la forme accentuée l'emporterait chez les navigateurs.
 * `X-Empreinte-Fichier` porte le SHA-256 du fichier rendu, celui que le journal
 * a inscrit.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function GET(_requete: Request, { params }: Contexte): Promise<NextResponse | Response> {
  const { editionId } = await params;
  try {
    // L'export est journalisé : rien ici ne doit plus pouvoir lever avant de
    // rendre le fichier. Le nom est calculé par le module, avant le journal.
    const { contenu, empreinteFichier, nomFichier } = await exporterCsv(editionId);
    return new Response(contenu, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${nomFichier}"`,
        'Cache-Control': 'no-store',
        // Celle du journal : qui reçoit le fichier peut le rapprocher de l'entrée d'audit.
        'X-Empreinte-Fichier': empreinteFichier,
      },
    });
  } catch (erreur) {
    const reponse = reponseDeRefus(erreur);
    if (reponse) return reponse;
    throw erreur;
  }
}
