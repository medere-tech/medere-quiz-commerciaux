import type { Route } from 'next';

import { Bouton, Carte, Meta } from '@/composants/ds/primitives';
import { EtatVide } from '@/composants/ds/etats';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { ligneAccueil, pluriel, type EditionALAccueil } from '@/lib/questionnaires/presentation';

/**
 * A1 · L'accueil des questionnaires : ce que le salarié a à faire.
 *
 * Une carte par édition ouverte, la plus récemment ouverte d'abord. Chaque
 * carte dit l'état de la personne et propose une action ; une seule est
 * principale à l'écran, celle de ce qui reste à commencer.
 *
 * **Une carte n'est pas un lien.** L'action est le bouton : une carte entière
 * cliquable autour d'un bouton ferait deux cibles imbriquées, que le clavier et
 * le lecteur d'écran rendent mal.
 */

export function EnTeteAccueil() {
  return (
    <div>
      <h1 className="accueil-q-titre">Vos questionnaires</h1>
      <p className="accueil-q-sous-titre">
        L&apos;équipe qualité vous les adresse par mail. Vous y répondez à votre rythme.
      </p>
    </div>
  );
}

export function AccueilQuestionnaires({
  editions,
  maintenantMs,
}: {
  editions: readonly EditionALAccueil[];
  /** L'instant du rendu serveur : les dates disent l'année seulement si ce n'est pas la sienne. */
  maintenantMs: number;
}) {
  return (
    <div className="page-questionnaires">
      <EnTeteAccueil />
      <div className="accueil-q-liste">
        {editions.length === 0 ? (
          <EtatVide
            picto="enveloppe"
            titre="Aucun questionnaire ne vous attend"
            texte="Quand l'équipe qualité en diffusera un, vous recevrez son lien par mail."
          />
        ) : (
          editions.map((edition) => <CarteEdition key={edition.editionId} edition={edition} maintenantMs={maintenantMs} />)
        )}
      </div>
    </div>
  );
}

function CarteEdition({ edition, maintenantMs }: { edition: EditionALAccueil; maintenantMs: number }) {
  const ligne = ligneAccueil(edition, maintenantMs);
  const questions = pluriel(edition.total, 'question');

  return (
    <Carte
      className="carte-edition"
      rayon="var(--radius-xl)"
      rembourrage="var(--carte-edition-rembourrage)"
      elevation={ligne.variante === 'primaire' ? 'carte' : 'petite'}
    >
      <span className="carte-edition-texte">
        <h2 className="carte-edition-titre">{edition.titre}</h2>
        <span className="carte-edition-etat">
          <EtiquetteQuestionnaire ton={ligne.ton} passeALaLigne>
            {ligne.etiquette}
          </EtiquetteQuestionnaire>
          <Meta style={{ fontSize: 13 }}>
            {ligne.precision ? `${questions}, ${minusculeInitiale(ligne.precision)}` : questions}
          </Meta>
        </span>
      </span>
      <Bouton
        // A2, livré à la tâche 4. Même écriture que les autres routes dynamiques du dépôt.
        href={`/questionnaires/${edition.editionId}` as Route}
        taille="lg"
        variante={ligne.variante}
        className={`carte-edition-action carte-edition-action-${ligne.variante}`}
      >
        {ligne.action}
      </Bouton>
    </Carte>
  );
}

/** « Tentative 2, … » devient « 15 questions, tentative 2, … » : une phrase, pas deux. */
function minusculeInitiale(texte: string): string {
  return texte.charAt(0).toLocaleLowerCase('fr-FR') + texte.slice(1);
}
