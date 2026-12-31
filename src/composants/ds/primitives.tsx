'use client';

import type { Route } from 'next';
import Link from 'next/link';
import {
  useId,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';

import { Icone } from '@/composants/ds/Icone';

/**
 * Primitives du système de design Médéré, transposées du bundle Claude Design.
 *
 * Les valeurs — rembourrages, rayons, ombres, états — sont celles du système,
 * pas des approximations. Un composant qui manque ici se demande au design ;
 * on n'en invente pas.
 */

/* ------------------------------------------------------------------ Bouton */

const TAILLES_BOUTON = {
  sm: { padding: '8px 14px', fontSize: 'var(--body-sm-size)' },
  md: { padding: '11px 20px', fontSize: 'var(--body-md-size)' },
  lg: { padding: '14px 26px', fontSize: 'var(--body-lg-size)' },
} as const;

const VARIANTES_BOUTON = {
  primaire: {
    background: 'var(--neutral-100)',
    color: 'var(--text-inverse)',
    border: '1px solid transparent',
    boxShadow: 'var(--shadow-pill)',
  },
  accent: {
    background: 'var(--accent-primary)',
    color: 'var(--text-inverse)',
    border: '1px solid transparent',
  },
  secondaire: {
    background: 'var(--surface-card)',
    color: 'var(--text-heading)',
    border: '1px solid var(--border-default)',
  },
  fantome: {
    background: 'transparent',
    color: 'var(--text-heading)',
    border: '1px solid transparent',
  },
  soulignee: {
    background: 'var(--accent-highlight)',
    color: 'var(--neutral-100)',
    border: '1px solid transparent',
  },
  inverse: {
    background: 'var(--surface-inverse)',
    color: 'var(--text-inverse)',
    border: '1px solid transparent',
  },
} as const;

type ApparenceBouton = {
  variante?: keyof typeof VARIANTES_BOUTON;
  taille?: keyof typeof TAILLES_BOUTON;
  pleineLargeur?: boolean;
  iconeGauche?: ReactNode;
  iconeDroite?: ReactNode;
};

type ProprietesBouton = ButtonHTMLAttributes<HTMLButtonElement> &
  ApparenceBouton & {
    /**
     * Destination interne. Quand elle est fournie, le bouton s'affiche comme
     * un lien : même dessin, mais un `<a>` que Next précharge.
     *
     * **Pourquoi.** Un bouton qui ne fait que naviguer est un lien déguisé. Il
     * coûte le clic droit, l'ouverture dans un nouvel onglet, l'annonce du
     * lecteur d'écran — et, ici, le préchargement : `router.push` ne précharge
     * rien, `<Link>` précharge dès que l'élément entre dans le champ. Sur une
     * route dynamique, cela ne vaut qu'accompagné d'un `loading.tsx`, qui
     * existe pour les trois sections.
     */
    href?: Route;
    /**
     * `false` : le lien ne précharge pas. **Seulement pour une page dont
     * l'affichage est un acte** — l'attestation (B7) s'inscrit au journal
     * d'audit à chaque rendu, et un préchargement la rend en entier : ouvrir
     * les résultats d'une édition journalisait une attestation que personne
     * n'avait demandée (mesuré le 4 décembre 2026). Son `loading.tsx` répond
     * au clic sans attendre.
     */
    prechargement?: false;
    /**
     * Adresse hors de l'application, ouverte dans un nouvel onglet : la
     * présentation d'un sujet, sur Google Drive. Même dessin que le bouton,
     * mais une ancre simple — Next n'a rien à précharger ailleurs.
     */
    externe?: string;
    /**
     * Un fichier rendu par une route de l'application, à télécharger : l'export
     * CSV. Une ancre simple avec `download`, dans le même onglet : ni `<Link>`,
     * qui tenterait de précharger une route d'API comme une page, ni nouvel
     * onglet, qui resterait vide. Le nom du fichier vient de la réponse.
     */
    telechargement?: string;
  };

/** Styles communs aux deux rendus : le dessin ne dépend pas de la balise. */
function styleBouton({
  variante,
  taille,
  pleineLargeur,
  inactif,
  survol,
  appui,
  style,
}: Required<Pick<ApparenceBouton, 'variante' | 'taille' | 'pleineLargeur'>> & {
  inactif: boolean;
  survol: boolean;
  appui: boolean;
  style?: CSSProperties;
}): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 'var(--space-2)',
    fontFamily: 'var(--font-sans)',
    fontWeight: 'var(--weight-semibold)',
    lineHeight: 1,
    borderRadius: 'var(--radius-full)',
    cursor: inactif ? 'not-allowed' : 'pointer',
    transition: 'var(--transition-base)',
    width: pleineLargeur ? '100%' : undefined,
    opacity: inactif ? 0.4 : 1,
    transform: appui && !inactif ? 'scale(0.98)' : 'scale(1)',
    filter: survol && !inactif ? 'brightness(0.94)' : 'none',
    textDecoration: 'none',
    boxSizing: 'border-box',
    ...TAILLES_BOUTON[taille],
    ...VARIANTES_BOUTON[variante],
    ...style,
  };
}

