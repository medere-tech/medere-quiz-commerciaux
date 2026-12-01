'use client';

import { Avis } from '@/composants/ds/Avis';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { useLancementPartage } from '@/composants/questionnaires/LancementPartage';
import { MESSAGE_LANCEMENT_RESEAU } from '@/composants/questionnaires/lancer-tentative';

/**
 * « Refaire le quiz », à la fin d'un échec (A6) : l'échéance et l'action, sur
 * un fond doux — une proposition, jamais une alerte.
 *
 * La tentative se lance par `useLancerTentative`, le code même de
 * l'introduction (A2) : garde hors du rendu, refus du serveur affiché tel quel
 * et figé, panne de réseau qui laisse réessayer.
 *
 * `rappel` : au téléphone, la maquette répète le bouton seul après le plan de
 * consolidation, pour qui l'a lu jusqu'au bout. Il est masqué au bureau.
 *
 * **Les deux boutons partagent une seule garde** : ils lisent le lancement de
 * `LancementPartage`, posé une fois autour de l'écran. Une garde par bouton
 * laisserait passer une tape sur chacun — le second `/commencer`, retardé par
 * le conflit de transaction, peut arriver après la fin du premier et ouvrir
 * une seconde tentative (tâche 5). L'état et l'avis s'affichent sous le
 * bouton touché.
 */
export function RefaireLeQuiz({
  editionId,
  titre,
  detail,
  tentativeSuivante,
  rappel = false,
}: {
  editionId: string;
  titre: string;
  detail: string;
  tentativeSuivante: number;
  rappel?: boolean;
}) {
  const { lancer, origine, enCours, refus, panneReseau } = useLancementPartage(editionId);
  const ici = origine === (rappel ? 'rappel' : 'bloc');

  const bouton = (
    <Bouton
      taille="lg"
      disabled={enCours || refus !== null}
      onClick={() => void lancer(rappel ? 'rappel' : 'bloc')}
      iconeGauche={<Icone nom="refresh" taille={16} />}
      className="resultat-q-refaire-bouton"
    >
      Refaire le quiz
    </Bouton>
  );

  const suites = (
    <>
      {ici && enCours && <EtatEnregistrement etat="enCours" libelle={`Lancement de la tentative ${tentativeSuivante}…`} />}
      {ici && (refus || panneReseau) && (
        <Avis ton="neutre" compact>
          {refus ?? MESSAGE_LANCEMENT_RESEAU}
        </Avis>
      )}
    </>
  );

  if (rappel) {
    return (
      <div className="resultat-q-refaire-rappel">
        {bouton}
        {suites}
      </div>
    );
  }

  return (
    <div className="resultat-q-refaire">
      <div className="resultat-q-refaire-rangee">
        <span className="resultat-q-refaire-texte">
          <span className="resultat-q-refaire-titre">{titre}</span>
          <span className="resultat-q-refaire-detail">{detail}</span>
        </span>
        {bouton}
      </div>
      {suites}
    </div>
  );
}
