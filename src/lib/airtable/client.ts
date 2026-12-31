import 'server-only';

import { envServeur } from '@/lib/env/serveur';
import { CHAMPS_COMMERCIAL, TABLE_COMMERCIAUX } from '@/lib/airtable/commerciaux';
import {
  CHAMPS,
  CHAMPS_SUJET,
  TABLE_SUJETS,
  type EnregistrementAirtable,
} from '@/lib/airtable/contrat';

/**
 * Accès à l'API Airtable. **Lecture seule, strictement.**
 *
 * La base est pilotée par des automatisations en production. Ce module
 * n'expose aucune fonction d'écriture et n'émet que des requêtes GET : la
 * méthode est écrite en dur, elle n'est pas un paramètre. Le jeton lui-même
 * est créé avec les seuls scopes `data.records:read` et `schema.bases:read`,
 * de sorte que la protection est structurelle avant d'être comportementale.
 *
 * Si un besoin semble exiger une écriture dans Airtable, il faut s'arrêter et
 * en parler à Déthié, pas ajouter une fonction ici.
 */

const RACINE = 'https://api.airtable.com/v0';

/** Maximum accepté par l'API. */
const TAILLE_PAGE = 100;

/** Garde-fou : au-delà, c'est une boucle de pagination, pas un catalogue. */
const PAGES_MAXIMUM = 50;

const DELAI_REQUETE_MS = 15_000;

/** Airtable limite à cinq requêtes par seconde et par base. */
const PAUSE_ENTRE_PAGES_MS = 250;
const TENTATIVES_MAXIMUM = 3;

export class ErreurAirtable extends Error {
  readonly statut: number | undefined;

  constructor(message: string, statut?: number) {
    super(message);
    this.name = 'ErreurAirtable';
    this.statut = statut;
  }
}

function pause(millisecondes: number): Promise<void> {
  return new Promise((resoudre) => setTimeout(resoudre, millisecondes));
}

type PageAirtable = {
  records?: unknown;
  offset?: unknown;
};

/** Une table lue, et les seuls champs qu'on a le droit d'en demander. */
type Lecture = {
  table: string;
  /** Pour les messages d'erreur : ce que l'administrateur doit vérifier. */
  libelle: string;
  champs: readonly string[];
};

/**
 * Un GET vers l'API, avec ses reprises : délai dépassé, quota atteint. Rend le
 * JSON tel quel ; c'est à l'appelant d'en vérifier la forme.
 */
