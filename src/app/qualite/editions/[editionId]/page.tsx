import type { Route } from 'next';

import { EtatVide } from '@/composants/ds/etats';
import { Bouton } from '@/composants/ds/primitives';
import { DiffusionOuverte } from '@/composants/qualite/editeur/DiffusionOuverte';
import { EditeurBrouillon } from '@/composants/qualite/editeur/EditeurBrouillon';
import { EnTeteQuestionnaire } from '@/composants/qualite/PageQuestionnaire';
import { contenuSeul } from '@/lib/qualite/editeur';
import { instantParis } from '@/lib/questionnaires/presentation';
import { accesQualite } from '@/lib/serveur/acces-qualite';
import { lireEditeur } from '@/lib/serveur/questionnaires';
import { lienDeLEdition, lienSalarieDeLEdition } from '@/lib/serveur/rapports';

/**
 * B3 · Éditer un brouillon.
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

/** « depuis le 17 décembre à 14 h 20 » : l'instant se compose au moment de la lecture. */
async function depuisLOuverture(ouverteLeMs: number | null): Promise<string | null> {
  return ouverteLeMs === null ? null : instantParis(ouverteLeMs, Date.now());
}

export default async function PageEdition({ params }: Parametres) {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return null;

  const { editionId } = await params;
  const editeur = await lireEditeur(editionId);
  if (!editeur) return <EditionIntrouvable />;

  const { edition, titreQuestionnaire, maCopie, autres, destinatairesRapport } = editeur;
  const retour = `/qualite/questionnaires/${encodeURIComponent(edition.questionnaireId)}` as Route;
  // B5 : l'ouverture recharge cette page, qui rend alors le lien à diffuser.
  if (edition.statut === 'ouverte') {
    return (
      <DiffusionOuverte
        titreQuestionnaire={titreQuestionnaire || 'Le questionnaire'}
        questionnaireId={edition.questionnaireId}
        numero={edition.numero}
        lien={lienSalarieDeLEdition(edition.id)}
        depuis={await depuisLOuverture(edition.ouverteLeMs)}
      />
    );
  }
  if (edition.statut !== 'brouillon') {
    return (
      <div className="page-qualite">
        <EnTeteQuestionnaire titre={`Édition n° ${edition.numero}`} />
        <div className="qualite-liste">
          <EtatVide
            picto="question"
            titre="Cette édition ne se modifie plus"
            texte="Elle a été close : son contenu est figé. Pour changer les questions, créez une nouvelle édition depuis la page du questionnaire."
            actions={
              <Bouton taille="lg" variante="secondaire" href={retour}>
                Voir le questionnaire
              </Bouton>
            }
          />
        </div>
      </div>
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
