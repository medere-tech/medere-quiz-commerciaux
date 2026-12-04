'use client';

import { Avis } from '@/composants/ds/Avis';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte } from '@/composants/ds/primitives';
import { useRelance } from '@/composants/qualite/resultats/useRelance';
import type { EtatEnvoiVue, LigneRapport } from '@/lib/qualite/resultats';

export const MESSAGE_RELANCE_RESEAU =
  'Le rapport n’a pas été relancé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const TEXTE_AUCUN_RAPPORT =
  'Aucun rapport d’état pour l’instant. Le premier partira lundi prochain, au matin.';

/** L'état d'un envoi, en mots ; le ton d'erreur parle du mail, jamais d'une personne. */
export function EtatEnvoi({ etat }: { etat: EtatEnvoiVue }) {
  if (etat.ton === 'sansObjet') return <span className="resultats-envoi">{etat.texte}</span>;
  const icone = etat.ton === 'fait' ? 'check' : etat.ton === 'attente' ? 'refresh' : 'alert';
  return (
    <span className={`resultats-envoi resultats-envoi-${etat.ton}`}>
      <Icone nom={icone} taille={14} epaisseur={etat.ton === 'fait' ? 2 : undefined} couleur="currentColor" />
      {etat.texte}
    </span>
  );
}

/**
 * Les rapports d'état envoyés (B6) : du plus ancien au plus récent, celui de la
 * clôture en dernier. **Aucun nom de salarié, aucun chiffre nominatif** : la
 * liste ne dit que le sort de chaque mail.
 *
 * Un échec dit, sous son état, ce qui ne va pas et qui prévenir
 * (`phraseEchec`) ; le texte technique reste au journal du serveur.
 *
 * « Relancer » n'est offert que sur un échec définitif, celui que la reprise
 * automatique ne retentera plus. Après la réponse, la page se relit : l'écran
 * ne se fie pas au message.
 */
export function RapportsEtat({ rapports }: { rapports: readonly LigneRapport[] }) {
  return (
    <Carte className="resultats-carte" rayon="var(--radius-xl)" rembourrage="var(--resultats-carte-rembourrage)">
      <h2 className="qualite-q-carte-titre">Rapports d’état envoyés</h2>
      {rapports.length === 0 ? (
        <p className="resultats-note">{TEXTE_AUCUN_RAPPORT}</p>
      ) : (
        <ol className="resultats-rapports">
          {rapports.map((rapport) => (
            <Rapport key={rapport.envoiId} rapport={rapport} />
          ))}
        </ol>
      )}
    </Carte>
  );
}

function Rapport({ rapport }: { rapport: LigneRapport }) {
  const { relancer, enCours, refus } = useRelance(rapport.envoiId, MESSAGE_RELANCE_RESEAU);

  return (
    <li className="resultats-rapport">
      <span className="resultats-rapport-titre">{rapport.titre}</span>
      <span className="resultats-rapport-etat">
        <EtatEnvoi etat={rapport.etat} />
        {rapport.etat.relancer && (
          <Bouton taille="sm" variante="secondaire" onClick={() => void relancer()} disabled={enCours}>
            {enCours ? 'Relance…' : 'Relancer'}
          </Bouton>
        )}
      </span>
      {rapport.motif && <span className="resultats-rapport-refuses">{rapport.motif}</span>}
      {rapport.refuses && <span className="resultats-rapport-refuses">{rapport.refuses}</span>}
      {refus && <Avis compact>{refus}</Avis>}
    </li>
  );
}
