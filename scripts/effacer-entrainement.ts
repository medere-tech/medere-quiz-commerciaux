/**
 * Efface les données d'entraînement d'**un** compte nommé, qui n'est pas
 * commercial : ses réponses, ses états, ses prix, ses étoiles, sa série, son
 * assiduité, ses récompenses, son rang de régularité, et son document
 * `users/{uid}`.
 *
 * **Pourquoi ce script existe.** La bascule de la population des commerciaux
 * (`commerciaux:bascule`) se bloque sur un sortant qui a joué : ses réponses
 * pèsent dans les taux de Noémie alors qu'il n'est pas commercial. Le 5 décembre
 * 2026, c'était Maylis — trois questions d'un essai. Ce script retire ce
 * parcours, et rien d'autre.
 *
 * **C'est irréversible, et Firestore n'a pas de corbeille.** D'où :
 *
 *   1. **À blanc par défaut.** Sans `--confirmer=EFFACER`, il lit, imprime chaque
 *      collection et chaque compte de documents, le document `users/{uid}`
 *      lui-même, et ne touche à rien.
 *   2. **Une adresse en argument, jamais une liste en dur**, et un seul compte
 *      par passage.
 *   3. **Il refuse un commercial actif** : une adresse présente dans l'annuaire
 *      Airtable (lu directement, GET seul, `annuaire-airtable.ts`) **ou** dans
 *      son miroir `annuaire/commerciaux`. Aucun drapeau ne lève ce refus.
 *   4. **Il journalise**, hors du dépôt, avant d'effacer : ce qu'il va effacer,
 *      avec une copie de chaque document — la seule voie de retour —, puis ce
 *      qu'il a effacé et ce qui restait à la relecture.
 *
 * **Ce qu'il ne touche pas, et dit :**
 *
 *   - **Les séances.** Une participation (`participants/{uid}`, `appels/{uid}`,
 *     les votes `reponses/{uid}_…`) ou une mention dans un classement ou un
 *     bilan de séance est **signalée, jamais modifiée** : une séance est un
 *     compte rendu partagé, et ses compteurs (`repondants`, `repartition`,
 *     `presentsFinal`) découlent de ces votes. Le choix revient à Déthié.
 *   - **Le podium publié** (`classements/regularite`, champ `lignes`) : s'il
 *     nomme le compte, c'est signalé. Il se recalcule à la prochaine série qui
 *     bouge ; effacer `users/{uid}` ne le déclenche pas.
 *   - **Les questionnaires** (passations, envois, suivis) : ce n'est pas de
 *     l'entraînement. Signalés s'il y en a.
 *   - **Le compte Firebase Authentication et ses claims.** À sa prochaine
 *     connexion, la route de session recrée un `users/{uid}` neuf, sans
 *     aucun état : la bascule le compte alors comme sortant à zéro question.
 *   - Les questions, les formations, les sujets, et tout document d'un autre
 *     compte.
 *
 * Usage :
 *   node --env-file=.env.local scripts/effacer-entrainement.ts --adresse=<adresse>
 *   node --env-file=.env.local scripts/effacer-entrainement.ts --adresse=<adresse> --confirmer=EFFACER
 *
 * **La confirmation est un mot à taper**, comme dans `nettoyer-recette.ts` : un
 * `--confirmer` seul se rappelle d'une flèche du haut. Toute autre forme —
 * `--confirmer` nu, un autre mot, une autre casse — refuse la commande entière,
 * avant d'ouvrir la base : une faute de frappe ne retombe pas sur un passage à
 * blanc qu'on croirait avoir effacé.
 *
 * Variables lues : AIRTABLE_TOKEN, AIRTABLE_BASE_ID, ALLOWED_EMAIL_DOMAIN,
 * FIREBASE_ADMIN_*.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type DocumentReference, type Firestore } from 'firebase-admin/firestore';

import { exiger, lireAnnuaireAirtable } from './annuaire-airtable.ts';

/** Ce qui s'efface : le sous-arbre de `users/{uid}`, son rang personnel, puis le document. */
export type Inventaire = {
  uid: string;
  email: string;
  /** Le document `users/{uid}`, tel quel. */
  utilisateur: Record<string, unknown>;
  /** Chaque sous-collection de `users/{uid}`, à toute profondeur, avec ses documents. */
  sousCollections: { chemin: string; documents: { chemin: string; donnees: Record<string, unknown> }[] }[];
  /** `classements/regularite/personnel/{uid}`, s'il existe. */
  rangPersonnel: { chemin: string; donnees: Record<string, unknown> } | null;
  /** Ce qui porte une trace du compte et qu'on ne touche pas. */
  signales: { chemin: string; raison: string }[];
};

