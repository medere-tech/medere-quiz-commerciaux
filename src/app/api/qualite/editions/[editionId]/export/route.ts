import { NextResponse } from 'next/server';

import { nomDeFichierCsv } from '@/lib/questionnaires/csv';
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
 * Le nom du fichier porte le titre et la date : un ASCII sûr pour les clients
 * qui ne lisent que `filename`, et la forme encodée de `filename*` qui garde les
 * accents. `X-Empreinte-Fichier` porte le SHA-256 du fichier rendu, celui que
 * le journal a inscrit.
 */

type Contexte = { params: Promise<{ editionId: string }> };

export async function GET(_requete: Request, { params }: Contexte): Promise<NextResponse | Response> {
  const { editionId } = await params;
  try {
    const { contenu, empreinteFichier, titre } = await exporterCsv(editionId);
    // L'export est journalisé : rien ici ne doit plus pouvoir lever avant de
    // rendre le fichier. `nomDeFichierCsv` est pur et ne lève pas.
    const { ascii, encode } = nomDeFichierCsv(titre, Date.now());
    return new Response(contenu, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encode}`,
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