export function Bouton({
  children,
  variante = 'primaire',
  taille = 'md',
  pleineLargeur = false,
  iconeGauche,
  iconeDroite,
  disabled = false,
  href,
  prechargement,
  externe,
  telechargement,
  style,
  ...reste
}: ProprietesBouton) {
  /*
   * `className` passe par `reste` : la primitive ne le traite pas elle-même,
   * mais un écran doit pouvoir cibler un bouton depuis une règle de média —
   * une action qui change de place entre le bureau et le téléphone ne se
   * décide pas en style en ligne.
   */
  const [survol, setSurvol] = useState(false);
  const [appui, setAppui] = useState(false);

  const apparence = styleBouton({
    variante,
    taille,
    pleineLargeur,
    inactif: disabled,
    survol,
    appui,
    style,
  });

  const contenu = (
    <>
      {iconeGauche}
      <span>{children}</span>
      {iconeDroite}
    </>
  );

  const gestes = {
    onMouseEnter: () => setSurvol(true),
    onMouseLeave: () => {
      setSurvol(false);
      setAppui(false);
    },
    onMouseDown: () => setAppui(true),
    onMouseUp: () => setAppui(false),
  };

  if (externe && !disabled) {
    const proprietesLien = { ...reste, type: undefined };
    return (
      <a
        {...(proprietesLien as AnchorHTMLAttributes<HTMLAnchorElement>)}
        {...gestes}
        style={apparence}
        href={externe}
        target="_blank"
        // `noreferrer` : l'adresse de l'outil n'a rien à faire dans les
        // journaux de Google.
        rel="noopener noreferrer"
      >
        {contenu}
      </a>
    );
  }

  if (telechargement && !disabled) {
    const proprietesLien = { ...reste, type: undefined };
    return (
      <a
        {...(proprietesLien as AnchorHTMLAttributes<HTMLAnchorElement>)}
        {...gestes}
        style={apparence}
        href={telechargement}
        download
      >
        {contenu}
      </a>
    );
  }

  // Un lien ne se désactive pas : quand l'action est indisponible, on rend un
  // bouton inerte, qui l'annonce correctement au lecteur d'écran.
  if (href && !disabled) {
    // `type` n'a pas de sens sur une ancre : il ne suit pas.
    const proprietesLien = { ...reste, type: undefined };
    return (
      <Link
        {...(proprietesLien as Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>)}
        {...gestes}
        style={apparence}
        href={href}
        {...(prechargement === false ? { prefetch: false } : {})}
      >
        {contenu}
      </Link>
    );
  }

  return (
    <button type="button" disabled={disabled} {...gestes} style={apparence} {...reste}>
      {contenu}
    </button>
  );
}

/* ------------------------------------------------------------------- Carte */

const OMBRES = {
  carte: 'var(--shadow-card)',
  petite: 'var(--shadow-card-sm)',
  haute: 'var(--shadow-raised)',
  aucune: 'none',
} as const;

