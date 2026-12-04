import type { Route } from 'next';
import Link from 'next/link';

import { Icone } from '@/composants/ds/Icone';
import { Carte, Meta } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { CarteDiffusion } from '@/composants/qualite/resultats/CarteDiffusion';
import { CloreEdition } from '@/composants/qualite/resultats/CloreEdition';
import { EffectifDeclare } from '@/composants/qualite/resultats/EffectifDeclare';
import { EmpreinteEdition } from '@/composants/qualite/resultats/EmpreinteEdition';
import { LienEnTete } from '@/composants/qualite/resultats/LienEnTete';
import { MarqueurRapportFinal } from '@/composants/qualite/resultats/MarqueurRapportFinal';
import { RapportsEtat } from '@/composants/qualite/resultats/RapportsEtat';
import type { CarteCompteurs, CarteTaux, VueResultats } from '@/lib/qualite/resultats';

/**
 * B6 · Les résultats d'une édition ouverte ou close (maquette 10, B6Results,
 * B6Results1024, B6Mobile, B6Empty).
 *
 * **Ce lot ne porte aucun nom de salarié.** Le tableau nominatif, l'échange
 * avec Vanessa, l'export CSV et l'attestation font le lot suivant ; d'ici là,
 * la page ne reçoit que des phrases (`vueResultats`), et rien ici ne peut en
 * afficher un.
 *
 * Rien ne classe : les taux et les compteurs restent dans l'encre du texte,
 * les états dans l'ordre du parcours ; le ton d'erreur ne sert qu'aux envois
 * en échec et à une empreinte qui ne se vérifie plus.
 */
export function ResultatsEdition({
  vue,
  questionnaireId,
  titreQuestionnaire,
  lienSalarie,
}: {
  vue: VueResultats;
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
          {vue.cloture && (
            <div className="resultats-entete-actions">
              <CloreEdition editionId={vue.editionId} numero={vue.numero} phrases={vue.cloture} taille="lg" />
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
