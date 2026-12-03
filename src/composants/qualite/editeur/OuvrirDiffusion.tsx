'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Icone, type NomIcone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { sectionDuChamp } from '@/lib/qualite/editeur';
import { problemesAvantOuverture, type ContenuEdition, type ProblemeEdition } from '@/lib/questionnaires/modele';

/**
 * B5 · Ouvrir la diffusion (maquette 10, `q-qual-misc.jsx`, B5Confirm,
 * B5Missing, B5ConfirmMobile).
 *
 * **L'ouverture est irréversible : la confirmation dit exactement ce qui se
 * fige, et ce qui commence** (décision du 3 décembre 2026). Chaque ligne a été
 * vérifiée dans le code qui la tient :
 *
 * - le contenu figé, sous son empreinte (`ouvrirEdition`) ;
 * - la suppression refusée ensuite, de l'édition comme du questionnaire
 *   (`supprimerBrouillon`, `supprimerQuestionnaire`) ;
 * - le délai et le rappel, qui font partie du contenu ;
 * - l'effectif, recopié hors de l'empreinte, et modifiable (`modifierEffectif`) ;
 * - **ce qui ne part pas** : l'ouverture n'envoie rien aux salariés ;
 * - **ce qui commence** : le rapport d'état du lundi aux destinataires du
 *   questionnaire (`planifierRapports`), le rappel avant l'échéance
 *   (`planifierRappels`), et le mail de fin de chaque tentative.
 *
 * **On n'ouvre que ce qui est enregistré** : le serveur fige la version
 * enregistrée (`versionLue`). Avec des modifications en cours, le bouton
 * demande d'enregistrer d'abord. Ce qui manque se juge sur l'enregistré, par
 * la règle même du serveur (`problemesAvantOuverture`).
 */

const MESSAGE_RESEAU = 'La diffusion n’a pas pu être ouverte. Vérifiez votre connexion, puis réessayez.';

type Refus =
  | { genre: 'manques'; problemes: ProblemeEdition[]; titre: string }
  | { genre: 'message'; message: string; definitif: boolean };

const TITRE_MANQUES = 'L’édition ne peut pas être ouverte : corrigez d’abord ce qui manque.';

/**
 * Un seul dialogue pour toute la page, et autant de boutons qu'il en faut : la
 * barre du bureau et la rangée du téléphone. `montrerManques` sert aussi à
 * l'aperçu, qui refuse un brouillon incomplet par la même liste.
 */
export function useOuvrirDiffusion({
  editionId,
  numero,
  enregistre,
  version,
  modifie,
  bloque,
  destinataires,
  onAller,
}: {
  editionId: string;
  numero: number;
  /** Le contenu enregistré : celui que l'ouverture figera. */
  enregistre: ContenuEdition;
  version: number;
  /** Des modifications non enregistrées : on enregistre d'abord. */
  modifie: boolean;
  /** Un enregistrement en cours, un conflit, une copie à reprendre : pas d'ouverture. */
  bloque: boolean;
  destinataires: readonly string[] | null;
  onAller: (champ: string) => void;
}): {
  bouton: (taille: 'sm' | 'lg') => ReactNode;
  montrerManques: (problemes: ProblemeEdition[], titre: string) => void;
  dialogue: ReactNode;
} {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<Refus | null>(null);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  const manques = problemesAvantOuverture(enregistre);

  function demander() {
    setRefus(manques.length > 0 ? { genre: 'manques', problemes: manques, titre: TITRE_MANQUES } : null);
    setOuvert(true);
  }

  function montrerManques(problemes: ProblemeEdition[], titre: string) {
    setRefus({ genre: 'manques', problemes, titre });
    setOuvert(true);
  }

  function fermer() {
    if (enCours) return;
    setOuvert(false);
    setRefus(null);
  }

  async function ouvrir() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    const controle = new AbortController();
    abandon.current = controle;
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}/ouvrir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ versionLue: version }),
        signal: controle.signal,
      });
      if (reponse.ok) {
        // La page de l'édition, relue par le serveur, rend désormais l'écran « La diffusion est ouverte ».
        routeur.refresh();
        return;
      }
      const corps = (await reponse.json().catch(() => null)) as { erreur?: unknown; problemes?: unknown } | null;
      const message = typeof corps?.erreur === 'string' ? corps.erreur : `L’ouverture a été refusée (erreur ${reponse.status}).`;
      if (reponse.status === 422 && Array.isArray(corps?.problemes)) {
        setRefus({ genre: 'manques', problemes: corps.problemes as ProblemeEdition[], titre: message });
      } else {
        // Un conflit, une autre édition ouverte, un brouillon déjà ouvert : réessayer obtiendrait le même refus.
        setRefus({ genre: 'message', message, definitif: true });
      }
      demandee.current = false;
      setEnCours(false);
    } catch (erreur) {
      if (controle.signal.aborted) return;
      if (!(erreur instanceof TypeError)) throw erreur;
      setRefus({ genre: 'message', message: MESSAGE_RESEAU, definitif: false });
      demandee.current = false;
      setEnCours(false);
    }
  }

  const disponible = !modifie && !bloque;

  const bouton = (taille: 'sm' | 'lg') => (
    <Bouton taille={taille} disabled={!disponible} onClick={demander}>
      Ouvrir la diffusion
    </Bouton>
  );

  const dialogue =
      refus?.genre === 'manques' ? (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          largeur={660}
          pleinEcranEtroit
          titre={refus.titre}
          actions={
            <Bouton taille="lg" onClick={fermer}>
              Revenir à l’éditeur
            </Bouton>
          }
        >
          <ul className="ouverture-manques">
            {refus.problemes.map((probleme, rang) => (
              <li key={`${probleme.champ}-${rang}`}>
                <a
                  href="#"
                  className="ouverture-manque"
                  onClick={(evenement) => {
                    evenement.preventDefault();
                    fermer();
                    onAller(probleme.champ);
                  }}
                >
                  <Icone nom="alert" taille={16} couleur="#9E3232" />
                  <span className="ouverture-manque-texte">{probleme.message}</span>
                  <span className="ouverture-manque-section">{sectionDuChamp(probleme.champ)?.titre}</span>
                </a>
              </li>
            ))}
          </ul>
        </Dialogue>
      ) : (
        <Dialogue
          ouvert={ouvert}
          onFermer={fermer}
          largeur={600}
          pleinEcranEtroit
          fermetureBloquee={enCours}
          titre="Ouvrir la diffusion ?"
          sousTitre={`L’édition n° ${numero} devient accessible par son lien.`}
          actions={
            <>
              <Bouton taille="lg" variante="fantome" onClick={fermer} disabled={enCours}>
                Annuler
              </Bouton>
              <Bouton taille="lg" onClick={() => void ouvrir()} disabled={enCours || (refus?.genre === 'message' && refus.definitif)}>
                {enCours ? 'Ouverture…' : 'Ouvrir la diffusion'}
              </Bouton>
            </>
          }
        >
          <CeQuiSeFige contenu={enregistre} destinataires={destinataires} />
          {refus?.genre === 'message' && (
            <div className="ouverture-refus">
              <Avis compact titre={refus.definitif ? 'La diffusion n’a pas été ouverte' : undefined}>
                {refus.message}
              </Avis>
            </div>
          )}
        </Dialogue>
      );

  return { bouton, montrerManques, dialogue };
}

