'use client';

import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte } from '@/composants/ds/primitives';
import { useCopie } from '@/composants/qualite/useCopie';

/**
 * Une édition ouverte où personne n'a encore commencé (B6, état vide ; maquette
 * B6Empty) : le lien de l'édition, à diffuser par la qualité. C'est aussi ce
 * que la page montre juste après l'ouverture (B5) — l'ouverture n'envoie rien
 * aux salariés.
 *
 * Le lien est calculé par le serveur (`lienSalarieDeLEdition`), sur l'adresse
 * de production : jamais l'adresse que la personne a sous les yeux, qui peut
 * être un aperçu de déploiement.
 */
export function CarteDiffusion({ lien }: { lien: string }) {
  const { etat, cible, copier, selectionner } = useCopie<HTMLDivElement>();

  return (
    <div className="diffusion-ouverte">
      <Carte rayon="var(--radius-2xl)" rembourrage="clamp(22px, 6vw, 32px) clamp(20px, 6vw, 32px)" elevation="haute">
        <h2 className="diffusion-ouverte-titre">Personne n’a encore commencé</h2>
        <p className="diffusion-ouverte-texte">
          Voici le lien de l’édition, à diffuser vous-même : aucun message n’est parti aux salariés. Collez-le dans
          votre mail d’annonce ou sur Slack.
        </p>
        <div ref={cible} className="diffusion-ouverte-lien" onClick={selectionner}>
          {lien}
        </div>
        <div className="diffusion-ouverte-copie">
          <Bouton
            taille="lg"
            iconeGauche={<Icone nom={etat === 'faite' ? 'check' : 'copy'} taille={16} couleur="currentColor" />}
            onClick={() => void copier(lien)}
          >
            {etat === 'faite' ? 'Lien copié' : 'Copier le lien'}
          </Bouton>
          <span role="status" className="diffusion-ouverte-etat">
            {etat === 'faite'
              ? 'Collez-le dans votre mail d’annonce.'
              : etat === 'refusee'
                ? 'Le navigateur n’a pas permis la copie : le lien est sélectionné, copiez-le au clavier.'
                : ''}
          </span>
        </div>
      </Carte>
    </div>
  );
}
