import 'server-only';

import { DOMAINE_DES_REGLES, estAdresseSimple, estDuDomaine } from '@/lib/auth/domaine';
import { ErreurConfiguration, exigerVariables, listeDAdresses } from '@/lib/env/validation';
import { envPubliques } from '@/lib/env/publiques';
// Juge RECETTE_SANS_SMTP au démarrage, avec le reste : posée hors émulateur,
// elle fait refuser le serveur (voir le module).
import '@/lib/env/recette';

/**
 * Variables strictement serveur. Le module `server-only` fait échouer la
 * compilation si un composant client l'importe par accident.
 */
const brutes = exigerVariables('serveur', {
  FIREBASE_ADMIN_PROJECT_ID: process.env.FIREBASE_ADMIN_PROJECT_ID,
  FIREBASE_ADMIN_CLIENT_EMAIL: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
  FIREBASE_ADMIN_PRIVATE_KEY: process.env.FIREBASE_ADMIN_PRIVATE_KEY,
  ALLOWED_EMAIL_DOMAIN: process.env.ALLOWED_EMAIL_DOMAIN,
  ADMIN_EMAILS: process.env.ADMIN_EMAILS,
  // L'équipe qualité : rédige les questionnaires et en lit les résultats.
  QUALITE_EMAILS: process.env.QUALITE_EMAILS,
  // Airtable, en lecture seule. Le jeton ne quitte jamais le serveur.
  AIRTABLE_TOKEN: process.env.AIRTABLE_TOKEN,
  AIRTABLE_BASE_ID: process.env.AIRTABLE_BASE_ID,
  AIRTABLE_TABLE_FORMATIONS: process.env.AIRTABLE_TABLE_FORMATIONS,
  // Secret partagé avec la tâche planifiée Vercel. Sans lui, la
  // synchronisation quotidienne n'a aucun moyen de s'authentifier, et une
  // route qui écrit dans la base ne peut pas rester ouverte sans
  // authentification.
  CRON_SECRET: process.env.CRON_SECRET,
  // Le mail de fin de questionnaire, par le SMTP de Gmail : la boîte
  // expéditrice, qui est aussi l'utilisateur SMTP, et le mot de passe
  // d'application de cette boîte. Il ne quitte jamais le serveur. Voir
  // docs/mise-en-service.md.
  MAIL_EXPEDITEUR: process.env.MAIL_EXPEDITEUR,
  MAIL_MOT_DE_PASSE_APPLICATION: process.env.MAIL_MOT_DE_PASSE_APPLICATION,
});

const domaineAutorise = brutes.ALLOWED_EMAIL_DOMAIN.trim().toLowerCase();

if (domaineAutorise !== DOMAINE_DES_REGLES) {
  throw new ErreurConfiguration(
    `Le domaine autorisé « ${domaineAutorise} » ne correspond pas à celui des ` +
      `règles de sécurité Firestore (« ${DOMAINE_DES_REGLES} »). ` +
      `Les règles ne lisent pas les variables d'environnement : mettez à jour ` +
      `firestore.rules et la constante DOMAINE_DES_REGLES, puis redéployez les règles.`,
  );
}

if (brutes.FIREBASE_ADMIN_PROJECT_ID !== envPubliques.NEXT_PUBLIC_FIREBASE_PROJECT_ID) {
  throw new ErreurConfiguration(
    `Le projet Firebase du SDK Admin (« ${brutes.FIREBASE_ADMIN_PROJECT_ID} ») ` +
      `diffère de celui du client (« ${envPubliques.NEXT_PUBLIC_FIREBASE_PROJECT_ID} »). ` +
      `Le serveur écrirait dans une autre base que celle que lit le navigateur. ` +
      `Alignez FIREBASE_ADMIN_PROJECT_ID et NEXT_PUBLIC_FIREBASE_PROJECT_ID.`,
  );
}

/**
 * Une liste de rôle : non vide, et entièrement dans le domaine.
 *
 * Les deux listes — administrateurs et qualité — passent par ici, avec les
 * mêmes contrôles. Une adresse hors domaine ne pourra jamais se connecter : la
 * laisser passer, c'est croire un rôle attribué qui ne l'est pas.
 */
function listeDeRole(nom: string, valeur: string, sansElle: string): readonly string[] {
  const adresses = listeDAdresses(valeur);

  if (adresses.length === 0) {
    throw new ErreurConfiguration(
      `${nom} ne contient aucune adresse exploitable. ${sansElle} ` +
        `Attendu : des adresses séparées par des virgules.`,
    );
  }

  const horsDomaine = adresses.filter((adresse) => !adresse.endsWith(`@${domaineAutorise}`));

  if (horsDomaine.length > 0) {
    throw new ErreurConfiguration(
      `${nom} contient des adresses hors du domaine autorisé : ` +
        `${horsDomaine.join(', ')}. Elles ne pourront jamais se connecter.`,
    );
  }

  return adresses;
}

