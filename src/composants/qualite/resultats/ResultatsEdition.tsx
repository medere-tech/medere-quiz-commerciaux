import type { Route } from 'next';
import Link from 'next/link';

import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte, Meta } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { CarteDiffusion } from '@/composants/qualite/resultats/CarteDiffusion';
import { CloreEdition } from '@/composants/qualite/resultats/CloreEdition';
import { EffectifDeclare } from '@/composants/qualite/resultats/EffectifDeclare';
import { EmpreinteEdition } from '@/composants/qualite/resultats/EmpreinteEdition';
import { LienEnTete } from '@/composants/qualite/resultats/LienEnTete';
import { MarqueurRapportFinal } from '@/composants/qualite/resultats/MarqueurRapportFinal';
import { RapportsEtat } from '@/composants/qualite/resultats/RapportsEtat';
import { TableauSalaries } from '@/composants/qualite/resultats/TableauSalaries';
import type { CarteCompteurs, CarteTaux, VueResultats } from '@/lib/qualite/resultats';
import type { SalarieVue } from '@/lib/qualite/salaries';

/**
 * B6 · Les résultats d'une édition ouverte ou close (maquette 10, B6Results,
 * B6Results1024, B6Mobile, B6Empty).
 *
 * **Les noms n'arrivent que par `salaries`** (`vueSalaries`), et ne
 * s'affichent que dans le tableau des salariés (`TableauSalaries`) ; tout le
 * reste de l'écran vient de `vueResultats`, qui n'en porte aucun. Les deux
 * sorties de noms de l'outil partent d'ici : l'export CSV, qui se télécharge,
 * et l'attestation imprimable (B7), qui s'ouvre comme une page.
 *
 * Rien ne classe : les taux et les compteurs restent dans l'encre du texte,
 * les états dans l'ordre du parcours ; le ton d'erreur ne sert qu'aux envois
 * en échec et à une empreinte qui ne se vérifie plus.
 */
export function ResultatsEdition({
  vue,
  salaries,
  questionnaireId,
  titreQuestionnaire,
  lienSalarie,
}: {
  vue: VueResultats;
  salaries: readonly SalarieVue[];
  questionnaireId: string;
  titreQuestionnaire: string;
  lienSalarie: string;
}) {
  const retour = `/qualite/questionnaires/${encodeURIComponent(questionnaireId)}` as Route;

  return (
    <div className="page-qualite resultats">
      <div className="qualite-q-entete">
        <Link href={retour} className="retour-statistiques qualite-retour">
          <Icone nom="chevronRight" taille={16} style={{ transform: 'rotate(180deg)' }} />
          {titreQuestionnaire}
        </Link>
        <div className="resultats-entete">
          <div className="resultats-entete-texte">
            <span className="resultats-titre-ligne">
              <h1 className="qualite-titre">Édition n° {vue.numero}</h1>
              <EtiquetteQuestionnaire ton={vue.etiquette.ton}>{vue.etiquette.libelle}</EtiquetteQuestionnaire>
            </span>
            <span className="resultats-dates">
              {vue.dates.map((date) => (
                <Meta key={date}>{date}</Meta>
              ))}
            </span>
            {vue.statut === 'ouverte' && !vue.aucuneTentative && <LienEnTete lien={lienSalarie} />}
          </div>
          {(salaries.length > 0 || vue.cloture) && (
            <div className="resultats-entete-actions">
              {salaries.length > 0 && (
                <Bouton
                  taille="lg"
                  variante="fantome"
                  telechargement={`/api/qualite/editions/${encodeURIComponent(vue.editionId)}/export`}
                  iconeGauche={<Icone nom="download" taille={16} couleur="currentColor" />}
                >
                  Exporter en CSV
                </Bouton>
              )}
              {salaries.length > 0 && (
                <Bouton
                  taille="lg"
                  variante="fantome"
                  href={`/qualite/editions/${encodeURIComponent(vue.editionId)}/attestation` as Route}
                  // Afficher l'attestation l'inscrit au journal : un préchargement
                  // ne doit pas en inscrire une que personne n'a demandée.
                  prechargement={false}
                  iconeGauche={<Icone nom="printer" taille={16} couleur="currentColor" />}
                >
                  Attestation
                </Bouton>
              )}
              {vue.cloture && (
                <CloreEdition editionId={vue.editionId} numero={vue.numero} phrases={vue.cloture} taille="lg" />
              )}
            </div>
          )}
        </div>
      </div>

      {vue.marqueur && (
        <MarqueurRapportFinal editionId={vue.editionId} texte={vue.marqueur.texte} produire={vue.marqueur.produire} />
      )}

      {vue.aucuneTentative && vue.statut === 'ouverte' ? (
        <CarteDiffusion lien={lienSalarie} />
      ) : (
        <>
          <div className="resultats-taux">
            {vue.taux.map((taux) => (
              <Taux key={taux.titre} taux={taux} />
            ))}
          </div>
          <div className="resultats-compteurs">
            {vue.compteurs.map((carte) => (
              <Compteurs key={carte.titre} carte={carte} />
            ))}
          </div>
          {salaries.length > 0 && <TableauSalaries editionId={vue.editionId} salaries={salaries} />}
        </>
      )}

      <div className="resultats-colonnes">
        <EffectifDeclare editionId={vue.editionId} effectif={vue.effectif} />
        <RapportsEtat rapports={vue.rapports} />
      </div>

      <EmpreinteEdition empreinte={vue.empreinte} />
    </div>
  );
}

function Taux({ taux }: { taux: CarteTaux }) {
  return (
    <Carte rayon="var(--radius-xl)" rembourrage="var(--resultats-taux-rembourrage)">
      <h2 className="resultats-taux-titre">{taux.titre}</h2>
      <p className="resultats-taux-valeur">
        <span className="resultats-taux-pourcentage">{taux.pourcentage}</span>
        {taux.compte && <span className="resultats-taux-compte">{taux.compte}</span>}
      </p>
      <p className="resultats-taux-aide">{taux.aide}</p>
    </Carte>
  );
}

function Compteurs({ carte }: { carte: CarteCompteurs }) {
  return (
    <Carte rayon="var(--radius-xl)" rembourrage="18px 22px" elevation="petite">
      <h2 className="resultats-compteurs-titre">{carte.titre}</h2>
      <ul className="resultats-compteurs-lignes">
        {carte.lignes.map((ligne) => (
          <li key={ligne.libelle}>
            <span className="resultats-compteurs-valeur">{ligne.valeur}</span>
            <span className="resultats-compteurs-libelle">{ligne.libelle}</span>
          </li>
        ))}
      </ul>
    </Carte>
  );
}
