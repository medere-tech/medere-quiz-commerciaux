'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Champ } from '@/composants/ds/primitives';
import { cheminEditionQualite } from '@/lib/qualite/liste';

export const MESSAGE_CREATION_RESEAU =
  'Le questionnaire n’a pas pu être créé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

/**
 * « Nouveau questionnaire » (B1) : un titre, puis le brouillon de la première
 * édition (B3), où il se rédige.
 *
 * **Le serveur juge seul.** Un titre vide part tel quel : c'est le serveur qui
 * le refuse (422), avec son message général et celui du champ, que l'écran
 * affiche mot pour mot — une seule règle, au même endroit que pour les routes.
 * Un refus de configuration (409) s'affiche entier : son motif est fixe et ne
 * nomme ni variable ni adresse (`MESSAGE_GRAINE_REFUSEE`).
 *
 * **La garde est tenue hors du rendu**, comme celle de « Commencer » : deux
 * frappes d'Entrée dans la même tâche du navigateur passeraient avant que le
 * bouton soit redessiné, et créeraient deux questionnaires. Après un succès,
 * elle reste levée : la navigation est partie.
 */
export function NouveauQuestionnaire({ pleineLargeur = false }: { pleineLargeur?: boolean }) {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [titre, setTitre] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [erreurTitre, setErreurTitre] = useState<string | undefined>();
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  function ouvrir() {
    setTitre('');
    setRefus(null);
    setErreurTitre(undefined);
    setOuvert(true);
  }

  function fermer() {
    if (enCours) return;
    setOuvert(false);
  }

  async function creer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    setErreurTitre(undefined);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch('/api/qualite/questionnaires', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ titre }),
        signal: controleur.signal,
      });
      const corps = (await reponse.json().catch(() => ({}))) as {
        editionId?: unknown;
        erreur?: unknown;
        problemes?: unknown;
      };
      if (reponse.ok && typeof corps.editionId === 'string') {
        // La garde reste levée : la navigation est partie.
        routeur.push(cheminEditionQualite(corps.editionId));
        return;
      }
      setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_CREATION_RESEAU);
      if (Array.isArray(corps.problemes)) {
        const surLeTitre = corps.problemes.find(
          (probleme): probleme is { champ: string; message: string } =>
            typeof probleme === 'object' &&
            probleme !== null &&
            (probleme as { champ?: unknown }).champ === 'titre' &&
            typeof (probleme as { message?: unknown }).message === 'string',
        );
        setErreurTitre(surLeTitre?.message);
      }
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Création du questionnaire impossible', probleme);
      setRefus(MESSAGE_CREATION_RESEAU);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <>
      <Bouton
        taille="lg"
        pleineLargeur={pleineLargeur}
        onClick={ouvrir}
        iconeGauche={<Icone nom="plus" taille={16} />}
      >
        Nouveau questionnaire
      </Bouton>
      <Dialogue
        ouvert={ouvert}
        onFermer={fermer}
        fermetureBloquee={enCours}
        titre="Nouveau questionnaire"
        sousTitre="Vous pourrez le rédiger, le prévisualiser, puis le diffuser."
        actions={
          <>
            <Bouton taille="lg" variante="fantome" onClick={fermer} disabled={enCours}>
              Annuler
            </Bouton>
            <Bouton taille="lg" type="submit" form="nouveau-questionnaire" disabled={enCours}>
              {enCours ? 'Création…' : 'Créer et rédiger'}
            </Bouton>
          </>
        }
      >
        <form
          id="nouveau-questionnaire"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            void creer();
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 22 }}
        >
          <Champ
            label="Titre"
            value={titre}
            onChange={setTitre}
            erreur={erreurTitre}
            placeholder="Par exemple : Prévention des risques psychosociaux"
            autoFocus
            disabled={enCours}
          />
          {refus && <Avis compact>{refus}</Avis>}
        </form>
      </Dialogue>
    </>
  );
}
