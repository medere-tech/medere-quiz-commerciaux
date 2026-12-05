'use client';

import { Icone } from '@/composants/ds/Icone';
import { useCopie } from '@/composants/qualite/useCopie';
import type { VueResultats } from '@/lib/qualite/resultats';

/**
 * L'empreinte de l'édition (B6), discrète en pied d'écran : tronquée pour
 * l'œil, copiée entière, et le résultat de sa vérification. Un échec de
 * vérification prend le ton d'erreur : il parle du contenu, pas d'une personne.
 */
export function EmpreinteEdition({ empreinte }: { empreinte: VueResultats['empreinte'] }) {
  const { etat, cible, copier } = useCopie<HTMLElement>();
  const complete = empreinte.complete;

  return (
    <div className="resultats-empreinte">
      <Icone nom="shield" taille={16} couleur="var(--neutral-80)" />
      <span>Empreinte</span>
      {complete === null ? (
        <span>aucune</span>
      ) : (
        <>
          <code className="resultats-empreinte-code" title={complete}>
            {empreinte.courte}
          </code>
          {/* Hors de l'écran : ce que la sélection prend si le presse-papiers refuse. */}
          <code ref={cible} className="resultats-empreinte-entiere">
            {complete}
          </code>
          <button type="button" className="resultats-lien" onClick={() => void copier(complete)}>
            <Icone nom={etat === 'faite' ? 'check' : 'copy'} taille={14} couleur="currentColor" />
            {etat === 'faite' ? 'Copiée' : 'Copier'}
          </button>
          {etat === 'refusee' && (
            <span role="status">Le navigateur n’a pas permis la copie : l’empreinte est sélectionnée.</span>
          )}
        </>
      )}
      <span className={empreinte.verifiee ? 'resultats-verification' : 'resultats-verification resultats-verification-echec'}>
        <Icone nom={empreinte.verifiee ? 'check' : 'alert'} taille={14} epaisseur={2} couleur="currentColor" />
        {empreinte.verification}
      </span>
    </div>
  );
}
