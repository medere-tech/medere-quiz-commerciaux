'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

import { Carte } from '@/composants/ds/primitives';
import { usePanneauSuperpose } from '@/lib/navigation/panneau-superpose';

/**
 * Un dialogue qui se pose sur la page et demande une décision : terminer une
 * tentative, créer un questionnaire, supprimer un brouillon, ouvrir, clore.
 *
 * **Le premier dialogue générique du dépôt.** `SupprimerQuestion` et
 * `ArreterSeance` portent chacun le leur ; ils ne changent pas. Celui-ci tient
 * une fois pour toutes ce que les deux font à la main : fond inerte, focus
 * capté puis rendu (`usePanneauSuperpose`), Échap qui referme, voile qui
 * referme au clic.
 *
 * **Il ne se referme pas pendant que l'action court** (`fermetureBloquee`) :
 * refermer sur une ouverture ou une clôture partie laisserait croire qu'elle
 * est annulée, alors qu'elle continue.
 *
 * **Le voile n'est pas un arrêt de tabulation.** Il se clique, il ne se
 * tabule pas : au clavier, on referme par Échap ou par « Annuler ».
 *
 * Contrôlé : l'écran décide s'il est ouvert, et ce que « fermer » veut dire.
 *
 * **`pleinEcranEtroit`** : sous 600 px, le dialogue prend tout l'écran, et ses
 * actions passent en pied, en pleine largeur, le geste au-dessus d'« Annuler »
 * (maquette 10, B5 au téléphone). Pour un dialogue qui a beaucoup à dire avant
 * un geste irréversible : centré à 375 px, il défilerait sous ses boutons.
 */
export function Dialogue({
  ouvert,
  onFermer,
  titre,
  sousTitre,
  actions,
  largeur = 560,
  fermetureBloquee = false,
  pleinEcranEtroit = false,
  children,
}: {
  ouvert: boolean;
  onFermer: () => void;
  /** Une question qui nomme le geste : « Terminer la tentative ? », « Clore l'édition n° 2 ? ». */
  titre: ReactNode;
  /** Sous le titre : ce que le geste entraîne. Annoncé avec le titre. */
  sousTitre?: ReactNode;
  /** Les boutons, alignés à droite : « Annuler » d'abord, le geste ensuite. */
  actions: ReactNode;
  /** En pixels, bornée à la fenêtre moins une marge. */
  largeur?: number;
  fermetureBloquee?: boolean;
  /** Sous 600 px, tout l'écran, les actions en pied. */
  pleinEcranEtroit?: boolean;
  children?: ReactNode;
}) {
  const panneau = useRef<HTMLDivElement | null>(null);
  const idTitre = useId();
  const idSousTitre = useId();

  usePanneauSuperpose(ouvert, panneau);

  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (evenement: KeyboardEvent) => {
      if (evenement.key === 'Escape' && !fermetureBloquee) onFermer();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [ouvert, fermetureBloquee, onFermer]);

  if (!ouvert) return null;

  return (
    <>
      <button
        type="button"
        data-superpose="voile"
        aria-label="Fermer"
        tabIndex={-1}
        onClick={() => !fermetureBloquee && onFermer()}
        style={{
          position: 'fixed',
          inset: 0,
          border: 'none',
          background: 'rgba(48, 45, 45, 0.32)',
          backdropFilter: 'blur(2px)',
          cursor: fermetureBloquee ? 'default' : 'pointer',
          zIndex: 40,
        }}
      />
      <div
        ref={panneau}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        aria-describedby={sousTitre ? idSousTitre : undefined}
        className={pleinEcranEtroit ? 'dialogue-plein-ecran' : undefined}
        style={{
          position: 'fixed',
          zIndex: 41,
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          width: `min(${largeur}px, calc(100vw - 32px))`,
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          borderRadius: 'var(--radius-2xl)',
        }}
      >
        <Carte rayon="var(--radius-2xl)" rembourrage="clamp(22px, 6vw, 32px) clamp(20px, 6vw, 32px) clamp(20px, 5vw, 28px)" elevation="haute">
          <h2
            id={idTitre}
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontWeight: 400,
              fontSize: 'clamp(23px, 6vw, 27px)',
              lineHeight: 1.16,
              color: 'var(--text-heading)',
              textWrap: 'pretty',
            }}
          >
            {titre}
          </h2>
          {sousTitre && (
            <p
              id={idSousTitre}
              style={{
                margin: '12px 0 0',
                fontSize: 'var(--body-md-size)',
                lineHeight: 1.55,
                color: 'var(--neutral-80)',
                textWrap: 'pretty',
              }}
            >
              {sousTitre}
            </p>
          )}
          {children && <div style={{ marginTop: 20 }}>{children}</div>}
          <div
            className="dialogue-actions"
            style={{
              marginTop: 24,
              display: 'flex',
              gap: 10,
              justifyContent: 'flex-end',
              flexWrap: 'wrap',
            }}
          >
            {actions}
          </div>
        </Carte>
      </div>
    </>
  );
}
