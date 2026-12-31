import type { StatutQuestion } from '@/lib/questions/modele';

/**
 * Les actions groupées de la banque : une écriture par question, plusieurs de
 * front.
 *
 * **Pourquoi pas une écriture groupée de Firestore.** Mesuré sur l'émulateur
 * le 31 décembre 2026, un lot passe les règles, jusqu'à trois cents mises à
 * jour ou suppressions. Mais il est tout ou rien : une seule question refusée
 * par les règles, ou supprimée entre-temps, et aucune ne passe, sans que rien
 * dise laquelle. L'écran doit pouvoir dire lesquelles ont échoué. Même choix
 * que l'import, pour la même raison.
 */

/** Ce que la sélection retient d'une question : de quoi la nommer dans un compte rendu. */
export type QuestionChoisie = { id: string; enonce: string; statut: StatutQuestion };

/** Écritures menées de front, comme à l'import. */
export const ECRITURES_SIMULTANEES = 8;

export type ResultatGroupe = {
  reussies: QuestionChoisie[];
  echouees: QuestionChoisie[];
};

/**
 * Applique `ecrire` à chaque question, huit de front. Une question qui échoue
 * n'arrête pas les autres. Un signal abandonné arrête la file : ce qui est
 * parti se termine, le reste n'est pas entamé.
 */
export async function appliquerAChacune(
  questions: readonly QuestionChoisie[],
  ecrire: (question: QuestionChoisie) => Promise<void>,
  { signal, surAvancee }: { signal?: AbortSignal; surAvancee?: (faites: number) => void } = {},
): Promise<ResultatGroupe> {
  const file = [...questions];
  const reussies: QuestionChoisie[] = [];
  const echouees: QuestionChoisie[] = [];

  const ouvrier = async () => {
    while (!signal?.aborted) {
      const question = file.shift();
      if (!question) return;
      try {
        await ecrire(question);
        reussies.push(question);
      } catch (erreur) {
        console.error(`Action groupée en échec pour la question ${question.id}`, erreur);
        echouees.push(question);
      }
      surAvancee?.(reussies.length + echouees.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(ECRITURES_SIMULTANEES, file.length) }, ouvrier));
  return { reussies, echouees };
}
