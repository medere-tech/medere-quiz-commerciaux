'use client';

import { Bouton, Meta } from '@/composants/ds/primitives';
import { nombreDePages, numerosDePage } from '@/lib/pagination';

/**
 * Pied de liste numéroté : Précédent, les numéros, Suivant, et où l'on en est.
 *
 * Ne sait rien de ce qu'il pagine : la page vit dans l'adresse de l'écran, et
 * `onPage` la change. Ce sont des boutons et non des liens, parce que changer
 * de page passe par `history.replaceState`, sans rendu du serveur.
 */
export function Pagination({
  page,
  total,
  parPage,
  nom,
  precision,
  onPage,
}: {
  page: number;
  total: number;
  parPage: number;
  /** Nom pluriel de ce qui est listé, pour nommer la navigation : « questions ». */
  nom: string;
  /** Ce qu'il faut ajouter au compte, l'ordre par exemple. */
  precision?: string;
  onPage: (page: number) => void;
}) {
  if (total === 0) return null;

  const derniere = nombreDePages(total, parPage);
  const premiere = (page - 1) * parPage + 1;
  const fin = Math.min(page * parPage, total);

  return (
    <nav className="pagination" aria-label={`Pages de la liste des ${nom}`}>
      {derniere > 1 && (
        <div className="pagination-commandes">
          <Bouton variante="secondaire" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Précédent
          </Bouton>
          <span className="pagination-numeros">
            {numerosDePage(page, derniere).map((numero, rang) =>
              numero === null ? (
                <span key={`saut-${rang}`} className="pagination-saut" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={numero}
                  type="button"
                  className="pagination-numero"
                  aria-label={`Page ${numero}`}
                  aria-current={numero === page ? 'page' : undefined}
                  onClick={() => numero !== page && onPage(numero)}
                >
                  {numero}
                </button>
              ),
            )}
          </span>
          <Bouton variante="secondaire" disabled={page >= derniere} onClick={() => onPage(page + 1)}>
            Suivant
          </Bouton>
        </div>
      )}
      <Meta aria-live="polite">{`${premiere} à ${fin} sur ${total}${precision ? `, ${precision}` : ''}`}</Meta>
    </nav>
  );
}
