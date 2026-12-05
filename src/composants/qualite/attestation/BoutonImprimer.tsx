'use client';

import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';

/**
 * « Imprimer » : la boîte d'impression du navigateur, d'où l'on imprime ou
 * l'on enregistre en PDF. Rien d'autre ne se passe au clic : l'affichage de
 * l'attestation est déjà journalisé, pas chaque impression (décision du
 * 30 novembre 2026).
 */
export function BoutonImprimer() {
  return (
    <Bouton
      taille="lg"
      onClick={() => window.print()}
      iconeGauche={<Icone nom="printer" taille={16} couleur="currentColor" />}
    >
      Imprimer
    </Bouton>
  );
}
