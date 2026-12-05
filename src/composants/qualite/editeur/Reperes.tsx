import type { RepereDeFaute } from '@/lib/qualite/editeur';

/**
 * Où sont les fautes d'un champ : une ligne par faute, l'extrait où elle se
 * trouve, la faute marquée par le fond — jamais par un soulignement.
 *
 * Partagé par les mails et les plans (3 décembre 2026) : la même faute se
 * montre de la même façon partout. « Remplacer par » n'apparaît que si le
 * repère porte une suggestion, ce qu'un plan ne fait jamais.
 */
export function Reperes({
  reperes,
  etiquette,
  plusieursLignes,
  onMontrer,
  onRemplacer,
}: {
  reperes: RepereDeFaute[];
  /** « Fautes dans le corps », « Fautes dans le plan de réussite ». */
  etiquette: string;
  /** Le numéro de ligne n'aide que dans un texte qui en a plusieurs. */
  plusieursLignes: boolean;
  onMontrer: (repere: RepereDeFaute) => void;
  onRemplacer?: (repere: RepereDeFaute, nom: string) => void;
}) {
  if (reperes.length === 0) return null;
  return (
    <ul className="editeur-reperes" aria-label={etiquette}>
      {reperes.map((repere) => (
        <li key={repere.debut} className="editeur-repere">
          <span className="editeur-repere-extrait">
            {plusieursLignes && <span className="editeur-repere-ligne">Ligne {repere.ligne} :</span>}{' '}
            <span>
              {repere.avant}
              <mark className="editeur-repere-faute">{repere.faute}</mark>
              {repere.apres}
            </span>
          </span>
          <span className="editeur-repere-actions">
            <button type="button" className="editeur-lien" onClick={() => onMontrer(repere)}>
              Montrer dans le texte
            </button>
            {repere.suggestion && onRemplacer && (
              <button
                type="button"
                className="editeur-lien"
                onClick={() => onRemplacer(repere, repere.suggestion ?? '')}
              >
                Remplacer par {`{${repere.suggestion}}`}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
