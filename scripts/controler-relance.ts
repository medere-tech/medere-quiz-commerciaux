/**
 * Contrôle de la relance Slack du mardi : qui serait relancé **maintenant**,
 * qui ne le serait pas, et pourquoi.
 *
 * **Par défaut, à blanc** : il lit la production — le miroir de l'annuaire, les
 * comptes, les réponses, les réservations du mardi — et n'écrit rien, n'envoie
 * rien. Il applique la règle même du cron (`src/lib/relance/activite.ts`).
 *
 * **`--essai=<identifiant Slack> --confirmer`** envoie les cinq textes à cette
 * seule personne, pour les lire dans Slack avant l'équipe. Sans réservation :
 * l'essai n'empêche ni ne remplace la relance du mardi.
 *
 * Usage :
 *   npm run relance:controle
 *   npm run relance:controle -- --essai=U0XXXXXXX --confirmer
 *
 * La commande npm passe `--conditions=react-server` : l'essai part par le
 * module du cron (`src/lib/slack/client.ts`), qui est `server-only`, et cette
 * condition le rend importable hors de Next. Lancé sans elle, il refuse.
 *
 * Il affiche des noms et des adresses, dans ce terminal seulement ; jamais le
 * jeton.
 *
 * Variables lues : FIREBASE_ADMIN_* pour le contrôle ; SLACK_BOT_TOKEN pour
 * l'essai, et VERCEL_PROJECT_PRODUCTION_URL si elle est posée (le lien).
 */

import { pathToFileURL } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

import type { MembreAnnuaire } from '../src/lib/airtable/commerciaux.ts';
import { adresseApplication } from '../src/lib/env/adresse-application.ts';
import { estJourDeParis, jourIsoParis, MARDI } from '../src/lib/questionnaires/rattrapage.ts';
import { aJoueRecemment, lireComptes } from '../src/lib/relance/activite.ts';
import { composerTexte, TEXTES_RELANCE } from '../src/lib/relance/textes.ts';
import { envoyerMessageSlack, estIdentifiantSlack, lireJetonSlack } from '../src/lib/slack/client.ts';

type Demande = { mode: 'controle' } | { mode: 'essai'; slack: string };

const USAGE = 'Connus : rien (à blanc), ou --essai=<identifiant Slack> --confirmer.';

/** Tout argument inconnu refuse la commande entière : une faute de frappe ne choisit pas un mode. */
export function lireArguments(args: readonly string[]): Demande {
  const inconnu = args.find((argument) => argument !== '--confirmer' && !argument.startsWith('--essai='));
  if (inconnu !== undefined) throw new Error(`Argument refusé : ${inconnu}. ${USAGE}`);
  const essais = args.filter((argument) => argument.startsWith('--essai='));
  const confirme = args.includes('--confirmer');

  if (essais.length === 0) {
    if (confirme) throw new Error(`--confirmer ne vaut qu'avec --essai=<identifiant Slack>. ${USAGE}`);
    return { mode: 'controle' };
  }
  if (essais.length > 1) throw new Error('Une seule personne par essai.');
  const slack = essais[0]!.slice('--essai='.length);
  if (!estIdentifiantSlack(slack)) {
    throw new Error(`« ${slack} » n'est pas l'identifiant Slack d'une personne (U…). Un canal est refusé.`);
  }
  if (!confirme) throw new Error('Un essai envoie cinq vrais messages : ajoutez --confirmer.');
  return { mode: 'essai', slack };
}

/** Lecture seule : ce script n'appelle aucune écriture Firestore. */
function base(): Firestore {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST est défini : ce script vise la base réelle. Retirez la variable et relancez.');
  }
  return getFirestore(
    initializeApp({
      credential: cert({
        projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
        clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
        privateKey: (process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? '').replace(/\\n/g, '\n'),
      }),
      projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
    }),
  );
}

type Verdict = { relance: boolean; motif: string };

