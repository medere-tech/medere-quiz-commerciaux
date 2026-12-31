import { NextResponse } from 'next/server';

import { ErreurAirtable } from '@/lib/airtable/client';
import { ErreurAcces, exigerAdmin } from '@/lib/auth/session-serveur';
import { envServeur } from '@/lib/env/serveur';
import {
  planifierRappels,
  planifierRapports,
  reprendreEnvois,
  type RapportRappels,
  type RapportRapports,
  type RapportReprise,
} from '@/lib/serveur/envois';
import { envoyerRelances, type RapportRelance } from '@/lib/serveur/relance-slack';
import { synchroniserCommerciaux, type RapportAnnuaire } from '@/lib/airtable/annuaire';
import {
  ErreurSynchronisation,
  synchroniserFormations,
  type RapportSynchronisation,
} from '@/lib/airtable/synchronisation';

// Le SDK Admin et le jeton Airtable exigent l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/**
 * L'appel planifié enchaîne deux synchronisations Airtable, la planification
 * des rappels puis celle des rapports d'état du lundi (quelques lectures et
 * créations, sans envoi de mail), la relance Slack du mardi, bornée à 12 s
 * (`BUDGET_RELANCE_MS`, où le calcul est écrit), puis la reprise des envois, bornée à 30 s (`BUDGET_REPRISE_MS`) — mais une vague partie juste
 * avant la borne peut encore durer jusqu'à 40 s (deux envois SMTP de 20 s).
 * 60 s laissent le temps au cas courant ; au-delà, la plateforme coupe la
 * fonction, les envois en vol restent `enCours` et le bail expiré les rend à
 * la reprise suivante. La valeur reste dans les limites du plan Hobby de
 * Vercel, avec ou sans Fluid compute (60 s est le plafond sans lui).
 */
export const maxDuration = 60;

/**
 * Synchronisation du référentiel des formations, puis de l'annuaire des
 * commerciaux, puis — sur le seul appel planifié — les rappels à l'échéance
 * (§13.5), les rapports d'état du lundi à la qualité (§13.8), la relance Slack
 * du mardi aux commerciaux qui n'ont pas joué, et la file des mails des
 * questionnaires, dans cet ordre : un rappel ou un rapport planifié part dans
 * la même exécution.
 *
 * **8 h UTC (`vercel.json`, `0 8 * * *`)** : 9 h à Paris l'hiver, 10 h l'été.
 * Un rappel à 4 h arrivait sous la pile de la nuit ; la synchronisation n'a
 * besoin que d'un passage par jour. Un seul cron.
 * `tests/configuration/vercel.test.ts` fige l'horaire et dit pourquoi.
 *
 * Elles sont indépendantes : la réponse porte `{ formations, commerciaux }`,
 * plus `rappels`, `rapports`, `relance` et `envois` sur l'appel planifié, chacun
 * avec son rapport ou son `erreur`. Une panne de l'annuaire ne fait pas
 * échouer la route quand les formations passent ; quand ce sont les formations
 * qui échouent, le statut HTTP reste celui d'avant (409, 502, 500) et le corps
 * garde son `erreur`, avec le sort de l'annuaire en plus.
 *
 * Deux appelants, deux authentifications, aucune porte ouverte :
 *
 * - `POST` — le bouton du back-office. Exige une session administrateur,
 *   vérifiée côté serveur sur le custom claim.
 * - `GET` — la tâche planifiée Vercel, une fois par jour. Exige l'en-tête
 *   `Authorization: Bearer <CRON_SECRET>`, que Vercel pose lui-même dès que la
 *   variable est définie.
 *
 * Sans l'une ou l'autre, la réponse est 401. Cette route écrit dans Firestore :
 * elle n'est jamais accessible anonymement.
 */

function comparaisonConstante(gauche: string, droite: string): boolean {
  if (gauche.length !== droite.length) return false;
  let difference = 0;
  for (let index = 0; index < gauche.length; index += 1) {
    difference |= gauche.charCodeAt(index) ^ droite.charCodeAt(index);
  }
  return difference === 0;
}

