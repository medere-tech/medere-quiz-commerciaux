'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { ConsigneReponses, GroupeDeReponses } from '@/composants/ds/parcours';
import { Bouton } from '@/composants/ds/primitives';
import { cheminDe, useApercu, useVers, type Destination } from '@/composants/questionnaires/canal';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { useReservePied } from '@/composants/questionnaires/reserve-pied';
import { OptionQuestionnaire } from '@/composants/questionnaires/OptionQuestionnaire';
import { TuilesVraiFaux } from '@/composants/questionnaires/TuilesVraiFaux';
import { entierBorne, useParametresUrl } from '@/lib/navigation/parametres-url';

/**
 * A3 · Répondre, une question par écran.
 *
 * **Aucune correction en cours de route.** Le navigateur ne reçoit des
 * questions que ce que le salarié lit — intitulé, mise en situation, énoncé,
 * options (`QuestionPosee`) — et l'enregistrement d'une réponse ne rend rien
 * (204). Rien ici ne peut dire ce qui est juste : l'écran ne le sait pas.
 *
 * **Chaque choix s'enregistre au fil de l'eau, une écriture en vol au plus.**
 * Les choix en attente se fusionnent par question — le dernier l'emporte — et
 * partent l'un après l'autre : deux réponses à la même question ne se croisent
 * jamais sur le réseau, et l'ordre d'arrivée est celui des choix.
 *
 * **Une réponse donnée ne se perd pas.** « Quitter » et « Suivante » sur la
 * dernière question attendent que la file soit vide avant de naviguer ; le
 * signal d'abandon ne coupe donc, au démontage, que ce qui n'a plus d'écran
 * pour le dire. Fermer l'onglet pendant un envoi demande confirmation au
 * navigateur.
 *
 * **Une panne de réseau garde la sélection**, et « Réessayer » la renvoie. Un
 * refus du serveur s'affiche tel quel ; s'il dit que la tentative ne se
 * modifie plus, l'écran se fige et propose le retour au questionnaire.
 *
 * **Dans l'aperçu de la qualité** (`useApercu`), un choix part en mémoire, la
 * question courante est tenue par l'aperçu, et « Réponse enregistrée » ne
 * s'affiche jamais : rien ne l'est.
 */

export type QuestionPassation = {
  id: string;
  type: 'vf' | 'choixUnique' | 'choixMultiple';
  intitule?: string;
  contexte?: string;
  enonce: string;
  options: readonly { id: string; libelle: string }[];
};

type EtatReponse = 'enCours' | 'enregistre' | 'erreur';

