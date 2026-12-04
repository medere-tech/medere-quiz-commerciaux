import type { TonEtiquette } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { etatEnvoi, type EtatEnvoiVue } from '@/lib/qualite/resultats';
import { decrireTentatives } from '@/lib/questionnaires/comptes';
import { LIBELLES_STATUT, type StatutPassationLigne } from '@/lib/questionnaires/csv';
import { phraseEchec, type NatureEchec, type StatutEnvoi } from '@/lib/questionnaires/envoi';
import { pourcentageDuMail } from '@/lib/questionnaires/mail';
import type { NaturePlan } from '@/lib/questionnaires/plan';
import { instantParis, jourParis, pluriel } from '@/lib/questionnaires/presentation';
import { LIBELLES_ETAT, type EtatSalarie } from '@/lib/questionnaires/rattrapage';

/**
 * B6 · Le tableau des salariés, **mis en phrases sur le serveur**.
 *
 * C'est la seule partie de B6 qui porte des noms. Elle vit à part de
 * `vueResultats`, qui reste sans un nom : la page compose les deux, et ce qui
 * sort d'ici est la liste exacte de ce que le navigateur reçoit d'un salarié —
 * son identifiant (que la case Vanessa attend), son nom, son adresse, et des
 * phrases. **Ni l'erreur SMTP d'un envoi**, qui peut citer une adresse, **ni
 * aucun instant brut** : les dates sont déjà écrites à l'heure de Paris.
 *
 * Deux règles, posées pour cet écran et nulle part ailleurs :
 *
 * - un envoi en échec se dit **sur l'envoi** — « Rappel », « En échec » —,
 *   jamais sur la personne : rien ici ne donne à une ligne de salarié un ton
 *   d'erreur ; l'écran dessine l'échec sans rouge ni icône d'alerte ;
 * - le filtre « Délai dépassé » existe, mais rien ici ne le choisit : l'écran
 *   s'ouvre toujours sur « Tous ».
 */

/** Ce que la vue lit d'un rappel (`EtatRappel`, csv.ts). */
type RappelALEcran = {
  envoiId: string;
  statut: StatutEnvoi;
  envoyeLeMs: number | null;
  definitif: boolean;
  natureErreur: NatureEchec | null;
  motifCaduc: string | null;
};

/** Ce que la vue lit d'un salarié (`ResumeSalarie`, questionnaires.ts). */
export type SalarieALEcran = {
  uid: string;
  nom: string;
  email: string;
  echecs: number;
  reussites: number;
  nonTerminees: number;
  etat: EtatSalarie;
  echeanceMs: number | null;
  echange: { faitLeMs: number; par: string } | null;
  echangeOffert: boolean;
  rappel: RappelALEcran | null;
};

/** Ce que la vue lit d'une tentative (`LignePassation`, csv.ts). */
export type PassationALEcran = {
  uid: string;
  numero: number;
  statut: StatutPassationLigne;
  termineLeMs: number | null;
  pourcentage: number | null;
  planRemis: NaturePlan | null;
  mail: {
    envoiId: string;
    statut: StatutEnvoi;
    envoyeLeMs: number | null;
    definitif: boolean;
    natureErreur: NatureEchec | null;
  } | null;
  rappel: RappelALEcran | null;
  interrompueLeMs: number | null;
};

export type EnvoiSalarieVue = EtatEnvoiVue & {
  /** L'identifiant du document `envois/…`, celui que « Relancer » attend. */
  envoiId: string;
  /**
   * Pourquoi un rappel n'est plus dû, tel que le serveur l'écrit, ou, sur un
   * échec, ce qui ne va pas et qui prévenir (`phraseEchec`) ; `null` sinon.
   */
  motif: string | null;
};

export type TentativeVue = {
  numero: number;
  /** « En cours », « Terminée », « Interrompue par la clôture ». */
  statut: string;
  /** La fin, ou l'instant de la clôture pour une tentative interrompue ; `null` en cours. */
  fin: string | null;
  /** `null` hors d'une tentative terminée : jamais « 0 % » pour une interruption. */
  score: string | null;
  plan: string | null;
  mail: EnvoiSalarieVue | null;
  rappel: EnvoiSalarieVue | null;
};

export type SalarieVue = {
  uid: string;
  nom: string;
  email: string;
  /** « 2 échecs », « 1 réussite après 1 échec » : jamais un total. */
  comptes: string;
  etat: EtatSalarie;
  libelleEtat: string;
  ton: TonEtiquette;
  echeance: string | null;
  /** `null` : la case n'est pas offerte, faute d'échec. */
  echange: { faitLe: string | null; par: string | null } | null;
  /** Le rappel de son échec le plus récent. */
  rappel: EnvoiSalarieVue | null;
  tentatives: TentativeVue[];
};

export type FiltreSalaries = 'tous' | EtatSalarie;

/**
 * Le ton de chaque état, côté qualité. Seul le délai dépassé se repère, en
 * sable, sans ton de faute ; la réussite reste sobre ; rien n'est rouge ni vert
 * (`EtiquetteQuestionnaire`).
 */
