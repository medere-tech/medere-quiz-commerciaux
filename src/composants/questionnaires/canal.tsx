'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { createContext, useContext, type AnchorHTMLAttributes, type ReactNode } from 'react';

/**
 * Le canal des écrans du salarié (A2 à A8) : **le serveur, ou l'aperçu de la
 * qualité** (B4, décision du 3 décembre 2026).
 *
 * Hors aperçu, il n'y a pas de canal : chaque écran parle au serveur
 * (`/commencer`, `/reponse`, `/terminer`) et navigue par des liens, comme
 * avant. Dans l'aperçu, l'écran est **le même composant**, et ses quatre gestes
 * vont à une source en mémoire : rien n'est écrit, l'adresse ne bouge pas, et
 * le résultat se calcule par la règle même du serveur (`resultatDeLaFin`).
 *
 * Un écran ne se demande jamais s'il est dans l'aperçu, sauf pour **ne pas
 * dire** ce qui serait faux : « Réponse enregistrée » ne s'affiche pas quand
 * rien ne l'est (décision du 30 novembre 2026).
 */

/** Où mène un geste du parcours : l'écran de l'édition, une question, le récapitulatif, le résultat, l'accueil. */
export type Destination =
  | { ecran: 'edition' }
  | { ecran: 'passation'; question?: number }
  | { ecran: 'recapitulatif' }
  | { ecran: 'resultat' }
  | { ecran: 'accueil' };

export type CanalApercu = {
  /** Crée la tentative suivante, en mémoire. */
  commencer: () => void;
  /** Enregistre un choix, en mémoire : jamais d'échec, jamais d'attente. */
  repondre: (questionId: string, options: readonly string[]) => void;
  /** Termine la tentative en cours par la règle du serveur. */
  terminer: () => void;
  aller: (vers: Destination) => void;
  /** La question affichée, de 0 à N − 1 : l'aperçu la tient, l'adresse ne la porte pas. */
  question: number | null;
  /** Les commandes de l'aperçu, posées dans l'en-tête du mode focus. */
  commandes: ReactNode;
};

const Contexte = createContext<CanalApercu | null>(null);

export function FournisseurApercu({ canal, children }: { canal: CanalApercu; children: ReactNode }) {
  return <Contexte.Provider value={canal}>{children}</Contexte.Provider>;
}

/** Le canal de l'aperçu, ou `null` : le parcours réel. */
export function useApercu(): CanalApercu | null {
  return useContext(Contexte);
}

/** L'adresse réelle d'une destination. */
export function cheminDe(editionId: string, vers: Destination): Route {
  const edition = `/questionnaires/${encodeURIComponent(editionId)}`;
  switch (vers.ecran) {
    case 'accueil':
      return '/questionnaires' as Route;
    case 'edition':
      return edition as Route;
    case 'passation':
      return `${edition}/passation${vers.question === undefined ? '' : `?question=${vers.question + 1}`}` as Route;
    case 'recapitulatif':
      return `${edition}/recapitulatif` as Route;
    case 'resultat':
      return `${edition}/resultat` as Route;
  }
}

/**
 * Ce qu'un `Bouton` reçoit pour mener à une destination : un lien hors aperçu
 * (préchargé, ouvrable dans un onglet), un geste dans l'aperçu.
 */
export function useVers(editionId: string): (vers: Destination) => { href: Route } | { onClick: () => void } {
  const canal = useApercu();
  return (vers) => (canal ? { onClick: () => canal.aller(vers) } : { href: cheminDe(editionId, vers) });
}

/** Un lien du parcours : `<Link>` hors aperçu ; dans l'aperçu, une ancre qui change d'écran sans naviguer. */
export function LienParcours({
  editionId,
  vers,
  children,
  ...reste
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'> & {
  editionId: string;
  vers: Destination;
  children: ReactNode;
}) {
  const canal = useApercu();
  if (!canal) {
    return (
      <Link {...reste} href={cheminDe(editionId, vers)}>
        {children}
      </Link>
    );
  }
  return (
    <a
      {...reste}
      href="#"
      onClick={(evenement) => {
        evenement.preventDefault();
        canal.aller(vers);
      }}
    >
      {children}
    </a>
  );
}