const MESSAGE_RESEAU = 'Votre réponse n’a pas été enregistrée. Vérifiez votre connexion, puis réessayez.';
const MARQUEURS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function Passation({
  editionId,
  questions,
  reponsesInitiales,
  positionDepart,
}: {
  editionId: string;
  questions: readonly QuestionPassation[];
  reponsesInitiales: Readonly<Record<string, readonly string[]>>;
  /** La question où reprendre, à partir de 0 : la première sans réponse. */
  positionDepart: number;
}) {
  const routeur = useRouter();
  const canal = useApercu();
  const vers = useVers(editionId);
  const { valeurs, definir } = useParametresUrl({ question: '' });
  const total = questions.length;
  // La question de départ, figée à l'arrivée : le serveur la fixe une fois ; l'aperçu, qui
  // relit les réponses à chaque choix, la ferait glisser à la suivante dès la première réponse.
  const [questionDeDepart] = useState(positionDepart);
  // L'adresse dit la question (1 à N) ; sans elle, la première sans réponse. Dans l'aperçu, c'est lui.
  const position = canal
    ? (canal.question ?? questionDeDepart)
    : valeurs.question
      ? entierBorne(valeurs.question, positionDepart + 1, 1) - 1
      : positionDepart;
  const index = Math.min(Math.max(position, 0), total - 1);
  const question = questions[index];

  const [reponses, setReponses] = useState<Record<string, readonly string[]>>(() => ({ ...reponsesInitiales }));
  /*
   * La sélection courante, tenue hors du rendu : deux clics rapprochés sur un QCM
   * partent l'un de l'autre, pas de l'écran d'avant. Mesuré au navigateur : quatre
   * clics dans la même tâche, chacun lisant l'état du dernier rendu, ne gardaient
   * que le dernier coché.
   */
  const courantes = useRef<Record<string, readonly string[]>>({ ...reponsesInitiales });
  const [etats, setEtats] = useState<Record<string, EtatReponse>>({});
  const [refus, setRefus] = useState<{ message: string; fige: boolean } | null>(null);
  const [depart, setDepart] = useState(false);

  // La file des choix à envoyer, par question, et l'écriture en vol.
  const file = useRef(new Map<string, readonly string[]>());
  const enVol = useRef<AbortController | null>(null);
  const attente = useRef<Promise<void> | null>(null);
  const monte = useRef(true);
  const titreQuestion = useRef<HTMLHeadingElement | null>(null);
  const idConsigne = useId();
  const { refPied, styleCorps } = useReservePied<HTMLDivElement>();

  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
      enVol.current?.abort();
    };
  }, []);

  // Fermer l'onglet pendant un envoi : le navigateur le demande.
  const enAttente = Object.values(etats).some((etat) => etat === 'enCours');
  useEffect(() => {
    if (!enAttente) return;
    const retenir = (evenement: BeforeUnloadEvent) => evenement.preventDefault();
    window.addEventListener('beforeunload', retenir);
    return () => window.removeEventListener('beforeunload', retenir);
  }, [enAttente]);

  const poser = useCallback((questionId: string, etat: EtatReponse) => {
    if (monte.current) setEtats((avant) => ({ ...avant, [questionId]: etat }));
  }, []);

  const vider = useCallback((): Promise<void> => {
    if (attente.current) return attente.current;
    const travail = (async () => {
      while (file.current.size > 0) {
        const [questionId, options] = file.current.entries().next().value as [string, readonly string[]];
        file.current.delete(questionId);
        const controleur = new AbortController();
        enVol.current = controleur;
        try {
          const reponse = await fetch(`/api/questionnaires/${encodeURIComponent(editionId)}/reponse`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ questionId, options }),
            signal: controleur.signal,
          });
          if (reponse.ok) {
            // Un choix plus récent pour la même question est déjà dans la file : il dira son état.
            if (!file.current.has(questionId)) poser(questionId, 'enregistre');
            continue;
          }
          const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
          const message = typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_RESEAU;
          // 422 : la question ou l'option n'est pas reconnue — la tentative, elle, reste ouverte.
          // Tout autre refus (clos, interrompue, terminée, session) : plus rien ne s'enregistre.
          const fige = reponse.status !== 422;
          if (fige) file.current.clear();
          poser(questionId, 'erreur');
          if (monte.current) setRefus({ message, fige });
        } catch (probleme) {
          if (controleur.signal.aborted) return;
          console.error('Enregistrement d’une réponse impossible', probleme);
          poser(questionId, 'erreur');
        } finally {
          if (enVol.current === controleur) enVol.current = null;
        }
      }
    })().finally(() => {
      attente.current = null;
    });
    attente.current = travail;
    return travail;
  }, [editionId, poser]);

  function envoyer(questionId: string, options: readonly string[]) {
    if (canal) {
      canal.repondre(questionId, options);
      return;
    }
    file.current.set(questionId, options);
    poser(questionId, 'enCours');
    void vider();
  }

  function choisir(cible: QuestionPassation, optionId: string) {
    if (refus?.fige) return;
    const avant = courantes.current[cible.id] ?? [];
    const apres =
      cible.type === 'choixMultiple'
        ? avant.includes(optionId)
          ? avant.filter((id) => id !== optionId)
          : [...avant, optionId]
        : [optionId];
    if (cible.type !== 'choixMultiple' && avant.length === 1 && avant[0] === optionId) return;
    courantes.current = { ...courantes.current, [cible.id]: apres };
    setReponses(courantes.current);
    if (refus && !refus.fige) setRefus(null);
    envoyer(cible.id, apres);
  }

  function reessayer() {
    if (!question) return;
    setRefus(null);
    envoyer(question.id, courantes.current[question.id] ?? []);
  }

  function aller(cible: number) {
    if (canal) canal.aller({ ecran: 'passation', question: cible });
    else definir({ question: String(cible + 1) });
    window.scrollTo({ top: 0 });
    // Le lecteur d'écran annonce la nouvelle question, pas le bouton qu'on vient de quitter.
    requestAnimationFrame(() => titreQuestion.current?.focus());
  }

  async function partir(destination: Destination) {
    setDepart(true);
    await vider();
    if (canal) canal.aller(destination);
    else routeur.push(cheminDe(editionId, destination));
  }

  if (!question) return null;

  const choisies = reponses[question.id] ?? [];
  const etat = etats[question.id];
  const fige = refus?.fige ?? false;
  const derniere = index === total - 1;

  const pied = refus ? (
    <div className="focus-q-pied-avis">
      <Avis
        ton="neutre"
        compact
        action={
          fige ? (
            <Bouton variante="secondaire" taille="sm" {...vers({ ecran: 'edition' })}>
              Retour au questionnaire
            </Bouton>
          ) : undefined
        }
      >
        {refus.message}
      </Avis>
    </div>
  ) : etat === 'erreur' ? (
    <div className="focus-q-pied-avis">
      <Avis
        ton="erreur"
        compact
        action={
          <Bouton variante="secondaire" taille="sm" onClick={reessayer}>
            Réessayer
          </Bouton>
        }
      >
        {MESSAGE_RESEAU}
      </Avis>
    </div>
  ) : null;

  return (
    <>
      <EnTeteFocus
        progression={{ position: index + 1, total }}
        quitter={
          <button
            type="button"
            className="focus-q-quitter"
            disabled={depart}
            onClick={() => void partir({ ecran: 'accueil' })}
          >
            <Icone nom="close" taille={16} />
            Quitter
          </button>
        }
      />

      <div className="focus-q-corps focus-q-avec-pied" style={styleCorps}>
        <article className="question-q" aria-labelledby={`${idConsigne}-enonce`}>
          {question.intitule && <p className="question-q-intitule">{question.intitule}</p>}
          {question.contexte && <p className="question-q-contexte">{question.contexte}</p>}
          <h1
            id={`${idConsigne}-enonce`}
            ref={titreQuestion}
            tabIndex={-1}
            className={question.type === 'vf' ? 'question-q-enonce question-q-enonce-vf' : 'question-q-enonce'}
          >
            {question.enonce}
          </h1>
          {question.type !== 'vf' && (
            <ConsigneReponses multiple={question.type === 'choixMultiple'} id={idConsigne} />
          )}

          <div className="question-q-options">
            {question.type === 'vf' ? (
              <TuilesVraiFaux
                options={question.options}
                valeur={choisies[0] ?? null}
                onChoisir={(id) => choisir(question, id)}
                disabled={fige}
              />
            ) : (
              <GroupeDeReponses decritPar={idConsigne} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {question.options.map((option, rang) => (
                  <OptionQuestionnaire
                    key={option.id}
                    marqueur={MARQUEURS[rang] ?? String(rang + 1)}
                    multiple={question.type === 'choixMultiple'}
                    etat={choisies.includes(option.id) ? 'selectionnee' : 'repos'}
                    onClick={() => choisir(question, option.id)}
                    disabled={fige}
                  >
                    {option.libelle}
                  </OptionQuestionnaire>
                ))}
              </GroupeDeReponses>
            )}
          </div>
        </article>
      </div>

      <div className="focus-q-pied" ref={refPied}>
        <div className="focus-q-pied-contenu">
          {pied}
          <div className="question-q-commandes">
            <span className="question-q-statut">
              {!pied && etat === 'enCours' && <EtatEnregistrement etat="enCours" />}
              {!pied && etat === 'enregistre' && <EtatEnregistrement etat="enregistre" libelle="Réponse enregistrée" />}
            </span>
            <span className="question-q-boutons">
              <Bouton
                variante="secondaire"
                taille="lg"
                disabled={index === 0 || fige}
                onClick={() => aller(index - 1)}
                className="question-q-precedente"
              >
                Précédente
              </Bouton>
              <Bouton
                taille="lg"
                disabled={fige || depart}
                onClick={() => (derniere ? void partir({ ecran: 'recapitulatif' }) : aller(index + 1))}
                className="question-q-suivante"
              >
                Suivante
              </Bouton>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