function Ligne({ icone, attenuee = false, children }: { icone: NomIcone; attenuee?: boolean; children: ReactNode }) {
  return (
    <li className={attenuee ? 'ouverture-ligne ouverture-ligne-attenuee' : 'ouverture-ligne'}>
      <Icone nom={icone} taille={16} />
      <span>{children}</span>
    </li>
  );
}

function jours(n: number): string {
  return n === 1 ? '1 jour' : `${n} jours`;
}

/** Le rapport du lundi, et à combien de personnes : la phrase dit le cas où il ne partirait à personne. */
export function phraseDuRapport(destinataires: readonly string[] | null): string {
  if (destinataires === null) {
    return 'Le rapport d’état part chaque lundi aux destinataires du questionnaire, mais leur liste est illisible : vérifiez-la sur la page du questionnaire.';
  }
  if (destinataires.length === 0) {
    return 'Le rapport d’état ne partira à personne le lundi : aucun destinataire n’est réglé sur la page du questionnaire.';
  }
  const qui = destinataires.length === 1 ? '1 destinataire' : `${destinataires.length} destinataires`;
  return `Le rapport d’état part chaque lundi à ${qui}.`;
}

/** Ce que l'ouverture fige, ce qu'elle n'envoie pas, et ce qu'elle met en route (FrozenNote, complétée). */
export function CeQuiSeFige({
  contenu,
  destinataires,
}: {
  contenu: ContenuEdition;
  destinataires: readonly string[] | null;
}) {
  const { delaiRattrapageJours: delai, rappelAvantEcheanceJours: rappel } = contenu;
  return (
    <div className="ouverture-note">
      <ul className="ouverture-lignes">
        <Ligne icone="lock">
          Tout le contenu sera figé : questions, plans, mails. Pour changer quoi que ce soit, il faudra une nouvelle édition.
        </Ligne>
        <Ligne icone="trash">
          L’édition ne pourra plus être supprimée, ni le questionnaire qui la porte : elle reste la trace de ce qui a
          été diffusé.
        </Ligne>
        {delai !== null && rappel !== null && (
          <Ligne icone="clock">
            Rattrapage : {jours(delai)} ; rappel {jours(rappel)} avant l’échéance.{' '}
            <b>Ces deux valeurs ne changeront plus pour cette édition.</b>
          </Ligne>
        )}
        <Ligne icone="users" attenuee>
          L’effectif déclaré, lui, restera modifiable dans les résultats.
        </Ligne>
      </ul>
      <ul className="ouverture-lignes">
        <Ligne icone="mail">
          <b>Aucun message n’est envoyé aux salariés.</b> C’est à vous de diffuser le lien de l’édition : vous pourrez
          le coller sur Slack pour informer l’équipe.
        </Ligne>
        <Ligne icone="chart">
          {phraseDuRapport(destinataires)} Chaque salarié reçoit un mail à la fin de chaque tentative, et un rappel
          avant l’échéance de son rattrapage.
        </Ligne>
      </ul>
    </div>
  );
}
