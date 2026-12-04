'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Bouton } from '@/composants/ds/primitives';
import { refusVers, type RefusArchivage } from '@/lib/qualite/liste';

export const MESSAGE_ARCHIVAGE_RESEAU =
  'Le questionnaire n’a pas été archivé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const MESSAGE_DESARCHIVAGE_RESEAU =
  'Le questionnaire n’a pas été désarchivé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const TEXTE_CONFIRMATION_ARCHIVAGE =
  'Il quitte la liste des questionnaires en cours, ne reçoit plus de nouvelle édition et ne déclenche plus ' +
  'aucun rapport d’état. Rien n’est effacé : ses éditions, leurs résultats et le journal restent consultables, ' +
  'et vous pourrez le désarchiver.';

export const TEXTE_ARCHIVE =
  'Il ne reçoit plus de nouvelle édition et ne déclenche plus aucun rapport d’état. Ses éditions et leurs ' +
  'résultats restent consultables.';

const adresse = (questionnaireId: string) =>
  `/api/qualite/questionnaires/${encodeURIComponent(questionnaireId)}/archive`;

/**
 * Le refus du serveur, lu dans sa réponse : son message, et l'édition en cause
 * quand il la porte — l'écran y mène, comme pour le refus annoncé.
 */
async function refusDe(reponse: Response, defaut: string): Promise<{ message: string; vers: RefusArchivage | null }> {
  const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown; edition?: unknown };
  const message = typeof corps.erreur === 'string' ? corps.erreur : defaut;
  const edition = corps.edition as { id?: unknown; numero?: unknown } | undefined;
  const vers =
    edition && typeof edition.id === 'string'
      ? refusVers(edition.id, typeof edition.numero === 'number' ? edition.numero : null, message)
      : null;
  return { message, vers };
}

/**
 * « Archiver le questionnaire » (B2). **La maquette ne dessine pas
 * l'archivage** : le geste est construit avec les composants du système,
 * comme « Supprimer le questionnaire » (décision du 1er décembre 2026 pour la
 * suppression, reprise ici).
 *
 * Deux dialogues, selon ce que la page sait déjà :
 *
 * - **une édition n'est pas close** (`refus`) : le dialogue le dit, et mène à
 *   cette édition. Il ne demande rien au serveur ;
 * - **sinon** : une confirmation, puis l'archivage. Le serveur rejuge
 *   (`archiverQuestionnaire`) : une édition ouverte entre-temps est refusée,
 *   et son refus mène à elle de la même façon.
 *
 * Après l'archivage, la page se relit : le bandeau « archivé » vient du
 * serveur.
 */
export function ArchiverQuestionnaire({
  questionnaireId,
  titre,
  refus,
}: {
  questionnaireId: string;
  titre: string;
  /** Pourquoi il ne s'archive pas encore (`refusDArchivage`), ou `null`. */
  refus: RefusArchivage | null;
}) {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refusServeur, setRefusServeur] = useState<{ message: string; vers: RefusArchivage | null } | null>(null);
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

  async function archiver() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefusServeur(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(adresse(questionnaireId), { method: 'POST', signal: controleur.signal });
      if (reponse.ok) {
        setOuvert(false);
        routeur.refresh();
      } else {
        setRefusServeur(await refusDe(reponse, MESSAGE_ARCHIVAGE_RESEAU));
      }
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Archivage du questionnaire impossible', probleme);
      setRefusServeur({ message: MESSAGE_ARCHIVAGE_RESEAU, vers: null });
    }
    setEnCours(false);
    demandee.current = false;
  }

  const fermerBouton = (
    <Bouton taille="lg" variante="secondaire" onClick={fermer}>
      Fermer
    </Bouton>
  );

  return (
    <>
      <Bouton taille="md" variante="fantome" onClick={ouvrir}>
        Archiver le questionnaire
      </Bouton>
      {refus !== null ? (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          largeur={540}
          titre="Ce questionnaire ne peut pas encore être archivé"
          sousTitre={refus.message}
          actions={
            <>
              {fermerBouton}
              <Bouton taille="lg" href={refus.route}>
                {refus.lien}
              </Bouton>
            </>
          }
        />
      ) : (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          fermetureBloquee={enCours}
          largeur={540}
          titre={`Archiver le questionnaire « ${titre} » ?`}
          sousTitre={TEXTE_CONFIRMATION_ARCHIVAGE}
          actions={
            refusServeur?.vers ? (
              <>
                {fermerBouton}
                <Bouton taille="lg" href={refusServeur.vers.route}>
                  {refusServeur.vers.lien}
                </Bouton>
              </>
            ) : (
              <>
                <Bouton taille="lg" variante="fantome" onClick={fermer} disabled={enCours}>
                  Annuler
                </Bouton>
                <Bouton taille="lg" onClick={() => void archiver()} disabled={enCours}>
                  {enCours ? 'Archivage…' : 'Archiver le questionnaire'}
                </Bouton>
              </>
            )
          }
        >
          {refusServeur && <Avis compact>{refusServeur.message}</Avis>}
        </Dialogue>
      )}
    </>
  );
}

/**
 * Le bandeau d'un questionnaire archivé (B2) : qui l'a archivé, quand, ce que
 * cela change, et « Désarchiver ». Le geste se défait sans confirmation : il
 * ne retire rien, et se refait d'un clic.
 */
export function BandeauArchive({ questionnaireId, phrase }: { questionnaireId: string; phrase: string }) {
  const routeur = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  async function desarchiver() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(adresse(questionnaireId), { method: 'DELETE', signal: controleur.signal });
      if (reponse.ok) {
        // La garde reste levée : la page se relit, et le bandeau disparaît avec elle.
        routeur.refresh();
        return;
      }
      setRefus((await refusDe(reponse, MESSAGE_DESARCHIVAGE_RESEAU)).message);
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Désarchivage du questionnaire impossible', probleme);
      setRefus(MESSAGE_DESARCHIVAGE_RESEAU);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <div className="qualite-q-archive">
      <Avis
        ton="info"
        titre="Ce questionnaire est archivé"
        action={
          <Bouton taille="md" variante="secondaire" onClick={() => void desarchiver()} disabled={enCours}>
            {enCours ? 'Désarchivage…' : 'Désarchiver'}
          </Bouton>
        }
      >
        {phrase} {TEXTE_ARCHIVE}
      </Avis>
      {refus && <Avis compact>{refus}</Avis>}
    </div>
  );
}
