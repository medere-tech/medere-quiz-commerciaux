'use client';

import { Avis } from '@/composants/ds/Avis';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { MESSAGE_LANCEMENT_RESEAU, useLancerTentative } from '@/composants/questionnaires/lancer-tentative';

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
  const { lancer, enCours, refus, panneReseau } = useLancerTentative(editionId);

  const bouton = (
    <Bouton
      taille="lg"
      disabled={enCours || refus !== null}
      onClick={() => void lancer()}
      iconeGauche={<Icone nom="refresh" taille={16} />}
      className="resultat-q-refaire-bouton"
    >
      Refaire le quiz
    </Bouton>
  );

  const suites = (
    <>
      {enCours && <EtatEnregistrement etat="enCours" libelle={`Lancement de la tentative ${tentativeSuivante}…`} />}
      {(refus || panneReseau) && (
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
