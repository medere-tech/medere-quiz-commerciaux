'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte, Meta } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';

/**
 * B5 · La diffusion est ouverte (maquette 10, B5Opened, B5OpenedMobile) : le
 * lien de l'édition, à diffuser par la qualité — l'ouverture n'envoie rien aux
 * salariés.
 *
 * Le lien est calculé par le serveur (`lienSalarieDeLEdition`), sur l'adresse
 * de production : jamais l'adresse que la personne a sous les yeux, qui peut
 * être un aperçu de déploiement.
 *
 * La copie passe par le presse-papiers du navigateur ; s'il refuse, le lien
 * est sélectionné pour une copie à la main, et l'écran le dit.
 */
export function DiffusionOuverte({
  titreQuestionnaire,
  questionnaireId,
  numero,
  lien,
  depuis,
}: {
  titreQuestionnaire: string;
  questionnaireId: string;
  numero: number;
  lien: string;
  /** « 17 décembre à 14 h 20 », composé par le serveur ; `null` s'il manque. */
  depuis: string | null;
}) {
  const [copie, setCopie] = useState<'aucune' | 'faite' | 'refusee'>('aucune');
  const champ = useRef<HTMLDivElement | null>(null);
  const retour = `/qualite/questionnaires/${encodeURIComponent(questionnaireId)}` as Route;

  useEffect(() => {
    if (copie !== 'faite') return;
    const minuteur = window.setTimeout(() => setCopie('aucune'), 6000);
    return () => window.clearTimeout(minuteur);
  }, [copie]);

  function selectionner() {
    const element = champ.current;
    if (!element) return;
    const plage = document.createRange();
    plage.selectNodeContents(element);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(plage);
  }

  async function copier() {
    try {
      await navigator.clipboard.writeText(lien);
      setCopie('faite');
    } catch {
      // Le presse-papiers refusé (permission, contexte non sécurisé) : le lien reste à copier à la main.
      selectionner();
      setCopie('refusee');
    }
  }

  return (
    <div className="page-qualite">
      <div className="qualite-q-entete">
        <Link href={retour} className="retour-statistiques qualite-retour">
          <Icone nom="chevronRight" taille={16} style={{ transform: 'rotate(180deg)' }} />
          {titreQuestionnaire}
        </Link>
        <h1 className="qualite-titre">Édition n° {numero}</h1>
      </div>

      <div className="diffusion-ouverte">
        <Carte rayon="var(--radius-2xl)" rembourrage="clamp(22px, 6vw, 32px) clamp(20px, 6vw, 32px)" elevation="haute">
          <span className="diffusion-ouverte-statut">
            <EtiquetteQuestionnaire ton="accent">Ouverte</EtiquetteQuestionnaire>
            {depuis && <Meta>depuis le {depuis}</Meta>}
          </span>
          <h2 className="diffusion-ouverte-titre">La diffusion est ouverte</h2>
          <p className="diffusion-ouverte-texte">
            Voici le lien de l’édition, à diffuser vous-même : aucun message n’est parti aux salariés. Collez-le
            dans votre mail d’annonce ou sur Slack.
          </p>
          <div ref={champ} className="diffusion-ouverte-lien" onClick={selectionner}>
            {lien}
          </div>
          <div className="diffusion-ouverte-copie">
            <Bouton
              taille="lg"
              iconeGauche={<Icone nom={copie === 'faite' ? 'check' : 'copy'} taille={16} couleur="currentColor" />}
              onClick={() => void copier()}
            >
              {copie === 'faite' ? 'Lien copié' : 'Copier le lien'}
            </Bouton>
            <span role="status" className="diffusion-ouverte-etat">
              {copie === 'faite'
                ? 'Collez-le dans votre mail d’annonce.'
                : copie === 'refusee'
                  ? 'Le navigateur n’a pas permis la copie : le lien est sélectionné, copiez-le au clavier.'
                  : ''}
            </span>
          </div>
          <div className="diffusion-ouverte-actions">
            <Bouton taille="lg" variante="secondaire" href={retour}>
              Voir le questionnaire
            </Bouton>
          </div>
        </Carte>
      </div>
    </div>
  );
}
