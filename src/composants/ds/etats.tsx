import type { ReactNode } from 'react';

import { Icone, type NomIcone } from '@/composants/ds/Icone';
import { Picto, type NomPicto } from '@/composants/ds/Picto';

/**
 * États vides, chargement et erreur.
 *
 * Ce sont des écrans à part entière, dessinés dans le système. Une erreur dit
 * ce qui s'est passé et quoi faire — elle ne s'excuse pas. Un état vide invite,
 * il ne constate pas.
 */

/**
 * Largeur en dessous de laquelle un bloc icône · texte · action ne tient plus
 * sur une ligne.
 *
 * Ces blocs vivent aussi bien pleine page que dans une colonne de 380 pixels,
 * et sur une fenêtre de 375. Côte à côte à l'étroit, le titre se casse en
 * quatre lignes de deux mots et le bouton mange la moitié de la place. Le
 * seuil est porté par `flex-basis` plutôt que par une requête de média : il
 * dépend du conteneur, pas de la fenêtre, et c'est bien le conteneur qui
 * manque de place.
 */
const BASE_TEXTE = 240;

/** État vide pleine largeur : un titre en serif, une phrase, une action. */
export function EtatVide({
  icone,
  picto,
  titre,
  texte,
  actions,
}: (
  | { icone: NomIcone; picto?: never }
  /**
   * Le picto de la marque à la place de l'icône : les questionnaires le
   * posent, comme leurs maquettes. Ajout sans effet sur les appels existants,
   * qui passent tous une icône.
   */
  | { picto: NomPicto; icone?: never }
) & {
  titre: string;
  texte: string;
  actions?: ReactNode;
}) {
  return (
    <div
      style={{
        background: 'var(--surface-card)',
        borderRadius: 'var(--radius-xl)',
        padding: '28px',
        boxShadow: 'var(--shadow-card)',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-5)',
        alignItems: 'center',
      }}
    >
      {picto ? (
        <Picto nom={picto} taille={44} />
      ) : (
        <span
          style={{
            width: 44,
            height: 44,
            flex: 'none',
            borderRadius: 999,
            background: 'var(--surface-page)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icone nom={icone} taille={22} couleur="var(--neutral-70)" />
        </span>
      )}
      <span style={{ flex: `1 1 ${BASE_TEXTE}px`, minWidth: 0 }}>
        {/*
         * **Un titre, pas un texte qui ressemble à un titre.**
         *
         * C'était un `<span>` : visuellement juste — même graisse, même corps —
         * mais invisible à qui navigue de titre en titre au lecteur d'écran. Or
         * ce sont précisément les écrans où l'on cherche à comprendre ce qui se
         * passe : un état vide, une panne. `margin: 0` annule la marge par
         * défaut du `<h2>` ; rien d'autre ne change à l'affichage.
         *
         * `h2` et non `h1` : ces blocs vivent **dans** une page qui a déjà son
         * titre. Quand ils occupent l'écran entier — écrans de limite — ce sont
         * `ecrans-limites.tsx` qui prennent le relais, avec un `h1`.
         */}
        <h2
          style={{
            margin: 0,
            display: 'block',
            fontFamily: 'var(--font-display)',
            fontWeight: 400,
            fontSize: 22,
            lineHeight: 1.2,
            color: 'var(--text-heading)',
            textWrap: 'pretty',
          }}
        >
          {titre}
        </h2>
        <p
          style={{
            margin: '8px 0 0',
            fontSize: 'var(--body-sm-size)',
            lineHeight: 1.55,
            color: 'var(--neutral-70)',
            textWrap: 'pretty',
          }}
        >
          {texte}
        </p>
      </span>
      {actions && (
        <span style={{ flex: 'none', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {actions}
        </span>
      )}
    </div>
  );
}

/** Chargement : des squelettes, aucune animation d'apparition. */
export function Squelettes({ lignes = 5 }: { lignes?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} aria-busy="true">
      <span
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
          whiteSpace: 'nowrap',
        }}
      >
        Chargement en cours.
      </span>
      {Array.from({ length: lignes }).map((_, index) => (
        <div
          key={index}
          style={{
            background: 'var(--surface-card)',
            borderRadius: 'var(--radius-lg)',
            padding: '18px 20px',
            boxShadow: 'var(--shadow-card-sm)',
            display: 'flex',
            alignItems: 'center',
            gap: 20,
          }}
        >
          <span style={{ flex: 1 }}>
            <span
              style={{
                display: 'block',
                width: index % 2 === 1 ? '52%' : '68%',
                height: 11,
                borderRadius: 4,
                background: 'var(--neutral-20)',
              }}
            />
            <span
              style={{
                display: 'block',
                marginTop: 9,
                width: '32%',
                height: 9,
                borderRadius: 4,
                background: 'var(--surface-page)',
              }}
            />
          </span>
          <span
            style={{
              flex: 'none',
              width: 120,
              height: 5,
              borderRadius: 999,
              background: 'var(--neutral-20)',
            }}
          />
        </div>
      ))}
    </div>
  );
}

/** Erreur : ce qui s'est passé, ce qui est préservé, et quoi faire. */
export function EtatErreur({
  titre,
  texte,
  action,
}: {
  titre: string;
  texte: string;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      style={{
        background: 'rgba(194,66,66,0.06)',
        border: '1px solid rgba(194,66,66,0.3)',
        borderRadius: 'var(--radius-lg)',
        padding: '20px 22px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 16,
        alignItems: 'center',
      }}
    >
      <span
        style={{
          width: 30,
          height: 30,
          flex: 'none',
          borderRadius: 999,
          background: 'var(--status-danger)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icone nom="alert" taille={16} couleur="#fff" epaisseur={2} />
      </span>
      <span style={{ flex: `1 1 ${BASE_TEXTE}px`, minWidth: 0 }}>
        {/* Même raison que pour l'état vide, et le besoin est plus fort ici :
            une erreur qu'on ne trouve pas au clavier est une erreur qu'on ne
            lit pas. */}
        <h2
          style={{
            margin: 0,
            display: 'block',
            fontSize: 'var(--body-md-size)',
            fontWeight: 600,
            color: 'var(--text-heading)',
            textWrap: 'pretty',
          }}
        >
          {titre}
        </h2>
        <span
          style={{
            display: 'block',
            marginTop: 4,
            fontSize: 'var(--body-sm-size)',
            lineHeight: 1.55,
            color: 'var(--neutral-70)',
          }}
        >
          {texte}
        </span>
      </span>
      {action && <span style={{ flex: 'none', display: 'flex', flexWrap: 'wrap', gap: 10 }}>{action}</span>}
    </div>
  );
}

/** Confirmation discrète, sur fond d'encre. */
export function Confirmation({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 12,
        background: 'var(--brand-ink)',
        color: '#fff',
        borderRadius: 'var(--radius-md)',
        padding: '13px 18px',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <Icone nom="check" taille={16} couleur="var(--specialty-others)" epaisseur={2.2} />
      <span style={{ fontSize: 'var(--body-sm-size)' }}>{children}</span>
    </div>
  );
}