const adressesAdministrateurs = listeDeRole(
  'ADMIN_EMAILS',
  brutes.ADMIN_EMAILS,
  'Sans elle, personne ne reçoit le rôle administrateur et le back-office reste inaccessible.',
);

const adressesQualite = listeDeRole(
  'QUALITE_EMAILS',
  brutes.QUALITE_EMAILS,
  "Sans elle, personne ne reçoit le rôle qualité et l'espace qualité reste inaccessible.",
);

// Les identifiants Airtable portent un préfixe stable. Le vérifier ici évite
// une erreur 404 incompréhensible au premier appel : une base confondue avec
// une table, ou un nom de table saisi à la place de son identifiant.
const identifiantBase = brutes.AIRTABLE_BASE_ID.trim();
const identifiantTable = brutes.AIRTABLE_TABLE_FORMATIONS.trim();

if (!identifiantBase.startsWith('app')) {
  throw new ErreurConfiguration(
    `AIRTABLE_BASE_ID (« ${identifiantBase} ») ne ressemble pas à un identifiant ` +
      `de base Airtable : ceux-ci commencent par « app ». ` +
      `Voir docs/airtable-formations.md.`,
  );
}

if (!identifiantTable.startsWith('tbl')) {
  throw new ErreurConfiguration(
    `AIRTABLE_TABLE_FORMATIONS (« ${identifiantTable} ») ne ressemble pas à un ` +
      `identifiant de table Airtable : ceux-ci commencent par « tbl ». ` +
      `Un nom de table ne convient pas : il se renomme, l'identifiant non. ` +
      `Voir docs/airtable-formations.md.`,
  );
}

if (brutes.CRON_SECRET.trim().length < 16) {
  throw new ErreurConfiguration(
    `CRON_SECRET fait moins de 16 caractères. Il authentifie à lui seul une ` +
      `route qui écrit dans Firestore. Générez-en un : ` +
      `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))".`,
  );
}

// Une vraie boîte du domaine : elle est l'expéditeur et l'utilisateur SMTP.
// Le message ne cite pas la valeur : elle sert d'identifiant de connexion, et
// une erreur de configuration finit dans les journaux du déploiement.
const expediteur = brutes.MAIL_EXPEDITEUR.trim().toLowerCase();

if (!estAdresseSimple(expediteur) || !estDuDomaine(expediteur, domaineAutorise)) {
  throw new ErreurConfiguration(
    `MAIL_EXPEDITEUR n'est pas une adresse simple du domaine « ${domaineAutorise} ». ` +
      `Attendu : une seule adresse, sans nom affiché, celle de la boîte qui envoie ` +
      `et dont le mot de passe d'application est posé.`,
  );
}

// Le mot de passe d'application : seize lettres minuscules, rien d'autre.
// Google l'affiche en quatre groupes de quatre séparés par des espaces ; on ne
// les retire pas en silence, pour qu'une valeur mal collée se voie. Aucun
// message ne cite la valeur.
const motDePasseApplication = brutes.MAIL_MOT_DE_PASSE_APPLICATION;

if (/\s/.test(motDePasseApplication)) {
  throw new ErreurConfiguration(
    `MAIL_MOT_DE_PASSE_APPLICATION contient des espaces. Google l'affiche en quatre ` +
      `groupes de quatre lettres séparés par des espaces : retirez-les, et collez ` +
      `les seize lettres d'un seul tenant.`,
  );
}

if (!/^[a-z]{16}$/.test(motDePasseApplication)) {
  throw new ErreurConfiguration(
    `MAIL_MOT_DE_PASSE_APPLICATION n'a pas la forme d'un mot de passe d'application ` +
      `Google : exactement seize lettres minuscules, de a à z. Créez-le sur ` +
      `myaccount.google.com/apppasswords, connecté à la boîte de MAIL_EXPEDITEUR. ` +
      `Voir docs/mise-en-service.md.`,
  );
}

export const envServeur = {
  projetId: brutes.FIREBASE_ADMIN_PROJECT_ID,
  clientEmail: brutes.FIREBASE_ADMIN_CLIENT_EMAIL,
  // La clé privée traverse l'environnement avec des retours à la ligne
  // échappés. Selon l'hébergeur, ils arrivent déjà convertis (une valeur entre
  // guillemets dans .env.local) ou tels quels (une variable Vercel collée
  // depuis le fichier de compte de service). Le remplacement couvre les deux :
  // sans lui, le SDK Admin reçoit une clé illisible et échoue au premier appel.
  clePrivee: brutes.FIREBASE_ADMIN_PRIVATE_KEY.replace(/\\n/g, '\n'),
  domaineAutorise,
  adressesAdministrateurs,
  adressesQualite,
  airtable: {
    jeton: brutes.AIRTABLE_TOKEN,
    baseId: identifiantBase,
    tableFormations: identifiantTable,
  },
  secretCron: brutes.CRON_SECRET,
  mail: {
    expediteur,
    motDePasseApplication,
  },
} as const;
