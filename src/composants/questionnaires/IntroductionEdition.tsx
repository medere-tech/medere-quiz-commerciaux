'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { Bouton } from '@/composants/ds/primitives';
import { HistoriqueTentatives } from '@/composants/questionnaires/HistoriqueTentatives';
import { useReservePied } from '@/composants/questionnaires/reserve-pied';
import type { LigneHistorique, RegleIntroduction } from '@/lib/questionnaires/presentation';

/**
 * A2 · L'introduction d'une édition : présenter le questionnaire, puis
 * commencer, reprendre ou refaire.
 *
 * **Une seule action**, en bas de l'écran, toujours atteignable : une barre
 * fixée à la fenêtre, jamais collante dans son conteneur (CLAUDE.md).
 *
 * **Commencer et Refaire passent par le serveur** (`/commencer`), qui crée la
 * tentative ; le bouton se désactive pendant la demande, et un double clic n'en
 * crée qu'une — la transaction du serveur le garantit, le bouton l'épargne.
 * **Reprendre est un lien** : la tentative existe, il n'y a rien à créer, et un
 * lien se précharge.
 *
 * **Un refus du serveur s'affiche tel quel**, sans rouge (`Avis` neutre), et
 * l'action se fige : réessayer obtiendrait le même refus. Une panne de réseau,
 * elle, laisse réessayer.
 */

/** La passation (A3), livrée à la tâche 5. */
export function cheminPassation(editionId: string): Route {
  return `/questionnaires/${editionId}/passation` as Route;
}

const MESSAGE_RESEAU = 'La tentative n’a pas pu être lancée. Vérifiez votre connexion, puis réessayez.';

export function IntroductionEdition({
  editionId,
  numero,
  titre,
  paragraphes,
  nombreQuestions,
  seuil,
  regles,
  historique,
  action,
  tentativeLancee,
}: {
  editionId: string;
  /** Le numéro de l'édition dans son questionnaire. */
  numero: number;
  titre: string;
  paragraphes: readonly string[];
  nombreQuestions: number;
  seuil: number;
  regles: readonly RegleIntroduction[];
  historique: readonly LigneHistorique[];
  action: 'commencer' | 'reprendre' | 'refaire';
  /** Le numéro de la tentative que l'action va commencer ou reprendre. */
  tentativeLancee: number;
}) {
  const routeur = useRouter();
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [panneReseau, setPanneReseau] = useState(false);
  const abandon = useRef<AbortController | null>(null);
  /*
   * La garde tenue hors du rendu. `disabled` ne suffit pas : deux clics dans la
   * même tâche du navigateur passent tous deux avant que le bouton soit redessiné.
   * Mesuré en recette : le second `/commencer`, retardé par le conflit de
   * transaction, arrivait après la fin de la première tentative et en ouvrait
   * une seconde.
   */
  const demandee = useRef(false);
  const { refPied, styleCorps } = useReservePied<HTMLDivElement>();

  // Une demande en vol ne doit pas écrire dans un écran parti (CLAUDE.md).
  useEffect(() => () => abandon.current?.abort(), []);

  async function lancer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    setPanneReseau(false);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/questionnaires/${encodeURIComponent(editionId)}/commencer`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        // Le bouton reste désactivé : la navigation est partie.
        routeur.push(cheminPassation(editionId));
        return;
      }
      const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
      // Un refus fige le bouton : la garde reste levée.
      setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_RESEAU);
      setEnCours(false);
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Lancement de la tentative impossible', probleme);
      setPanneReseau(true);
      setEnCours(false);
      demandee.current = false;
    }
  }

  const libelle = action === 'commencer' ? 'Commencer' : action === 'reprendre' ? 'Reprendre' : 'Refaire le quiz';
  const icone = action === 'refaire' ? 'refresh' : 'play';

  return (
    <>
      <div className="focus-q-corps focus-q-avec-pied" style={styleCorps}>
        <p className="intro-q-edition">Équipe qualité, édition {numero}</p>
        <h1 className="intro-q-titre">{titre}</h1>

        <div className="intro-q-chiffres">
          <span className="intro-q-chiffre">
            <span className="intro-q-chiffre-valeur">{nombreQuestions}</span>
            <span className="intro-q-chiffre-libelle">{nombreQuestions >= 2 ? 'questions' : 'question'}</span>
          </span>
          <span className="intro-q-chiffre">
            <span className="intro-q-chiffre-valeur">{seuil} %</span>
            <span className="intro-q-chiffre-libelle">seuil de réussite</span>
          </span>
        </div>

        {paragraphes.length > 0 && (
          <div className="intro-q-description">
            {paragraphes.map((paragraphe) => (
              <p key={paragraphe}>{paragraphe}</p>
            ))}
          </div>
        )}

        <ul className="intro-q-regles">
          {regles.map((regle) => (
            <li key={regle.titre} className="intro-q-regle">
              <span className="intro-q-regle-icone" aria-hidden="true">
                <Icone nom={regle.icone} taille={16} couleur="var(--neutral-80)" />
              </span>
              <span>
                <span className="intro-q-regle-titre">{regle.titre}</span>
                <span className="intro-q-regle-detail">{regle.detail}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="intro-q-historique">
          <HistoriqueTentatives lignes={historique} />
        </div>
      </div>

      <div className="focus-q-pied" ref={refPied}>
        <div className="focus-q-pied-contenu">
          {(refus || panneReseau) && (
            <div className="focus-q-pied-avis">
              <Avis ton="neutre" compact>
                {refus ?? MESSAGE_RESEAU}
              </Avis>
            </div>
          )}
          <div className="focus-q-pied-action">
            {action === 'reprendre' ? (
              <Bouton
                taille="lg"
                href={cheminPassation(editionId)}
                iconeGauche={<Icone nom={icone} taille={16} />}
                className="focus-q-bouton"
              >
                {libelle}
              </Bouton>
            ) : (
              <Bouton
                taille="lg"
                disabled={enCours || refus !== null}
                onClick={() => void lancer()}
                iconeGauche={<Icone nom={icone} taille={16} />}
                className="focus-q-bouton"
              >
                {libelle}
              </Bouton>
            )}
            {enCours && (
              <EtatEnregistrement etat="enCours" libelle={`Lancement de la tentative ${tentativeLancee}…`} />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
