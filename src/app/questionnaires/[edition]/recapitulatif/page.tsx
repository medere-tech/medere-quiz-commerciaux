import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { Recapitulatif } from '@/composants/questionnaires/Recapitulatif';
import { lireSession } from '@/lib/auth/session-serveur';
import { bonnesRequises } from '@/lib/questionnaires/modele';
import {
  enjeuxDeTerminer,
  lignesRecapitulatif,
  phraseRecapitulatif,
  phraseSansReponse,
} from '@/lib/questionnaires/presentation';
import { lirePassation } from '@/lib/serveur/passations';

/**
 * A4 · Le récapitulatif d'une tentative en cours, avant de la terminer.
 *
 * Comme la passation, **il n'y a de récapitulatif que d'une tentative en
 * cours** : sans elle — terminée, interrompue, jamais commencée —, l'écran de
 * l'édition dit quoi faire. C'est aussi là qu'on revient après « Terminer » :
 * le résultat y est rendu.
 *
 * Les phrases se composent ici, côté serveur : le module de présentation et la
 * décision de réussite (`bonnesRequises`) ne partent pas dans le navigateur.
 */
export const dynamic = 'force-dynamic';

type Parametres = { params: Promise<{ edition: string }> };

export default async function PageRecapitulatif({ params }: Parametres) {
  if (!(await lireSession())) return null;

  const { edition } = await params;
  const vue = await lirePassation(edition);
  if (!vue || vue.tentative?.statut !== 'enCours') redirect(`/questionnaires/${encodeURIComponent(edition)}` as Route);

  const lignes = lignesRecapitulatif(vue.questions, vue.tentative.reponses);
  const total = lignes.length;
  return (
    <Recapitulatif
      editionId={vue.edition.id}
      lignes={lignes}
      phrase={phraseRecapitulatif(lignes)}
      avertissement={phraseSansReponse(lignes.filter((ligne) => !ligne.repondue).map((ligne) => ligne.numero))}
      enjeux={enjeuxDeTerminer({
        bonnesRequises: bonnesRequises(total, vue.edition.seuil),
        total,
        seuil: vue.edition.seuil,
        delaiRattrapageJours: vue.edition.delaiRattrapageJours,
        avecChoixMultiple: vue.questions.some((question) => question.type === 'choixMultiple'),
      })}
    />
  );
}
