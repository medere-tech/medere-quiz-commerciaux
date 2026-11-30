import 'server-only';

import { Timestamp } from 'firebase-admin/firestore';

import { libelleOption, lireCommerciaux } from '@/lib/airtable/client';
import {
  CHAMPS_COMMERCIAL,
  OPTION_ACTIF,
  TABLE_COMMERCIAUX,
  convertirCommerciaux,
  type LigneEcartee,
} from '@/lib/airtable/commerciaux';
import { ErreurSynchronisation } from '@/lib/airtable/synchronisation';
import { envServeur } from '@/lib/env/serveur';
import { firestoreAdmin } from '@/lib/firebase/admin';

/**
 * Synchronisation de l'annuaire des commerciaux, d'Airtable vers Firestore.
 *
 * Un seul document, `annuaire/commerciaux`, réécrit en entier : il reflète
 * exactement la table, sans résidu d'une version précédente. Le flux est à sens
 * unique — rien ne retourne vers Airtable.
 *
 * **Deux garde-fous, et dans les deux cas le miroir reste intact.**
 *
 * 1. L'option « Actif » a disparu du schéma : son libellé est introuvable, et
 *    un libellé ne se devine pas. Comparer au mauvais nom viderait l'annuaire.
 * 2. Aucun membre retenu, que le miroir existe ou non : un annuaire vide
 *    retirerait l'accès à toute l'équipe, une table filtrée ou un incident ne
 *    doit pas pouvoir le provoquer.
 */

export const DOCUMENT_ANNUAIRE = 'annuaire/commerciaux';

export type RapportAnnuaire = {
  luesAirtable: number;
  membres: number;
  ecartees: LigneEcartee[];
};

export async function synchroniserCommerciaux(): Promise<RapportAnnuaire> {
  const libelleActif = await libelleOption(
    TABLE_COMMERCIAUX,
    CHAMPS_COMMERCIAL.statut,
    OPTION_ACTIF,
  );

  if (libelleActif === undefined) {
    throw new ErreurSynchronisation(
      `L'option « Actif » du champ Statut de la table Commerciaux est introuvable ` +
        `dans le schéma Airtable (${OPTION_ACTIF}). La synchronisation de l'annuaire ` +
        `est interrompue sans rien modifier : sans ce libellé, on ne sait pas qui est ` +
        `actif. Vérifiez que l'option existe encore, puis relancez.`,
    );
  }

  const enregistrements = await lireCommerciaux();
  const { membres, ecartees } = convertirCommerciaux(
    enregistrements,
    libelleActif,
    envServeur.domaineAutorise,
  );

  /*
   * Zéro membre n'est jamais écrit, miroir présent ou absent. Un miroir vide
   * vaut « personne n'est commercial » : il retirerait l'accès à toute l'équipe,
   * alors qu'un miroir absent laisse chacun garder son parcours. Une première
   * synchronisation sur une table vide ou mal lue ne doit donc rien écrire non
   * plus.
   */
  if (membres.length === 0) {
    throw new ErreurSynchronisation(
      `Aucun commercial actif exploitable n'a été reçu d'Airtable ` +
        `(${enregistrements.length} ${enregistrements.length > 1 ? 'lignes lues' : 'ligne lue'}, ` +
        `${ecartees.length} ${ecartees.length > 1 ? 'écartées' : 'écartée'}). ` +
        `La synchronisation de l'annuaire est interrompue et rien n'a été modifié. ` +
        `Vérifiez dans la table Commerciaux que des lignes ont le statut actif, ` +
        `qu'elles portent une adresse du domaine autorisé, puis relancez.`,
    );
  }

  const reference = firestoreAdmin().doc(DOCUMENT_ANNUAIRE);
  await reference.set({
    membres,
    ecartees,
    syncLe: Timestamp.now(),
  });

  return { luesAirtable: enregistrements.length, membres: membres.length, ecartees };
}
