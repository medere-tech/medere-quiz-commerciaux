/**
 * Bascule de la population des commerciaux : ce qui bougerait dans les
 * statistiques de Noémie, avant d'y toucher.
 *
 * **Ce script ne fait que lire.** Il lit Firestore (`users/`, leurs états, les
 * questions servies, les formations) et Airtable (la table Commerciaux, par des
 * GET), compare « tout compte hors `ADMIN_EMAILS` » à « les comptes présents
 * dans l'annuaire actif », et imprime ce qui change. Il n'écrit ni dans
 * Firestore ni dans Airtable : le test `tests/statistiques/bascule.test.ts` lit
 * le texte de ce fichier pour s'en assurer.
 *
 * **Airtable, lu directement.** Le miroir `annuaire/commerciaux` n'existe pas
 * avant le premier déploiement, et ce script doit pouvoir le précéder. Les
 * deux lectures, GET seul, vivent dans `annuaire-airtable.ts`, partagé avec
 * `effacer-entrainement.ts`.
 *
 * **Il tourne sans résolveur d'alias** : tout ce qu'il importe l'est en chemin
 * relatif avec extension.
 *
 * Variables lues : AIRTABLE_TOKEN, AIRTABLE_BASE_ID, ALLOWED_EMAIL_DOMAIN,
 * ADMIN_EMAILS, FIREBASE_ADMIN_*.
 *
 * Usage :
 *   npm run commerciaux:bascule
 */

import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, type Firestore } from 'firebase-admin/firestore';

import { OPTION_ACTIF, convertirCommerciaux, type MotifEcart } from '../src/lib/airtable/commerciaux.ts';
import { enFormation } from '../src/lib/formations/lecture.ts';
import { CHAMPS_LISTE, enQuestionListee } from '../src/lib/questions/lecture.ts';
import { STATUTS_SERVIS } from '../src/lib/questions/modele.ts';
import { enEtatComplet, type EtatComplet } from '../src/lib/serie/etats.ts';
import { comparerPopulations, type CompteObserve } from '../src/lib/statistiques/bascule.ts';
import { exiger, lireLibelleActif, lireLignesCommerciaux } from './annuaire-airtable.ts';

const COMPTES_PAR_VAGUE = 10;
const VALEURS_PAR_REQUETE_IN = 30;

const MOTIFS: Record<MotifEcart, string> = {
  sansAdresse: 'adresse absente',
  adresseInvalide: 'adresse mal formée',
  horsDomaine: 'adresse hors du domaine autorisé',
  doublon: 'adresse déjà prise par une ligne précédente',
};

function base(): Firestore {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'FIRESTORE_EMULATOR_HOST est défini : ce script vise la base réelle, ' +
        'pas l’émulateur. Retirez la variable et relancez.',
    );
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

async function lireComptes(firestore: Firestore): Promise<CompteObserve[]> {
  const instantane = await firestore.collection('users').get();
  return instantane.docs
    .map((document) => {
      const donnees = document.data();
      const email = typeof donnees.email === 'string' ? donnees.email.trim().toLowerCase() : '';
      const nom = typeof donnees.nom === 'string' && donnees.nom.trim() ? donnees.nom : email;
      const seriesTerminees = typeof donnees.seriesTerminees === 'number' ? donnees.seriesTerminees : 0;
      return { uid: document.id, email, nom, seriesTerminees };
    })
    .filter((compte) => compte.email !== '');
}

/** Les états des comptes demandés, par vagues : jamais plus de dix lectures en vol. */
async function lireEtats(
  firestore: Firestore,
  comptes: CompteObserve[],
): Promise<Map<string, Map<string, EtatComplet>>> {
  const lus: [string, Map<string, EtatComplet>][] = [];

  for (let debut = 0; debut < comptes.length; debut += COMPTES_PAR_VAGUE) {
    const vague = comptes.slice(debut, debut + COMPTES_PAR_VAGUE);
    const lots = await Promise.all(
      vague.map((compte) => firestore.collection('users').doc(compte.uid).collection('etats').get()),
    );
    vague.forEach((compte, index) => {
      lus.push([
        compte.uid,
        new Map(lots[index]!.docs.map((document) => [document.id, enEtatComplet(document.id, document.data())])),
      ]);
    });
  }
  return new Map(lus);
}

/** Les questions servies et les formations qu'elles citent, comme `chargerReferentiel`. */
async function lireReferentiel(firestore: Firestore) {
  const instantane = await firestore
    .collection('questions')
    .where('statut', 'in', [...STATUTS_SERVIS])
    .select(...CHAMPS_LISTE)
    .get();
  const questions = instantane.docs.map((document) => enQuestionListee(document.id, document.data()));

  const cites = [...new Set(questions.flatMap((question) => question.formationIds))];
  const lots = await Promise.all(
    Array.from({ length: Math.ceil(cites.length / VALEURS_PAR_REQUETE_IN) }, (_, index) =>
      firestore
        .collection('formations')
        .where(
          FieldPath.documentId(),
          'in',
          cites.slice(index * VALEURS_PAR_REQUETE_IN, (index + 1) * VALEURS_PAR_REQUETE_IN),
        )
        .get(),
    ),
  );
  const formations = lots
    .flatMap((lot) => lot.docs)
    .map((document) => enFormation(document.id, document.data()))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));

  return { questions, formations };
}

