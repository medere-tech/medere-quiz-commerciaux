import type { LigneHistorique } from '@/lib/questionnaires/presentation';

/**
 * A8 · Les tentatives terminées, par leur score seul.
 *
 * **Rien n'en est redonné** : ni correction, ni questions ratées, ni plan. Un
 * salarié qui a échoué puis réussi ne retrouve pas ce qu'il a raté. Sans
 * tentative terminée, rien ne s'affiche.
 *
 * Des lignes à fond alterné, jamais un trait sous chaque ligne.
 */
export function HistoriqueTentatives({ lignes }: { lignes: readonly LigneHistorique[] }) {
  if (lignes.length === 0) return null;
  return (
    <section aria-labelledby="historique-tentatives" className="historique-q">
      <h2 id="historique-tentatives" className="historique-q-titre">
        Vos tentatives
      </h2>
      <ol className="historique-q-liste">
        {lignes.map((ligne) => (
          <li key={ligne.numero} className="historique-q-ligne">
            <span className="historique-q-numero">Tentative {ligne.numero}</span>
            <span className="historique-q-details">
              <span>{ligne.fin}</span>
              <span className="historique-q-score">{ligne.score}</span>
              <span>{ligne.issue}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
