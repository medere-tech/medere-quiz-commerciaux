'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte, ZoneDeTexte } from '@/composants/ds/primitives';
import type { LigneHistorique } from '@/lib/qualite/questionnaire';
import { adressesDeLaSaisie, saisieDesAdresses } from '@/lib/qualite/saisie-adresses';

export const MESSAGE_DESTINATAIRES_RESEAU =
  'Les destinataires n’ont pas été enregistrés : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const MESSAGE_DESTINATAIRES_ILLISIBLES =
  'La liste des destinataires est illisible. Le rapport d’état ne partira pas tant qu’elle n’est pas corrigée : ' +
  'saisissez-la de nouveau, puis enregistrez.';

/** Sous cette largeur, l'historique est replié tant qu'on n'y a pas touché (maquette B2, 375). */
const ETROIT = '(max-width: 719px)';

function suivreLaLargeur(prevenir: () => void): () => void {
  const requete = window.matchMedia(ETROIT);
  requete.addEventListener('change', prevenir);
  return () => requete.removeEventListener('change', prevenir);
}

/**
 * La fenêtre est-elle étroite ? Le serveur ne connaît pas la largeur : il rend
 * l'historique ouvert, et le navigateur le replie au téléphone dès l'hydratation.
 */
function useEtroit(): boolean {
  return useSyncExternalStore(
    suivreLaLargeur,
    () => window.matchMedia(ETROIT).matches,
    () => false,
  );
}

type Refus = { titre: string; surLeChamp: string | null };

/**
 * Les destinataires du rapport d'état d'un questionnaire (B2) : un réglage du
 * questionnaire, **qui ne donne aucun accès** — l'aide le dit.
 *
 * **Le serveur juge seul** (`modifierDestinatairesRapport`) : la saisie part
 * découpée en adresses, sans autre retouche (`adressesDeLaSaisie`), et le
 * refus s'affiche mot pour mot — son titre en avis, son motif sur le champ.
 * Une seule adresse refusée, et rien n'est écrit : la liste en place reste
 * celle d'avant, l'avis le dit, et la saisie fautive reste dans le champ pour
 * être corrigée.
 *
 * **Après un enregistrement, le champ montre la liste que rend le serveur**,
 * normalisée (casse, espaces, doublons), et la page se relit pour l'historique.
 *
 * Aucun nom de variable ni aucune adresse de serveur : le domaine affiché est
 * celui des adresses acceptées, `medere.fr`, que la page passe.
 */
