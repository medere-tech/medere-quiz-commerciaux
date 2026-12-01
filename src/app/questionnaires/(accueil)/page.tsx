import { AccueilQuestionnaires } from '@/composants/questionnaires/AccueilQuestionnaires';
import { lireSession } from '@/lib/auth/session-serveur';
import { editionsOuvertesPourMoi } from '@/lib/serveur/passations';

/**
 * A1 · L'accueil des questionnaires.
 *
 * Lu par le serveur, d'un seul appel : les éditions ouvertes et l'état de la
 * session dans chacune. **Aucune lecture dans le navigateur.** Une panne de
 * lecture remonte à `error.tsx`, qui le dit, plutôt que de passer pour une
 * liste vide.
 */
export const dynamic = 'force-dynamic';

/**
 * La lecture et l'instant de la lecture, pris ensemble : l'instant sert à dire
 * l'année d'une date quand ce n'est pas la sienne. Hors du composant, parce
 * qu'un rendu doit pouvoir se rejouer sans changer de résultat — ce composant
 * serveur ne se rejoue pas, mais la règle vaut pour tous, et la lecture est
 * ici l'unique source.
 */
async function lireAccueil() {
  const editions = await editionsOuvertesPourMoi();
  return { editions, maintenantMs: Date.now() };
}

export default async function PageQuestionnaires() {
  /*
   * **Sans session, la page ne lit rien.** Next rend la disposition et la page
   * en parallèle : la disposition affiche la connexion, mais la page, elle,
   * lisait quand même — et `exigerSession` levait un 401, journalisé comme une
   * panne à chaque visite anonyme. Constaté au journal du serveur pendant la
   * recette. `lireSession` est mise en cache pour la requête : la disposition
   * et la page ne vérifient le cookie qu'une fois.
   */
  if (!(await lireSession())) return null;

  const { editions, maintenantMs } = await lireAccueil();
  return <AccueilQuestionnaires editions={editions} maintenantMs={maintenantMs} />;
}
