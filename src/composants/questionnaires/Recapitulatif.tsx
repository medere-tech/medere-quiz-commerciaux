'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Meta } from '@/composants/ds/primitives';
import { cheminDe, LienParcours, useApercu, useVers } from '@/composants/questionnaires/canal';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { useReservePied } from '@/composants/questionnaires/reserve-pied';
import { JETONS_QUESTIONNAIRES } from '@/composants/questionnaires/jetons';
import type { LigneRecapitulatif } from '@/lib/questionnaires/presentation';

/**
 * A4 · Le récapitulatif avant de terminer, et la confirmation.
 *
 * **Chaque question se rejoint d'un clic.** Une ligne est un lien vers sa
 * question (`/passation?question=N`) : « Répondre » pour une question vide,
 * « Revoir » pour une autre. Les questions sans réponse se voient — fond sable,
 * bordure complète, et la mention « Sans réponse, comptera comme fausse » —, et
 * « Aller à la question N » mène à la première d'entre elles.
 *
 * **« Terminer » est irréversible et décide du rattrapage.** La confirmation dit
 * ce qui se joue, sans dramatiser ni minimiser : les réponses ne se modifient
 * plus, combien de bonnes réponses il faut, ce qui suit en dessous du seuil, les
 * questions laissées vides, et ce que vaut une réponse incomplète quand le
 * questionnaire a des questions à plusieurs réponses.
 *
 * **Deux « Terminer » rendent le même résultat.** Une garde hors du rendu ne
 * laisse partir qu'une demande — le motif du défaut « Commencer » corrigé à la
 * tâche 5 — et si une seconde arrive tout de même (un autre onglet, une reprise
 * après une coupure), le serveur répond 409 avec le résultat de la tentative
 * déjà terminée : l'écran le traite comme une réussite de la demande, et mène
 * au même résultat.
 *
 * **Dans l'aperçu de la qualité** (`useApercu`), « Terminer » corrige en
 * mémoire, par la règle du serveur, et l'en-tête ne dit pas que les réponses
 * sont enregistrées : rien ne l'est.
 */

const MESSAGE_RESEAU = 'Votre tentative n’a pas pu être terminée. Vérifiez votre connexion, puis réessayez.';