const VAGUE_SEANCES = 10;
const MOT_DE_CONFIRMATION = 'EFFACER';

/** Toutes les sous-collections d'un document, à toute profondeur. */
async function sousArbre(reference: DocumentReference): Promise<Inventaire['sousCollections']> {
  const resultat: Inventaire['sousCollections'] = [];
  for (const collection of await reference.listCollections()) {
    const instantane = await collection.get();
    resultat.push({
      chemin: collection.path,
      documents: instantane.docs.map((document) => ({ chemin: document.ref.path, donnees: document.data() })),
    });
    // `listDocuments` voit aussi les documents absents qui portent des sous-collections.
    for (const enfant of await collection.listDocuments()) resultat.push(...(await sousArbre(enfant)));
  }
  return resultat;
}

/** Une valeur, n'importe où dans ces données, vaut-elle exactement l'une de ces chaînes ? */
function contientValeur(donnees: unknown, ...valeurs: string[]): boolean {
  const texte = JSON.stringify(donnees ?? null).toLowerCase();
  return valeurs.some((valeur) => valeur !== '' && texte.includes(JSON.stringify(valeur.toLowerCase())));
}

/** Un document contient-il cet identifiant ou cette adresse, comme valeur entière ? */
function mentionne(donnees: unknown, uid: string, email: string): boolean {
  return contientValeur(donnees, uid, email);
}

/** Les séances qui portent une trace du compte. Lecture seule. */
async function tracesDansLesSeances(db: Firestore, uid: string, email: string): Promise<Inventaire['signales']> {
  const traces: Inventaire['signales'] = [];
  const seances = await db.collection('sessions').listDocuments();
  for (let debut = 0; debut < seances.length; debut += VAGUE_SEANCES) {
    const vague = seances.slice(debut, debut + VAGUE_SEANCES);
    await Promise.all(
      vague.map(async (seance) => {
        const [participant, appel, votes, classement, bilan] = await Promise.all([
          seance.collection('participants').doc(uid).get(),
          seance.collection('appels').doc(uid).get(),
          seance.collection('reponses').where('uid', '==', uid).get(),
          seance.collection('classement').get(),
          seance.collection('bilan').get(),
        ]);
        if (participant.exists) traces.push({ chemin: participant.ref.path, raison: 'participation à la séance' });
        if (appel.exists) traces.push({ chemin: appel.ref.path, raison: 'appel en séance' });
        for (const vote of votes.docs) traces.push({ chemin: vote.ref.path, raison: 'vote en séance' });
        for (const document of [...classement.docs, ...bilan.docs]) {
          if (mentionne(document.data(), uid, email)) {
            traces.push({ chemin: document.ref.path, raison: 'mention dans un classement ou un bilan de séance' });
          }
        }
      }),
    );
  }
  return traces.sort((a, b) => a.chemin.localeCompare(b.chemin));
}

/** Ce qui hors de l'entraînement porte le compte : questionnaires, podium publié. Lecture seule. */
async function autresTraces(db: Firestore, uid: string, email: string): Promise<Inventaire['signales']> {
  const traces: Inventaire['signales'] = [];
  const podium = await db.collection('classements').doc('regularite').get();
  if (podium.exists && mentionne(podium.get('lignes'), uid, email)) {
    traces.push({ chemin: podium.ref.path, raison: 'nommé sur le podium publié (champ lignes)' });
  }
  // Édition par édition, et pas en groupe de collections : ce groupe n'a pas
  // d'index sur `uid` en production, et ce script n'en crée pas.
  for (const edition of await db.collection('editions').listDocuments()) {
    for (const document of (await edition.collection('passations').where('uid', '==', uid).get()).docs) {
      traces.push({ chemin: document.ref.path, raison: 'passation d’un questionnaire' });
    }
  }
  const envois = await db.collection('envois').where('uid', '==', uid).get();
  for (const document of envois.docs) traces.push({ chemin: document.ref.path, raison: 'mail d’un questionnaire' });
  return traces;
}

