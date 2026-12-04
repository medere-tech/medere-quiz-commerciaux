/**
 * Remplit les questionnaires d'un fichier source **par les routes de l'espace
 * qualité**, comme le ferait l'éditeur : création, contenu, destinataires du
 * rapport. Les validations du serveur s'exercent donc toutes ; c'est aussi leur
 * épreuve. Le SDK Admin ne sert qu'à fabriquer le cookie de session.
 *
 *   node scripts/remplir-questionnaires.mjs --source=<fichier hors du dépôt>
 *       → sur les émulateurs (le harnais de recette doit tourner :
 *         recette:emulateurs, build, recette:serveur). Compte jetable.
 *   node scripts/remplir-questionnaires.mjs --source=… --ouvrir-essai
 *       → en plus, ouvre l'essai. Émulateurs seulement : en production,
 *         ouvrir reste le geste de la qualité, à l'écran.
 *   node --env-file=.env.local scripts/remplir-questionnaires.mjs --source=… \
 *       --cible=production --url=https://… --compte=<adresse dans QUALITE_EMAILS>
 *       → à blanc : lit la liste, dit ce qui serait créé, n'écrit rien.
 *   … --confirmer
 *       → écrit en production.
 *
 * **Le fichier source reste hors du dépôt**, qui est public : le script refuse
 * un chemin qui s'y trouve. Une valeur `null` du fichier est une valeur
 * attendue : elle part vide, comme dans un brouillon que l'éditeur n'a pas
 * fini — jamais remplacée par une valeur inventée.
 *
 * **Au premier refus, tout s'arrête** et le refus s'imprime mot pour mot :
 * son statut, son message, chaque problème avec son champ. Rien n'est
 * reformulé, rien n'est corrigé : le texte se corrige dans le fichier source,
 * après décision.
 *
 * **L'identité en production** : un cookie de cinq minutes, fabriqué sur le
 * compte nommé par `--compte`, dont le rôle `qualite` vient de `QUALITE_EMAILS`
 * à sa dernière connexion — le script ne pose aucun claim. Il est écrit dans un
 * fichier hors du dépôt, en 0600, jamais imprimé, effacé à la fin.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEPOT = fileURLToPath(new URL('../', import.meta.url));
const NOM_COOKIE = 'session_medere';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [cle, ...reste] = a.replace(/^--/, '').split('=');
    return [cle, reste.length ? reste.join('=') : true];
  }),
);
const CONNUS = ['source', 'cible', 'url', 'compte', 'confirmer', 'ouvrir-essai'];
for (const cle of Object.keys(args)) {
  if (!CONNUS.includes(cle)) arreter(`Argument inconnu : --${cle}. Connus : ${CONNUS.map((c) => `--${c}`).join(', ')}.`);
}

function arreter(message) {
  console.error(message);
  process.exit(1);
}

/* ------------------------------------------------------------ la source */

if (typeof args.source !== 'string') arreter('--source=<fichier> est obligatoire.');
const cheminSource = resolve(args.source);
{
  const rel = relative(DEPOT, cheminSource);
  if (!rel.startsWith('..') && !isAbsolute(rel)) {
    arreter(`Le fichier source est dans le dépôt (${rel}) : il doit rester dehors, le dépôt est public.`);
  }
}
const source = JSON.parse(readFileSync(cheminSource, 'utf8'));
if (!Array.isArray(source.questionnaires) || source.questionnaires.length === 0 || !source.contenu) {
  arreter('Le fichier source n’a pas la forme attendue : { questionnaires: [...], contenu: {...} }.');
}

/**
 * Le contenu d'une édition, tel que l'éditeur l'enverrait. `null` part vide.
 * `remplacements` : ce qu'un questionnaire a de propre (l'effectif de l'essai).
 */
function contenuPour(titre, mailRapportParDefaut, remplacements = {}) {
  const c = { ...source.contenu, ...remplacements };
  const mail = (valeur) => valeur ?? { objet: '', corps: '' };
  return {
    titre,
    description: c.description ?? '',
    questions: c.questions,
    seuil: c.seuil,
    plansAction: c.plansAction,
    mail: mail(c.mail),
    mailRappel: mail(c.mailRappel),
    mailRapport: typeof c.mailRapport === 'object' && c.mailRapport !== null ? c.mailRapport : mailRapportParDefaut,
    cloturePrevueLe: c.cloturePrevueLe ?? null,
    delaiRattrapageJours: c.delaiRattrapageJours ?? null,
    rappelAvantEcheanceJours: c.rappelAvantEcheanceJours ?? null,
    effectifConcerne: c.effectifConcerne ?? null,
  };
}

/* ------------------------------------------------------------ la cible */

const production = args.cible === 'production';