export function Recapitulatif({
  editionId,
  lignes,
  phrase,
  avertissement,
  enjeux,
}: {
  editionId: string;
  lignes: readonly LigneRecapitulatif[];
  /** L'en-tête, en trois morceaux : le compte se met en gras (`phraseRecapitulatif`). */
  phrase: { avant: string; gras: string; suite: string };
  /** Les questions sans réponse, nommées (`phraseSansReponse`) ; `null` s'il n'y en a pas. */
  avertissement: string | null;
  /**
   * Ce qui se joue, composé par la page serveur (`enjeuxDeTerminer`) : le seuil en
   * bonnes réponses, la suite en dessous, et ce que vaut une réponse incomplète.
   * Les phrases arrivent écrites : le module de présentation ne part pas dans le navigateur.
   */
  enjeux: readonly string[];
}) {
  const routeur = useRouter();
  const canal = useApercu();
  const vers = useVers(editionId);
  const [confirmation, setConfirmation] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [panneReseau, setPanneReseau] = useState(false);
  const abandon = useRef<AbortController | null>(null);
  // La garde hors du rendu : deux clics dans la même tâche passent tous deux avant que `disabled` soit redessiné.
  const demandee = useRef(false);
  const { refPied, styleCorps } = useReservePied<HTMLDivElement>();

  useEffect(() => () => abandon.current?.abort(), []);

  const sansReponse = lignes.filter((ligne) => !ligne.repondue).map((ligne) => ligne.numero);
  const premiereVide = sansReponse[0];
  // Le numéro de la question (1 à N) : la destination la compte à partir de 0.
  const versQuestion = (numero: number) => ({ ecran: 'passation', question: numero - 1 }) as const;

  async function terminer() {
    if (demandee.current) return;
    if (canal) {
      canal.terminer();
      canal.aller({ ecran: 'resultat' });
      return;
    }
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    setPanneReseau(false);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/questionnaires/${encodeURIComponent(editionId)}/terminer`, {
        method: 'POST',
        signal: controleur.signal,
      });
      const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown; resultat?: unknown };
      // 200, ou 409 « déjà terminée » avec son résultat : la même issue, le même écran.
      if (reponse.ok || (reponse.status === 409 && corps.resultat)) {
        // Le résultat (A5, A6), qu'une tentative ait réussi ou non.
        routeur.push(cheminDe(editionId, { ecran: 'resultat' }));
        return;
      }
      // Un refus (édition close, tentative interrompue) : affiché tel quel, le geste reste figé.
      setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_RESEAU);
      setEnCours(false);
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Fin de la tentative impossible', probleme);
      // Le serveur a peut-être terminé : réessayer rendra alors le même résultat (409).
      setPanneReseau(true);
      setEnCours(false);
      demandee.current = false;
    }
  }

  return (
    <>
      <EnTeteFocus
        aside={canal ? undefined : <EtatEnregistrement etat="enregistre" libelle="Toutes vos réponses sont enregistrées" />}
      />

      <div className="focus-q-corps focus-q-avec-pied recap-q-corps" style={styleCorps}>
        <h1 className="recap-q-titre">Avant de terminer</h1>
        <p className="recap-q-phrase">
          {phrase.avant}
          <strong>{phrase.gras}</strong>
          {phrase.suite}
        </p>

        <ol className="recap-q-liste">
          {lignes.map((ligne) => (
            <li key={ligne.numero}>
              <LienParcours
                editionId={editionId}
                vers={versQuestion(ligne.numero)}
                className="recap-q-ligne"
                data-repondue={ligne.repondue ? 'oui' : 'non'}
                style={
                  ligne.repondue
                    ? undefined
                    : {
                        background: JETONS_QUESTIONNAIRES.fondSansReponse,
                        borderColor: JETONS_QUESTIONNAIRES.bordureSansReponse,
                      }
                }
              >
                <span className="recap-q-pastille" aria-hidden="true">
                  {ligne.repondue ? <Icone nom="check" taille={13} epaisseur={2.3} /> : ligne.numero}
                </span>
                <span className="recap-q-texte">
                  <span className="recap-q-repere" title={ligne.repere}>
                    <span className="recap-q-numero">{ligne.numero}.</span> {ligne.repere}
                  </span>
                  {!ligne.repondue && <span className="recap-q-vide">Sans réponse, comptera comme fausse</span>}
                </span>
                <span className="recap-q-action">{ligne.repondue ? 'Revoir' : 'Répondre'}</span>
              </LienParcours>
            </li>
          ))}
        </ol>
      </div>

      <div className="focus-q-pied" ref={refPied}>
        <div className="focus-q-pied-contenu">
          {refus && !confirmation && (
            <div className="focus-q-pied-avis">
              <Avis
                ton="neutre"
                compact
                action={
                  <Bouton variante="secondaire" taille="sm" {...vers({ ecran: 'edition' })}>
                    Retour au questionnaire
                  </Bouton>
                }
              >
                {refus}
              </Avis>
            </div>
          )}
          <div className="recap-q-commandes">
            <span className="recap-q-modifier">
              <Meta>Vous pouvez encore modifier chaque réponse.</Meta>
            </span>
            {/*
              Secondaire au bureau, discret au téléphone, comme la maquette. La
              primitive pose sa variante en style en ligne, qu'une règle de média
              ne change pas : deux liens, un par largeur, dont le CSS ne peint
              qu'un. Le masqué (`display: none`) ne se télécharge pas, ne se
              précharge pas et sort de l'arbre d'accessibilité. Un crochet sur
              `matchMedia` aurait rendu la variante du bureau au premier
              affichage, puis l'aurait changée à l'hydratation.
            */}
            {premiereVide !== undefined && (
              <>
                <Bouton
                  variante="secondaire"
                  taille="lg"
                  {...vers(versQuestion(premiereVide))}
                  className="recap-q-aller recap-q-aller-bureau"
                >
                  Aller à la question {premiereVide}
                </Bouton>
                <Bouton
                  variante="fantome"
                  taille="lg"
                  {...vers(versQuestion(premiereVide))}
                  className="recap-q-aller recap-q-aller-telephone"
                >
                  Aller à la question {premiereVide}
                </Bouton>
              </>
            )}
            <Bouton
              taille="lg"
              className="recap-q-terminer"
              disabled={refus !== null}
              onClick={() => setConfirmation(true)}
            >
              Terminer
            </Bouton>
          </div>
        </div>
      </div>

      <Dialogue
        ouvert={confirmation}
        onFermer={() => setConfirmation(false)}
        fermetureBloquee={enCours}
        largeur={580}
        titre="Terminer la tentative ?"
        sousTitre="Vos réponses ne pourront plus être modifiées."
        actions={
          <>
            <Bouton variante="fantome" taille="lg" disabled={enCours} onClick={() => setConfirmation(false)}>
              Revenir au récapitulatif
            </Bouton>
            <Bouton taille="lg" disabled={enCours || refus !== null} onClick={() => void terminer()}>
              Terminer
            </Bouton>
          </>
        }
      >
        <div className="recap-q-confirmation">
          {avertissement && (
            <p
              className="recap-q-avertissement"
              style={{
                background: JETONS_QUESTIONNAIRES.fondSansReponse,
                borderColor: JETONS_QUESTIONNAIRES.bordureSansReponse,
              }}
            >
              <Icone nom="alert" taille={18} />
              <span>{avertissement}</span>
            </p>
          )}
          {enjeux.map((enjeu) => (
            <p key={enjeu} className="recap-q-enjeu">
              {enjeu}
            </p>
          ))}
          {enCours && <EtatEnregistrement etat="enCours" libelle="Calcul de votre résultat…" />}
          {refus && (
            <Avis ton="neutre" compact>
              {refus}
            </Avis>
          )}
          {panneReseau && (
            <Avis ton="erreur" compact>
              {MESSAGE_RESEAU}
            </Avis>
          )}
        </div>
      </Dialogue>
    </>
  );
}
