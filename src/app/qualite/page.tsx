import { ListeQuestionnaires } from '@/composants/qualite/ListeQuestionnaires';
import { ligneQuestionnaire } from '@/lib/qualite/liste';
import { accesQualite } from '@/lib/serveur/acces-qualite';
import { listerQuestionnaires } from '@/lib/serveur/questionnaires';

/**
 * B1 · La liste des questionnaires.
 *
 * **L'accès se juge ici aussi**, avant toute lecture, et pas seulement dans la
 * disposition : elle ne retient pas la page (voir `layout.tsx`). Sans l'accès,
 * rien n'est lu et rien n'est rendu — l'écran de refus est celui de la
 * disposition.
 *
 * Le navigateur ne reçoit que les lignes : ni les destinataires du rapport
 * d'état, ni leur historique, que `listerQuestionnaires` rend aussi.
 */
export const dynamic = 'force-dynamic';

export default async function PageQualite() {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return null;

  const questionnaires = await listerQuestionnaires();
  return <ListeQuestionnaires lignes={questionnaires.map(ligneQuestionnaire)} />;
}
