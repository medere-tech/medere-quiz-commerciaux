import type { ReactNode } from 'react';

import { JETONS_QUESTIONNAIRES } from '@/composants/questionnaires/jetons';

/**
 * L'étiquette des questionnaires : un statut d'édition, un état de salarié, un
 * type de question.
 *
 * **Pas `EtiquetteStatut`.** Celle du système passe en capitales de 10 pixels,
 * et le back-office en dépend. Les maquettes des questionnaires veulent la casse
 * normale, en 12 : c'est un composant à part, et `EtiquetteStatut` ne change
 * pas.
 *
 * **Elle ne connaît que des tons, jamais des états** (décision du 30 novembre
 * 2026). Le même état ne se dit pas du même ton selon l'espace : « Réussi » est
 * teal pour le salarié, discret pour la qualité, où une réussite reste sobre ;
 * « Rattrapage attendu » est sable pour le salarié, neutre pour la qualité, où
 * seul le délai dépassé doit se repérer. La correspondance d'un état à son ton
 * vit dans chaque espace, à côté de l'écran qui l'emploie.
 *
 * **Aucun rouge, aucun vert.** Ni succès ni faute : le sujet est grave, et
 * certains salariés le vivent.
 */

export const TONS_ETIQUETTE = {
  /** Brouillon, à faire, rattrapage clos, interrompu. */
  neutre: { fond: 'var(--surface-chip)', texte: 'var(--neutral-80)' },
  /** Ouverte, en cours ; réussi, côté salarié. */
  accent: { fond: JETONS_QUESTIONNAIRES.fondAccent, texte: JETONS_QUESTIONNAIRES.texteAccent },
  /** Close : l'édition est finie, et cela se lit de loin. */
  encre: { fond: 'var(--neutral-100)', texte: 'var(--neutral-0)' },
  /** Réussi, côté qualité : plus rien à attendre, sans célébration. */
  discret: { fond: 'var(--surface-sunken)', texte: 'var(--neutral-80)' },
  /** Un plan à suivre, un rattrapage, un délai dépassé : à repérer, sans ton de faute. */
  sable: { fond: JETONS_QUESTIONNAIRES.fondSable, texte: 'var(--neutral-100)' },
} as const;

export type TonEtiquette = keyof typeof TONS_ETIQUETTE;

export function EtiquetteQuestionnaire({
  ton = 'neutre',
  taille = 'md',
  passeALaLigne = false,
  children,
}: {
  ton?: TonEtiquette;
  /** `sm` : le type d'une question repliée, dans l'éditeur. */
  taille?: 'sm' | 'md';
  /**
   * Un libellé long sur une carte de téléphone (« À refaire avant le
   * 18 décembre, dernière tentative 75 % ») passe à la ligne plutôt que de
   * déborder.
   */
  passeALaLigne?: boolean;
  children: ReactNode;
}) {
  const { fond, texte } = TONS_ETIQUETTE[ton];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 'var(--radius-sm)',
        background: fond,
        color: texte,
        fontFamily: 'var(--font-sans)',
        fontSize: taille === 'sm' ? 11 : 12,
        fontWeight: 'var(--weight-semibold)',
        lineHeight: 1.3,
        whiteSpace: passeALaLigne ? 'normal' : 'nowrap',
      }}
    >
      {children}
    </span>
  );
}
