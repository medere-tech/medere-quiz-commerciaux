/**
 * L'export CSV des passations d'une édition, pur : pas d'accès à la base, pas
 * de `server-only` — le module serveur lui donne des lignes déjà lues.
 *
 * **Une ligne par tentative** (§13.1). Ce qui vaut pour le salarié entier —
 * son état (§13.3), ses comptes d'échecs, de réussites et de tentatives non
 * terminées (§13.8), son échéance, l'échange avec Vanessa (§13.4) — se répète
 * sur chacune de ses lignes : un tableur filtré sur une ligne la lit seule.
 *
 * Pour Excel français : point-virgule, UTF-8 avec BOM, fins de ligne `\r\n`,
 * dates à l'heure de Paris. Et contre l'injection de formules : un nom est une
 * saisie Google, donc libre — `=…` ouvert dans un tableur s'exécuterait.
 */

import type { ComptesTentatives } from '@/lib/questionnaires/comptes';
import type { StatutEnvoi } from '@/lib/questionnaires/envoi';
import type { NaturePlan } from '@/lib/questionnaires/plan';
import type { EtatSalarie } from '@/lib/questionnaires/rattrapage';

/** `interrompue` : fermée par la clôture de l'édition, sans score ni mail (§13.7). */
export type StatutPassationLigne = 'enCours' | 'terminee' | 'interrompue';

/** L'échange avec Vanessa, coché dans l'espace qualité (§13.4) : quand, et par qui. */
export type EchangeSalarie = { faitLeMs: number; par: string };

/**
 * Le rappel à l'échéance d'une tentative échouée (§13.5), s'il a été planifié :
 * `envois/{editionId}_{uid}_{numero}_rappel`.
 */
export type EtatRappel = {
  /** L'identifiant du document `envois/…_rappel`, celui que « Relancer » attend. */
  envoiId: string;
  statut: StatutEnvoi;
  envoyeLeMs: number | null;
  /** Échec à bout de reprises automatiques : seul « Relancer » le fera repartir. */
  definitif: boolean;
  /**
   * Pourquoi le rappel n'est plus dû, sur un rappel `caduc` (« Le salarié a
   * réussi le questionnaire depuis. ») ; `null` sur tout autre statut. Une
   * phrase fixe, choisie par l'état du salarié : aucune donnée nominative.
   */
  motifCaduc: string | null;
};

/**
 * Ce que l'export dit du salarié sur chacune de ses lignes, ses comptes de
 * tentatives compris : une colonne par compte, jamais un total (§13.8).
 */
export type SalarieCsv = ComptesTentatives & {
  etat: EtatSalarie;
  /** `null` sans échec à rattraper, ou sur une édition close. */
  echeanceMs: number | null;
  /** `null` tant que la case n'est pas cochée. */
  echange: EchangeSalarie | null;
};

export type LignePassation = {
  uid: string;
  /** Le numéro de la tentative, à partir de 1 : une ligne par tentative. */
  numero: number;
  nom: string;
  email: string;
  statut: StatutPassationLigne;
  commenceLeMs: number;
  termineLeMs: number | null;
  pourcentage: number | null;
  reussi: boolean | null;
  /**
   * Le plan remis à la fin (§13.11) : celui de la réussite ou celui de la
   * consolidation. `null` sur une tentative en cours ou interrompue.
   */
  planRemis: NaturePlan | null;
  /**
   * La dernière écriture de la passation, horodatée par Firestore lui-même
   * (`majLe`). Pour une passation terminée, c'est l'écriture de la fin : le
   * témoin indépendant de « Terminé le », que l'horloge du serveur applicatif
   * a pris. `null` pour une passation commencée sans réponse. La clôture ne
   * le touche pas : sur une tentative interrompue, c'est sa dernière réponse.
   */
  majLeMs: number | null;
  /** `null` quand aucun envoi n'existe : la passation est en cours. */
  mail: {
    /** L'identifiant du document `envois/…`, celui que « Relancer » attend. */
    envoiId: string;
    statut: StatutEnvoi;
    envoyeLeMs: number | null;
    tentatives: number;
    derniereErreur: string | null;
    /** Échec à bout de reprises automatiques : seul « Relancer » le fera repartir. */
    definitif: boolean;
  } | null;
  /**
   * Le rappel à l'échéance **de cette tentative** : `null` sans rappel planifié
   * — une tentative réussie ou en cours n'en a jamais. Sur sa ligne, comme le
   * mail de fin : un rappel parti reste dans l'export après un nouvel échec.
   */
  rappel: EtatRappel | null;
  /**
   * L'instant où la clôture de l'édition a fermé cette tentative, horodaté par
   * Firestore (§13.7) ; `null` pour toute tentative qui n'a pas été interrompue.
   */
  interrompueLeMs: number | null;
};