async function verdictDe(
  db: Firestore,
  membre: MembreAnnuaire,
  uids: readonly string[],
  maintenantMs: number,
): Promise<Verdict> {
  if (membre.slack === undefined) return { relance: false, motif: 'identifiant Slack pas encore synchronisé dans le miroir' };
  if (membre.slack === null) return { relance: false, motif: "pas d'identifiant Slack" };
  if (!estIdentifiantSlack(membre.slack)) return { relance: false, motif: 'identifiant Slack mal formé' };
  try {
    if (await aJoueRecemment(db, uids, maintenantMs)) {
      return { relance: false, motif: 'a répondu dans les sept derniers jours' };
    }
    if (estJourDeParis(maintenantMs, MARDI)) {
      const reservation = await db.doc(`relancesSlack/${jourIsoParis(maintenantMs)}_${membre.slack}`).get();
      if (reservation.exists) {
        return { relance: false, motif: `déjà prise en charge ce mardi (issue : ${String(reservation.get('issue'))})` };
      }
    }
  } catch (erreur) {
    return { relance: false, motif: `lecture en échec, on ignore si la personne a joué (${(erreur as Error).message})` };
  }
  return {
    relance: true,
    motif: uids.length === 0 ? "ne s'est jamais connecté" : 'aucune réponse depuis sept jours',
  };
}

async function controler(): Promise<void> {
  const maintenantMs = Date.now();
  const db = base();
  const [miroir, comptesDe] = await Promise.all([db.doc('annuaire/commerciaux').get(), lireComptes(db)]);
  const membres: unknown = miroir.get('membres');
  if (!Array.isArray(membres) || membres.length === 0) {
    throw new Error("Le miroir annuaire/commerciaux est absent ou vide : lancez la synchronisation depuis l'écran Formations.");
  }

  const lignes = await Promise.all(
    (membres as MembreAnnuaire[]).map(async (membre) => ({
      membre,
      verdict: await verdictDe(db, membre, comptesDe(membre.email), maintenantMs),
    })),
  );
  const liste = (relance: boolean) =>
    lignes
      .filter(({ verdict }) => verdict.relance === relance)
      .map(({ membre, verdict }) => `  ${membre.nom} <${membre.email}> : ${verdict.motif}`);

  const relances = liste(true);
  const autres = liste(false);
  console.log(`À BLANC, le ${jourIsoParis(maintenantMs)} : rien n'est écrit, rien n'est envoyé.`);
  if (!estJourDeParis(maintenantMs, MARDI)) {
    console.log("Aujourd'hui n'est pas mardi : le cron n'enverrait rien. Voici ce que donnerait la règle à cet instant.");
  }
  console.log(`\nSeraient relancés : ${relances.length}`);
  for (const ligne of relances) console.log(ligne);
  console.log(`\nNe le seraient pas : ${autres.length}`);
  for (const ligne of autres) console.log(ligne);
}

async function essayer(slack: string): Promise<void> {
  const jeton = lireJetonSlack();
  const lien = adresseApplication();
  console.log(`Essai : les ${TEXTES_RELANCE.length} textes à ${slack}, avec le lien ${lien}.`);
  if (!process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    console.log("VERCEL_PROJECT_PRODUCTION_URL n'est pas posée ici : le lien est local. En production, Vercel la fournit.");
  }
  for (let numero = 1; numero <= TEXTES_RELANCE.length; numero += 1) {
    // Slack accepte environ un message par seconde dans une même conversation.
    if (numero > 1) await new Promise((resoudre) => setTimeout(resoudre, 1_200));
    await envoyerMessageSlack({ jeton, slack, texte: composerTexte(numero, { slack, lien }) });
    console.log(`  Texte ${numero} envoyé.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const demande = lireArguments(process.argv.slice(2));
    if (demande.mode === 'essai') await essayer(demande.slack);
    else await controler();
  } catch (erreur) {
    console.error('');
    console.error(erreur instanceof Error ? erreur.message : erreur);
    process.exitCode = 1;
  }
}