export function Carte({
  children,
  rembourrage = 'var(--gutter-card)',
  rayon = 'var(--radius-xl)',
  elevation = 'carte',
  bordee = false,
  className,
  style,
}: {
  children: ReactNode;
  rembourrage?: string | number;
  rayon?: string;
  elevation?: keyof typeof OMBRES;
  bordee?: boolean;
  /** Pour les règles de média : une bascule de mise en page n'est pas un style en ligne. */
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className={className}
      style={{
        background: 'var(--surface-card)',
        borderRadius: rayon,
        padding: rembourrage,
        // Bordure et ombre sont des alternatives, jamais des compagnes.
        boxShadow: bordee ? 'none' : OMBRES[elevation],
        border: bordee ? '1px solid var(--border-subtle)' : 'none',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- Étiquette */

export function Etiquette({
  children,
  style,
}: {
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '4px 8px',
        borderRadius: 'var(--radius-xs)',
        background: 'var(--surface-chip)',
        color: 'var(--text-secondary)',
        fontFamily: 'var(--font-sans)',
        fontWeight: 'var(--weight-semibold)',
        fontSize: 'var(--tag-size)',
        lineHeight: 'var(--tag-lh)',
        letterSpacing: 'var(--tag-tracking)',
        textTransform: 'uppercase',
        ...style,
      }}
    >
      {children}
    </span>
  );
}

const TONS_STATUT = {
  brouillon: { background: 'var(--surface-chip)', color: 'var(--neutral-70)' },
  publiee: { background: 'rgba(45,161,49,0.13)', color: 'var(--status-success-texte)' },
  attention: { background: 'rgba(254,202,69,0.30)', color: 'var(--neutral-80)' },
  erreur: { background: 'rgba(194,66,66,0.11)', color: 'var(--status-danger-texte)' },
  info: { background: 'rgba(0,110,144,0.11)', color: 'var(--accent-primary)' },
} as const;

export function EtiquetteStatut({
  ton = 'brouillon',
  children,
}: {
  ton?: keyof typeof TONS_STATUT;
  children: ReactNode;
}) {
  return (
    <Etiquette
      style={{
        padding: '4px 9px',
        borderRadius: 'var(--radius-sm)',
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.06em',
        ...TONS_STATUT[ton],
      }}
    >
      {children}
    </Etiquette>
  );
}

/* ------------------------------------------------- libellé, aide, erreurs */

/**
 * Le libellé d'un champ, avec à sa droite un élément facultatif : le compteur
 * de caractères d'un plan (« 1 204 / 6 000 », maquette B3, `QField aside`).
 */
function LibelleDeChamp({ label, aside }: { label?: ReactNode; aside?: ReactNode }) {
  if (!label && !aside) return null;
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 10,
        marginBottom: 'var(--space-2)',
      }}
    >
      {label && (
        <span
          style={{
            fontSize: 'var(--body-sm-size)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-heading)',
          }}
        >
          {label}
        </span>
      )}
      {aside && <span style={{ marginLeft: 'auto' }}>{aside}</span>}
    </span>
  );
}

/**
 * Sous le champ, quand il porte une liste d'erreurs (`erreurs`) : **l'aide
 * d'abord, toujours visible, puis chaque erreur**, avec l'icône d'alerte —
 * comme `QField` de la maquette 10, où un plan peut porter plusieurs refus à
 * la fois. Les erreurs ne s'annoncent pas une à une (`role="alert"`) : elles
 * suivent la frappe, et le lecteur d'écran les lit avec le champ, par
 * `aria-describedby`.
 */
function AideEtErreurs({
  idAide,
  idErreurs,
  aide,
  erreurs,
}: {
  idAide: string;
  idErreurs: string;
  aide?: ReactNode;
  erreurs: readonly string[];
}) {
  return (
    <>
      {aide && (
        <span
          id={idAide}
          style={{
            display: 'block',
            marginTop: 7,
            fontSize: 13,
            lineHeight: 1.5,
            color: 'var(--neutral-70)',
          }}
        >
          {aide}
        </span>
      )}
      {erreurs.length > 0 && (
        <span id={idErreurs} style={{ display: 'block' }}>
          {erreurs.map((message) => (
            <span
              key={message}
              style={{
                display: 'flex',
                gap: 7,
                alignItems: 'flex-start',
                marginTop: 7,
                fontSize: 13,
                lineHeight: 1.5,
                color: 'var(--status-danger-texte)',
              }}
            >
              <Icone nom="alert" taille={14} style={{ marginTop: 2, flex: 'none' }} />
              {message}
            </span>
          ))}
        </span>
      )}
    </>
  );
}

