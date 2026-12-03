'use client';

import { useRef, type KeyboardEvent } from 'react';

/**
 * Un choix parmi quelques valeurs, en pastilles sur un rail : le type d'une
 * question, « Texte / Aperçu », un filtre par état, « Réussite / Sous le
 * seuil ».
 *
 * **Pas `Onglets`.** Le dessin est voisin — l'actif se lit au fond, jamais à un
 * soulignement — mais `Onglets` est une liste d'onglets, et le back-office en
 * dépend. Ici, c'est **un groupe de boutons radio** : on choisit une valeur, on
 * ne change pas de panneau. Les flèches déplacent la sélection, une seule
 * pastille est dans l'ordre de tabulation, comme le veut le motif des boutons
 * radio.
 */
export function ChoixSegmente<T extends string>({
  items,
  valeur,
  onChange,
  libelle,
  taille = 'md',
  disabled = false,
}: {
  items: readonly { valeur: T; libelle: string }[];
  valeur: T;
  onChange: (valeur: T) => void;
  /** Ce que le groupe choisit : obligatoire, un lecteur d'écran n'a que lui pour le dire. */
  libelle: string;
  /** `sm` : les commandes de l'aperçu, le filtre du téléphone. */
  taille?: 'sm' | 'md';
  disabled?: boolean;
}) {
  const boutons = useRef<(HTMLButtonElement | null)[]>([]);
  // Sans valeur active — « Réussite / Sous le seuil » avant tout choix —, la première pastille reste atteignable.
  const sansChoix = !items.some((item) => item.valeur === valeur);

  function deplacer(evenement: KeyboardEvent<HTMLDivElement>) {
    const courant = items.findIndex((item) => item.valeur === valeur);
    const dernier = items.length - 1;
    const cible =
      evenement.key === 'ArrowRight' || evenement.key === 'ArrowDown'
        ? courant >= dernier
          ? 0
          : courant + 1
        : evenement.key === 'ArrowLeft' || evenement.key === 'ArrowUp'
          ? courant <= 0
            ? dernier
            : courant - 1
          : evenement.key === 'Home'
            ? 0
            : evenement.key === 'End'
              ? dernier
              : null;
    const item = cible === null ? undefined : items[cible];
    if (cible === null || !item) return;
    evenement.preventDefault();
    onChange(item.valeur);
    boutons.current[cible]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={libelle}
      aria-disabled={disabled || undefined}
      onKeyDown={disabled ? undefined : deplacer}
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        gap: 4,
        padding: 4,
        borderRadius: 999,
        background: 'var(--surface-sunken)',
        maxWidth: '100%',
      }}
    >
      {items.map((item, rang) => {
        const actif = item.valeur === valeur;
        return (
          <button
            key={item.valeur}
            ref={(element) => {
              boutons.current[rang] = element;
            }}
            type="button"
            role="radio"
            aria-checked={actif}
            tabIndex={actif || (sansChoix && rang === 0) ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(item.valeur)}
            className="choix-segmente"
            style={{
              border: 'none',
              padding: '7px 14px',
              borderRadius: 999,
              background: actif ? 'var(--surface-card)' : 'transparent',
              fontFamily: 'var(--font-sans)',
              fontSize: taille === 'sm' ? 12 : 13,
              fontWeight: actif ? 600 : 400,
              color: actif ? 'var(--text-heading)' : 'var(--neutral-70)',
              cursor: disabled ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
              transition: 'var(--transition-base)',
              // L'ombre de la pastille active passe par une variable : le halo de focus doit pouvoir la remplacer.
              ['--ombre-choix-segmente' as string]: actif ? 'var(--shadow-card-sm)' : 'none',
            }}
          >
            {item.libelle}
          </button>
        );
      })}
    </div>
  );
}