const TON_ETAT_QUALITE: Readonly<Record<EtatSalarie, TonEtiquette>> = {
  aFaire: 'neutre',
  enCours: 'accent',
  reussi: 'discret',
  rattrapageAttendu: 'neutre',
  delaiDepasse: 'sable',
  rattrapageClos: 'neutre',
  interrompu: 'neutre',
};

/** L'ordre du parcours, comme les compteurs : jamais un ordre de grandeur. */
const ORDRE_ETATS: readonly EtatSalarie[] = [
  'enCours',
  'reussi',
  'rattrapageAttendu',
  'delaiDepasse',
  'rattrapageClos',
  'interrompu',
];

const LIBELLES_PLAN_TABLEAU: Readonly<Record<NaturePlan, string>> = {
  reussite: 'Plan de réussite',
  consolidation: 'Plan de consolidation',
};

function envoi(
  source: {
    envoiId: string;
    statut: StatutEnvoi;
    envoyeLeMs: number | null;
    definitif: boolean;
    natureErreur: NatureEchec | null;
    motifCaduc?: string | null;
  },
  maintenantMs: number,
): EnvoiSalarieVue {
  const { ton, texte, relancer } = etatEnvoi(source, maintenantMs);
  return {
    envoiId: source.envoiId,
    ton,
    texte,
    motif: source.statut === 'caduc' ? (source.motifCaduc ?? null) : phraseEchec(source.statut, source.natureErreur),
    relancer,
  };
}

function tentative(p: PassationALEcran, maintenantMs: number): TentativeVue {
  const terminee = p.statut === 'terminee';
  const finMs = terminee ? p.termineLeMs : p.statut === 'interrompue' ? p.interrompueLeMs : null;
  return {
    numero: p.numero,
    statut: LIBELLES_STATUT[p.statut],
    fin: finMs === null ? null : instantParis(finMs, maintenantMs),
    score: terminee && p.pourcentage !== null ? pourcentageDuMail(p.pourcentage) : null,
    plan: terminee && p.planRemis !== null ? LIBELLES_PLAN_TABLEAU[p.planRemis] : null,
    mail: terminee && p.mail ? envoi(p.mail, maintenantMs) : null,
    rappel: terminee && p.rappel ? envoi(p.rappel, maintenantMs) : null,
  };
}

export function vueSalaries(
  resultats: { salaries: readonly SalarieALEcran[]; passations: readonly PassationALEcran[] },
  maintenantMs: number,
): SalarieVue[] {
  const parSalarie = new Map<string, PassationALEcran[]>();
  for (const p of resultats.passations) {
    const siennes = parSalarie.get(p.uid);
    if (siennes) siennes.push(p);
    else parSalarie.set(p.uid, [p]);
  }
  return resultats.salaries.map((s) => ({
    uid: s.uid,
    nom: s.nom,
    email: s.email,
    comptes: decrireTentatives(s),
    etat: s.etat,
    libelleEtat: LIBELLES_ETAT[s.etat],
    ton: TON_ETAT_QUALITE[s.etat],
    echeance: s.echeanceMs === null ? null : instantParis(s.echeanceMs, maintenantMs),
    echange: s.echangeOffert
      ? { faitLe: s.echange ? jourParis(s.echange.faitLeMs, maintenantMs) : null, par: s.echange?.par ?? null }
      : null,
    rappel: s.rappel ? envoi(s.rappel, maintenantMs) : null,
    tentatives: [...(parSalarie.get(s.uid) ?? [])]
      .sort((a, b) => a.numero - b.numero)
      .map((p) => tentative(p, maintenantMs)),
  }));
}

/**
 * Les pastilles du filtre : « Tous », puis chaque état présent avec son nombre.
 * Un état absent n'a pas de pastille : un filtre ne mène jamais à une liste vide.
 */
export function filtresSalaries(salaries: readonly SalarieVue[]): { valeur: FiltreSalaries; libelle: string }[] {
  const nombres = new Map<EtatSalarie, number>();
  for (const s of salaries) nombres.set(s.etat, (nombres.get(s.etat) ?? 0) + 1);
  return [
    { valeur: 'tous', libelle: `Tous ${String(salaries.length)}` },
    ...ORDRE_ETATS.flatMap((etat) => {
      const nombre = nombres.get(etat) ?? 0;
      return nombre === 0 ? [] : [{ valeur: etat, libelle: `${LIBELLES_ETAT[etat]} ${String(nombre)}` }];
    }),
  ];
}

/** « 7 salariés sur 15 affichés. », sous un filtre actif seulement (décision du 30 novembre 2026). */
export function phraseAffiches(filtre: FiltreSalaries, affiches: number, total: number): string | null {
  if (filtre === 'tous') return null;
  return `${pluriel(affiches, 'salarié')} sur ${String(total)} ${affiches >= 2 ? 'affichés' : 'affiché'}.`;
}
