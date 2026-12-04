'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte, Champ } from '@/composants/ds/primitives';
import type { VueResultats } from '@/lib/qualite/resultats';

export const MESSAGE_EFFECTIF_RESEAU =
  'L’effectif n’a pas été enregistré : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

type Refus = { titre: string; surLeChamp: string | null };

/**
 * L'effectif déclaré (B6) : le nombre de salariés à qui s'adresse le
 * questionnaire, qui fait les pourcentages du rapport d'état. **Modifiable
 * seulement sur une édition ouverte** ; figé à la clôture.
 *
 * Le serveur juge seul (`modifierEffectif`) : la saisie part en nombre, et ce
 * qui n'en est pas un part à 0, que le serveur refuse avec **son** message —
 * le même pour un 0, un « 1,5 » ou un champ vide, plutôt qu'un 400 muet.
 * Enregistrer la valeur déjà en place ne change rien, et le serveur le rend
 * tel quel. Après un enregistrement, la page se relit pour l'historique.
 */
export function EffectifDeclare({ editionId, effectif }: { editionId: string; effectif: VueResultats['effectif'] }) {
  const routeur = useRouter();
  const [saisie, setSaisie] = useState(effectif.valeur === null ? '' : String(effectif.valeur));
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<Refus | null>(null);
  const [enregistre, setEnregistre] = useState(false);
  const demandee = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  async function enregistrer() {
    if (demandee.current) return;
    demandee.current = true;
    setEnCours(true);
    setRefus(null);
    setEnregistre(false);
    const nombre = Number(saisie.trim().replace(',', '.'));
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}/effectif`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ effectif: saisie.trim() === '' || !Number.isFinite(nombre) ? 0 : nombre }),
        signal: controleur.signal,
      });
      const corps = (await reponse.json().catch(() => ({}))) as {
        effectifConcerne?: unknown;
        erreur?: unknown;
        problemes?: unknown;
      };
      if (reponse.ok && typeof corps.effectifConcerne === 'number') {
        setSaisie(String(corps.effectifConcerne));
        setEnregistre(true);
        routeur.refresh();
      } else {
        const probleme = Array.isArray(corps.problemes)
          ? corps.problemes.find(
              (p): p is { champ: string; message: string } =>
                typeof p === 'object' &&
                p !== null &&
                (p as { champ?: unknown }).champ === 'effectifConcerne' &&
                typeof (p as { message?: unknown }).message === 'string',
            )
          : undefined;
        setRefus({
          titre: typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_EFFECTIF_RESEAU,
          surLeChamp: probleme?.message ?? null,
        });
        // Une édition close entre-temps : la page le montrera.
        if (reponse.status === 409) routeur.refresh();
      }
    } catch (probleme) {
      if (!controleur.signal.aborted) {
        console.error('Enregistrement de l’effectif impossible', probleme);
        setRefus({ titre: MESSAGE_EFFECTIF_RESEAU, surLeChamp: null });
      }
    }
    if (controleur.signal.aborted) return;
    setEnCours(false);
    demandee.current = false;
  }

  return (
    <Carte className="resultats-carte" rayon="var(--radius-xl)" rembourrage="var(--resultats-carte-rembourrage)">
      <h2 className="qualite-q-carte-titre">Effectif déclaré</h2>
      {effectif.modifiable ? (
        <form
          className="resultats-effectif-formulaire"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            void enregistrer();
          }}
        >
          {refus && (
            <div className="qualite-q-avis">
              {refus.surLeChamp ? (
                <Avis compact titre={refus.titre}>
                  L’effectif en place reste celui d’avant.
                </Avis>
              ) : (
                <Avis compact>{refus.titre}</Avis>
              )}
            </div>
          )}
          <div className="resultats-effectif-saisie">
            <Champ
              label="Salariés concernés"
              value={saisie}
              onChange={(valeur) => {
                setSaisie(valeur);
                setEnregistre(false);
              }}
              type="text"
              inputMode="numeric"
              aide="Chaque modification change les pourcentages du rapport d’état, et une ligne s’y ajoute pour la signaler."
              erreur={refus?.surLeChamp ?? undefined}
            />
          </div>
          <div className="qualite-q-enregistrer">
            <Bouton type="submit" taille="md" variante="secondaire" disabled={enCours}>
              {enCours ? 'Enregistrement…' : 'Enregistrer'}
            </Bouton>
            {enregistre && (
              <span className="qualite-q-enregistre" role="status">
                <Icone nom="check" taille={14} epaisseur={2} />
                Effectif enregistré
              </span>
            )}
          </div>
        </form>
      ) : (
        <p className="resultats-effectif-fige">
          <span className="resultats-effectif-valeur">{effectif.valeur ?? '—'}</span>
          <span>{effectif.valeur === 1 ? 'salarié, figé à la clôture' : 'salariés, figé à la clôture'}</span>
        </p>
      )}

      {effectif.incoherence && <p className="resultats-note">{effectif.incoherence}</p>}
      <ol className="resultats-historique">
        {effectif.historique.map((ligne, rang) => (
          <li key={rang}>
            <span className="resultats-historique-titre">{ligne.titre}</span>
            <span className="resultats-historique-detail">{ligne.detail}</span>
          </li>
        ))}
      </ol>
      {effectif.jamaisModifie && <p className="resultats-note">{effectif.jamaisModifie}</p>}
    </Carte>
  );
}
