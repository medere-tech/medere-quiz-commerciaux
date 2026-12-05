/**
 * Les jetons locaux du registre des questionnaires.
 *
 * **Locaux, nommés, et jamais en valeur brute dans un composant** (décision du
 * 30 novembre 2026). Les maquettes des questionnaires emploient deux couleurs
 * que le système de design ne publie pas : elles vivent ici, et nulle part
 * ailleurs, en attendant que Claude Design dise si elles entrent au système ou
 * sont remplacées. Voir le README, « Les deux couleurs des questionnaires ».
 *
 * Les autres valeurs de ce module ne sont pas hors système : ce sont des
 * teintes pâles dérivées d'un jeton (`--accent-primary`, `--status-warning`),
 * écrites en rgba comme les tons d'`EtiquetteStatut`. Elles sont nommées ici
 * pour que chaque composant du registre dise la même chose avec la même
 * valeur.
 */
export const JETONS_QUESTIONNAIRES = {
  /**
   * **Hors système, en attente de décision.** Le texte posé sur le teal pâle :
   * étiquettes « Ouverte », « En cours », la justesse dans la correction. Un
   * teal plus sombre que `--accent-primary` (#006e90) et que son survol
   * (#005271) : `#005A75`.
   */
  texteAccent: '#005A75',
  /** Le teal pâle des étiquettes, dérivé de `--accent-primary`. */
  fondAccent: 'rgba(0, 110, 144, 0.12)',
  /** Le sable : un plan remis, un rattrapage, un délai dépassé. Dérivé de `--status-warning`. */
  fondSable: 'rgba(254, 202, 69, 0.34)',
  /** Le fond d'une question sans réponse au récapitulatif (A4), dérivé de `--status-warning`. */
  fondSansReponse: 'rgba(254, 202, 69, 0.16)',
  /**
   * **Hors système, en attente de décision.** La bordure d'une question sans
   * réponse au récapitulatif (A4) : un ocre, `#D6A41E` à 50 %, qu'aucun jeton
   * ne donne.
   */
  bordureSansReponse: 'rgba(214, 164, 30, 0.5)',
} as const;
