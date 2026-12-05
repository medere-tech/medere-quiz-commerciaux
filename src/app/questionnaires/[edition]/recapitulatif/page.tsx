import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { Recapitulatif } from '@/composants/questionnaires/Recapitulatif';
import { lireSession } from '@/lib/auth/session-serveur';
import { proprietesRecapitulatif } from '@/lib/questionnaires/presentation';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A4 · Le récapitulatif d'une tentative en cours, avant de la terminer.
 *
 * Comme la passation, **il n'y a de récapitulatif que d'une tentative en
 * cours** : sans elle — terminée, interrompue, jamais commencée —, l'écran de
 * l'édition dit quoi faire. C'est aussi là qu'on revient après « Terminer » :
 * le résultat y est rendu.
 *
 * Les phrases se composent ici, côté serveur (`proprietesRecapitulatif`) : le
 * module de présentation et la décision de réussite ne partent pas dans le
 * navigateur du salarié.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

export default async function PageRecapitulatif({ params }: Parametres) {
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const vue = await lirePassation(edition);
  if (!vue || vue.tentative?.statut !== 'enCours') redirect(`/questionnaires/${encodeURIComponent(edition)}` as Route);

  return (
    <Recapitulatif
      editionId={vue.edition.id}
      {...proprietesRecapitulatif(vue.questions, vue.tentative.reponses, vue.edition)}
    />
  );
}
