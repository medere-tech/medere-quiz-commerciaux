'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { cheminEditionQualite } from '@/lib/qualite/liste';
import type { LigneEdition } from '@/lib/qualite/questionnaire';

export const MESSAGE_NOUVELLE_EDITION_RESEAU =
  'La nouvelle édition n’a pas pu être créée : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const MESSAGE_SUPPRESSION_BROUILLON_RESEAU =
  'Le brouillon n’a pas été supprimé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

/** Le refus d'un serveur qui a répondu, ou le message réseau s'il n'a rien dit de lisible. */
async function refusDe(reponse: Response, defaut: string): Promise<string> {
  const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
  return typeof corps.erreur === 'string' ? corps.erreur : defaut;
}

/**
 * Les éditions d'un questionnaire (B2), de la plus récente à la plus
 * ancienne, avec « Nouvelle édition » et la suppression d'un brouillon.
 *
 * **« Nouvelle édition » copie la plus récente** côté serveur
 * (`nouvelleEdition`) — contenu, seuil, plans, mails, délai et rappel — puis
 * mène à son brouillon (B3), comme « Nouveau questionnaire ». Le brouillon ne
 * dit pas de quelle édition il est la copie (décision du 30 novembre 2026).
 *
 * **Les gardes sont tenues hors du rendu**, comme celle de la création : deux
 * clics dans la même tâche du navigateur passeraient avant que le bouton soit
 * redessiné, et créeraient deux brouillons.
 *
 * Après une suppression, la page se relit (`router.refresh`) : la liste vient
 * du serveur, et c'est elle qui fait foi.
 */