/** Ce que décrit un champ en mode liste d'erreurs : son aide et ses erreurs. */
function decritPar(idAide: string, idErreurs: string, aide: ReactNode, erreurs: readonly string[]) {
  const ids = [aide ? idAide : null, erreurs.length > 0 ? idErreurs : null].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

/* ------------------------------------------------------------------- Champ */

export function Champ({
  label,
  aide,
  erreur,
  erreurs,
  aside,
  value,
  onChange,
  placeholder,
  type = 'text',
  disabled,
  prefixe,
  suffixe,
  style,
  ref,
  ...reste
}: {
  label?: ReactNode;
  aide?: ReactNode;
  /** Une erreur, qui remplace l'aide sous le champ. */
  erreur?: string;
  /**
   * Plusieurs erreurs, affichées **sous** l'aide, qui reste visible (éditeur
   * des questionnaires). Ne se combine pas avec `erreur`.
   */
  erreurs?: readonly string[];
  /** À droite du libellé : un compteur, une mention. */
  aside?: ReactNode;
  value: string;
  onChange: (valeur: string) => void;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  prefixe?: ReactNode;
  suffixe?: ReactNode;
  style?: CSSProperties;
  ref?: Ref<HTMLInputElement>;
} & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'value' | 'style' | 'prefix' | 'ref'
>) {
  const [focus, setFocus] = useState(false);
  const idAide = useId();
  const idErreurs = useId();
  const enListe = erreurs !== undefined;
  const fautif = Boolean(erreur) || (erreurs?.length ?? 0) > 0;

  return (
    <label style={{ display: 'block', fontFamily: 'var(--font-sans)', ...style }}>
      <LibelleDeChamp label={label} aside={aside} />
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          background: disabled ? 'var(--surface-sunken)' : 'var(--surface-card)',
          border:
            '1px solid ' +
            (fautif
              ? 'var(--status-danger)'
              : focus
                ? 'var(--focus-ring)'
                : 'var(--border-default)'),
          boxShadow: focus ? 'var(--focus-halo)' : 'none',
          borderRadius: 'var(--radius-md)',
          padding: '10px 14px',
          transition: 'var(--transition-base)',
        }}
      >
        {prefixe}
        <input
          ref={ref}
          type={type}
          value={value}
          onChange={(evenement) => onChange(evenement.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          aria-invalid={fautif ? true : undefined}
          aria-describedby={enListe ? decritPar(idAide, idErreurs, aide, erreurs) : undefined}
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            minWidth: 0,
            fontFamily: 'var(--font-sans)',
            fontSize: 'var(--body-md-size)',
            color: 'var(--text-body)',
          }}
          {...reste}
        />
        {suffixe}
      </span>
      {enListe ? (
        <AideEtErreurs idAide={idAide} idErreurs={idErreurs} aide={aide} erreurs={erreurs} />
      ) : (
        (aide || erreur) && (
          <span
            style={{
              display: 'block',
              marginTop: 'var(--space-2)',
              fontSize: 'var(--body-xs-size)',
              lineHeight: 1.45,
              color: erreur ? 'var(--status-danger-texte)' : 'var(--text-muted)',
            }}
          >
            {erreur || aide}
          </span>
        )
      )}
    </label>
  );
}

/* ------------------------------------------------------------ Zone de texte */

