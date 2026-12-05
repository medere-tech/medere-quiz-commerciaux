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
  /*
   * Hors `compact`, chaque valeur passe par une propriété personnalisée dont la
   * valeur par défaut est celle d'avant : rien ne change tant qu'un ancêtre ne
   * la pose pas. Un écran rendu côté serveur, qui ignore la largeur, la pose
   * dans une règle de média — c'est ce que fait la fin d'une tentative (A5, A6)
   * au téléphone, où la maquette veut le corps compact.
   */
  const corps = compact ? 'var(--body-sm-size)' : 'var(--plan-q-corps, var(--body-md-size))';
  const avantIntertitre = compact ? '28px' : 'var(--plan-q-avant-intertitre, 34px)';
  const apresIntertitre = compact ? '8px' : 'var(--plan-q-apres-intertitre, 10px)';
  const tailleIntertitre = compact ? '20px' : 'var(--plan-q-intertitre, 23px)';
  const Intertitre = niveauIntertitre === 4 ? 'h4' : 'h3';

  return (
    <div style={{ maxWidth: '68ch' }}>
      {visibles.map((bloc, index) => {
        const precedent = visibles[index - 1];
        const haut =
          index === 0
            ? '0px'
            : bloc.type === 'intertitre'
              ? avantIntertitre
              : precedent?.type === 'intertitre'
                ? apresIntertitre
                : '12px';

        if (bloc.type === 'intertitre') {
          return (
            <Intertitre
              key={index}
              style={{
                margin: `${haut} 0 0`,
                fontFamily: 'var(--font-display)',
                fontWeight: 400,
                fontSize: tailleIntertitre,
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
                margin: `${haut} 0 0`,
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
              margin: `${haut} 0 0`,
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