async function obtenirJson(adresse: URL, libelle: string): Promise<unknown> {
  let derniereErreur: ErreurAirtable | undefined;

  for (let tentative = 1; tentative <= TENTATIVES_MAXIMUM; tentative += 1) {
    let reponse: Response;

    try {
      reponse = await fetch(adresse, {
        // Écrit en dur, et non paramétrable : ce client ne sait que lire.
        method: 'GET',
        headers: {
          Authorization: `Bearer ${envServeur.airtable.jeton}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(DELAI_REQUETE_MS),
        cache: 'no-store',
      });
    } catch (erreur) {
      derniereErreur = new ErreurAirtable(
        `Airtable n'a pas répondu dans les ${DELAI_REQUETE_MS / 1000} secondes ` +
          `(${(erreur as Error).message}).`,
      );
      if (tentative < TENTATIVES_MAXIMUM) {
        await pause(1000 * tentative);
        continue;
      }
      throw derniereErreur;
    }

    // 429 : quota de requêtes dépassé. Airtable impose alors une pause de
    // trente secondes ; on retente plus doucement plutôt que d'abandonner.
    if (reponse.status === 429 && tentative < TENTATIVES_MAXIMUM) {
      await pause(2000 * tentative);
      continue;
    }

    if (!reponse.ok) {
      const detail = (await reponse.text().catch(() => '')).slice(0, 300);
      throw new ErreurAirtable(
        messageSelonStatut(reponse.status, detail, libelle),
        reponse.status,
      );
    }

    return (await reponse.json()) as unknown;
  }

  throw derniereErreur ?? new ErreurAirtable('Airtable est resté injoignable.');
}

async function lirePage(
  lecture: Lecture,
  offset: string | undefined,
): Promise<{
  enregistrements: EnregistrementAirtable[];
  suivant: string | undefined;
}> {
  const adresse = new URL(`${RACINE}/${envServeur.airtable.baseId}/${lecture.table}`);
  // Sans ce paramètre, la réponse est indexée par nom de champ, et un
  // renommage dans Airtable casse la synchronisation en silence.
  adresse.searchParams.set('returnFieldsByFieldId', 'true');
  adresse.searchParams.set('pageSize', String(TAILLE_PAGE));
  /*
   * **Seuls les champs du contrat.** Sans cette liste, Airtable renvoie toutes
   * les colonnes de l'enregistrement : la synchronisation lisait Prix, Devis
   * et Indemnisation depuis le premier lot, alors que le contrat dit de ne pas
   * les lire. Ignorés à la conversion, ils transitaient quand même par le
   * serveur. Moins on lit, moins on expose.
   */
  for (const champ of lecture.champs) adresse.searchParams.append('fields[]', champ);
  if (offset) adresse.searchParams.set('offset', offset);

  const page = (await obtenirJson(adresse, lecture.libelle)) as PageAirtable;

  if (!Array.isArray(page.records)) {
    throw new ErreurAirtable(
      `Réponse Airtable inattendue : aucun tableau « records ». ` +
        `Vérifiez que ${lecture.libelle} désigne bien la bonne table.`,
    );
  }

  return {
    enregistrements: page.records as EnregistrementAirtable[],
    suivant: typeof page.offset === 'string' ? page.offset : undefined,
  };
}

function messageSelonStatut(statut: number, detail: string, libelle: string): string {
  const suffixe = detail.length > 0 ? ` Détail : ${detail}` : '';

  if (statut === 401) {
    return (
      `Airtable refuse le jeton (401). Vérifiez AIRTABLE_TOKEN : il a pu être ` +
      `révoqué ou régénéré.${suffixe}`
    );
  }
  if (statut === 403) {
    return (
      `Airtable refuse l'accès (403). Le jeton doit porter les scopes ` +
      `data.records:read et schema.bases:read, et être autorisé sur la base ` +
      `des formations.${suffixe}`
    );
  }
  if (statut === 404) {
    return (
      `Base ou table introuvable (404). Vérifiez AIRTABLE_BASE_ID et ` +
      `${libelle} contre docs/airtable-formations.md.${suffixe}`
    );
  }
  if (statut === 429) {
    return `Quota de requêtes Airtable dépassé (429), même après plusieurs tentatives.${suffixe}`;
  }
  return `Airtable a répondu ${statut}.${suffixe}`;
}

/**
 * Lit la table des formations, page par page, et renvoie tous les
 * enregistrements. Ne convertit rien : la conversion et la validation sont
 * dans `conversion.ts`, qui se teste sans réseau.
 */
export function lireFormations(): Promise<EnregistrementAirtable[]> {
  return lireTable({
    table: envServeur.airtable.tableFormations,
    libelle: 'AIRTABLE_TABLE_FORMATIONS',
    champs: Object.values(CHAMPS),
  });
}

/** Lit la table des sujets, avec le seul nom : le lien se lit côté formations. */
export function lireSujets(): Promise<EnregistrementAirtable[]> {
  return lireTable({
    table: TABLE_SUJETS,
    libelle: `la table Sujets (${TABLE_SUJETS})`,
    champs: Object.values(CHAMPS_SUJET),
  });
}

/** Lit la table des commerciaux : adresse, nom, statut et identifiant Slack, rien d'autre. */
export function lireCommerciaux(): Promise<EnregistrementAirtable[]> {
  return lireTable({
    table: TABLE_COMMERCIAUX,
    libelle: `la table Commerciaux (${TABLE_COMMERCIAUX})`,
    champs: Object.values(CHAMPS_COMMERCIAL),
  });
}

type SchemaChoix = { id?: unknown; name?: unknown };
type SchemaChamp = { id?: unknown; options?: { choices?: unknown } };
type SchemaTable = { id?: unknown; fields?: unknown };

/**
 * Le nom actuel d'une option de liste à choix, retrouvée par son identifiant.
 *
 * Un enregistrement porte le **nom** de l'option, pas son identifiant : pour
 * comparer à un identifiant stable, il faut passer par le schéma de la table.
 *
 * Source (documentation Airtable, vérifiée le 25 novembre 2026) :
 * `GET /v0/meta/bases/{baseId}/tables` (scope `schema.bases:read`) rend
 * `tables[].fields[]`, et un champ `singleSelect` porte
 * `options.choices[]` avec `id`, `name` et, facultative, `color`
 * (https://airtable.com/developers/web/api/get-base-schema et
 * https://airtable.com/developers/web/api/field-model).
 *
 * L'API des métadonnées rend le schéma de **toute la base** — noms de tables et
 * de champs compris, aucune valeur d'enregistrement. On n'en garde que
 * l'option cherchée : le reste est lu puis jeté.
 *
 * Rend `undefined` quand la table, le champ ou l'option n'existent plus : c'est
 * à l'appelant de décider que cela interrompt la synchronisation. Lecture
 * seule : GET, comme tout ce module.
 */
export async function libelleOption(
  table: string,
  champ: string,
  optionId: string,
): Promise<string | undefined> {
  const adresse = new URL(`${RACINE}/meta/bases/${envServeur.airtable.baseId}/tables`);
  const schema = (await obtenirJson(adresse, 'le schéma de la base')) as { tables?: unknown };

  if (!Array.isArray(schema.tables)) {
    throw new ErreurAirtable(
      `Réponse Airtable inattendue : aucun tableau « tables » dans le schéma de la base. ` +
        `Vérifiez que le jeton porte le scope schema.bases:read.`,
    );
  }

  const tableTrouvee = (schema.tables as SchemaTable[]).find((candidate) => candidate.id === table);
  if (!tableTrouvee || !Array.isArray(tableTrouvee.fields)) return undefined;

  const champTrouve = (tableTrouvee.fields as SchemaChamp[]).find(
    (candidat) => candidat.id === champ,
  );
  const choix = champTrouve?.options?.choices;
  if (!Array.isArray(choix)) return undefined;

  const option = (choix as SchemaChoix[]).find((candidate) => candidate.id === optionId);
  return typeof option?.name === 'string' ? option.name : undefined;
}

async function lireTable(lecture: Lecture): Promise<EnregistrementAirtable[]> {
  const enregistrements: EnregistrementAirtable[] = [];
  let offset: string | undefined;
  let pages = 0;

  do {
    if (pages >= PAGES_MAXIMUM) {
      throw new ErreurAirtable(
        `Plus de ${PAGES_MAXIMUM} pages lues sans fin de pagination. ` +
          `La synchronisation est interrompue : c'est une boucle, pas un catalogue.`,
      );
    }

    const page = await lirePage(lecture, offset);
    enregistrements.push(...page.enregistrements);
    offset = page.suivant;
    pages += 1;

    if (offset) await pause(PAUSE_ENTRE_PAGES_MS);
  } while (offset);

  return enregistrements;
}
