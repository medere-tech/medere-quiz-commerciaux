import type { Route } from 'next';
import Link from 'next/link';

import { Icone } from '@/composants/ds/Icone';
import { BoutonImprimer } from '@/composants/qualite/attestation/BoutonImprimer';
import { chaineCss, type VueAttestation } from '@/lib/qualite/attestation';

/**
 * B7 · L'attestation, version écran et version imprimée d'un même document
 * (maquette 10, B7Screen, B7ScreenMobile, B7Print1, B7Print2).
 *
 * **Composant serveur** : seul « Imprimer » s'exécute dans le navigateur. Ce
 * que la page reçoit est la vue, rendue ici en HTML ; aucun objet du serveur
 * ne descend tel quel.
 *
 * **Chaque feuille imprimée s'identifie seule.** Une feuille qui se détache de
 * son agrafe garde, en tête, le titre, l'édition, le jour de génération et
 * « nominatif, confidentiel », et, en pied, « Page x sur y ». Ce sont les
 * zones de marge de `@page` : elles valent pour toutes les feuilles, y compris
 * celle des notes, que l'en-tête répété d'un tableau ne couvrirait pas. Leur
 * texte dépend de l'édition : il s'écrit dans un `<style>` de la page, passé
 * par `chaineCss`, qui l'empêche de refermer la balise.
 */
export function Attestation({ vue, editionId }: { vue: VueAttestation; editionId: string }) {
  const regleDePage =
    '@page { size: A4 portrait; margin: 20mm 15mm 18mm; ' +
    `@top-left { content: ${chaineCss(vue.enTeteRepete)}; } ` +
    '@bottom-right { content: "Page " counter(page) " sur " counter(pages); } }';

  return (
    <div className="attestation">
      <style>{regleDePage}</style>

      <div className="attestation-barre">
        <Link href={`/qualite/editions/${encodeURIComponent(editionId)}` as Route} className="retour-statistiques">
          <Icone nom="chevronRight" taille={16} style={{ transform: 'rotate(180deg)' }} />
          <span className="attestation-retour-long">Résultats de l’édition n° {vue.numero}</span>
          <span className="attestation-retour-court">Résultats</span>
        </Link>
        <BoutonImprimer />
      </div>

      <main className="attestation-feuille">
        <p className="attestation-provenance">{vue.provenance}</p>
        <h1 className="attestation-titre">{vue.titre}</h1>
        <p className="attestation-edition">{vue.edition}</p>
        <p className="attestation-empreinte">{vue.empreinte}</p>

        <dl className="attestation-totaux">
          {vue.totaux.map(({ libelle, valeur }) => (
            <div key={libelle} className="attestation-total">
              <dt>{libelle}</dt>
              <dd>{valeur}</dd>
            </div>
          ))}
        </dl>

        <h2 className="attestation-section">Tentatives</h2>
        {vue.tentatives.length === 0 ? (
          <p className="attestation-texte">Aucune tentative n’a été commencée.</p>
        ) : (
          <table className="attestation-tentatives">
            <thead>
              <tr>
                <th scope="col">Salarié</th>
                <th scope="col">N°</th>
                <th scope="col">Statut</th>
                <th scope="col">Commencée</th>
                <th scope="col">Terminée</th>
                <th scope="col">Score</th>
                <th scope="col">Plan remis</th>
              </tr>
            </thead>
            <tbody>
              {vue.tentatives.map((t) => (
                <tr key={`${t.salarie}|${String(t.numero)}|${t.commencee}`}>
                  <th scope="row" className="attestation-salarie">
                    {t.salarie}
                    <span className="attestation-numero-court">, tentative {t.numero}</span>
                  </th>
                  <td className="attestation-numero">{t.numero}</td>
                  <td data-libelle="Statut">{t.statut}</td>
                  <td data-libelle="Commencée">{t.commencee}</td>
                  <td data-libelle="Terminée">{t.terminee}</td>
                  <td data-libelle="Score">{t.score}</td>
                  <td data-libelle="Plan remis">{t.plan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h2 className="attestation-section">Rapports d’état envoyés</h2>
        {vue.rapports.length === 0 ? (
          <p className="attestation-texte">Aucun rapport d’état n’a encore été établi pour cette édition.</p>
        ) : (
          <ul className="attestation-rapports">
            {vue.rapports.map((ligne) => (
              <li key={ligne}>{ligne}</li>
            ))}
          </ul>
        )}
        {vue.rapportManquant && <p className="attestation-texte">{vue.rapportManquant}</p>}

        <h2 className="attestation-section">Notes</h2>
        {vue.notes.map((note) => (
          <p key={note} className="attestation-texte">
            {note}
          </p>
        ))}
      </main>
    </div>
  );
}
