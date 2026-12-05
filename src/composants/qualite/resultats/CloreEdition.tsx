'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Bouton } from '@/composants/ds/primitives';
import { TEXTE_TENTATIVES_FERMEES, type PhrasesCloture } from '@/lib/qualite/resultats';

export const MESSAGE_CLOTURE_RESEAU =
  'L’édition n’a pas été close : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const TEXTE_RELECTURE = 'Relecture des tentatives en cours…';

/**
 * « Clore » (B6) : **le geste irréversible de l'écran**. Il coupe les délais de
 * rattrapage et ferme les tentatives en cours ; la confirmation dit qui perd
 * quoi (`phrasesCloture`), sans jamais bloquer.
 *
 * **Les nombres annoncés sont relus à l'ouverture de la confirmation.** La
 * page a pu rester ouverte une heure ; un salarié a pu commencer depuis. La
 * confirmation demande donc au serveur les chiffres de l'instant
 * (`router.refresh`, dans une transition) et ne laisse clore qu'une fois
 * relus : ce qu'elle annonce est ce que le serveur voyait au moment où
 * Justine a lu. Une tentative commencée entre cette lecture et le clic serait
 * fermée aussi — la clôture juge seule, et le journal compte ce qu'elle a
 * fermé (`tentativesInterrompues`).
 *
 * Après la réponse, succès comme refus, la page se relit : un « déjà close »
 * venu d'un autre onglet montre l'édition close.
 */
export function CloreEdition({
  editionId,
  numero,
  phrases,
  taille,
}: {
  editionId: string;
  numero: number;
  phrases: PhrasesCloture;
  taille: 'md' | 'lg';
}) {
  const routeur = useRouter();
  const [ouvert, setOuvert] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [relecture, relire] = useTransition();
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  function ouvrir() {
    setRefus(null);
    setOuvert(true);
    relire(() => routeur.refresh());
  }

  function fermer() {
    if (enCours) return;
    setOuvert(false);
  }

  async function clore() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}/clore`, {
        method: 'POST',
        signal: controleur.signal,
      });
      if (reponse.ok) {
        setOuvert(false);
      } else {
        const corps = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
        setRefus(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_CLOTURE_RESEAU);
      }
      routeur.refresh();
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Clôture de l’édition impossible', probleme);
      setRefus(MESSAGE_CLOTURE_RESEAU);
    }
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <>
      <Bouton taille={taille} onClick={ouvrir}>
        Clore
      </Bouton>
      <Dialogue
        ouvert={ouvert}
        onFermer={fermer}
        fermetureBloquee={enCours}
        largeur={620}
        pleinEcranEtroit
        titre={`Clore l’édition n° ${numero} ?`}
        sousTitre={phrases.fige}
        actions={
          <>
            <Bouton taille="lg" variante="fantome" onClick={fermer} disabled={enCours}>
              Annuler
            </Bouton>
            <Bouton taille="lg" onClick={() => void clore()} disabled={enCours || relecture}>
              {enCours ? 'Clôture…' : 'Clore l’édition'}
            </Bouton>
          </>
        }
      >
        {relecture ? (
          <p className="resultats-cloture-relecture" role="status">
            {TEXTE_RELECTURE}
          </p>
        ) : (
          phrases.avertissements.length > 0 && (
            <div className="resultats-cloture-avertissement">
              {phrases.avertissements.map((phrase) => (
                <p key={phrase} className={phrase === TEXTE_TENTATIVES_FERMEES ? 'resultats-cloture-suite' : undefined}>
                  {phrase}
                </p>
              ))}
            </div>
          )
        )}
        {refus && <Avis compact>{refus}</Avis>}
      </Dialogue>
    </>
  );
}