function appelPlanifieAutorise(requete: Request): boolean {
  const entete = requete.headers.get('authorization') ?? '';
  const prefixe = 'Bearer ';
  if (!entete.startsWith(prefixe)) return false;
  return comparaisonConstante(entete.slice(prefixe.length), envServeur.secretCron);
}

type Echec = { statut: number; message: string };

/** Ce qu'une erreur de synchronisation dit, et le statut qui lui correspond. */
function echecDe(erreur: unknown): Echec {
  if (erreur instanceof ErreurSynchronisation) {
    // 409 : la demande est légitime, l'état de départ ne permet pas de la
    // satisfaire sans casse. Rien n'a été modifié.
    return { statut: 409, message: erreur.message };
  }

  if (erreur instanceof ErreurAirtable) {
    // 502 : ce n'est pas notre requête qui est mauvaise, c'est le service
    // d'en face qui n'a pas répondu comme prévu.
    return { statut: 502, message: erreur.message };
  }

  console.error('Synchronisation Airtable interrompue', erreur);
  return {
    statut: 500,
    message:
      `La synchronisation s'est interrompue. Le référentiel n'a pas été ` +
      `modifié à mi-parcours : relancez-la, et si l'erreur persiste, ` +
      `consultez les journaux du serveur.`,
  };
}

type SortieAnnuaire = RapportAnnuaire | { erreur: string } | { ignoree: true; motif: string };

/**
 * L'annuaire se synchronise à part : ses échecs se disent, ils ne se
 * propagent pas. `echecDe` ne rend que des messages que l'administrateur peut
 * lire (garde-fou, Airtable) ou une phrase générique pour l'imprévu.
 */
async function synchroniserAnnuaire(): Promise<SortieAnnuaire> {
  try {
    return await synchroniserCommerciaux();
  } catch (erreur) {
    // La route rend un 200 : sans cette ligne, une panne quotidienne de l'annuaire
    // ne laisserait aucune trace dans les journaux.
    console.error("Synchronisation de l'annuaire interrompue", erreur);
    return { erreur: echecDe(erreur).message };
  }
}

type SortieEnvois = RapportReprise | { erreur: string };

/**
 * La file des envois, reprise par le seul cron du projet (décidé le 25
 * novembre : aucun cron ajouté). Le mail part d'ordinaire par `after()` à la fin
 * de la passation ; ceci n'est que le filet. Une panne se journalise et se dit,
 * sans effacer le rapport des synchronisations.
 */
async function reprendreFile(): Promise<SortieEnvois> {
  try {
    return await reprendreEnvois();
  } catch (erreur) {
    console.error('Reprise des envois interrompue', erreur);
    return {
      erreur:
        `La reprise des mails de fin de questionnaire s'est interrompue. ` +
        `Les envois non traités le seront au prochain passage ; consultez les journaux du serveur.`,
    };
  }
}

type SortieRappels = RapportRappels | { erreur: string };

/**
 * Les rappels à l'échéance, planifiés par le seul cron du projet, avant la
 * reprise de la file : elle les fait partir dans la même exécution. Une panne
 * se journalise et se dit ; la reprise passe quand même, pour les mails déjà
 * en file.
 */
async function planifier(): Promise<SortieRappels> {
  try {
    return await planifierRappels({ maintenantMs: Date.now() });
  } catch (erreur) {
    console.error('Planification des rappels interrompue', erreur);
    return {
      erreur:
        `La planification des rappels à l'échéance s'est interrompue. ` +
        `Les rappels dus le seront au prochain passage ; consultez les journaux du serveur.`,
    };
  }
}

type SortieRapports = RapportRapports | { erreur: string };

/**
 * Les rapports d'état à la qualité, planifiés le lundi après les rappels et
 * avant la reprise, qui les fait partir dans la même exécution. Les autres
 * jours, `planifierRapports` ne crée rien. Même traitement d'une panne que les
 * rappels.
 */
