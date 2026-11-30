import type { ReactNode } from 'react';

import { Icone, type NomIcone } from '@/composants/ds/Icone';

/**
 * Un avis posé dans le flux d'un écran : un refus du serveur, affiché tel
 * quel, ou une précision.
 *
 * Trois tons, et ils ne sont pas interchangeables :
 *
 * - **`erreur`** : une panne ou un refus qui bloque — l'enregistrement de
 *   l'éditeur, une adresse refusée. Le fond et la bordure de `EtatErreur`.
 * - **`neutre`** : un refus qui n'est la faute de personne, côté salarié —
 *   « Ce questionnaire est clos : il ne peut plus être commencé ». Le brief le
 *   veut **sans rouge** : le sujet est grave, et l'écran ne doit pas ajouter
 *   une alerte à ce que le salarié vit déjà.
 * - **`info`** : une précision qui ne refuse rien.
 *
 * **Bordure complète, jamais un filet d'un seul côté.**
 */

export type TonAvis = 'erreur' | 'neutre' | 'info';

const APPARENCE: Record<
  TonAvis,
  { fond: string; bordure: string; icone: NomIcone; couleurIcone: string; couleurTitre: string; texte: string }
> = {
  erreur: {
    fond: 'rgba(194, 66, 66, 0.05)',
    bordure: 'rgba(194, 66, 66, 0.32)',
    icone: 'alert',
    couleurIcone: 'var(--status-danger-texte)',
    couleurTitre: 'var(--status-danger-texte)',
    texte: 'var(--neutral-80)',
  },
  neutre: {
    fond: 'var(--surface-page)',
    bordure: 'var(--border-strong)',
    icone: 'alert',
    couleurIcone: 'var(--neutral-100)',
    couleurTitre: 'var(--text-heading)',
    texte: 'var(--neutral-100)',
  },
  info: {
    fond: 'var(--surface-page)',
    bordure: 'var(--border-default)',
    icone: 'clock',
    couleurIcone: 'var(--neutral-80)',
    couleurTitre: 'var(--text-heading)',
    texte: 'var(--neutral-80)',
  },
};

export function Avis({
  ton = 'erreur',
  titre,
  action,
  compact = false,
  children,
}: {
  ton?: TonAvis;
  /** En gras au-dessus du texte : le titre d'un refus (« Les destinataires du rapport d'état n'ont pas été modifiés. »). */
  titre?: ReactNode;
  /** Une commande — « Recharger », « Produire le rapport final ». Passe sous le texte à l'étroit. */
  action?: ReactNode;
  /** Téléphone et dialogues : moins de marge, l'action en pleine largeur dessous. */
  compact?: boolean;
  children: ReactNode;
}) {
  const apparence = APPARENCE[ton];
  return (
    <div
      role={ton === 'info' ? 'status' : 'alert'}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        flexWrap: compact ? 'wrap' : 'nowrap',
        gap: 12,
        padding: compact ? '14px 16px' : '16px 20px',
        borderRadius: 'var(--radius-lg)',
        background: apparence.fond,
        border: `1px solid ${apparence.bordure}`,
      }}
    >
      <Icone nom={apparence.icone} taille={18} couleur={apparence.couleurIcone} style={{ marginTop: 1 }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        {titre && (
          <span
            style={{
              display: 'block',
              fontSize: 'var(--body-sm-size)',
              fontWeight: 600,
              lineHeight: 1.5,
              color: apparence.couleurTitre,
            }}
          >
            {titre}
          </span>
        )}
        <span
          style={{
            display: 'block',
            marginTop: titre ? 4 : 0,
            fontSize: 'var(--body-sm-size)',
            lineHeight: 1.55,
            color: apparence.texte,
            textWrap: 'pretty',
          }}
        >
          {children}
        </span>
      </span>
      {action && <span style={{ flex: 'none', width: compact ? '100%' : 'auto' }}>{action}</span>}
    </div>
  );
}
