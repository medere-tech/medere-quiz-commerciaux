import { closeSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * **Une seule suite Vitest de ce projet à la fois sur cette machine.**
 *
 * Deux suites sur le même émulateur Firestore — même port 8080, même projet
 * `demo-medere-quiz` — s'effacent mutuellement leurs documents : chacune vide
 * les collections de l'autre entre deux étapes. Prouvé le 2 décembre 2026
 * (CLAUDE.md, « Pièges connus ») : la même suite donne 281 sur 281 seule, et
 * 52 puis 67 échecs quand deux tournent ensemble, avec la signature des 165
 * échecs du 1er décembre — « Cette édition n'existe pas », `PERMISSION_DENIED`,
 * `NOT_FOUND … no entity to update`.
 *
 * `firebase emulators:exec` refuse déjà de démarrer un second émulateur sur un
 * port pris. Il ne protège pas du cas réel : **quand son émulateur meurt, il
 * ne tue pas le Vitest qu'il a lancé**. Le 1er décembre, un Vitest orphelin a
 * tourné vingt-deux minutes de plus, et s'est branché sur l'émulateur de la
 * suite suivante.
 *
 * Le verrou est un fichier qui porte le numéro du processus Vitest qui le
 * tient. Une suite qui le trouve tenu par un processus vivant refuse de
 * démarrer, avec un message qui dit pourquoi ; un verrou laissé par un
 * processus mort est repris. **Il échoue toujours du côté sûr** : un numéro de
 * processus réutilisé par Windows fait refuser à tort, jamais passer à tort.
 */

const VERROU = join(tmpdir(), 'medere-quiz-commerciaux-vitest.verrou');

type Detenteur = { pid: number; depuis: string };

function vivant(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erreur) {
    // EPERM : le processus existe, il appartient à un autre utilisateur.
    return (erreur as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function lire(chemin: string): Detenteur | null {
  try {
    const detenteur = JSON.parse(readFileSync(chemin, 'utf8')) as Partial<Detenteur>;
    return typeof detenteur.pid === 'number' ? { pid: detenteur.pid, depuis: String(detenteur.depuis ?? '') } : null;
  } catch {
    // Illisible : un verrou à moitié écrit par un processus mort. Il est repris.
    return null;
  }
}

/**
 * Prend le verrou, ou lève si une suite vivante le tient. Rend la fonction qui
 * le rend — et ne rend que le sien.
 */
export function prendreVerrou(chemin: string = VERROU, pid: number = process.pid): () => void {
  for (let essai = 0; essai < 2; essai += 1) {
    try {
      const descripteur = openSync(chemin, 'wx');
      writeSync(descripteur, JSON.stringify({ pid, depuis: new Date().toISOString() }));
      closeSync(descripteur);
      return () => {
        if (lire(chemin)?.pid === pid) unlinkSync(chemin);
      };
    } catch (erreur) {
      if ((erreur as NodeJS.ErrnoException).code !== 'EEXIST') throw erreur;
      const detenteur = lire(chemin);
      if (detenteur && detenteur.pid !== pid && vivant(detenteur.pid)) {
        throw new Error(
          `Une autre suite Vitest de ce projet tourne déjà (processus ${detenteur.pid}, depuis ${detenteur.depuis}). ` +
            'Deux suites sur le même émulateur s’effacent leurs documents : celle-ci ne démarre pas. ' +
            'Attendez la fin de l’autre ; si elle est orpheline — son émulateur est mort —, arrêtez ce processus, ' +
            `puis relancez. Le verrou est ${chemin}.`,
        );
      }
      // Tenu par un processus mort, ou illisible : repris.
      unlinkSync(chemin);
    }
  }
  throw new Error(`Le verrou des suites Vitest n'a pas pu être pris : ${chemin}.`);
}

/** `globalSetup` de Vitest : le verrou est pris avant le premier fichier, rendu après le dernier. */
export default function verrouillerLaSuite(): () => void {
  return prendreVerrou();
}
