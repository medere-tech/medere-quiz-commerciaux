import { Connexion } from '@/composants/parcours/Connexion';
import { CadreApercu } from '@/composants/qualite/apercu/ApercuEdition';
import { AccesQualiteRefuse } from '@/composants/qualite/AccesQualiteRefuse';
import { accesQualite } from '@/lib/serveur/acces-qualite';

/**
 * Le cadre de l'aperçu à la largeur d'un téléphone (B4) : une page vide, que
 * l'aperçu de l'éditeur charge dans un cadre de 375 px et à qui il envoie le
 * contenu du brouillon par message — même origine, même fenêtre parente. Les
 * règles de média du parcours y jugent la largeur du cadre, pas celle de
 * l'écran : c'est la raison d'être de cette page.
 *
 * **Hors de `/qualite`** pour ne pas porter la coquille de l'espace, mais
 * gardée comme lui : le claim `qualite`, et lui seul. Elle ne lit rien en base ;
 * ce qu'elle montre, c'est la fenêtre qui la porte qui le lui donne.
 */
export const dynamic = 'force-dynamic';

export default async function PageCadreApercu() {
  const acces = await accesQualite();
  if (acces.statut === 'anonyme') return <Connexion motif="anonyme" />;
  if (acces.statut === 'refuse') return <AccesQualiteRefuse />;
  return <CadreApercu />;
}
