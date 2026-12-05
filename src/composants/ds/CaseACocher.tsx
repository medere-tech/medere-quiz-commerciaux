import type { ReactNode } from 'react';

import { Icone } from '@/composants/ds/Icone';

/**
 * Une case à cocher, avec son libellé et, dessous, ce qu'elle porte.
 *
 * Deux usages dans les questionnaires, deux tons : **`encre`** pour « Échange
 * avec Vanessa fait », **`accent`** pour la bonne réponse d'une option dans
 * l'éditeur. Une seule primitive, pour que les deux se cochent au même
 * clavier, avec le même focus.
 *
 * **Une vraie case, masquée à l'œil.** Le navigateur fournit la coche au
 * clavier (Espace), l'état annoncé et le libellé cliquable ; la boîte dessinée
 * n'en est que l'image. Le halo de focus passe de la case à la boîte par la
 * feuille de styles (`.case-a-cocher`).
 *
 * La zone de toucher fait 44 pixels de haut au moins.
 */
export function CaseACocher({
  coche,
  onChange,
  ton = 'encre',
  disabled = false,
  libelleAccessible,
  detail,
  children,
}: {
  coche: boolean;
  onChange: (coche: boolean) => void;
  ton?: 'encre' | 'accent';
  disabled?: boolean;
  /** Le nom de la case quand aucun libellé ne s'affiche : « Bonne réponse : Le médecin du travail ». */
  libelleAccessible?: string;
  /** Sous le libellé : « Fait le 5 décembre, par justine@medere.fr », « À cocher sur son information ». */
  detail?: ReactNode;
  children?: ReactNode;
}) {
  const teinte = ton === 'accent' ? 'var(--accent-primary)' : 'var(--neutral-100)';
  return (
    <label
      className="case-a-cocher"
      style={{
        display: 'inline-flex',
        alignItems: children ? 'flex-start' : 'center',
        gap: 10,
        minHeight: 44,
        minWidth: children ? undefined : 44,
        justifyContent: children ? undefined : 'center',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <input
        type="checkbox"
        checked={coche}
        disabled={disabled}
        aria-label={libelleAccessible}
        onChange={(evenement) => onChange(evenement.target.checked)}
        className="visuellement-cache case-a-cocher-entree"
      />
      <span
        aria-hidden="true"
        className="case-a-cocher-boite"
        style={{
          width: 22,
          height: 22,
          flex: 'none',
          marginTop: children ? 1 : 0,
          borderRadius: 'var(--radius-sm)',
          background: coche ? teinte : 'var(--surface-card)',
          border: `1px solid ${coche ? teinte : 'var(--border-strong)'}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'var(--transition-base)',
        }}
      >
        {coche && <Icone nom="check" taille={13} epaisseur={2.4} couleur="var(--neutral-0)" />}
      </span>
      {children && (
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'var(--text-heading)' }}>
            {children}
          </span>
          {detail && (
            <span
              style={{ display: 'block', marginTop: 2, fontSize: 12, lineHeight: 1.45, color: 'var(--neutral-70)' }}
            >
              {detail}
            </span>
          )}
        </span>
      )}
    </label>
  );
}
