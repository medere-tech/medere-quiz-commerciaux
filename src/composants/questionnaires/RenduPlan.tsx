import type { BlocPlan } from '@/lib/questionnaires/plan';

/**
 * Le rendu d'un plan d'action : des intertitres, des paragraphes, des listes,
 * et rien d'autre.
 *
 * **Le texte est du texte.** React échappe tout : `**gras**` ou une balise
 * s'affichent tels qu'ils ont été tapés, jamais interprétés.
 *
 * **Les intertitres se distinguent par la typographie et l'espacement**, jamais
 * par un filet ou des capitales. Les listes portent la puce du navigateur, la
 * même partout. La largeur se borne à une ligne de lecture.
 *
 * **Il rend aussi un plan invalide**, sans casser : l'éditeur (B3) l'affiche à
 * chaque frappe, avant que la validation ait parlé. Un intertitre ou un élément
 * de liste vide ne se dessine pas ; ce qui manque, c'est le message de
 * validation qui le dit, sous le champ.
 */
export function RenduPlan({
  blocs,
  compact = false,
  niveauIntertitre = 3,
}: {
  blocs: readonly BlocPlan[];
  /** Téléphone, et l'aperçu à mi-largeur de l'éditeur : un corps plus petit. */
  compact?: boolean;
  /** Le niveau des intertitres, sous le titre du plan : `h3` d'ordinaire. */
  niveauIntertitre?: 3 | 4;
}) {
  const visibles = blocs.flatMap((bloc): BlocPlan[] => {
    if (bloc.type === 'liste') {
      const elements = bloc.elements.filter((element) => element.trim().length > 0);
      return elements.length > 0 ? [{ type: 'liste', elements }] : [];
    }
    return bloc.texte.trim().length > 0 ? [bloc] : [];
  });
  const corps = compact ? 'var(--body-sm-size)' : 'var(--body-md-size)';
  const Intertitre = niveauIntertitre === 4 ? 'h4' : 'h3';

  return (
    <div style={{ maxWidth: '68ch' }}>
      {visibles.map((bloc, index) => {
        const precedent = visibles[index - 1];
        const haut =
          index === 0
            ? 0
            : bloc.type === 'intertitre'
              ? compact
                ? 28
                : 34
              : precedent?.type === 'intertitre'
                ? compact
                  ? 8
                  : 10
                : 12;

        if (bloc.type === 'intertitre') {
          return (
            <Intertitre
              key={index}
              style={{
                margin: `${haut}px 0 0`,
                fontFamily: 'var(--font-display)',
                fontWeight: 400,
                fontSize: compact ? 20 : 23,
                lineHeight: 1.2,
                color: 'var(--text-heading)',
                textWrap: 'pretty',
              }}
            >
              {bloc.texte}
            </Intertitre>
          );
        }
        if (bloc.type === 'paragraphe') {
          return (
            <p
              key={index}
              style={{
                margin: `${haut}px 0 0`,
                fontSize: corps,
                lineHeight: 1.7,
                color: 'var(--neutral-80)',
                textWrap: 'pretty',
              }}
            >
              {bloc.texte}
            </p>
          );
        }
        return (
          <ul
            key={index}
            style={{
              margin: `${haut}px 0 0`,
              padding: '0 0 0 1.2em',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            {bloc.elements.map((element, rang) => (
              <li
                key={rang}
                style={{
                  fontSize: corps,
                  lineHeight: 1.7,
                  color: 'var(--neutral-80)',
                  paddingLeft: 4,
                  textWrap: 'pretty',
                }}
              >
                {element}
              </li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
