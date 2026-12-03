import { Icone, type NomIcone } from '@/composants/ds/Icone';

/**
 * Où en est un enregistrement : en cours, fait, en attente, en échec.
 *
 * **Discret, sauf en échec.** Il se lit d'un coin d'œil sous une question
 * (« Réponse enregistrée ») ou dans la barre de l'éditeur (« Modifications non
 * enregistrées ») ; seul l'échec prend du poids et la couleur des pannes.
 *
 * **Une icône fixe, jamais un indicateur qui tourne.** L'enregistrement dure une
 * fraction de seconde : une rotation clignoterait sans rien apprendre.
 *
 * **Sur une ligne, sauf sous 375 px** (3 décembre 2026) : à 360 — la largeur
 * de la plupart des Android —, « Modifications non enregistrées » passait sous
 * le bouton « Enregistrer » de la barre de l'éditeur. Le texte va alors à la
 * ligne plutôt que de raccourcir : il doit rester lisible (`systeme.css`).
 *
 * **Ne pas l'afficher là où rien n'est enregistré** — l'aperçu de l'éditeur
 * (décision du 30 novembre 2026) : il y mentirait.
 */

export type EtatDEnregistrement = 'enCours' | 'enregistre' | 'modifie' | 'erreur';

const APPARENCE: Record<EtatDEnregistrement, { icone: NomIcone; libelle: string; couleur: string }> = {
  enCours: { icone: 'refresh', libelle: 'Enregistrement…', couleur: 'var(--neutral-70)' },
  enregistre: { icone: 'check', libelle: 'Enregistré', couleur: 'var(--neutral-70)' },
  modifie: { icone: 'pencil', libelle: 'Modifications non enregistrées', couleur: 'var(--neutral-80)' },
  erreur: { icone: 'alert', libelle: 'Non enregistré', couleur: 'var(--status-danger-texte)' },
};

export function EtatEnregistrement({
  etat,
  libelle,
  taille = 13,
}: {
  etat: EtatDEnregistrement;
  /** Ce que l'écran dit à la place du libellé générique : « Réponse enregistrée », « Enregistré à 14 h 12 ». */
  libelle?: string;
  taille?: number;
}) {
  const apparence = APPARENCE[etat];
  return (
    <span
      role="status"
      className="etat-enregistrement"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        fontSize: taille,
        fontWeight: etat === 'erreur' ? 600 : 400,
        color: apparence.couleur,
      }}
    >
      <Icone nom={apparence.icone} taille={taille + 2} epaisseur={etat === 'enregistre' ? 2 : 1.7} />
      {libelle ?? apparence.libelle}
    </span>
  );
}
