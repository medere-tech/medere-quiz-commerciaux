import type { Route } from 'next';

import type { Entree } from '@/composants/ds/Coquille';
import type { NomIcone } from '@/composants/ds/Icone';

/**
 * Les espaces de l'application, et les passages de l'un à l'autre.
 *
 * Quatre mondes : l'**entraînement** des commerciaux (`/`), le **back-office**
 * pédagogique (`/admin`), les **questionnaires** de tous les salariés
 * (`/questionnaires`) et l'**espace qualité** qui les rédige et en rend compte
 * (`/qualite`). Un passage — une bascule — mène d'un monde à un autre ;
 * il n'est jamais une section du monde où l'on est.
 *
 * **Une liste, et non plus une bascule.** Harry et Déthié ont plusieurs mondes
 * ouverts : une seule bascule ne suffisait plus. **Pour qui n'a que le claim
 * administrateur — Noémie —, les listes rendues sont exactement la bascule
 * d'avant**, et `tests/ecrans/coquille-noemie.test.tsx` compare le HTML de la
 * coquille à un instantané pris avant le changement.
 *
 * Ce module ne décide d'aucun accès. Les accès sont tenus par les gardes
 * serveur de chaque espace ; ici, on choisit seulement quels passages montrer.
 */

/** Passage vers un autre monde. */
export type Bascule = {
  route: Route;
  libelle: string;
  icone: NomIcone;
};

/** Ce que la session dit de la personne, et qui décide des passages et de l'atterrissage. */
export type Droits = {
  admin: boolean;
  qualite: boolean;
  /** `null` : pas encore connu (voir `Session.commercial`). */
  commercial: boolean | null;
};

/**
 * Le retour vers le back-office, depuis le parcours.
 *
 * Il vise `/admin/questions` et non `/admin`, qui n'est qu'une redirection :
 * une route préchargée doit être celle qui rend, pas celle qui renvoie.
 */
export const VERS_LE_BACK_OFFICE: Bascule = {
  route: '/admin/questions',
  libelle: 'Revenir au back-office',
  icone: 'pencil',
};

/**
 * Le passage vers le parcours, tel que Noémie le voit depuis le back-office.
 * `eye` plutôt que `play` : elle regarde ce que voient les commerciaux, elle
 * ne lance pas une série pour elle-même.
 */
export const VERS_LE_PARCOURS: Bascule = {
  route: '/',
  libelle: 'Voir le parcours',
  icone: 'eye',
};

/**
 * Depuis les questionnaires, vers l'entraînement. **Pas dans la maquette** :
 * un commercial y arrive par le lien de Justine, et « Quitter » le ramène à
 * l'accueil des questionnaires (A2) ; sans ce passage, il n'aurait aucun
 * chemin vers sa série du jour.
 */
export const VERS_L_ENTRAINEMENT: Bascule = {
  route: '/',
  libelle: 'Entraînement',
  icone: 'home',
};

/** Depuis les questionnaires, vers le back-office : le libellé de la maquette 10. */
export const VERS_LE_BACK_OFFICE_PEDAGOGIQUE: Bascule = {
  route: '/admin/questions',
  libelle: 'Back-office pédagogique',
  icone: 'pencil',
};

/**
 * Vers l'espace qualité (`/qualite`), pour qui porte le claim `qualite` :
 * depuis le back-office (Harry, Déthié) et depuis ses propres questionnaires
 * (Justine, qui y atterrit). Le libellé est celui du rail de la maquette 10.
 * `shield` : l'espace où se tiennent les preuves.
 */
export const VERS_L_ESPACE_QUALITE: Bascule = {
  route: '/qualite',
  libelle: 'Espace qualité',
  icone: 'shield',
};

/**
 * Les sections de l'entraînement, dans la coquille du parcours.
 *
 * Ici plutôt que dans `Coquille` : le layout du parcours est un composant
 * serveur, et un tableau exporté d'un module client ne lui parviendrait que
 * comme une référence, pas comme une valeur.
 *
 * Deux entrées y figuraient et ont été retirées. « Catalogue » ne correspondait
 * à aucune maquette. « Séries » renvoie à l'écran 01b, en attente d'un
 * arbitrage produit. Voir `docs/design-imports.md`, écran 01b.
 */
export const NAVIGATION_COMMERCIAL: Entree[] = [
  { libelle: 'Accueil', icone: 'home', chemin: '/', route: '/' },
  {
    libelle: 'À revoir',
    icone: 'refresh',
    chemin: '/a-revoir',
    route: '/a-revoir',
    compteur: 'ratees',
  },
  {
    libelle: 'Récompenses',
    icone: 'award',
    chemin: '/recompenses',
    route: '/recompenses',
  },
  { libelle: 'Session du jeudi', icone: 'users', chemin: '/session', route: '/session' },
];

export type Espace = 'entrainement' | 'backOffice' | 'questionnaires' | 'qualite';

/** Les passages à montrer à cette personne, depuis cet espace, dans cet ordre. */
export function basculesDe(droits: Droits, espace: Espace): Bascule[] {
  switch (espace) {
    case 'entrainement':
      return droits.admin ? [VERS_LE_BACK_OFFICE] : [];
    case 'backOffice':
      // Seuls les administrateurs y entrent : la garde du layout les a déjà filtrés.
      // Pour Noémie, administratrice seule, la liste reste exactement celle d'avant.
      return [VERS_LE_PARCOURS, ...(droits.qualite ? [VERS_L_ESPACE_QUALITE] : [])];
    case 'questionnaires':
      return [
        // `null` compte comme commercial, comme partout : ne jamais retirer à un
        // commercial le chemin de son entraînement faute d'annuaire lu.
        ...(droits.commercial !== false ? [VERS_L_ENTRAINEMENT] : []),
        ...(droits.qualite ? [VERS_L_ESPACE_QUALITE] : []),
        ...(droits.admin ? [VERS_LE_BACK_OFFICE_PEDAGOGIQUE] : []),
      ];
    case 'qualite':
      // Seule l'équipe qualité y entre. « Mes questionnaires » y est une section
      // (maquette 10), pas un passage : il ne figure pas ici.
      return [
        ...(droits.commercial !== false ? [VERS_L_ENTRAINEMENT] : []),
        ...(droits.admin ? [VERS_LE_BACK_OFFICE_PEDAGOGIQUE] : []),
      ];
  }
}

/**
 * Où arrive une personne qui vient de se connecter **depuis l'entrée
 * générique** (`/`), d'après ses claims (décision du 25 novembre 2026) :
 *
 * - commercial : son entraînement, comme avant ;
 * - administrateur : le back-office ;
 * - ni l'un ni l'autre : ses questionnaires.
 *
 * **Un commercial inconnu (`null`) reste sur l'entraînement**, qu'il soit
 * administrateur ou non : tant que l'annuaire n'a pas été lu, personne n'est
 * sorti de son parcours. Un administrateur connu pour ne pas être commercial
 * passe au back-office.
 *
 * Une connexion faite ailleurs — le lien d'une édition reçu par mail, une page
 * du back-office — ne passe pas par ici : on reste sur la page demandée.
 */
export function atterrissage(droits: Droits): Route {
  if (droits.commercial === true) return '/';
  if (droits.commercial === null) return '/';
  if (droits.admin) return '/admin/questions';
  return '/questionnaires';
}
