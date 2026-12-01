import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { estTerminee, proprietesResultat, ResultatTentative } from '@/composants/questionnaires/ResultatTentative';
import { lireSession } from '@/lib/auth/session-serveur';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A5, A6 · Le résultat de la dernière tentative terminée : là où mène
 * « Terminer » (A4).
 *
 * **Pourquoi une adresse à part.** Après un échec sur une édition ouverte,
 * l'écran de l'édition propose de refaire le quiz (A2, « Refaire le quiz ») :
 * c'est ce qu'on y trouve en revenant par l'accueil. Mais la fin d'une
 * tentative doit d'abord montrer son résultat — le score, les questions à
 * retravailler, le plan de consolidation. Cette page le montre, que la
 * tentative ait réussi ou non. Après une réussite, ou sur une édition close,
 * l'écran de l'édition montre le même résultat (A5, A9).
 *
 * Sans tentative terminée — rien de commencé, une tentative en cours ou
 * interrompue —, l'écran de l'édition dit quoi faire.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

async function lireEcran(editionId: string) {
  const vue = await lirePassation(editionId);
  return { vue, maintenantMs: Date.now() };
}

export default async function PageResultat({ params }: Parametres) {
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const { vue, maintenantMs } = await lireEcran(edition);
  if (!estTerminee(vue)) redirect(`/questionnaires/${encodeURIComponent(edition)}` as Route);

  return (
    <>
      <EnTeteFocus titre={vue.edition.titre} />
      <ResultatTentative {...proprietesResultat(vue, maintenantMs)} />
    </>
  );
}
