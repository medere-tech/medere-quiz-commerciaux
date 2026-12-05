import type { ReactNode } from 'react';

import { Meta } from '@/composants/ds/primitives';

/**
 * Les listes de lignes que le back-office signale à corriger dans Airtable :
 * un groupe titré, et ses lignes. Partagées par l'écran Formations (formations
 * écartées) et par celui de l'annuaire des commerciaux.
 */

export function Groupe({
  titre,
  aide,
  montres,
  total,
  children,
}: {
  titre: string;
  aide: string;
  montres: number;
  total: number;
  children: ReactNode;
}) {
  return (
    <section style={{ marginTop: 'var(--space-5)' }}>
      <span
        style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)', flexWrap: 'wrap' }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: 'var(--body-md-size)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-heading)',
          }}
        >
          {titre}
        </h3>
        <Meta style={{ fontSize: 12 }}>{aide}</Meta>
      </span>

      <ul
        style={{
          listStyle: 'none',
          margin: '10px 0 0',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {children}
      </ul>

      {montres < total && (
        <Meta style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
          {montres} sur {total} affichés. Le compte rendu ne conserve que les premiers : relancez
          la synchronisation après correction pour voir les suivants.
        </Meta>
      )}
    </section>
  );
}

/**
 * Une ligne se distingue par son fond, jamais par un filet sous la précédente.
 *
 * Tout coule de gauche à droite. Pousser le motif à l'extrémité droite le
 * renvoyait seul à la ligne dès qu'un nom de formation était long, aligné à
 * droite sous un grand vide.
 */
export function Ligne({
  titre,
  identifiant,
  detail,
}: {
  titre: string;
  identifiant?: string;
  detail?: string;
}) {
  return (
    <li
      style={{
        background: 'var(--surface-page)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 13px',
        display: 'flex',
        alignItems: 'baseline',
        gap: 'var(--space-3)',
        flexWrap: 'wrap',
      }}
    >
      <span
        style={{
          fontSize: 'var(--body-sm-size)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--text-heading)',
        }}
      >
        {titre}
      </span>
      {identifiant && (
        <Meta style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{identifiant}</Meta>
      )}
      {detail && <Meta style={{ fontSize: 12 }}>{detail}</Meta>}
    </li>
  );
}