const BOM = '\uFEFF';
const FIN_DE_LIGNE = '\r\n';
const SEPARATEUR = ';';

const EN_TETES = [
  'Nom',
  'Adresse',
  'Tentative',
  'Statut',
  'Commencé le',
  'Terminé le',
  'Score',
  'Réussi',
  'Plan remis',
  'Mail',
  'Horodatage Firestore',
  'État du salarié',
  'Échecs',
  'Réussites',
  'Tentatives non terminées',
  'Échéance',
  'Échange fait le',
  'Échange par',
  'Rappel',
  'Interrompue le',
];

/** Exhaustif : un état ajouté sans libellé ne compile pas. */
const LIBELLES_ETAT: Record<EtatSalarie, string> = {
  aFaire: 'À faire',
  enCours: 'En cours',
  reussi: 'Réussi',
  rattrapageAttendu: 'Rattrapage attendu',
  delaiDepasse: 'Délai dépassé',
  rattrapageClos: 'Rattrapage clos',
  interrompu: 'Interrompu par la clôture',
};

/** Exhaustif, comme les états. */
const LIBELLES_STATUT: Record<StatutPassationLigne, string> = {
  enCours: 'En cours',
  terminee: 'Terminée',
  interrompue: 'Interrompue par la clôture',
};

const FUSEAU = 'Europe/Paris';