/** Les destinataires du rapport pour cette cible : `{ emulateurs, production }`. */
function destinatairesPour(q) {
  const d = q.destinatairesRapport ?? {};
  return (production ? d.production : d.emulateurs) ?? null;
}

const attendus = [];
for (const [cle, valeur] of Object.entries(source.contenu)) if (valeur === null) attendus.push(`contenu.${cle}`);
source.questionnaires.forEach((q, i) => {
  if (destinatairesPour(q) === null) attendus.push(`questionnaires[${i}].destinatairesRapport (« ${q.titre} »)`);
});
if (args.cible !== undefined && args.cible !== 'production' && args.cible !== 'emulateurs') {
  arreter('--cible vaut emulateurs (par défaut) ou production.');
}
if (production && args['ouvrir-essai']) arreter('--ouvrir-essai est réservé aux émulateurs : en production, ouvrir reste un geste de la qualité.');
if (!production && (args.url || args.compte || args.confirmer)) {
  arreter('--url, --compte et --confirmer ne servent qu’en production (--cible=production).');
}

let serveur;
let fichierCookie;
let ranger = () => {};

if (production) {
  if (typeof args.url !== 'string' || !/^https:\/\//.test(args.url)) arreter('--url=https://… est obligatoire en production.');
  if (typeof args.compte !== 'string') arreter('--compte=<adresse> est obligatoire en production.');
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    arreter('Une variable d’émulateur est posée : ce passage ne viserait pas la production.');
  }
  serveur = args.url.replace(/\/$/, '');
  ({ fichierCookie, ranger } = await cookieProduction(args.compte, serveur));
} else {
  // `commun.mjs` force les émulateurs à l'import : rien ne peut atteindre la vraie base.
  const commun = await import('./recette/commun.mjs');
  serveur = commun.SERVEUR;
  // Le compte qualité de la recette : `recette:parcours -- --ranger` efface ce
  // qu'il a créé, ce passage compris.
  fichierCookie = await commun.compteJetable({
    uid: 'recette-qualite',
    email: `recette-qualite@${commun.variable('ALLOWED_EMAIL_DOMAIN')}`,
    nom: 'Recette Qualité',
    claims: { qualite: true },
  });
}