export function EditionsQuestionnaire({
  questionnaireId,
  editions,
  archive = false,
}: {
  questionnaireId: string;
  editions: readonly LigneEdition[];
  /** Archivé : « Nouvelle édition » n'est pas offerte — le serveur la refuserait, et le bandeau dit pourquoi. */
  archive?: boolean;
}) {
  const routeur = useRouter();
  const [creation, setCreation] = useState(false);
  const [refusCreation, setRefusCreation] = useState<string | null>(null);
  const creationDemandee = useRef(false);

  const [aSupprimer, setASupprimer] = useState<LigneEdition | null>(null);
  const [suppression, setSuppression] = useState(false);
  const [refusSuppression, setRefusSuppression] = useState<string | null>(null);
  const suppressionDemandee = useRef(false);

  const abandon = useRef<AbortController | null>(null);
  useEffect(() => () => abandon.current?.abort(), []);

  async function nouvelle() {
    if (creationDemandee.current) return;
    creationDemandee.current = true;
    setCreation(true);
    setRefusCreation(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/questionnaires/${encodeURIComponent(questionnaireId)}/editions`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        const corps = (await reponse.json().catch(() => ({}))) as { editionId?: unknown };
        if (typeof corps.editionId === 'string') {
          // La garde reste levée : la navigation est partie.
          routeur.push(cheminEditionQualite(corps.editionId));
          return;
        }
        setRefusCreation(MESSAGE_NOUVELLE_EDITION_RESEAU);
      } else {
        setRefusCreation(await refusDe(reponse, MESSAGE_NOUVELLE_EDITION_RESEAU));
      }
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Nouvelle édition impossible', probleme);
      setRefusCreation(MESSAGE_NOUVELLE_EDITION_RESEAU);
    }
    setCreation(false);
    creationDemandee.current = false;
  }

  function demanderSuppression(edition: LigneEdition) {
    setRefusSuppression(null);
    setASupprimer(edition);
  }

  function fermerSuppression() {
    if (suppression) return;
    setASupprimer(null);
  }

  async function supprimer() {
    if (!aSupprimer || suppressionDemandee.current) return;
    suppressionDemandee.current = true;
    setSuppression(true);
    setRefusSuppression(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(aSupprimer.id)}`, {
        method: 'DELETE',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        setASupprimer(null);
        routeur.refresh();
      } else {
        setRefusSuppression(await refusDe(reponse, MESSAGE_SUPPRESSION_BROUILLON_RESEAU));
      }
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Suppression du brouillon impossible', probleme);
      setRefusSuppression(MESSAGE_SUPPRESSION_BROUILLON_RESEAU);
    }
    setSuppression(false);
    suppressionDemandee.current = false;
  }

  const bouton = (pleineLargeur: boolean) => (
    <Bouton
      taille={pleineLargeur ? 'lg' : 'sm'}
      variante="secondaire"
      pleineLargeur={pleineLargeur}
      onClick={() => void nouvelle()}
      disabled={creation}
      iconeGauche={<Icone nom="copy" taille={pleineLargeur ? 16 : 15} />}
      className={pleineLargeur ? 'qualite-q-action-etroite' : 'qualite-q-action-large'}
    >
      {creation ? 'Création…' : 'Nouvelle édition'}
    </Bouton>
  );

  return (
    <section className="qualite-q-editions" aria-labelledby="titre-editions">
      <div className="qualite-q-section-titre">
        <h2 id="titre-editions">Éditions</h2>
        <span className="qualite-q-indice">de la plus récente à la plus ancienne</span>
        {!archive && <span className="qualite-q-section-action">{bouton(false)}</span>}
      </div>
      {!archive && bouton(true)}
      {refusCreation && (
        <div className="qualite-q-avis">
          <Avis compact>{refusCreation}</Avis>
        </div>
      )}

      {editions.length === 0 ? (
        <p className="qualite-q-vide">
          Ce questionnaire n’a plus d’édition. « Nouvelle édition » en crée une, vide, à rédiger.
        </p>
      ) : (
        <ul className="qualite-q-liste-editions" aria-label="Éditions">
          {editions.map((edition) => (
            <li key={edition.id} className="qualite-edition">
              <span className="qualite-edition-nom">
                <span className="qualite-edition-numero">{edition.nom}</span>
                <EtiquetteQuestionnaire ton={edition.ton}>{edition.libelle}</EtiquetteQuestionnaire>
              </span>
              <span className="qualite-edition-dates">{edition.dates}</span>
              {edition.termines !== null && <span className="qualite-edition-termines">{edition.termines}</span>}
              <span className="qualite-edition-actions">
                {edition.supprimable && (
                  <Bouton
                    taille="sm"
                    variante="fantome"
                    onClick={() => demanderSuppression(edition)}
                    iconeGauche={<Icone nom="trash" taille={15} />}
                    aria-label={`Supprimer le brouillon de l’édition n° ${edition.numero}`}
                  >
                    Supprimer
                  </Bouton>
                )}
                <Bouton
                  taille="sm"
                  variante={edition.supprimable ? 'primaire' : 'secondaire'}
                  href={edition.action.route}
                >
                  {edition.action.libelle}
                </Bouton>
              </span>
            </li>
          ))}
        </ul>
      )}

      <Dialogue
        ouvert={aSupprimer !== null}
        onFermer={fermerSuppression}
        fermetureBloquee={suppression}
        largeur={540}
        titre={aSupprimer ? `Supprimer le brouillon de l’édition n° ${aSupprimer.numero} ?` : ''}
        sousTitre="Elle n’a jamais été ouverte : personne ne l’a vue. Son contenu sera perdu."
        actions={
          <>
            <Bouton taille="lg" variante="fantome" onClick={fermerSuppression} disabled={suppression}>
              Annuler
            </Bouton>
            <Bouton taille="lg" onClick={() => void supprimer()} disabled={suppression}>
              {suppression ? 'Suppression…' : 'Supprimer le brouillon'}
            </Bouton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Avis ton="info" compact>
            Une édition ouverte ou close ne se supprime pas : elle est la trace de ce qui a été diffusé.
          </Avis>
          {refusSuppression && <Avis compact>{refusSuppression}</Avis>}
        </div>
      </Dialogue>
    </section>
  );
}
