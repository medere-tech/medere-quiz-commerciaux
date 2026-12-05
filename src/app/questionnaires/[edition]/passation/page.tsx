import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { Passation } from '@/composants/questionnaires/Passation';
import { lireSession } from '@/lib/auth/session-serveur';
import { premiereSansReponse } from '@/lib/questionnaires/presentation';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A3 · La passation d'une tentative en cours.
 *
 * **Il n'y a de passation que d'une tentative en cours.** Sans elle — rien de
 * commencé, une tentative terminée, interrompue, une édition introuvable —,
 * l'écran de l'édition dit quoi faire : on y renvoie, plutôt que de répéter
 * ici chacun de ses cas.
 *
 * **La page ne lit pas l'adresse côté serveur** : la question courante vit dans
 * `?question=`, posée par `history.replaceState` (`useParametresUrl`), que le
 * routeur ne voit pas. Le serveur donne seulement la première question sans
 * réponse, où reprendre quand l'adresse n'en dit rien.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

export default async function PagePassation({ params }: Parametres) {
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const vue = await lirePassation(edition);
  if (!vue || vue.tentative?.statut !== 'enCours') redirect(`/questionnaires/${encodeURIComponent(edition)}` as Route);

  const reponses = vue.tentative.reponses;
  return (
    <Passation
      editionId={vue.edition.id}
      questions={vue.questions}
      reponsesInitiales={reponses}
      positionDepart={premiereSansReponse(vue.questions, reponses) ?? 0}
    />
  );
}
