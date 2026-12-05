import type { CSSProperties, ReactNode } from 'react';

import { Icone, type NomIcone } from '@/composants/ds/Icone';
import { JETONS_QUESTIONNAIRES } from '@/composants/questionnaires/jetons';

/**
 * Une option de réponse d'un questionnaire : pendant la passation, puis dans
 * la correction d'une réussite.
 *
 * **Pas `OptionReponse`.** Celle du quiz commercial dit la justesse en vert et
 * l'erreur en rouge, et le quiz en dépend. Ici, **la justesse se dit en teal, et
 * rien n'est rouge** : une réponse inexacte prend un fond creusé et une croix
 * encre, une réponse attendue et non cochée une bordure teal en tirets. Le rouge
 * reste aux pannes techniques. `OptionReponse` ne change pas.
 *
 * Six états :
 * - `repos`, `selectionnee` : la passation ;
 * - `juste` : donnée et attendue ;
 * - `inexacte` : donnée sans être attendue ;
 * - `manquee` : attendue et non donnée, ce qui manquait à une réponse partielle ;
 * - `inerte` : ni donnée ni attendue, dans la correction.
 */

export type EtatOptionQuestionnaire = 'repos' | 'selectionnee' | 'juste' | 'inexacte' | 'manquee' | 'inerte';

const APPARENCE: Record<EtatOptionQuestionnaire, { fond: string; bordure: string; ombre: string }> = {
  repos: { fond: 'var(--surface-card)', bordure: '1px solid var(--border-default)', ombre: 'var(--shadow-card-sm)' },
  selectionnee: { fond: 'var(--surface-chip)', bordure: '1px solid var(--border-strong)', ombre: 'none' },
  juste: { fond: 'var(--surface-card)', bordure: '1px solid var(--accent-primary)', ombre: 'none' },
  inexacte: { fond: 'var(--surface-sunken)', bordure: '1px solid var(--border-strong)', ombre: 'none' },
  manquee: { fond: 'var(--surface-card)', bordure: '1.5px dashed var(--accent-primary)', ombre: 'none' },
  inerte: { fond: 'transparent', bordure: '1px solid var(--border-subtle)', ombre: 'none' },
};

/** La pastille : fond, bordure, couleur du contenu, et l'icône qui remplace la lettre. */
const PASTILLE: Partial<
  Record<EtatOptionQuestionnaire, { fond: string; bordure: string; texte: string; icone: NomIcone | 'point' }>
> = {
  juste: {
    fond: 'var(--accent-primary)',
    bordure: 'var(--accent-primary)',
    texte: 'var(--neutral-0)',
    icone: 'check',
  },
  inexacte: { fond: 'var(--neutral-70)', bordure: 'var(--neutral-70)', texte: 'var(--neutral-0)', icone: 'close' },
  manquee: {
    fond: 'var(--surface-card)',
    bordure: 'var(--accent-primary)',
    texte: 'var(--accent-primary)',
    icone: 'check',
  },
};

export function OptionQuestionnaire({
  marqueur,
  multiple = false,
  etat = 'repos',
  note,
  taille = 'md',
  onClick,
  disabled = false,
  children,
}: {
  /** La lettre de la pastille, au repos. */
  marqueur: string;
  /** Choix multiple : pastille carrée, coche à la sélection. Choix unique : ronde, point. */
  multiple?: boolean;
  etat?: EtatOptionQuestionnaire;
  /** Sous le libellé, dans la correction : « Votre réponse, juste », « Bonne réponse, non cochée ». */
  note?: string;
  /** `sm` : la correction, où les options sont plus serrées. */
  taille?: 'sm' | 'md';
  /** Présent : l'option est un bouton. Absent : elle se lit, dans la correction. */
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const apparence = APPARENCE[etat];
  const selection =
    etat === 'selectionnee'
      ? {
          fond: 'var(--neutral-100)',
          bordure: 'var(--neutral-100)',
          texte: 'var(--neutral-0)',
          icone: multiple ? ('check' as const) : ('point' as const),
        }
      : undefined;
  const pastille = PASTILLE[etat] ?? selection;
  const sm = taille === 'sm';

  const contenu = (
    <>
      <span
        aria-hidden="true"
        style={{
          flex: 'none',
          width: 26,
          height: 26,
          marginTop: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: multiple ? 'var(--radius-sm)' : 999,
          background: pastille?.fond ?? 'transparent',
          border: `1.5px solid ${pastille?.bordure ?? 'var(--border-default)'}`,
          color: pastille?.texte ?? 'var(--neutral-70)',
          fontSize: 12,
          fontWeight: 700,
        }}
      >
        {pastille?.icone === 'point' ? (
          <span style={{ width: 8, height: 8, borderRadius: 999, background: 'currentColor' }} />
        ) : pastille ? (
          <Icone nom={pastille.icone} taille={14} epaisseur={2.3} />
        ) : (
          marqueur
        )}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span
          style={{
            display: 'block',
            fontSize: sm ? 'var(--body-sm-size)' : 'var(--body-md-size)',
            lineHeight: 1.5,
            color: etat === 'inerte' ? 'var(--neutral-70)' : 'var(--text-body)',
            fontWeight: etat === 'selectionnee' ? 600 : 400,
            textWrap: 'pretty',
          }}
        >
          {children}
        </span>
        {note && (
          <span
            style={{
              display: 'block',
              marginTop: 6,
              fontSize: 13,
              fontWeight: 600,
              color:
                etat === 'juste' || etat === 'manquee' ? JETONS_QUESTIONNAIRES.texteAccent : 'var(--neutral-80)',
            }}
          >
            {note}
          </span>
        )}
      </span>
    </>
  );

  /*
   * Bordure et ombre passent par des variables, comme pour `OptionReponse` : un
   * `box-shadow` en ligne écraserait la règle `:focus-visible`, et le halo
   * disparaîtrait au clavier. Voir `.option-questionnaire` dans systeme.css.
   */
  const style: CSSProperties = {
    display: 'flex',
    gap: 14,
    alignItems: 'flex-start',
    width: '100%',
    textAlign: 'left',
    padding: sm ? '13px 15px' : '16px 18px',
    background: apparence.fond,
    borderRadius: 'var(--radius-lg)',
    font: 'inherit',
    transition:
      'background var(--duration-base) var(--ease-standard), border-color var(--duration-base) var(--ease-standard), box-shadow var(--duration-base) var(--ease-standard)',
    ['--bordure-option-questionnaire' as string]: apparence.bordure,
    ['--ombre-option-questionnaire' as string]: apparence.ombre,
  };

  if (!onClick) {
    return (
      <div className="option-questionnaire" data-etat={etat} style={style}>
        {contenu}
      </div>
    );
  }

  // Répondre est une action : un bouton, avec le clavier et la restitution vocale.
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={etat === 'selectionnee'}
      className="option-questionnaire"
      data-etat={etat}
      style={{ ...style, cursor: disabled ? 'not-allowed' : 'pointer' }}
    >
      {contenu}
    </button>
  );
}
