import type { EnregistrementAirtable } from './contrat.ts';
import { estDuDomaine } from '../auth/domaine.ts';

/**
 * Contrat d'interface avec la table Commerciaux d'Airtable, et conversion de
 * ses lignes en annuaire.
 *
 * Référence : docs/airtable-formations.md, section « Table Commerciaux ».
 *
 * **Ce module est importé par un script Node lancé sans résolveur d'alias**
 * (`node --env-file=.env.local scripts/….ts`) : imports relatifs avec
 * extension, aucun `@/`, aucun `server-only`.
 *
 * Fonctions pures : aucun appel réseau, aucune écriture.
 */

export const TABLE_COMMERCIAUX = 'tblaDpXcgiNZfcJiO';

/** Accès par identifiants de champs, jamais par nom : un nom se renomme d'un clic. */
export const CHAMPS_COMMERCIAL = {
  adresse: 'fldLeVuw8xOKAXXAa',
  nom: 'fldqL6GltlCdw16ur',
  statut: 'fldxi89ZfmHRj2CF4',
  slack: 'fldSXmJ0ZQytalyGt',
} as const;

/**
 * Identifiant de l'option « Actif » du champ Statut. L'API rend le nom de
 * l'option, pas son identifiant : le libellé se résout par le schéma de la
 * table, à partir de cet identifiant, puis se passe à `convertirCommerciaux`.
 */
export const OPTION_ACTIF = 'selL6zT24wBf7KSiK';

export type MembreAnnuaire = {
  airtableId: string;
  email: string;
  nom: string;
  /**
   * L'identifiant Slack de la personne ; `null` quand sa ligne n'en porte pas.
   * Elle reste membre : elle est seulement injoignable sur Slack.
   *
   * Facultatif : un miroir écrit avant ce champ n'en a pas, et il doit rester
   * lisible, la connexion en dépend. Absent veut dire « pas encore lu ».
   */
  slack?: string | null;
};

export type MotifEcart = 'sansAdresse' | 'horsDomaine' | 'adresseInvalide' | 'doublon';

export type LigneEcartee = { airtableId: string; nom: string; motif: MotifEcart };

export type AnnuaireCommerciaux = {
  membres: MembreAnnuaire[];
  ecartees: LigneEcartee[];
};

function texte(valeur: unknown): string {
  return typeof valeur === 'string' ? valeur.trim() : '';
}

/** Forme minimale : une partie locale, un arobase, un domaine, sans blanc. */
const FORME_ADRESSE = /^[^\s@]+@[^\s@]+$/;

/**
 * Convertit les lignes de la table en annuaire des commerciaux actifs.
 *
 * - Seuls les actifs comptent : un inactif n'est ni membre ni écarté.
 * - Un actif dont l'adresse est absente, mal formée, hors du domaine ou déjà
 *   prise par une ligne précédente est écarté, avec son motif, pour le compte
 *   rendu — jamais écrit en silence, jamais au prix des autres.
 * - Un actif sans identifiant Slack reste membre, avec `slack: null` : l'écarter
 *   lui retirerait le claim `commercial` et ses statistiques.
 * - Les adresses sont normalisées (espaces, minuscules) et les membres triés
 *   par adresse, pour un résultat stable d'une lecture à l'autre.
 */
export function convertirCommerciaux(
  enregistrements: EnregistrementAirtable[],
  libelleActif: string,
  domaine: string,
): AnnuaireCommerciaux {
  const membres: MembreAnnuaire[] = [];
  const ecartees: LigneEcartee[] = [];
  const vues = new Set<string>();

  for (const enregistrement of enregistrements) {
    const champs = enregistrement.fields;
    if (champs[CHAMPS_COMMERCIAL.statut] !== libelleActif) continue;

    const nom = texte(champs[CHAMPS_COMMERCIAL.nom]);
    const email = texte(champs[CHAMPS_COMMERCIAL.adresse]).toLowerCase();
    const ecarter = (motif: MotifEcart) =>
      ecartees.push({ airtableId: enregistrement.id, nom, motif });

    if (email.length === 0) ecarter('sansAdresse');
    else if (!FORME_ADRESSE.test(email)) ecarter('adresseInvalide');
    else if (!estDuDomaine(email, domaine)) ecarter('horsDomaine');
    else if (vues.has(email)) ecarter('doublon');
    else {
      vues.add(email);
      membres.push({
        airtableId: enregistrement.id,
        email,
        nom,
        // Jamais `undefined` : Firestore le refuse, et tout le miroir avec.
        slack: texte(champs[CHAMPS_COMMERCIAL.slack]) || null,
      });
    }
  }

  membres.sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
  return { membres, ecartees };
}