/** Retrouve le compte par son adresse et inventorie tout. Lecture seule. */
export async function inventorier(db: Firestore, adresse: string): Promise<Inventaire> {
  const email = adresse.trim().toLowerCase();
  const comptes = (await db.collection('users').get()).docs.filter(
    (document) => String(document.get('email') ?? '').trim().toLowerCase() === email,
  );
  if (comptes.length === 0) throw new Error(`Aucun document users/ ne porte l'adresse ${email}.`);
  if (comptes.length > 1) {
    throw new Error(
      `${comptes.length} documents users/ portent l'adresse ${email} (${comptes.map((c) => c.id).join(', ')}) : ` +
        `ce n'est pas un compte, c'est une anomalie à examiner avant d'effacer quoi que ce soit.`,
    );
  }
  const compte = comptes[0]!;
  const rang = await db.collection('classements').doc('regularite').collection('personnel').doc(compte.id).get();
  return {
    uid: compte.id,
    email,
    utilisateur: compte.data(),
    sousCollections: await sousArbre(compte.ref),
    rangPersonnel: rang.exists ? { chemin: rang.ref.path, donnees: rang.data() ?? {} } : null,
    signales: [
      ...(await tracesDansLesSeances(db, compte.id, email)),
      ...(await autresTraces(db, compte.id, email)),
    ],
  };
}

/** Les chemins à effacer, enfants d'abord, `users/{uid}` en dernier. */
export function cheminsAEffacer(inventaire: Inventaire): string[] {
  return [
    ...inventaire.sousCollections
      .flatMap((collection) => collection.documents.map((document) => document.chemin))
      .sort((a, b) => b.split('/').length - a.split('/').length),
    ...(inventaire.rangPersonnel ? [inventaire.rangPersonnel.chemin] : []),
    `users/${inventaire.uid}`,
  ];
}

/**
 * Efface ce que l'inventaire a listé, et seulement cela, puis relit. Rend ce
 * qui restait à la relecture : une écriture du compte entre l'inventaire et
 * l'effacement (une partie jouée à ce moment) n'est jamais effacée en silence.
 */
export async function effacer(db: Firestore, inventaire: Inventaire): Promise<{ effaces: string[]; restants: string[] }> {
  const chemins = cheminsAEffacer(inventaire);
  for (let debut = 0; debut < chemins.length; debut += 400) {
    const lot = db.batch();
    for (const chemin of chemins.slice(debut, debut + 400)) lot.delete(db.doc(chemin));
    await lot.commit();
  }
  const compte = db.collection('users').doc(inventaire.uid);
  const restants = [
    ...((await compte.get()).exists ? [compte.path] : []),
    ...(await sousArbre(compte)).flatMap((collection) => collection.documents.map((document) => document.chemin)),
  ];
  return { effaces: chemins, restants };
}

/** Le résumé du document `users/{uid}` : ce qu'il porte de l'entraînement. */
function resumeUtilisateur(donnees: Record<string, unknown>): string[] {
  const assiduite = donnees.assiduite as { serie?: unknown; record?: unknown; dernierJour?: unknown } | undefined;
  const recompenses = donnees.recompenses && typeof donnees.recompenses === 'object' ? Object.keys(donnees.recompenses) : [];
  return [
    `nom : ${String(donnees.nom ?? '')}, rôle affiché : ${String(donnees.role ?? '')}`,
    `étoiles : ${String(donnees.etoiles ?? 0)}, séries terminées : ${String(donnees.seriesTerminees ?? 0)}`,
    `assiduité : série ${String(assiduite?.serie ?? 0)}, record ${String(assiduite?.record ?? 0)}, ` +
      `dernier jour ${String(assiduite?.dernierJour ?? '—')}`,
    `récompenses : ${recompenses.length === 0 ? 'aucune' : recompenses.join(', ')}`,
    `champs : ${Object.keys(donnees).sort().join(', ')}`,
  ];
}

function imprimer(inventaire: Inventaire): void {
  console.log(`\nCompte : ${inventaire.email} — users/${inventaire.uid}`);
  console.log('\nÀ EFFACER');
  for (const collection of inventaire.sousCollections) {
    console.log(`  ${collection.chemin} : ${collection.documents.length} document(s)`);
  }
  if (inventaire.sousCollections.length === 0) console.log('  (aucune sous-collection)');
  console.log(
    inventaire.rangPersonnel
      ? `  ${inventaire.rangPersonnel.chemin} : 1 document (son rang de régularité)`
      : '  classements/regularite/personnel/ : aucun rang à son nom',
  );
  console.log(`  users/${inventaire.uid} : le document lui-même`);
  for (const ligne of resumeUtilisateur(inventaire.utilisateur)) console.log(`      ${ligne}`);
  console.log(`  Total : ${cheminsAEffacer(inventaire).length} document(s)`);

  console.log('\nSIGNALÉ, NON TOUCHÉ');
  if (inventaire.signales.length === 0) console.log('  Rien : aucune séance, aucun podium, aucun questionnaire ne porte ce compte.');
  for (const trace of inventaire.signales) console.log(`  ${trace.chemin} : ${trace.raison}`);
}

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