function pourcentage(taux: number | null): string {
  return taux === null ? 'aucune réponse' : `${Math.round(taux * 100)} %`;
}

function titre(texte: string): void {
  console.log(`\n${texte}\n${'-'.repeat(texte.length)}`);
}

async function principal(): Promise<void> {
  const domaine = exiger('ALLOWED_EMAIL_DOMAIN');
  const admins = exiger('ADMIN_EMAILS')
    .split(',')
    .map((adresse) => adresse.trim().toLowerCase())
    .filter((adresse) => adresse !== '');

  // L'annuaire d'abord : s'il est inexploitable, rien d'autre ne mérite d'être lu.
  const libelleActif = await lireLibelleActif();
  if (libelleActif === undefined) {
    throw new Error(
      `L'option « Actif » (${OPTION_ACTIF}) du champ Statut est introuvable dans le schéma. ` +
        `Elle a été supprimée ou renommée en identifiant : la bascule ne peut pas être évaluée.`,
    );
  }
  const annuaire = convertirCommerciaux(await lireLignesCommerciaux(), libelleActif, domaine);
  if (annuaire.membres.length === 0) {
    throw new Error(
      `L'annuaire ne contient aucun commercial actif (option « ${libelleActif} »). ` +
        `Basculer viderait les statistiques : la bascule ne peut pas être évaluée.`,
    );
  }

  const firestore = base();
  const adresses = new Set(admins);
  const [comptes, referentiel] = await Promise.all([lireComptes(firestore), lireReferentiel(firestore)]);

  // Les états des seuls comptes qui comptent d'un côté ou de l'autre.
  const membres = new Set(annuaire.membres.map((membre) => membre.email));
  const aLire = comptes.filter((compte) => !adresses.has(compte.email) || membres.has(compte.email));
  const etats = await lireEtats(firestore, aLire);

  const comparaison = comparerPopulations({
    comptes,
    admins,
    membres: annuaire.membres.map((membre) => membre.email),
    referentiel,
    etats,
  });

  console.log(
    `Annuaire Airtable : ${annuaire.membres.length} commercial(aux) actif(s) retenu(s), ` +
      `${annuaire.ecartees.length} ligne(s) écartée(s).` +
      `\nFirestore : ${comptes.length} compte(s) connecté(s), dont ${comptes.filter((compte) => adresses.has(compte.email)).length} d'administrateur (adresse dans ADMIN_EMAILS).`,
  );

  titre(`1. Comptes qui sortent de la population (${comparaison.sortants.length})`);
  if (comparaison.sortants.length === 0) console.log('Aucun.');
  for (const sortant of comparaison.sortants) {
    console.log(`  ${sortant.nom} <${sortant.email}> : ${sortant.etats} question(s) rencontrée(s)`);
  }

  titre(`2. EN ALERTE : sortants qui ont déjà joué (${comparaison.enAlerte.length})`);
  if (comparaison.enAlerte.length === 0) console.log('Aucun.');
  for (const compte of comparaison.enAlerte) {
    console.log(`  ${compte.nom} <${compte.email}> : perdrait son parcours`);
  }

  titre(`3. Lignes Airtable écartées (${annuaire.ecartees.length})`);
  if (annuaire.ecartees.length === 0) console.log('Aucune.');
  for (const ligne of annuaire.ecartees) {
    console.log(`  ${ligne.nom || '(sans nom)'} [${ligne.airtableId}] : ${MOTIFS[ligne.motif]}`);
  }

  titre('4. Maîtrise d’équipe par formation, avant et après');
  if (comparaison.parFormation.length === 0) console.log('Aucune formation couverte par une question.');
  for (const ligne of comparaison.parFormation) {
    console.log(`  ${ligne.nom} : ${ligne.avant} % -> ${ligne.apres} %`);
  }

  titre('5. Les dix questions dont le taux d’échec bouge le plus');
  if (comparaison.questionsQuiBougent.length === 0) console.log('Aucune.');
  for (const ligne of comparaison.questionsQuiBougent) {
    console.log(`  ${ligne.enonce.slice(0, 80)} : ${pourcentage(ligne.avant)} -> ${pourcentage(ligne.apres)}`);
  }

  if (comparaison.entrants.length > 0) {
    titre(`Entrants : dans l'annuaire et dans ADMIN_EMAILS (${comparaison.entrants.length})`);
    for (const entrant of comparaison.entrants) console.log(`  <${entrant.email}>`);
  }

  console.log('');
  if (comparaison.enAlerte.length === 0) {
    console.log('BASCULE POSSIBLE');
  } else {
    console.log('BASCULE BLOQUÉE');
    process.exitCode = 1;
  }
}

try {
  await principal();
} catch (erreur) {
  console.error('');
  console.error(erreur);
  process.exitCode = 1;
}