async function rapporter(): Promise<SortieRapports> {
  try {
    return await planifierRapports({ maintenantMs: Date.now() });
  } catch (erreur) {
    console.error('Planification des rapports d’état interrompue', erreur);
    return {
      erreur:
        `La planification des rapports d'état à la qualité s'est interrompue. ` +
        `Ils seront créés au prochain passage du lundi ; consultez les journaux du serveur.`,
    };
  }
}

type SortieRelance = RapportRelance | { erreur: string };

/**
 * La relance Slack du mardi, avant la reprise des mails : son budget est borné,
 * la reprise prend ce qui reste. Les autres jours, et hors production, elle ne
 * fait rien. Une panne se journalise et se dit ; elle ne retient jamais la
 * reprise.
 */
async function relancer(): Promise<SortieRelance> {
  try {
    return await envoyerRelances({ maintenantMs: Date.now() });
  } catch (erreur) {
    console.error('Relance Slack interrompue', erreur);
    return {
      erreur:
        `La relance Slack de l'entraînement s'est interrompue. ` +
        `Elle ne sera pas reprise avant mardi prochain ; consultez les journaux du serveur.`,
    };
  }
}

async function executer(forcer: boolean, { envois }: { envois: boolean }): Promise<NextResponse> {
  let formations: RapportSynchronisation | undefined;
  let echecFormations: Echec | undefined;

  try {
    formations = await synchroniserFormations({ forcer });
  } catch (erreur) {
    echecFormations = echecDe(erreur);
  }

  // Le bouton du back-office ne doit pas pouvoir marteler l'API : quand les
  // formations ont été ignorées pour cause d'intervalle, l'annuaire l'est aussi.
  const commerciaux: SortieAnnuaire = formations?.ignoree
    ? {
        ignoree: true,
        motif: formations.motif ?? 'Une synchronisation a eu lieu il y a peu de temps.',
      }
    : await synchroniserAnnuaire();

  // Après les deux synchronisations, quel que soit leur sort : un mail en
  // souffrance n'a rien à voir avec Airtable. Les rappels, puis les rapports
  // d'état, d'abord : ceux du jour partent avec la reprise.
  let suite: { rappels?: SortieRappels; rapports?: SortieRapports; relance?: SortieRelance; envois?: SortieEnvois } = {};
  if (envois) {
    const rappels = await planifier();
    const rapports = await rapporter();
    const relance = await relancer();
    suite = { rappels, rapports, relance, envois: await reprendreFile() };
  }

  if (echecFormations) {
    return NextResponse.json(
      { erreur: echecFormations.message, commerciaux, ...suite },
      { status: echecFormations.statut },
    );
  }

  return NextResponse.json({ formations, commerciaux, ...suite }, { status: 200 });
}

/** Tâche planifiée. */
export async function GET(requete: Request): Promise<NextResponse> {
  if (!appelPlanifieAutorise(requete)) {
    return NextResponse.json(
      { erreur: 'Appel non autorisé.' },
      { status: 401 },
    );
  }

  // La tâche planifiée passe outre l'intervalle minimal : c'est elle qui fixe
  // le rythme, une fois par jour vers 8 h UTC. Le plan Vercel Hobby n'en
  // autorise pas davantage — voir README, section 6.
  return executer(true, { envois: true });
}

/** Bouton de synchronisation manuelle du back-office. */
export async function POST(requete: Request): Promise<NextResponse> {
  try {
    await exigerAdmin();
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) {
      return NextResponse.json({ erreur: erreur.message }, { status: erreur.statut });
    }
    throw erreur;
  }

  const corps = (await requete.json().catch(() => ({}))) as { forcer?: unknown };
  // Le bouton synchronise ; il ne touche ni aux rappels, ni aux rapports d'état, ni à la relance, ni à la file des mails.
  return executer(corps.forcer === true, { envois: false });
}
