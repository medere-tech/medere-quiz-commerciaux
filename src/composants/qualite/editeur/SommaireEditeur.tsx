'use client';

import { useEffect, useId, useState } from 'react';

import { Icone } from '@/composants/ds/Icone';
import { ancreSection, libelleErreurs, SECTIONS, type CleSection } from '@/lib/qualite/editeur';

/**
 * Le sommaire de l'éditeur (maquette 10, `Sommaire`) : les sections, leur
 * numéro, et le nombre d'erreurs de chacune.
 *
 * - **1280** : une colonne à gauche, collée en haut de la fenêtre pendant le
 *   défilement. Sa colonne s'étire sur toute la hauteur de l'éditeur : un
 *   collant s'arrête au bord de son bloc conteneur (CLAUDE.md).
 * - **En dessous** : une pastille « Sommaire » qui se déplie (maquette 1024).
 *   La maquette 375 n'en dessine pas ; elle reprend celle de 1024.
 *
 * La section en vue est marquée par le fond, jamais par un soulignement.
 * Seules les sections construites y figurent : les sections 4 à 7 arrivent
 * avec la tâche 11.
 */
export function SommaireEditeur({ erreurs }: { erreurs: ReadonlyMap<CleSection, number> }) {
  const [active, setActive] = useState<CleSection>('titre');
  const [deplie, setDeplie] = useState(false);
  const idListe = useId();
  const sections = SECTIONS.filter((section) => section.construite);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const elements = sections
      .map((section) => document.getElementById(ancreSection(section.cle)))
      .filter((element): element is HTMLElement => element !== null);
    const observateur = new IntersectionObserver(
      (entrees) => {
        const visibles = entrees.filter((entree) => entree.isIntersecting);
        const premiere = visibles.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        const cle = sections.find((section) => ancreSection(section.cle) === premiere?.target.id)?.cle;
        if (cle) setActive(cle);
      },
      { rootMargin: '0px 0px -60% 0px' },
    );
    for (const element of elements) observateur.observe(element);
    return () => observateur.disconnect();
    // Les sections construites ne changent pas d'un rendu à l'autre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const courante = sections.find((section) => section.cle === active);

  const liste = (
    <ol className="editeur-sommaire-liste">
      {sections.map((section) => {
        const nombre = erreurs.get(section.cle) ?? 0;
        return (
          <li key={section.cle}>
            <a
              href={`#${ancreSection(section.cle)}`}
              className="editeur-sommaire-lien"
              aria-current={section.cle === active ? 'location' : undefined}
              onClick={() => setDeplie(false)}
            >
              <span className="editeur-sommaire-numero">{section.numero}</span>
              <span className="editeur-sommaire-titre">{section.titre}</span>
              {nombre > 0 && (
                <span className="editeur-sommaire-erreurs" aria-label={libelleErreurs(nombre)}>
                  {nombre}
                </span>
              )}
            </a>
          </li>
        );
      })}
    </ol>
  );

  return (
    <nav aria-label="Sections" className="editeur-sommaire">
      <div className="editeur-sommaire-large">{liste}</div>
      <div className="editeur-sommaire-etroit">
        <button
          type="button"
          className="editeur-sommaire-bascule"
          aria-expanded={deplie}
          aria-controls={`${idListe}-etroit`}
          onClick={() => setDeplie(!deplie)}
        >
          <Icone nom="layers" taille={16} />
          Sommaire{courante ? ` : ${courante.numero} · ${courante.titre}` : ''}
          <Icone nom={deplie ? 'up' : 'chevronDown'} taille={15} />
        </button>
        {deplie && (
          <div id={`${idListe}-etroit`} className="editeur-sommaire-panneau">
            {liste}
          </div>
        )}
      </div>
    </nav>
  );
}