async function cookieProduction(compte, url) {
  const exiger = createRequire(join(DEPOT, 'package.json'));
  const { initializeApp, cert } = exiger('firebase-admin/app');
  const { getAuth } = exiger('firebase-admin/auth');
  for (const nom of ['FIREBASE_ADMIN_PROJECT_ID', 'FIREBASE_ADMIN_CLIENT_EMAIL', 'FIREBASE_ADMIN_PRIVATE_KEY', 'NEXT_PUBLIC_FIREBASE_API_KEY']) {
    if (!process.env[nom]) arreter(`${nom} manque : lancer avec node --env-file=.env.local.`);
  }
  const app = initializeApp(
    {
      credential: cert({
        projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
        clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
      }),
    },
    'remplissage',
  );
  const auth = getAuth(app);
  const utilisateur = await auth.getUserByEmail(compte);
  if (utilisateur.customClaims?.qualite !== true) {
    arreter(`${compte} n’a pas le rôle qualité : il vient de QUALITE_EMAILS, à sa prochaine connexion. Le script n’en pose aucun.`);
  }
  const jeton = await auth.createCustomToken(utilisateur.uid);
  const reponse = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`,
    {
      method: 'POST',
      // La clé publique est restreinte par référent (README, « Comment on mesure un écran authentifié »).
      headers: { 'Content-Type': 'application/json', Referer: `${url}/` },
      body: JSON.stringify({ token: jeton, returnSecureToken: true }),
    },
  );
  if (!reponse.ok) arreter(`Identity Toolkit refuse le jeton : ${reponse.status}.`);
  const { idToken } = await reponse.json();
  const dossier = join(tmpdir(), 'medere-remplissage');
  mkdirSync(dossier, { recursive: true, mode: 0o700 });
  const fichier = join(dossier, 'session.cookie');
  // Cinq minutes : le minimum que Firebase accepte.
  writeFileSync(fichier, await auth.createSessionCookie(idToken, { expiresIn: 5 * 60 * 1000 }), { mode: 0o600 });
  return { fichierCookie: fichier, ranger: () => rmSync(dossier, { recursive: true, force: true }) };
}

/* ------------------------------------------------------------ les appels */

/** Un arrêt décidé par le script, après la fabrication du cookie : le ménage se fait. */
class Arret extends Error {}

class Refus extends Error {
  constructor(etape, statut, corps) {
    super(etape);
    this.etape = etape;
    this.statut = statut;
    this.corps = corps;
  }
}

async function appel(etape, methode, chemin, corps) {
  const reponse = await fetch(serveur + chemin, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      Origin: serveur,
      Cookie: `${NOM_COOKIE}=${readFileSync(fichierCookie, 'utf8').trim()}`,
    },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  const texte = await reponse.text();
  let lu = null;
  try {
    lu = texte ? JSON.parse(texte) : null;
  } catch {
    lu = { brut: texte.slice(0, 500) };
  }
  if (!reponse.ok) throw new Refus(etape, reponse.status, lu);
  return lu;
}

/** Le refus, mot pour mot : rien n'est reformulé. */
function rapporterRefus(refus) {
  console.error(`\nREFUS — ${refus.etape}`);
  console.error(`  statut : ${refus.statut}`);
  if (refus.corps?.erreur) console.error(`  message : ${refus.corps.erreur}`);
  for (const probleme of refus.corps?.problemes ?? []) console.error(`  - ${probleme.champ} : ${probleme.message}`);
  if (refus.corps?.brut) console.error(`  réponse : ${refus.corps.brut}`);
  console.error('\nArrêt au premier refus. Rien d’autre n’a été écrit après lui.');
}

/** Ce que le serveur a gardé, comparé à ce qui est parti : un écart se dit. */
function ecarts(envoye, relu) {
  const champs = ['titre', 'description', 'questions', 'seuil', 'plansAction', 'mail', 'mailRappel', 'delaiRattrapageJours', 'rappelAvantEcheanceJours', 'effectifConcerne', 'cloturePrevueLe'];
  return champs.filter((champ) => JSON.stringify(envoye[champ]) !== JSON.stringify(relu[champ]));
}

/* ------------------------------------------------------------ le passage */

console.log(`Cible : ${production ? `production, ${serveur}` : `émulateurs, ${serveur}`}`);
console.log(`Source : ${cheminSource}`);
console.log(`Questions : ${source.contenu.questions.length}`);
if (attendus.length) console.log(`Attendu, part vide : ${attendus.join(' ; ')}`);

try {
  const { questionnaires: existants } = await appel('lire la liste des questionnaires', 'GET', '/api/qualite/questionnaires');
  for (const q of source.questionnaires) {
    if (existants.some((e) => e.titre === q.titre)) {
      throw new Arret(`« ${q.titre} » existe déjà : rien n’est créé en double. Supprimez-le ou changez le titre de la source.`);
    }
  }

  if (production && !args.confirmer) {
    console.log('\nÀ blanc. Seraient créés, en brouillon :');
    for (const q of source.questionnaires) console.log(`  - « ${q.titre} » (${q.role})`);
    console.log('Relancer avec --confirmer pour écrire.');
  } else {
    for (const q of source.questionnaires) {
      console.log(`\n« ${q.titre} » (${q.role})`);
      const cree = await appel(`créer « ${q.titre} »`, 'POST', '/api/qualite/questionnaires', { titre: q.titre });
      console.log(`  créé : questionnaire ${cree.questionnaireId}, édition ${cree.editionId}`);
      const { edition } = await appel(`lire l’édition de « ${q.titre} »`, 'GET', `/api/qualite/editions/${cree.editionId}`);
      const contenu = contenuPour(q.titre, edition.mailRapport, q.remplacements);
      const { version } = await appel(`enregistrer le contenu de « ${q.titre} »`, 'PUT', `/api/qualite/editions/${cree.editionId}`, {
        contenu,
        versionLue: edition.version,
      });
      console.log(`  contenu enregistré (version ${version})`);
      const destinataires = destinatairesPour(q);
      if (destinataires) {
        await appel(`poser les destinataires du rapport de « ${q.titre} »`, 'POST', `/api/qualite/questionnaires/${cree.questionnaireId}/destinataires`, {
          adresses: destinataires,
        });
        console.log(`  destinataires du rapport : ${destinataires.length}`);
      } else {
        // Un questionnaire neuf reçoit `QUALITE_EMAILS` comme liste initiale : elle reste.
        console.log('  destinataires du rapport : attendus ; la liste initiale du questionnaire reste en place');
      }
      const { edition: relue } = await appel(`relire « ${q.titre} »`, 'GET', `/api/qualite/editions/${cree.editionId}`);
      const differents = ecarts(contenu, relue);
      console.log(differents.length ? `  ÉCART entre l’envoyé et le relu : ${differents.join(', ')}` : '  relu : identique à l’envoyé');

      if (q.role === 'essai' && args['ouvrir-essai']) {
        await appel(`ouvrir « ${q.titre} »`, 'POST', `/api/qualite/editions/${cree.editionId}/ouvrir`, { versionLue: relue.version });
        console.log(`  ouvert : /questionnaires/${cree.editionId}`);
      }
    }
  }
} catch (erreur) {
  if (erreur instanceof Refus) {
    rapporterRefus(erreur);
    process.exitCode = 2;
  } else if (erreur instanceof Arret) {
    console.error(erreur.message);
    process.exitCode = 1;
  } else {
    throw erreur;
  }
} finally {
  ranger();
}