const FORMAT_DATE = new Intl.DateTimeFormat('fr-FR', {
  timeZone: FUSEAU,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parties(ms: number): Record<string, string> {
  const resultat: Record<string, string> = {};
  for (const partie of FORMAT_DATE.formatToParts(new Date(ms))) resultat[partie.type] = partie.value;
  return resultat;
}

/** `JJ/MM/AAAA HH:MM`, à l'heure de Paris. */
export function dateParisCourte(ms: number): string {
  const p = parties(ms);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** `AAAA-MM-JJ`, à l'heure de Paris. */
function jourParis(ms: number): string {
  const p = parties(ms);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Une cellule qui commence par `=`, `+`, `-`, `@`, une tabulation ou un retour
 * chariot est préfixée d'une apostrophe : le tableur la lit comme du texte.
 */
function neutralisee(texte: string): string {
  return /^[=+\-@\t\r]/.test(texte) ? `'${texte}` : texte;
}

function cellule(texte: string): string {
  const propre = neutralisee(texte);
  return /[;"\r\n]/.test(propre) ? `"${propre.replace(/"/g, '""')}"` : propre;
}

/** L'état d'un envoi, mail de fin ou rappel : « Envoyé le … », « En échec »… */
function texteMail(mail: { statut: StatutEnvoi; envoyeLeMs: number | null } | null): string {
  if (!mail) return '';
  switch (mail.statut) {
    case 'envoye':
      return mail.envoyeLeMs === null ? 'Envoyé' : `Envoyé le ${dateParisCourte(mail.envoyeLeMs)}`;
    case 'echec':
      return 'En échec';
    case 'enCours':
      return "En cours d'envoi";
    case 'aEnvoyer':
      return 'À envoyer';
    case 'caduc':
      return 'Sans objet, plus dû';
  }
}

/** Exhaustif : une nature ajoutée sans libellé ne compile pas. */
const LIBELLES_PLAN: Record<NaturePlan, string> = {
  reussite: 'Réussite',
  consolidation: 'Consolidation',
};

function ouiNon(valeur: boolean | null): string {
  if (valeur === null) return '';
  return valeur ? 'Oui' : 'Non';
}

/**
 * Le fichier entier : BOM, en-têtes, une ligne par tentative. `salaries` porte,
 * par uid, ce qui vaut pour le salarié ; une ligne dont le salarié manque est
 * une panne de l'appelant, pas une cellule vide.
 */
export function enCsv(lignes: LignePassation[], salaries: ReadonlyMap<string, SalarieCsv>): string {
  const rangees = lignes.map((l) => {
    const salarie = salaries.get(l.uid);
    if (!salarie) throw new Error(`Export : aucun résumé pour le salarié ${l.uid}.`);
    return rangee(l, salarie);
  });
  const toutes = [EN_TETES, ...rangees];
  return BOM + toutes.map((cellules) => cellules.map(cellule).join(SEPARATEUR)).join(FIN_DE_LIGNE) + FIN_DE_LIGNE;
}

function rangee(l: LignePassation, salarie: SalarieCsv): string[] {
  return [
    l.nom,
    l.email,
    String(l.numero),
    LIBELLES_STATUT[l.statut],
    dateParisCourte(l.commenceLeMs),
    l.termineLeMs === null ? '' : dateParisCourte(l.termineLeMs),
    l.pourcentage === null ? '' : `${String(l.pourcentage)} %`,
    ouiNon(l.reussi),
    l.planRemis === null ? '' : LIBELLES_PLAN[l.planRemis],
    texteMail(l.mail),
    l.majLeMs === null ? '' : dateParisCourte(l.majLeMs),
    LIBELLES_ETAT[salarie.etat],
    String(salarie.echecs),
    String(salarie.reussites),
    String(salarie.nonTerminees),
    salarie.echeanceMs === null ? '' : dateParisCourte(salarie.echeanceMs),
    salarie.echange === null ? '' : dateParisCourte(salarie.echange.faitLeMs),
    salarie.echange === null ? '' : salarie.echange.par,
    texteMail(l.rappel),
    l.interrompueLeMs === null ? '' : dateParisCourte(l.interrompueLeMs),
  ];
}

/** Au-delà, l'en-tête `Content-Disposition` s'allonge sans rien apprendre de plus à qui range le fichier. */
const LONGUEUR_BASE_ASCII = 80;

/** Une moitié haute sans moitié basse derrière, ou une moitié basse sans moitié haute devant. */
const DEMI_PAIRE_ISOLEE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Le nom du fichier : le titre et la date. `ascii` est sûr dans un en-tête
 * (accents retirés, tout hors `[A-Za-z0-9_-]` remplacé) ; `encode` est la
 * forme du paramètre `filename*=UTF-8''…`, qui garde les accents.
 */
export function nomDeFichierCsv(titre: string, instantMs: number): { ascii: string; encode: string } {
  const jour = jourParis(instantMs);
  // Une demi-paire de substitution isolée fait lever `encodeURIComponent` ; la
  // route l'appelle **après** avoir journalisé l'export, qui serait alors inscrit
  // sans avoir été rendu. Elle devient U+FFFD, comme le ferait un décodeur.
  const propre = titre.replace(DEMI_PAIRE_ISOLEE, '\uFFFD');
  const base =
    propre
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-/, '')
      .slice(0, LONGUEUR_BASE_ASCII)
      .replace(/-$/, '') || 'questionnaire';
  const complet = `${propre.trim() || 'questionnaire'} ${jour}.csv`;
  return {
    ascii: `${base}-${jour}.csv`,
    // encodeURIComponent laisse passer ! ' ( ) *, que la RFC 5987 veut encodés.
    encode: encodeURIComponent(complet).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`),
  };
}
