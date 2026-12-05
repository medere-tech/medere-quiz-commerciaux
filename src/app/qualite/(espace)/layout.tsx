import type { ReactNode } from 'react';

import { Connexion } from '@/composants/parcours/Connexion';
import { CoquilleQuestionnaires, type EntreeQuestionnaires } from '@/composants/questionnaires/CoquilleQuestionnaires';
import { AccesQualiteRefuse } from '@/composants/qualite/AccesQualiteRefuse';
import { basculesDe } from '@/lib/navigation/espaces';
import { accesQualite } from '@/lib/serveur/acces-qualite';

/**
 * L'espace qualité : la porte, puis la coquille horizontale des questionnaires.
 *
 * **Le claim `qualite`, et lui seul** (`accesQualite`). Une session
 * administratrice sans lui — Noémie — reçoit l'écran de refus, jamais la
 * coquille ni la page : c'est ici que se joue la séparation entre le
 * back-office pédagogique et les résultats d'un questionnaire sur les
 * violences sexistes.
 *
 * **Mais cette garde est un écran, pas une barrière.** Une disposition qui
 * remplace ses enfants ne les empêche ni de s'exécuter ni d'entrer dans la
 * charge RSC, et elle ne se rejoue pas d'une page de l'espace à l'autre (Next
 * 16, guide « Authentication », « Layouts and auth checks »). Chaque page
 * appelle donc `accesQualite()` elle aussi, avant toute lecture ; et chaque
 * lecture passe par `exigerQualite()` (questionnaires.ts).
 *
 * **Pas de `GardeNavigateur`**, comme pour l'accueil des questionnaires : tout
 * vient du serveur, aucun SDK Firebase n'est chargé.
 */
export const dynamic = 'force-dynamic';

const ENTREES: EntreeQuestionnaires[] = [
  { libelle: 'Questionnaires', route: '/qualite', chemin: '/qualite' },
  // Les questionnaires de la personne, comme salariée : une section de la maquette 10.
  { libelle: 'Mes questionnaires', route: '/questionnaires', chemin: '/questionnaires' },
];

export default async function DispositionQualite({ children }: { children: ReactNode }) {
  const acces = await accesQualite();
  if (acces.statut === 'anonyme') return <Connexion motif="anonyme" />;
  if (acces.statut === 'refuse') return <AccesQualiteRefuse />;

  const { session } = acces;
  return (
    <CoquilleQuestionnaires
      nom={session.nom || session.email}
      entrees={ENTREES}
      bascules={basculesDe(session, 'qualite')}
      contexte="Espace qualité"
    >
      {children}
    </CoquilleQuestionnaires>
  );
}
