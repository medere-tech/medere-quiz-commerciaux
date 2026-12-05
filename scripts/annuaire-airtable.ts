/**
 * La table Commerciaux d'Airtable, lue directement : **lecture seule**, deux
 * GET et rien d'autre. Partagé par `bascule-commerciaux.ts` et
 * `effacer-entrainement.ts`, qui doivent tous deux pouvoir juger l'annuaire
 * sans dépendre du miroir `annuaire/commerciaux`.
 *
 * Il ne peut pas importer `src/lib/airtable/client.ts` (`server-only`, et il
 * lit l'environnement validé de l'application) : il refait les deux lectures,
 * avec le même contrat — identifiants de champs, liste `fields[]`, GET seul. Le
 * libellé de l'option « Actif » se résout par le schéma de la table, comme le
 * fait l'application. `tests/statistiques/bascule.test.ts` vérifie que ce
 * fichier n'écrit pas.
 *
 * Variables lues : AIRTABLE_TOKEN, AIRTABLE_BASE_ID.
 */

import {
  CHAMPS_COMMERCIAL,
  OPTION_ACTIF,
  TABLE_COMMERCIAUX,
  convertirCommerciaux,
} from '../src/lib/airtable/commerciaux.ts';
import type { EnregistrementAirtable } from '../src/lib/airtable/contrat.ts';

const RACINE_AIRTABLE = 'https://api.airtable.com/v0';
const TAILLE_PAGE = 100;
const PAGES_MAXIMUM = 50;
const PAUSE_ENTRE_PAGES_MS = 250;

export function exiger(nom: string): string {
  const valeur = process.env[nom];
  if (!valeur || valeur.trim() === '') {
    throw new Error(`La variable ${nom} est absente de l'environnement (.env.local).`);
  }
  return valeur.trim();
}

function pause(millisecondes: number): Promise<void> {
  return new Promise((resoudre) => setTimeout(resoudre, millisecondes));
}

/** Un GET Airtable. La méthode est écrite en dur : ce script ne sait que lire. */
async function obtenirJson(adresse: URL, libelle: string): Promise<unknown> {
  const reponse = await fetch(adresse, {
    method: 'GET',
    headers: { Authorization: `Bearer ${exiger('AIRTABLE_TOKEN')}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });

  if (!reponse.ok) {
    const detail = (await reponse.text().catch(() => '')).slice(0, 300);
    throw new Error(`Airtable a répondu ${reponse.status} pour ${libelle}. ${detail}`.trim());
  }
  return (await reponse.json()) as unknown;
}

/** Les lignes de la table Commerciaux, page par page, limitées aux trois champs du contrat. */
export async function lireLignesCommerciaux(): Promise<EnregistrementAirtable[]> {
  const lignes: EnregistrementAirtable[] = [];
  let offset: string | undefined;

  for (let pages = 0; ; pages += 1) {
    if (pages >= PAGES_MAXIMUM) {
      throw new Error(`Plus de ${PAGES_MAXIMUM} pages lues sans fin de pagination : c'est une boucle.`);
    }

    const adresse = new URL(`${RACINE_AIRTABLE}/${exiger('AIRTABLE_BASE_ID')}/${TABLE_COMMERCIAUX}`);
    adresse.searchParams.append('returnFieldsByFieldId', 'true');
    adresse.searchParams.append('pageSize', String(TAILLE_PAGE));
    for (const champ of Object.values(CHAMPS_COMMERCIAL)) adresse.searchParams.append('fields[]', champ);
    if (offset) adresse.searchParams.append('offset', offset);

    const page = (await obtenirJson(adresse, 'la table Commerciaux')) as { records?: unknown; offset?: unknown };
    if (!Array.isArray(page.records)) {
      throw new Error('Réponse Airtable inattendue : aucun tableau « records ».');
    }
    lignes.push(...(page.records as EnregistrementAirtable[]));

    if (typeof page.offset !== 'string') return lignes;
    offset = page.offset;
    await pause(PAUSE_ENTRE_PAGES_MS);
  }
}

/** Le libellé actuel de l'option « Actif », retrouvé par son identifiant dans le schéma de la base. */
export async function lireLibelleActif(): Promise<string | undefined> {
  const adresse = new URL(`${RACINE_AIRTABLE}/meta/bases/${exiger('AIRTABLE_BASE_ID')}/tables`);
  const schema = (await obtenirJson(adresse, 'le schéma de la base')) as { tables?: unknown };
  if (!Array.isArray(schema.tables)) {
    throw new Error('Réponse Airtable inattendue : aucun tableau « tables ». Le jeton porte-t-il schema.bases:read ?');
  }

  type Choix = { id?: unknown; name?: unknown };
  type Champ = { id?: unknown; options?: { choices?: unknown } };
  const table = (schema.tables as { id?: unknown; fields?: unknown }[]).find(
    (candidate) => candidate.id === TABLE_COMMERCIAUX,
  );
  if (!table || !Array.isArray(table.fields)) {
    throw new Error(
      `La table Commerciaux (${TABLE_COMMERCIAUX}) est absente du schéma de la base : ` +
        `elle a été supprimée, ou le jeton n'y a pas accès.`,
    );
  }

  const champ = (table.fields as Champ[]).find((candidat) => candidat.id === CHAMPS_COMMERCIAL.statut);
  if (!champ) {
    throw new Error(
      `Le champ Statut (${CHAMPS_COMMERCIAL.statut}) est absent de la table Commerciaux : il a été supprimé.`,
    );
  }
  const choix = champ.options?.choices;
  if (!Array.isArray(choix)) return undefined;

  const option = (choix as Choix[]).find((candidate) => candidate.id === OPTION_ACTIF);
  return typeof option?.name === 'string' ? option.name : undefined;
}

/**
 * L'annuaire actif, tel que la synchronisation le recopierait. Lève si
 * l'option « Actif » est introuvable ou si l'annuaire est vide : dans les deux
 * cas, on ne sait pas qui est commercial.
 */
export async function lireAnnuaireAirtable(domaine: string) {
  const libelleActif = await lireLibelleActif();
  if (libelleActif === undefined) {
    throw new Error(
      `L'option « Actif » (${OPTION_ACTIF}) du champ Statut est introuvable dans le schéma. ` +
        `Elle a été supprimée ou renommée en identifiant : l'annuaire ne peut pas être lu.`,
    );
  }
  const annuaire = convertirCommerciaux(await lireLignesCommerciaux(), libelleActif, domaine);
  if (annuaire.membres.length === 0) {
    throw new Error(
      `L'annuaire ne contient aucun commercial actif (option « ${libelleActif} ») : ` +
        `on ne sait pas qui est commercial.`,
    );
  }
  return { libelleActif, ...annuaire };
}
