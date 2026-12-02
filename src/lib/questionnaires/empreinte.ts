import 'server-only';

import { createHash } from 'node:crypto';

import { canonique } from '@/lib/questionnaires/canonique';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * SHA-256, en hexadécimal minuscule, du JSON canonique du contenu (UTF-8).
 * Posée à l'ouverture, elle atteste ce que les salariés ont réellement vu.
 *
 * **L'effectif concerné n'en fait pas partie** (§13.9) : les salariés ne le
 * voient pas, et il reste modifiable tant que l'édition est ouverte
 * (`modifierEffectif`, journalisé). L'y laisser ferait tomber la vérification
 * de l'empreinte à chaque recrutement. `canonique` omet une clé `undefined`.
 *
 * **Le délai de rattrapage et le rappel en font partie** (§13.10) : figés à
 * l'ouverture comme le reste du contenu, ils ne changent plus pour l'édition.
 * Un délai modifiable déplacerait l'échéance de salariés à qui un mail l'a
 * déjà donnée.
 *
 * **Les deux plans d'action en font partie** (§13.11), sous `plansAction` :
 * changer l'un ou l'autre change l'empreinte.
 *
 * **L'intitulé et la mise en situation d'une question en font partie** : le
 * salarié les voit. Absents d'une question (`formeContenu` retire un texte
 * blanc), ils n'ajoutent aucune clé : l'empreinte d'un contenu qui n'en porte
 * aucun est restée celle d'avant leur arrivée.
 *
 * **Toute modification de la sérialisation change toutes les empreintes déjà
 * posées** : le test garde une valeur fixe pour que cela ne passe pas inaperçu.
 */
export function empreinteDe(contenu: ContenuEdition): string {
  const fige = { ...contenu, effectifConcerne: undefined };
  return createHash('sha256').update(canonique(fige), 'utf8').digest('hex');
}

/**
 * Deux contenus identiques au sens de l'empreinte : mêmes valeurs, quel que
 * soit l'ordre des clés. Sert à reconnaître un enregistrement renvoyé après
 * une réponse perdue (`enregistrerBrouillon`).
 */
export function memeContenu(a: ContenuEdition, b: ContenuEdition): boolean {
  return canonique(a) === canonique(b);
}
