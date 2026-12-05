import { EcranEdition } from '@/composants/questionnaires/EcranEdition';
import { lireSession } from '@/lib/auth/session-serveur';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A2 · L'écran qu'ouvre le lien du mail : une édition, en mode focus.
 *
 * Lu par le serveur, d'un seul appel (`lirePassation`) ; `EcranEdition`
 * décide quoi montrer, le même écran que dans l'aperçu de la qualité. Une
 * panne de lecture remonte à `error.tsx`.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

async function lireEcran(editionId: string) {
  const vue = await lirePassation(editionId);
  return { vue, maintenantMs: Date.now() };
}

export default async function PageEdition({ params }: Parametres) {
  // Sans session, la disposition rend la connexion : la page, rendue en parallèle, ne lit rien.
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const { vue, maintenantMs } = await lireEcran(edition);
  return <EcranEdition vue={vue} maintenantMs={maintenantMs} />;
}