/** Le refus d'un commercial actif : Airtable et son miroir, les deux. */
async function refuserUnCommercial(db: Firestore, email: string): Promise<void> {
  const annuaire = await lireAnnuaireAirtable(exiger('ALLOWED_EMAIL_DOMAIN'));
  if (annuaire.membres.some((membre) => membre.email === email)) {
    throw new Error(`${email} figure dans l'annuaire Airtable des commerciaux actifs : ce script ne l'efface pas.`);
  }
  const miroir = await db.doc('annuaire/commerciaux').get();
  if (contientValeur(miroir.data(), email)) {
    throw new Error(`${email} figure dans le miroir annuaire/commerciaux : ce script ne l'efface pas.`);
  }
  console.log(
    `Annuaire : ${annuaire.membres.length} commercial(aux) actif(s) dans Airtable` +
      `${miroir.exists ? ', et le miroir' : ' (miroir absent)'} — ${email} n'y figure pas.`,
  );
}

async function principal(): Promise<void> {
  const args = process.argv.slice(2);
  const connus = /^--(adresse=.+|confirmer(=.*)?)$/;
  const inconnu = args.find((argument) => !connus.test(argument));
  if (inconnu) throw new Error(`Argument refusé : ${inconnu}. Connus : --adresse=<adresse>, --confirmer=${MOT_DE_CONFIRMATION}.`);
  const confirmations = args.filter((argument) => argument.startsWith('--confirmer'));
  if (confirmations.some((argument) => argument !== `--confirmer=${MOT_DE_CONFIRMATION}`)) {
    throw new Error(
      `Confirmation refusée : ${confirmations.join(' ')}. Pour effacer, tapez --confirmer=${MOT_DE_CONFIRMATION} ; ` +
        `sans confirmation, le passage est à blanc.`,
    );
  }
  const adresses = args.filter((argument) => argument.startsWith('--adresse='));
  if (adresses.length !== 1) throw new Error('Une adresse, et une seule : --adresse=<adresse>.');
  const email = adresses[0]!.slice('--adresse='.length).trim().toLowerCase();
  const confirmer = confirmations.length > 0;

  const db = base();
  await refuserUnCommercial(db, email);

  const inventaire = await inventorier(db, email);
  const auth = await getAuth()
    .getUser(inventaire.uid)
    .then((u) => `compte Authentication ${u.email ?? '(sans adresse)'}, conservé`)
    .catch(() => 'aucun compte Authentication sous cet uid');
  console.log(auth);
  imprimer(inventaire);

  if (!confirmer) {
    console.log(`\nÀ BLANC : rien n’a été effacé. Relancer avec --confirmer=${MOT_DE_CONFIRMATION} pour effacer la liste ci-dessus.`);
    return;
  }

  // Le journal s'écrit avant d'effacer : s'il ne peut pas s'écrire, rien ne part.
  const dossier = join(homedir(), 'Documents', 'medere-journal');
  mkdirSync(dossier, { recursive: true });
  const horodatage = new Date().toISOString().replace(/[:.]/g, '-');
  const fichier = join(dossier, `effacement-entrainement-${horodatage}-${inventaire.uid}.json`);
  const journal = {
    script: 'scripts/effacer-entrainement.ts',
    lanceLe: new Date().toISOString(),
    par: userInfo().username,
    adresse: email,
    uid: inventaire.uid,
    aEffacer: cheminsAEffacer(inventaire),
    signalesNonTouches: inventaire.signales,
    copie: inventaire,
  };
  writeFileSync(fichier, JSON.stringify(journal, null, 2), { encoding: 'utf8', flag: 'wx' });

  const { effaces, restants } = await effacer(db, inventaire);
  writeFileSync(
    fichier,
    JSON.stringify({ ...journal, termineLe: new Date().toISOString(), effaces, restants }, null, 2),
    'utf8',
  );
  console.log(`\nEFFACÉ : ${effaces.length} document(s).`);
  if (restants.length > 0) {
    console.log(`RESTE à la relecture, écrit pendant l'effacement et non touché : ${restants.join(', ')}`);
    process.exitCode = 1;
  }
  console.log(`Journal, avec la copie de chaque document effacé : ${fichier}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    await principal();
  } catch (erreur) {
    console.error('');
    console.error(erreur instanceof Error ? erreur.message : erreur);
    process.exitCode = 1;
  }
}
