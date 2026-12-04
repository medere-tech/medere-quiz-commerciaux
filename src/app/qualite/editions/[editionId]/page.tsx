import type { Route } from 'next';

import { EtatVide } from '@/composants/ds/etats';
import { Bouton } from '@/composants/ds/primitives';
import { EditeurBrouillon } from '@/composants/qualite/editeur/EditeurBrouillon';
import { EnTeteQuestionnaire } from '@/composants/qualite/PageQuestionnaire';
import { ResultatsEdition } from '@/composants/qualite/resultats/ResultatsEdition';
import { contenuSeul } from '@/lib/qualite/editeur';
import { vueResultats, type VueResultats } from '@/lib/qualite/resultats';
import { vueSalaries, type SalarieVue } from '@/lib/qualite/salaries';
import { accesQualite } from '@/lib/serveur/acces-qualite';
import { lireEditeur, resultatsEdition } from '@/lib/serveur/questionnaires';
import { lienDeLEdition, lienSalarieDeLEdition } from '@/lib/serveur/rapports';

/**
 * B3 · Éditer un brouillon ; B6 · les résultats d'une édition ouverte ou close.
 *
 * **L'accès se juge ici aussi**, avant toute lecture, comme sur les autres
 * pages de l'espace (`acces-qualite.ts`).
 *
 * **Ce que le navigateur reçoit** : le contenu du brouillon, la copie de
 * travail de la personne connectée, et des copies des autres **leur adresse
 * et leur instant, rien d'autre** (`lireEditeur`). Les propriétés passées à
 * l'éditeur sont listées une à une : aucun objet du serveur n'est transmis
 * tel quel, pour qu'un champ ajouté plus tard n'entre pas dans la charge RSC
 * sans qu'on l'ait décidé.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ editionId: string }> };

/**
 * Les résultats mis en phrases, à l'instant de la lecture : « 7 décembre » se
 * compose maintenant. Deux vues d'une même lecture : `vueResultats`, sans un
 * nom, et `vueSalaries`, le tableau nominatif — la liste exacte de ce que le
 * navigateur reçoit d'un salarié.
 */
async function lesResultats(editionId: string): Promise<{ vue: VueResultats; salaries: SalarieVue[] }> {
  const resultats = await resultatsEdition(editionId);
  const maintenantMs = Date.now();
  return { vue: vueResultats(resultats, maintenantMs), salaries: vueSalaries(resultats, maintenantMs) };
}

export default async function PageEdition({ params }: Parametres) {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return null;

  const { editionId } = await params;
  const editeur = await lireEditeur(editionId);
  if (!editeur) return <EditionIntrouvable />;

  const { edition, titreQuestionnaire, maCopie, autres, destinatairesRapport } = editeur;
  // B6 : ouverte ou close, les résultats, mis en phrases ; les noms ne passent que par `vueSalaries`.
  if (edition.statut !== 'brouillon') {
    const { vue, salaries } = await lesResultats(edition.id);
    return (
      <ResultatsEdition
        vue={vue}
        salaries={salaries}
        questionnaireId={edition.questionnaireId}
        titreQuestionnaire={titreQuestionnaire || 'Le questionnaire'}
        lienSalarie={lienSalarieDeLEdition(edition.id)}
      />
    );
  }

  return (
    <EditeurBrouillon
      editionId={edition.id}
      questionnaireId={edition.questionnaireId}
      titreQuestionnaire={titreQuestionnaire || 'Le questionnaire'}
      numero={edition.numero}
      contenu={contenuSeul(edition)}
      version={edition.version}
      modifieLeMs={edition.modifieLeMs}
      modifiePar={edition.modifiePar}
      moi={acces.session.email}
      maCopie={maCopie && { contenu: maCopie.contenu, versionDeBase: maCopie.versionDeBase, ecriteLeMs: maCopie.ecriteLeMs }}
      autres={autres.map(({ par, ecriteLeMs }) => ({ par, ecriteLeMs }))}
      destinatairesRapport={destinatairesRapport}
      lienQualite={lienDeLEdition(edition.id)}
    />
  );
}

function EditionIntrouvable() {
  return (
    <div className="page-qualite">
      <EnTeteQuestionnaire titre="Édition introuvable" />
      <div className="qualite-liste">
        <EtatVide
          picto="question"
          titre="Cette édition n’existe pas"
          texte="Elle a peut-être été supprimée, ou le lien est incomplet. La liste des questionnaires montre ceux qui existent."
          actions={
            <Bouton taille="lg" variante="secondaire" href={'/qualite' as Route}>
              Voir les questionnaires
            </Bouton>
          }
        />
      </div>
    </div>
  );
}
