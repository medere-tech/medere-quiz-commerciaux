'use client';

import type { RefObject } from 'react';

import { EtatVide } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Champ } from '@/composants/ds/primitives';

/** Le champ de recherche d'une liste, le même sur tous les écrans qui en ont un. */
export function ChampDeRecherche({
  valeur,
  onChange,
  libelle,
  exemple,
  champ,
  style,
}: {
  valeur: string;
  onChange: (valeur: string) => void;
  /** Le nom du champ pour un lecteur d'écran : « Chercher une question ». */
  libelle: string;
  /** Sur quoi porte la recherche, écrit dans le champ vide. */
  exemple: string;
  champ: RefObject<HTMLInputElement | null>;
  style?: React.CSSProperties;
}) {
  return (
    <Champ
      ref={champ}
      value={valeur}
      onChange={onChange}
      placeholder={exemple}
      aria-label={libelle}
      autoComplete="off"
      prefixe={<Icone nom="search" taille={17} couleur="var(--neutral-50)" />}
      style={style ?? { flex: '1 1 260px', minWidth: 0, maxWidth: 380 }}
    />
  );
}

/**
 * Une recherche sans résultat. **Ce n'est jamais une liste vide** : « Tout est
 * acquis » ou « Toutes les questions ont été servies » seraient faux ici.
 *
 * Effacer rend le curseur au champ : le bouton disparaît avec le message, et le
 * clavier repartirait du haut de la page.
 */
export function AucunResultat({
  recherche,
  champ,
  onEffacer,
}: {
  recherche: string;
  champ: RefObject<HTMLInputElement | null>;
  onEffacer: () => void;
}) {
  return (
    <EtatVide
      icone="search"
      titre={`Aucun résultat pour « ${recherche.trim()} »`}
      texte="Essayez un autre mot, ou élargissez le filtre."
      actions={
        <Bouton
          variante="secondaire"
          onClick={() => {
            onEffacer();
            champ.current?.focus();
          }}
        >
          Effacer la recherche
        </Bouton>
      }
    />
  );
}
