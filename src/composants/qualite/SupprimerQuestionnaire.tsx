'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';

export const MESSAGE_SUPPRESSION_QUESTIONNAIRE_RESEAU =
  'Le questionnaire n’a pas été supprimé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

/**
 * « Supprimer le questionnaire » (B2) : **le seul geste irréversible de la
 * page**, et il n'est permis que si aucune édition n'a jamais été ouverte.
 *
 * Deux dialogues, selon ce que la page sait déjà :
 *
 * - **une édition a été ouverte** (`refus`) : le dialogue dit pourquoi le
 *   questionnaire ne se supprime pas, nombre d'éditions compris, et n'offre
 *   que « Fermer » — **aucun contournement**. Il ne demande rien au serveur ;
 * - **sinon** : une confirmation, puis la suppression. Le serveur rejuge
 *   (`supprimerQuestionnaire`) : une ouverture survenue entre-temps est
 *   refusée, et son refus s'affiche tel quel.
 *
 * Après la suppression, la page n'existe plus : retour à la liste, par
 * `replace`, pour que « Précédent » ne ramène pas sur une page disparue.
 */
export function SupprimerQuestionnaire({
  questionnaireId,
  titre,
  refus,
}: {
  questionnaireId: string;
  titre: string;
  /** Pourquoi il ne se supprime pas (`raisonSuppressionRefusee`), ou `null`. */
  refus: string | null;
}) {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refusServeur, setRefusServeur] = useState<string | null>(null);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  function ouvrir() {
    setRefusServeur(null);
    setOuvert(true);
  }

  function fermer() {
    if (enCours) return;
    setOuvert(false);
  }

  async function supprimer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefusServeur(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/questionnaires/${encodeURIComponent(questionnaireId)}`, {
        method: 'DELETE',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        // La garde reste levée : la navigation est partie.
        routeur.replace('/qualite' as Route);
        routeur.refresh();
        return;
      }
      const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
      setRefusServeur(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_SUPPRESSION_QUESTIONNAIRE_RESEAU);
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Suppression du questionnaire impossible', probleme);
      setRefusServeur(MESSAGE_SUPPRESSION_QUESTIONNAIRE_RESEAU);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <>
      <Bouton taille="md" variante="fantome" onClick={ouvrir} iconeGauche={<Icone nom="trash" taille={16} />}>
        Supprimer le questionnaire
      </Bouton>
      {refus !== null ? (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          largeur={540}
          titre="Ce questionnaire ne peut pas être supprimé"
          sousTitre={refus}
          actions={
            <Bouton taille="lg" variante="secondaire" onClick={fermer}>
              Fermer
            </Bouton>
          }
        />
      ) : (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          fermetureBloquee={enCours}
          largeur={540}
          titre={`Supprimer le questionnaire « ${titre} » ?`}
          sousTitre="Aucune de ses éditions n’a été ouverte : personne ne l’a vu. Ses brouillons seront perdus, et cette suppression ne se défait pas."
          actions={
            <>
              <Bouton taille="lg" variante="fantome" onClick={fermer} disabled={enCours}>
                Annuler
              </Bouton>
              <Bouton taille="lg" onClick={() => void supprimer()} disabled={enCours}>
                {enCours ? 'Suppression…' : 'Supprimer le questionnaire'}
              </Bouton>
            </>
          }
        >
          {refusServeur && <Avis compact>{refusServeur}</Avis>}
        </Dialogue>
      )}
    </>
  );
}
