import type { ReactNode } from 'react';

/**
 * Le titre d'une section de l'éditeur (maquette 10, `SecTitle`) : son numéro
 * dans une pastille, le titre, une indication discrète, et une action à
 * droite. L'action passe sous le titre au téléphone (`systeme.css`).
 */
export function TitreDeSection({
  id,
  numero,
  indice,
  action,
  children,
}: {
  id: string;
  numero: number;
  indice?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="editeur-section-titre">
      <span className="editeur-section-numero" aria-hidden>
        {numero}
      </span>
      <h2 id={id}>{children}</h2>
      {indice && <span className="editeur-section-indice">{indice}</span>}
      {action && <span className="editeur-section-action">{action}</span>}
    </div>
  );
}