export function ZoneDeTexte({
  id,
  label,
  aide,
  erreur,
  erreurs,
  aside,
  value,
  onChange,
  placeholder,
  lignes = 3,
  mono = false,
  style,
  ref,
  'aria-label': libelleAccessible,
}: {
  /** L'identifiant de la zone : le résumé des erreurs de l'éditeur y mène. */
  id?: string;
  label?: ReactNode;
  aide?: ReactNode;
  /** Une erreur, qui remplace l'aide sous le champ. */
  erreur?: string;
  /** Plusieurs erreurs, sous l'aide qui reste visible (voir `Champ`). */
  erreurs?: readonly string[];
  /** À droite du libellé : le compteur de caractères d'un plan. */
  aside?: ReactNode;
  value: string;
  onChange: (valeur: string) => void;
  placeholder?: string;
  lignes?: number;
  /**
   * Chasse fixe, pour un contenu où l'alignement des colonnes porte du sens :
   * un tableau collé se relit à la verticale, pas à la ligne.
   */
  mono?: boolean;
  style?: CSSProperties;
  /** La zone elle-même : l'éditeur y insère une variable au curseur, et y pointe une faute. */
  ref?: Ref<HTMLTextAreaElement>;
  /** Le nom de la zone quand aucun libellé ne s'affiche. */
  'aria-label'?: string;
}) {
  const [focus, setFocus] = useState(false);
  const idAide = useId();
  const idErreurs = useId();
  const enListe = erreurs !== undefined;
  const fautif = Boolean(erreur) || (erreurs?.length ?? 0) > 0;

  return (
    <label style={{ display: 'block', fontFamily: 'var(--font-sans)', ...style }}>
      <LibelleDeChamp label={label} aside={aside} />
      <textarea
        ref={ref}
        id={id}
        aria-label={libelleAccessible}
        value={value}
        rows={lignes}
        placeholder={placeholder}
        onChange={(evenement) => onChange(evenement.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        aria-invalid={fautif ? true : undefined}
        aria-describedby={enListe ? decritPar(idAide, idErreurs, aide, erreurs) : undefined}
        style={{
          display: 'block',
          width: '100%',
          resize: 'vertical',
          background: 'var(--surface-card)',
          border:
            '1px solid ' +
            (fautif
              ? 'var(--status-danger)'
              : focus
                ? 'var(--focus-ring)'
                : 'var(--border-default)'),
          boxShadow: focus ? 'var(--focus-halo)' : 'none',
          borderRadius: 'var(--radius-md)',
          padding: '11px 14px',
          outline: 'none',
          fontFamily: mono
            ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
            : 'var(--font-sans)',
          fontSize: mono ? 12.5 : 'var(--body-md-size)',
          lineHeight: 1.55,
          color: 'var(--text-body)',
          transition: 'var(--transition-base)',
          whiteSpace: mono ? 'pre' : undefined,
          overflowX: mono ? 'auto' : undefined,
        }}
      />
      {enListe ? (
        <AideEtErreurs idAide={idAide} idErreurs={idErreurs} aide={aide} erreurs={erreurs} />
      ) : (
        (aide || erreur) && (
          <span
            style={{
              display: 'block',
              marginTop: 'var(--space-2)',
              fontSize: 'var(--body-xs-size)',
              lineHeight: 1.45,
              color: erreur ? 'var(--status-danger-texte)' : 'var(--text-secondary)',
            }}
          >
            {erreur || aide}
          </span>
        )
      )}
    </label>
  );
}

/* --------------------------------------------------------------- Sélecteur */

export function Selecteur({
  label,
  libelle,
  options,
  value,
  onChange,
  disabled,
  style,
}: {
  label?: ReactNode;
  /** Son nom pour un lecteur d'écran, quand aucun `label` ne s'affiche. */
  libelle?: string;
  options: { valeur: string; libelle: string }[];
  value: string;
  onChange: (valeur: string) => void;
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const [focus, setFocus] = useState(false);

  return (
    <label style={{ display: 'block', fontFamily: 'var(--font-sans)', ...style }}>
      {label && (
        <span
          style={{
            display: 'block',
            fontSize: 'var(--body-sm-size)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-heading)',
            marginBottom: 'var(--space-2)',
          }}
        >
          {label}
        </span>
      )}
      <select
        aria-label={libelle}
        value={value}
        disabled={disabled}
        onChange={(evenement) => onChange(evenement.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={{
          width: '100%',
          appearance: 'none',
          background: 'var(--surface-card)',
          backgroundImage:
            'linear-gradient(45deg,transparent 50%,var(--text-secondary) 50%),' +
            'linear-gradient(135deg,var(--text-secondary) 50%,transparent 50%)',
          backgroundPosition: 'calc(100% - 18px) 50%,calc(100% - 13px) 50%',
          backgroundSize: '5px 5px,5px 5px',
          backgroundRepeat: 'no-repeat',
          border: '1px solid ' + (focus ? 'var(--focus-ring)' : 'var(--border-default)'),
          boxShadow: focus ? 'var(--focus-halo)' : 'none',
          borderRadius: 'var(--radius-md)',
          padding: '11px 36px 11px 14px',
          outline: 'none',
          fontFamily: 'var(--font-sans)',
          fontSize: 'var(--body-md-size)',
          color: 'var(--text-body)',
          transition: 'var(--transition-base)',
        }}
      >
        {options.map((option) => (
          <option key={option.valeur} value={option.valeur}>
            {option.libelle}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ----------------------------------------------------------------- Onglets */

export function Onglets<T extends string>({
  items,
  valeur,
  onChange,
  libelle,
  style,
}: {
  items: { valeur: T; libelle: string }[];
  valeur: T;
  onChange: (valeur: T) => void;
  /**
   * Ce que ce groupe d'onglets commande.
   *
   * **Obligatoire dès qu'un écran en porte deux.** La composition d'une séance
   * en a deux — les étapes, et les filtres de la banque — et un lecteur d'écran
   * qui annonce « liste d'onglets » deux fois sans les distinguer ne dit rien
   * d'utile.
   */
  libelle?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      role="tablist"
      aria-label={libelle}
      style={{
        display: 'inline-flex',
        gap: 'var(--space-1)',
        background: 'var(--surface-sunken)',
        padding: 4,
        borderRadius: 'var(--radius-full)',
        flex: 'none',
        // Les onglets passent à la ligne plutôt que de pousser la page hors
        // de l'écran. Un défilement horizontal caché serait pire : on ne
        // devine pas qu'un onglet existe hors du cadre.
        maxWidth: '100%',
        flexWrap: 'wrap',
        ...style,
      }}
    >
      {items.map((item) => {
        const actif = item.valeur === valeur;
        return (
          <button
            key={item.valeur}
            type="button"
            role="tab"
            aria-selected={actif}
            onClick={() => onChange(item.valeur)}
            style={{
              border: 'none',
              cursor: 'pointer',
              padding: '8px 18px',
              borderRadius: 'var(--radius-full)',
              background: actif ? 'var(--surface-card)' : 'transparent',
              boxShadow: actif ? 'var(--shadow-card-sm)' : 'none',
              fontFamily: 'var(--font-sans)',
              fontWeight: 'var(--weight-semibold)',
              fontSize: 'var(--body-sm-size)',
              color: actif ? 'var(--text-heading)' : 'var(--text-secondary)',
              transition: 'var(--transition-base)',
              whiteSpace: 'nowrap',
            }}
          >
            {item.libelle}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------- micro-typographie */

export function Meta({
  children,
  className,
  style,
}: {
  children: ReactNode;
  /** Pour les règles de média : une bascule de mise en page n'est pas un style en ligne. */
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={className}
      style={{ fontSize: 'var(--body-sm-size)', color: 'var(--text-secondary)', ...style }}
    >
      {children}
    </span>
  );
}

export function Touche({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 20,
        height: 20,
        padding: '0 5px',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--surface-chip)',
        border: '1px solid var(--border-default)',
        fontSize: 11,
        fontWeight: 600,
        color: 'var(--text-secondary)',
        lineHeight: 1,
      }}
    >
      {children}
    </span>
  );
}

export function TitrePage({
  titre,
  sous,
  actions,
}: {
  titre: string;
  sous?: string;
  actions?: ReactNode;
}) {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: 'var(--space-5)',
        // Le titre et ses actions passent l'un sous l'autre quand la largeur
        // ne permet plus de les aligner. Sans cela, les boutons poussent la
        // page hors de l'écran au lieu de descendre.
        flexWrap: 'wrap',
      }}
    >
      <div style={{ flex: '1 1 260px', minWidth: 0 }}>
        <h1
          style={{
            margin: 0,
            fontFamily: 'var(--font-display)',
            fontWeight: 400,
            // Le titre suit la largeur disponible plutôt que de déborder.
            fontSize: 'clamp(26px, 4.4vw, 34px)',
            lineHeight: 1.12,
            color: 'var(--text-heading)',
            textWrap: 'pretty',
          }}
        >
          {titre}
        </h1>
        {sous && (
          <p
            style={{
              margin: '10px 0 0',
              fontSize: 'var(--body-md-size)',
              color: 'var(--text-secondary)',
              maxWidth: 620,
              textWrap: 'pretty',
            }}
          >
            {sous}
          </p>
        )}
      </div>
      {actions && (
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          {actions}
        </div>
      )}
    </header>
  );
}

export function TitreSection({ children, indice }: { children: ReactNode; indice?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 'var(--space-3)' }}>
      <h2
        style={{
          margin: 0,
          fontSize: 'var(--heading-sm-size)',
          fontWeight: 600,
          color: 'var(--text-heading)',
        }}
      >
        {children}
      </h2>
      {indice && <Meta>{indice}</Meta>}
    </div>
  );
}