export function DestinatairesRapport({
  questionnaireId,
  destinataires,
  historique,
  domaine,
}: {
  questionnaireId: string;
  destinataires: readonly string[] | null;
  historique: readonly LigneHistorique[] | null;
  domaine: string;
}) {
  const routeur = useRouter();
  const [saisie, setSaisie] = useState(() => (destinataires === null ? '' : saisieDesAdresses(destinataires)));
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<Refus | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  // `null` tant que la personne n'a pas choisi : la largeur décide.
  const [choixHistorique, setChoixHistorique] = useState<boolean | null>(null);
  const etroit = useEtroit();
  const historiqueOuvert = choixHistorique ?? !etroit;
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);
  const idHistorique = useId();

  useEffect(() => () => abandon.current?.abort(), []);

  async function enregistrer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    setEnregistre(false);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(
        `/api/qualite/questionnaires/${encodeURIComponent(questionnaireId)}/destinataires`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ adresses: adressesDeLaSaisie(saisie) }),
          signal: controleur.signal,
        },
      );
      const corps = (await reponse.json().catch(() => ({}))) as {
        destinatairesRapport?: unknown;
        erreur?: unknown;
        problemes?: unknown;
      };
      const liste = corps.destinatairesRapport;
      if (reponse.ok && Array.isArray(liste) && liste.every((adresse) => typeof adresse === 'string')) {
        setSaisie(saisieDesAdresses(liste));
        setEnregistre(true);
        routeur.refresh();
      } else {
        const probleme = Array.isArray(corps.problemes)
          ? corps.problemes.find(
              (p): p is { champ: string; message: string } =>
                typeof p === 'object' &&
                p !== null &&
                (p as { champ?: unknown }).champ === 'destinatairesRapport' &&
                typeof (p as { message?: unknown }).message === 'string',
            )
          : undefined;
        setRefus({
          titre: typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_DESTINATAIRES_RESEAU,
          surLeChamp: probleme?.message ?? null,
        });
      }
    } catch (probleme) {
      if (!controleur.signal.aborted) {
        console.error('Enregistrement des destinataires impossible', probleme);
        setRefus({ titre: MESSAGE_DESTINATAIRES_RESEAU, surLeChamp: null });
      }
    }
    if (controleur.signal.aborted) return;
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <Carte className="qualite-q-destinataires" rayon="var(--radius-xl)" rembourrage="var(--qualite-q-carte-rembourrage)">
      <h2 className="qualite-q-carte-titre">Destinataires du rapport d’état</h2>
      <p className="qualite-q-aide">
        Ces adresses reçoivent le rapport d’état de chaque édition, chaque lundi puis à la clôture. Cette liste ne
        donne aucun accès à l’espace qualité.
      </p>

      {destinataires === null && !enregistre && (
        <div className="qualite-q-avis">
          <Avis compact>{MESSAGE_DESTINATAIRES_ILLISIBLES}</Avis>
        </div>
      )}
      {refus && (
        <div className="qualite-q-avis">
          {refus.surLeChamp ? (
            <Avis compact titre={refus.titre}>
              La liste en place reste celle d’avant.
            </Avis>
          ) : (
            <Avis compact>{refus.titre}</Avis>
          )}
        </div>
      )}

      <form
        className="qualite-q-formulaire"
        onSubmit={(evenement) => {
          evenement.preventDefault();
          void enregistrer();
        }}
      >
        <ZoneDeTexte
          label="Adresses, une par ligne"
          value={saisie}
          onChange={(valeur) => {
            setSaisie(valeur);
            setEnregistre(false);
          }}
          lignes={Math.max(3, saisie.split('\n').length)}
          placeholder={`prenom.nom@${domaine}`}
          aide={`Seules les adresses du domaine ${domaine} sont acceptées.`}
          erreur={refus?.surLeChamp ?? undefined}
        />
        <div className="qualite-q-enregistrer">
          <Bouton type="submit" taille="md" disabled={enCours} className="qualite-q-bouton-enregistrer">
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </Bouton>
          {enregistre && (
            <span className="qualite-q-enregistre" role="status">
              <Icone nom="check" taille={14} epaisseur={2} />
              Liste enregistrée
            </span>
          )}
        </div>
      </form>

      <div className="qualite-q-historique">
        <button
          type="button"
          className="qualite-q-historique-bascule"
          aria-expanded={historiqueOuvert}
          aria-controls={idHistorique}
          onClick={() => setChoixHistorique(!historiqueOuvert)}
        >
          Historique des modifications
          <Icone nom={historiqueOuvert ? 'up' : 'chevronDown'} taille={16} couleur="var(--neutral-70)" />
        </button>
        <div id={idHistorique} hidden={!historiqueOuvert}>
          {historique === null ? (
            <p className="qualite-q-historique-vide">L’historique des modifications n’a pas pu être lu.</p>
          ) : historique.length === 0 ? (
            <p className="qualite-q-historique-vide">Jamais modifiée depuis la création du questionnaire.</p>
          ) : (
            <ol className="qualite-q-historique-liste">
              {historique.map((ligne, rang) => (
                <li key={rang} className="qualite-q-modification">
                  <span className="qualite-q-modification-entete">{ligne.entete}</span>
                  <span className="qualite-q-modification-avant">{ligne.avant}</span>
                  <span className="qualite-q-modification-apres">{ligne.apres}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Carte>
  );
}
