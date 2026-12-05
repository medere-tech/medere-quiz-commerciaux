'use client';

import { Icone } from '@/composants/ds/Icone';
import { useCopie } from '@/composants/qualite/useCopie';

/**
 * Le lien de l'édition, dans l'en-tête de B6, **tant qu'elle est ouverte et
 * quel que soit le nombre de passations** (décision du 3 décembre 2026) : le
 * jour où un salarié dit « je n'ai rien reçu », Justine doit le retrouver sans
 * chercher. Discret, une ligne ; la grande carte (`CarteDiffusion`) ne sert que
 * tant que personne n'a commencé.
 */
export function LienEnTete({ lien }: { lien: string }) {
  const { etat, cible, copier, selectionner } = useCopie<HTMLSpanElement>();

  return (
    <span className="resultats-lien-edition">
      <span className="resultats-lien-edition-libelle">Lien de l’édition</span>
      <span ref={cible} className="resultats-lien-edition-adresse" onClick={selectionner}>
        {lien}
      </span>
      <button type="button" className="resultats-lien" onClick={() => void copier(lien)}>
        <Icone nom={etat === 'faite' ? 'check' : 'copy'} taille={14} couleur="currentColor" />
        {etat === 'faite' ? 'Lien copié' : 'Copier le lien'}
      </button>
      {etat === 'refusee' && (
        <span role="status" className="resultats-lien-edition-refus">
          Le navigateur n’a pas permis la copie : le lien est sélectionné, copiez-le au clavier.
        </span>
      )}
    </span>
  );
}
