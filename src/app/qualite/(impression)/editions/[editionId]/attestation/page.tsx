import type { Metadata, Route } from 'next';
import { cache } from 'react';

import { EtatVide } from '@/composants/ds/etats';
import { Bouton } from '@/composants/ds/primitives';
import { Attestation } from '@/composants/qualite/attestation/Attestation';
import { vueAttestation, type VueAttestation } from '@/lib/qualite/attestation';
import { accesQualite } from '@/lib/serveur/acces-qualite';
import { ErreurEtat, ErreurIntrouvable } from '@/lib/serveur/erreurs-questionnaires';
import { donneesAttestation } from '@/lib/serveur/questionnaires';

/**
 * B7 · L'attestation d'une édition ouverte ou close, à imprimer ou à
 * enregistrer en PDF.
 *
 * **L'accès se juge ici aussi**, avant toute lecture, comme sur toutes les
 * pages de l'espace (`acces-qualite.ts`).
 *
 * **Chaque affichage est journalisé** (`donneesAttestation`, décision du
 * 30 novembre 2026). Le titre du document — le nom que propose
 * « Enregistrer en PDF » — en dépend aussi : la lecture passe par `cache`, pour
 * que `generateMetadata` et la page la partagent. Une requête, une lecture,
 * **une seule entrée au journal**.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ editionId: string }> };

type Lecture =
  | { statut: 'lue'; vue: VueAttestation }
  | { statut: 'introuvable' }
  | { statut: 'brouillon'; message: string };

/** Introuvable et brouillon sont des écrans ; toute autre erreur remonte en panne. */
const lire = cache(async (editionId: string): Promise<Lecture> => {
  try {
    return { statut: 'lue', vue: vueAttestation(await donneesAttestation(editionId)) };
  } catch (erreur) {
    if (erreur instanceof ErreurIntrouvable) return { statut: 'introuvable' };
    if (erreur instanceof ErreurEtat) return { statut: 'brouillon', message: erreur.message };
    throw erreur;
  }
});

export async function generateMetadata({ params }: Parametres): Promise<Metadata> {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return {};
  const lecture = await lire((await params).editionId);
  return lecture.statut === 'lue' ? { title: lecture.vue.nomDocument } : {};
}

export default async function PageAttestation({ params }: Parametres) {
  const acces = await accesQualite();
  if (acces.statut !== 'ouvert') return null;

  const { editionId } = await params;
  const lecture = await lire(editionId);
  if (lecture.statut === 'lue') return <Attestation vue={lecture.vue} editionId={editionId} />;

  return (
    <main className="attestation-vide">
      <EtatVide
        picto="question"
        titre={lecture.statut === 'introuvable' ? 'Cette édition n’existe pas' : 'Aucune attestation pour un brouillon'}
        texte={
          lecture.statut === 'introuvable'
            ? 'Elle a peut-être été supprimée, ou le lien est incomplet. La liste des questionnaires montre ceux qui existent.'
            : lecture.message
        }
        actions={
          <Bouton taille="lg" variante="secondaire" href={'/qualite' as Route}>
            Voir les questionnaires
          </Bouton>
        }
      />
    </main>
  );
}
