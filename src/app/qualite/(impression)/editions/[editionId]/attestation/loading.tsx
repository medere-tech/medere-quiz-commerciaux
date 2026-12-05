import { Squelettes } from '@/composants/ds/etats';

/**
 * Le chargement de l'attestation : la feuille, avec les squelettes du
 * système. Sans cette frontière, le clic sur « Attestation » resterait figé le
 * temps de l'aller-retour serveur (CLAUDE.md, « Navigation »).
 */
export default function ChargementAttestation() {
  return (
    <div className="attestation" role="status" aria-label="Chargement de l’attestation">
      <main className="attestation-feuille">
        <Squelettes lignes={5} />
      </main>
    </div>
  );
}
