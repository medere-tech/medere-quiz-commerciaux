import type { CSSProperties } from 'react';

/**
 * Une question à deux options, en deux tuiles : on y répond d'un geste.
 *
 * **Les libellés viennent de la question, jamais du composant.** Un « vrai ou
 * faux » a exactement deux options, mais leur texte est libre (`forme.ts`
 * accepte tout libellé, `problemesAvantOuverture` ne compte que les options) :
 * Justine peut écrire « D'accord » et « Pas d'accord ». La tuile affiche ce qui
 * a été tapé, et passe à la ligne s'il le faut.
 *
 * **Aucune touche affichée** (décision du 30 novembre 2026). La maquette posait
 * « V » et « F » sous les libellés ; un salarié passe ce questionnaire une fois
 * par an, il n'apprendra pas un raccourci, et une touche qui ne fait rien est
 * pire qu'aucune.
 */
export function TuilesVraiFaux({
  options,
  valeur,
  onChoisir,
  compact = false,
  disabled = false,
  libelle = 'Réponses possibles',
  decritPar,
}: {
  /** Les deux options de la question, dans l'ordre d'affichage. */
  options: readonly { id: string; libelle: string }[];
  /** L'identifiant de l'option choisie, ou `null`. */
  valeur: string | null;
  /** Absent : les tuiles se lisent sans se choisir. */
  onChoisir?: (id: string) => void;
  /** Téléphone : des tuiles moins hautes, côte à côte. */
  compact?: boolean;
  disabled?: boolean;
  libelle?: string;
  /** L'`id` de la consigne, annoncée à l'entrée du groupe. */
  decritPar?: string;
}) {
  return (
    <div
      role="group"
      aria-label={libelle}
      aria-describedby={decritPar}
      style={{ display: 'flex', gap: compact ? 10 : 16 }}
    >
      {options.map((option) => {
        const choisie = option.id === valeur;
        const style: CSSProperties = {
          flex: 1,
          minWidth: 0,
          minHeight: compact ? 104 : 132,
          padding: '12px 14px',
          borderRadius: 'var(--radius-xl)',
          background: choisie ? 'var(--neutral-100)' : 'var(--surface-card)',
          color: choisie ? 'var(--neutral-0)' : 'var(--text-heading)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          fontFamily: 'var(--font-display)',
          fontWeight: 400,
          fontSize: compact ? 30 : 36,
          lineHeight: 1.1,
          overflowWrap: 'anywhere',
          transition: 'background var(--duration-base) var(--ease-standard)',
          // Même procédé que les options : le halo de focus doit pouvoir remplacer bordure et ombre.
          ['--bordure-tuile' as string]: `1px solid ${choisie ? 'var(--neutral-100)' : 'var(--border-default)'}`,
          ['--ombre-tuile' as string]: choisie ? 'none' : 'var(--shadow-card-sm)',
        };
        if (!onChoisir) {
          return (
            <div key={option.id} className="tuile-vrai-faux" style={style}>
              {option.libelle}
            </div>
          );
        }
        return (
          <button
            key={option.id}
            type="button"
            className="tuile-vrai-faux"
            aria-pressed={choisie}
            disabled={disabled}
            onClick={() => onChoisir(option.id)}
            style={{ ...style, cursor: disabled ? 'not-allowed' : 'pointer' }}
          >
            {option.libelle}
          </button>
        );
      })}
    </div>
  );
}
