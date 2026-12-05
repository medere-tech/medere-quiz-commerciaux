'use client';

import type { ReactNode } from 'react';

import { Icone } from '@/composants/ds/Icone';
import { Marque } from '@/composants/ds/Marque';
import { Jauge } from '@/composants/ds/parcours';
import { LienParcours, useApercu } from '@/composants/questionnaires/canal';

/**
 * L'en-tête du mode focus : la marque, le titre du questionnaire, et
 * « Quitter », qui ramène à l'accueil des questionnaires (A1). Rien d'autre :
 * pendant un questionnaire, la navigation n'a rien à faire à l'écran.
 *
 * Le titre complet, tronqué s'il ne tient pas (décision du 30 novembre 2026) ;
 * il disparaît à l'étroit, où il est déjà le titre de la page.
 *
 * **Pendant la passation (A3)**, une progression sobre — « Question 3 sur 12 »
 * et une jauge encre — remplace le titre, et l'écran fournit son propre
 * « Quitter » : il doit d'abord laisser partir les réponses en attente.
 *
 * **Dans l'aperçu de la qualité** (`useApercu`), l'en-tête porte les commandes
 * de l'aperçu à la place de son `aside`, et « Quitter » quitte l'aperçu.
 */
export function EnTeteFocus({
  titre,
  progression,
  quitter,
  aside,
}: {
  titre?: string;
  progression?: { position: number; total: number };
  /** Un « Quitter » qui fait autre chose que naviguer : celui de la passation. */
  quitter?: ReactNode;
  /** Avant « Quitter » : au récapitulatif (A4), « Toutes vos réponses sont enregistrées ». */
  aside?: ReactNode;
}) {
  const canal = useApercu();
  const cote = canal ? canal.commandes : aside;
  return (
    <header className="focus-q-entete">
      <Marque contexte="Questionnaires" />
      {progression ? (
        <span className="focus-q-progression">
          <span className="focus-q-progression-texte">
            Question {progression.position} <span className="focus-q-progression-sur">sur {progression.total}</span>
          </span>
          <span className="focus-q-progression-jauge" aria-hidden="true">
            <Jauge valeur={(progression.position / progression.total) * 100} hauteur={4} />
          </span>
        </span>
      ) : (
        titre && (
          <span className="focus-q-titre" title={titre}>
            {titre}
          </span>
        )
      )}
      {cote && <span className="focus-q-aside">{cote}</span>}
      {quitter ?? (
        <LienParcours editionId="" vers={{ ecran: 'accueil' }} className="focus-q-quitter">
          <Icone nom="close" taille={16} />
          Quitter
        </LienParcours>
      )}
    </header>
  );
}
