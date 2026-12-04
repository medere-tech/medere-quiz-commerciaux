import Link from 'next/link';

import { EtatVide } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { NouveauQuestionnaire } from '@/composants/qualite/NouveauQuestionnaire';
import { titreArchives, type LigneQuestionnaire } from '@/lib/qualite/liste';

/**
 * B1 · La liste des questionnaires (maquette 10, `q-qual-list.jsx`).
 *
 * **Un seul balisage, trois dessins**, choisis par le CSS : à 1280, un tableau
 * à cinq colonnes, les envois en échec dans la leur ; à 1024, quatre colonnes,
 * les envois sous le titre ; au téléphone, des cartes empilées. Le tableau n'a
 * aucun trait sous ses lignes : chaque ligne est une carte.
 *
 * Chaque ligne est un lien vers le questionnaire (B2). Aucune phrase n'est
 * composée ici : elles viennent de `ligneQuestionnaire`.
 *
 * **Les questionnaires archivés quittent la liste courante** et passent dans
 * une section repliée, en bas, aux mêmes lignes : un essai archivé n'encombre
 * plus la liste, et rien n'est caché pour autant. La maquette ne dessine pas
 * l'archivage : la section reprend le repli des questions réussies de la
 * correction (`details`, résumé en carte, chevron), sans JavaScript.
 */

export function EnTeteListe({ action }: { action?: boolean }) {
  return (
    <div className="qualite-entete">
      <div className="qualite-entete-texte">
        <h1 className="qualite-titre">Questionnaires</h1>
        <p className="qualite-sous-titre">
          Rédigez, diffusez par un lien, suivez les résultats et produisez les preuves.
        </p>
      </div>
      {action && (
        <div className="qualite-entete-action">
          <NouveauQuestionnaire />
        </div>
      )}
    </div>
  );
}

/** Les envois en échec : à relancer d'abord, la reprise automatique ensuite. */
function Envois({ ligne, vide }: { ligne: LigneQuestionnaire; vide: boolean }) {
  if (!ligne.aRelancer && !ligne.repriseAutomatique) {
    return vide ? <span className="qualite-envois-aucun">Aucun envoi en échec</span> : null;
  }
  return (
    <span className="qualite-envois">
      {ligne.aRelancer && (
        <span className="qualite-envois-relancer">
          <Icone nom="alert" taille={14} couleur="var(--status-danger-texte)" />
          {ligne.aRelancer}
        </span>
      )}
      {ligne.repriseAutomatique && <span className="qualite-envois-reprise">{ligne.repriseAutomatique}</span>}
    </span>
  );
}

function Ligne({ ligne }: { ligne: LigneQuestionnaire }) {
  const aDesEnvois = ligne.aRelancer !== null || ligne.repriseAutomatique !== null;
  return (
    <li>
      <Link href={ligne.route} className="qualite-ligne">
        <span className="qualite-ligne-titre">
          <span className="qualite-ligne-nom">{ligne.titre}</span>
          {/* Sous le titre, sauf à 1280 où les envois ont leur colonne. */}
          {aDesEnvois && (
            <span className="qualite-ligne-envois-sous">
              <Envois ligne={ligne} vide={false} />
            </span>
          )}
        </span>
        <span className="qualite-ligne-edition">
          {ligne.edition ? (
            <>
              <span className="qualite-ligne-numero">
                <span className="qualite-ligne-numero-long">Édition </span>n° {ligne.edition.numero}
              </span>
              <EtiquetteQuestionnaire ton={ligne.edition.ton}>{ligne.edition.libelle}</EtiquetteQuestionnaire>
            </>
          ) : (
            <span className="qualite-ligne-discret">Aucune édition</span>
          )}
        </span>
        <span className={ligne.terminesDiscret ? 'qualite-ligne-termines qualite-ligne-discret' : 'qualite-ligne-termines'}>
          {ligne.termines}
        </span>
        <span className="qualite-ligne-envois-colonne">
          <Envois ligne={ligne} vide />
        </span>
        <span className="qualite-ligne-chevron" aria-hidden="true">
          <Icone nom="chevronRight" taille={18} couleur="var(--neutral-50)" />
        </span>
      </Link>
    </li>
  );
}

export function ListeQuestionnaires({ lignes }: { lignes: readonly LigneQuestionnaire[] }) {
  if (lignes.length === 0) {
    return (
      <div className="page-qualite">
        <EnTeteListe />
        <div className="qualite-liste">
          <EtatVide
            picto="notes"
            titre="Créez votre premier questionnaire"
            texte="Aucun questionnaire pour l'instant. Créez le premier : vous pourrez le rédiger, le prévisualiser, puis le diffuser par un lien."
            actions={<NouveauQuestionnaire />}
          />
        </div>
      </div>
    );
  }

  const courantes = lignes.filter((ligne) => !ligne.archive);
  const archivees = lignes.filter((ligne) => ligne.archive);

  return (
    <div className="page-qualite">
      <EnTeteListe action />
      <div className="qualite-liste">
        {courantes.length > 0 ? (
          <>
            <div className="qualite-ligne-entetes" aria-hidden="true">
              <span>Questionnaire</span>
              <span>Édition courante</span>
              <span>Ont terminé</span>
              <span className="qualite-ligne-envois-colonne">Envois en échec</span>
              <span />
            </div>
            <ul className="qualite-lignes" aria-label="Questionnaires">
              {courantes.map((ligne) => (
                <Ligne key={ligne.id} ligne={ligne} />
              ))}
            </ul>
          </>
        ) : (
          <p className="qualite-liste-note">Aucun questionnaire en cours : tous sont archivés.</p>
        )}
        {archivees.length > 0 && (
          <details className="qualite-archives">
            <summary className="qualite-archives-resume">
              <span className="qualite-archives-titre">{titreArchives(archivees.length)}</span>
              <span className="qualite-archives-chevron" aria-hidden="true">
                <Icone nom="chevronDown" taille={16} couleur="var(--neutral-60)" />
              </span>
            </summary>
            <ul className="qualite-lignes qualite-archives-lignes" aria-label="Questionnaires archivés">
              {archivees.map((ligne) => (
                <Ligne key={ligne.id} ligne={ligne} />
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
