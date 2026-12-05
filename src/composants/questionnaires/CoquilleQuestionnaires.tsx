'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Marque } from '@/composants/ds/Marque';
import { Icone } from '@/composants/ds/Icone';
import type { Bascule } from '@/lib/navigation/espaces';
import { usePanneauSuperpose } from '@/lib/navigation/panneau-superpose';
import { initiales } from '@/lib/session/avatar';

/**
 * La coquille des questionnaires : un en-tête horizontal, et rien du parcours
 * commercial (maquettes 9 et 10). **Elle sert les deux espaces** : celui du
 * salarié (`/questionnaires`) et l'espace qualité (`/qualite`), qui n'en
 * changent que les sections, les passages et le contexte de la marque.
 *
 * **Pas `Coquille`.** La barre latérale du parcours et du back-office tire le
 * SDK Firebase — avatar, compteurs, déconnexion — pour des écrans qui lisent
 * leurs données dans le navigateur. Ici, tout vient du serveur : l'accueil ne
 * charge aucun SDK, et la déconnexion ne le charge qu'au clic. C'est un écran
 * qu'un salarié ouvre depuis un mail, souvent sur son téléphone.
 *
 * **Les passages vers les autres espaces suivent le motif de `Coquille`**
 * (décision du 30 novembre 2026) : un contrôle bordé, icône et libellé, posé à
 * côté de l'identité et jamais parmi les sections. La maquette 10 dessine un
 * rail à pastilles pour Harry ; il ne tient pas une liste, et la coquille du
 * back-office n'en a pas.
 *
 * **Sous 960 px, un tiroir**, celui de `Coquille` : la maquette n'y dessine que la
 * marque et les initiales, mais il faut un chemin vers les autres espaces et
 * vers la déconnexion. Le fond devient inerte, Échap referme.
 */

export type EntreeQuestionnaires = {
  libelle: string;
  route: Route;
  /** Le chemin qui rend l'entrée active, et ceux qu'il contient. */
  chemin: string;
};

function estActive(chemin: string, entree: EntreeQuestionnaires): boolean {
  return chemin === entree.chemin || chemin.startsWith(`${entree.chemin}/`);
}

function PastilleInitiales({ nom }: { nom: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 32,
        height: 32,
        flex: 'none',
        borderRadius: 999,
        background: 'var(--brand-ink)',
        color: 'var(--neutral-0)',
        fontSize: 12,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {initiales(nom)}
    </span>
  );
}

/** Le passage vers un autre espace : bordé, jamais rempli — le fond plein est celui de la section active. */
function LienBascule({ bascule, onNavigation }: { bascule: Bascule; onNavigation?: () => void }) {
  return (
    <Link
      href={bascule.route}
      onClick={onNavigation}
      className="coquille-q-bascule"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        minHeight: 40,
        padding: '0 14px',
        borderRadius: 999,
        border: '1px solid var(--border-default)',
        background: 'transparent',
        color: 'var(--text-heading)',
        fontSize: 'var(--body-sm-size)',
        fontWeight: 600,
        textDecoration: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <Icone nom={bascule.icone} taille={16} />
      {bascule.libelle}
    </Link>
  );
}

export function CoquilleQuestionnaires({
  nom,
  entrees,
  bascules,
  contexte = 'Questionnaires',
  children,
}: {
  nom: string;
  entrees: readonly EntreeQuestionnaires[];
  bascules: readonly Bascule[];
  /** Ce que la marque annonce : « Questionnaires » pour le salarié, « Espace qualité » pour la qualité. */
  contexte?: string;
  children: ReactNode;
}) {
  const chemin = usePathname();
  const routeur = useRouter();
  const [tiroirOuvert, setTiroirOuvert] = useState(false);
  const [deconnexion, setDeconnexion] = useState(false);
  const tiroir = useRef<HTMLElement | null>(null);

  usePanneauSuperpose(tiroirOuvert, tiroir);

  useEffect(() => {
    if (!tiroirOuvert) return;
    const surTouche = (evenement: KeyboardEvent) => {
      if (evenement.key === 'Escape') setTiroirOuvert(false);
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [tiroirOuvert]);

  async function seDeconnecter() {
    setDeconnexion(true);
    // Le SDK Firebase n'arrive qu'ici, au clic : l'accueil ne l'a jamais chargé.
    const { seDeconnecter: deconnecter } = await import('@/lib/auth/connexion-client');
    await deconnecter();
    // La disposition serveur relit le cookie, absent, et rend l'écran de connexion.
    routeur.refresh();
  }

  const boutonDeconnexion = (
    <button
      type="button"
      onClick={() => void seDeconnecter()}
      disabled={deconnexion}
      aria-label="Se déconnecter"
      title="Se déconnecter"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        minHeight: 44,
        minWidth: 44,
        justifyContent: 'center',
        padding: 0,
        border: 'none',
        borderRadius: 'var(--radius-md)',
        background: 'transparent',
        color: 'var(--neutral-60)',
        cursor: deconnexion ? 'default' : 'pointer',
      }}
    >
      <Icone nom="logout" taille={18} />
    </button>
  );

  const liensEntrees = (onNavigation?: () => void) =>
    entrees.map((entree) => {
      const active = estActive(chemin, entree);
      return (
        <Link
          key={entree.chemin}
          href={entree.route}
          onClick={onNavigation}
          aria-current={chemin === entree.chemin ? 'page' : active ? 'true' : undefined}
          className="coquille-q-entree"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            minHeight: 40,
            padding: '0 16px',
            borderRadius: 999,
            background: active ? 'var(--surface-chip)' : 'transparent',
            color: active ? 'var(--text-heading)' : 'var(--neutral-70)',
            fontSize: 'var(--body-sm-size)',
            fontWeight: active ? 600 : 400,
            textDecoration: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {entree.libelle}
        </Link>
      );
    });

  return (
    <div className="coquille-q">
      <header className="coquille-q-entete">
        <Marque contexte={contexte} />

        <nav className="coquille-q-nav" aria-label="Sections des questionnaires">
          {liensEntrees()}
        </nav>

        <span className="coquille-q-droite">
          {bascules.map((bascule) => (
            <LienBascule key={bascule.route} bascule={bascule} />
          ))}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <PastilleInitiales nom={nom} />
            <span
              style={{
                fontSize: 'var(--body-sm-size)',
                fontWeight: 600,
                color: 'var(--text-heading)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 220,
              }}
            >
              {nom}
            </span>
          </span>
          {boutonDeconnexion}
        </span>

        <button
          type="button"
          className="coquille-q-menu"
          aria-label="Ouvrir le menu"
          aria-expanded={tiroirOuvert}
          onClick={() => setTiroirOuvert(true)}
        >
          <Icone nom="table" taille={20} />
        </button>
      </header>

      {tiroirOuvert && (
        <>
          <button
            type="button"
            className="coquille-q-voile"
            data-superpose="voile"
            aria-label="Fermer le menu"
            tabIndex={-1}
            onClick={() => setTiroirOuvert(false)}
          />
          <aside ref={tiroir} className="coquille-q-tiroir" aria-label="Menu">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <Marque contexte={contexte} />
              </span>
              <button
                type="button"
                onClick={() => setTiroirOuvert(false)}
                aria-label="Fermer le menu"
                style={{
                  width: 44,
                  height: 44,
                  flex: 'none',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--neutral-60)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <Icone nom="close" taille={18} />
              </button>
            </div>
            <nav
              aria-label="Sections des questionnaires"
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}
            >
              {liensEntrees(() => setTiroirOuvert(false))}
            </nav>
            {bascules.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
                {bascules.map((bascule) => (
                  <LienBascule key={bascule.route} bascule={bascule} onNavigation={() => setTiroirOuvert(false)} />
                ))}
              </div>
            )}
            <div
              style={{
                marginTop: 'auto',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-page)',
              }}
            >
              <PastilleInitiales nom={nom} />
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  fontSize: 'var(--body-sm-size)',
                  fontWeight: 600,
                  color: 'var(--text-heading)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {nom}
              </span>
              {boutonDeconnexion}
            </div>
          </aside>
        </>
      )}

      <main className="coquille-q-contenu">{children}</main>
    </div>
  );
}
