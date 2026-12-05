/**
 * Les mesures de chaque écran du lot questionnaires, **aux trois largeurs de
 * la maquette** (360, 375, 1280), sur un écran authentifié et des données
 * jouées par `parcours.mjs` — jamais sur l'écran de connexion (CLAUDE.md,
 * « La règle de méthode ») :
 *
 * - **ce qu'on voit** : chevauchement de frères, débordement horizontal,
 *   éléments hors de la fenêtre, et blocs qui ne remplissent pas leur place
 *   quand l'écran en déclare un (`.claude/rules/interface.md`) ;
 * - **le poids transféré** au premier chargement, cache désactivé, compté au
 *   réseau, document et tiers compris ;
 * - **le délai** jusqu'à l'écran prêt, et celui de quelques clics.
 *
 *   npm run recette:parcours      (d'abord : il sème les données)
 *   npm run recette:mesures
 *
 * Un écran qui n'est pas prêt dans les temps est noté en échec, et la mesure
 * continue : une mesure manquante se dit, elle ne s'invente pas.
 */
import { appel, compteJetable, DOSSIER, LARGEURS, lireEtat, mesuresEcran, navigateur, sdkAdmin, variable } from './commun.mjs';

const domaine = variable('ALLOWED_EMAIL_DOMAIN');
const etat = lireEtat();
const fichierQualite = `${DOSSIER}/${etat.qualite}.cookie`;
const fichierSalarie = `${DOSSIER}/${etat.salarie}.cookie`;

/* ----------------------------------------------------------------- semis */

// Un brouillon pour l'éditeur (B3), et une édition ouverte où un second
// salarié a une tentative en cours (passation, récapitulatif).
const brouillon = await appel(fichierQualite, 'POST', '/api/qualite/questionnaires', { titre: 'Mesures : brouillon de l’éditeur' });

const ouverte = await appel(fichierQualite, 'POST', '/api/qualite/questionnaires', { titre: 'Mesures : édition ouverte' });
{
  const { edition } = await appel(fichierQualite, 'GET', `/api/qualite/editions/${ouverte.editionId}`);
  const questions = Array.from({ length: 4 }, (_, i) => ({
    id: `q${i + 1}`,
    type: 'choixUnique',
    enonce: `Que faites-vous en premier si un professionnel de santé signale un incident ? (question ${i + 1})`,
    options: [
      { id: 'a', libelle: 'Je le consigne dans le registre des réclamations' },
      { id: 'b', libelle: 'J’attends qu’il se répète' },
    ],
    bonnesReponses: ['a'],
    explication: 'Toute réclamation se consigne.',
  }));
  const { version } = await appel(fichierQualite, 'PUT', `/api/qualite/editions/${ouverte.editionId}`, {
    contenu: {
      titre: edition.titre,
      mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom},\n\nVous avez obtenu {score}.' },
      mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Bonjour {prenom},\n\nAvant le {echeance}.' },
      mailRapport: edition.mailRapport,
      cloturePrevueLe: null,
      description: 'Questionnaire de mesure.',
      questions,
      seuil: 75,
      plansAction: { reussite: '# Bravo\nC’est acquis.', consolidation: '# À revoir\nRelisez la procédure.' },
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
      effectifConcerne: 12,
    },
    versionLue: edition.version,
  });
  await appel(fichierQualite, 'POST', `/api/qualite/questionnaires/${ouverte.questionnaireId}/destinataires`, {
    adresses: [`${etat.qualite}@${domaine}`],
  });
  await appel(fichierQualite, 'POST', `/api/qualite/editions/${ouverte.editionId}/ouvrir`, { versionLue: version });
}
const fichierSecond = await compteJetable({
  uid: 'recette-salarie-2',
  email: `recette-salarie-2@${domaine}`,
  nom: 'Paul-Henri de La Rochefoucauld-Montbel',
  claims: {},
});
await appel(fichierSecond, 'POST', `/api/questionnaires/${ouverte.editionId}/commencer`);
await appel(fichierSecond, 'POST', `/api/questionnaires/${ouverte.editionId}/reponse`, { questionId: 'q1', options: ['a'] });

// Un questionnaire archivé (B1, section repliée ; B2, bandeau) : son brouillon
// supprimé, il n'a plus d'édition qui ne soit close.
const archive = await appel(fichierQualite, 'POST', '/api/qualite/questionnaires', { titre: 'Mesures : essai archivé' });
await appel(fichierQualite, 'DELETE', `/api/qualite/editions/${archive.editionId}`);
await appel(fichierQualite, 'POST', `/api/qualite/questionnaires/${archive.questionnaireId}/archive`);

// Un mail de fin en échec définitif, de nature connue, sur l'édition close
// (B6) : le serveur de recette jette les mails sans échouer, l'échec se pose
// donc à la main, sur l'émulateur seul (`sdkAdmin` l'exige).
{
  const { base } = sdkAdmin();
  const envois = await base.collection('envois').where('editionId', '==', etat.editionId).get();
  const fin = envois.docs.find((d) => d.get('type') === 'fin');
  if (!fin) throw new Error(`aucun mail de fin sur l'édition ${etat.editionId} : lancez recette:parcours d'abord`);
  await fin.ref.update({
    statut: 'echec',
    tentatives: 3,
    envoyeLe: null,
    derniereErreur: 'Le serveur SMTP a refusé l’authentification (EAUTH) — semé par recette:mesures',
    natureErreur: 'authentification',
  });
}

/* ---------------------------------------------------------------- écrans */

const pret = (texte, autre = 'true') =>
  // Les écrans du salarié n'ont pas de <main> : la mise en page de concentration.
  `!document.querySelector('[aria-busy="true"]') && document.body.innerText.includes(${JSON.stringify(texte)}) && (${autre})`;

const ECRANS = [
  { nom: 'B1 · liste des questionnaires', compte: fichierQualite, chemin: '/qualite', pret: pret('Mesures : brouillon') },
  {
    nom: 'B1 · section des archivés dépliée',
    compte: fichierQualite,
    chemin: '/qualite',
    // L'affectation rend `true` : la section s'ouvre, puis l'écran se mesure ouvert.
    pret: pret('Questionnaires archivés', `(document.querySelector('details.qualite-archives').open = true)`),
  },
  {
    nom: 'B2 · un questionnaire archivé',
    compte: fichierQualite,
    chemin: `/qualite/questionnaires/${archive.questionnaireId}`,
    pret: pret('Ce questionnaire est archivé'),
  },
  { nom: 'B2 · un questionnaire', compte: fichierQualite, chemin: `/qualite/questionnaires/${etat.questionnaireId}`, pret: pret('Respect et égalité') },
  { nom: 'B3 · l’éditeur d’un brouillon', compte: fichierQualite, chemin: `/qualite/editions/${brouillon.editionId}`, pret: pret('Mesures : brouillon') },
  { nom: 'B6 · résultats d’une édition close', compte: fichierQualite, chemin: `/qualite/editions/${etat.editionId}`, pret: pret('Camille Recette') },
  {
    nom: 'B6 · un mail en échec, tentatives dépliées',
    compte: fichierQualite,
    chemin: `/qualite/editions/${etat.editionId}`,
    // Déplie la ligne de Camille au premier passage, puis attend le motif.
    pret: pret(
      'Camille Recette',
      `(() => { const b = [...document.querySelectorAll('button.salaries-deplier')].find((x) => x.textContent.includes('Camille Recette')); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); return !!document.querySelector('.salaries-envoi-motif'); })()`,
    ),
  },
  {
    nom: 'B6 · résultats d’une édition ouverte',
    compte: fichierQualite,
    chemin: `/qualite/editions/${ouverte.editionId}`,
    pret: pret('Mesures : édition ouverte'),
  },
  {
    nom: 'B7 · attestation',
    compte: fichierQualite,
    chemin: `/qualite/editions/${etat.editionId}/attestation`,
    pret: pret('Ne pas diffuser', `document.querySelector('.attestation-feuille table')`),
    racine: '.attestation',
    remplir: '.attestation-feuille',
  },
  { nom: 'A · accueil des questionnaires', compte: fichierSalarie, chemin: '/questionnaires', pret: pret('Mesures : édition ouverte') },
  { nom: 'A · l’introduction, avant de commencer', compte: fichierSalarie, chemin: `/questionnaires/${ouverte.editionId}`, pret: pret('Questionnaire de mesure.') },
  { nom: 'A · une édition réussie', compte: fichierSalarie, chemin: `/questionnaires/${etat.editionId}`, pret: pret('Questionnaire réussi') },
  {
    nom: 'A · le résultat',
    compte: fichierSalarie,
    chemin: `/questionnaires/${etat.editionId}/resultat`,
    pret: pret('Questionnaire réussi'),
  },
  {
    nom: 'A · une passation en cours',
    compte: fichierSecond,
    chemin: `/questionnaires/${ouverte.editionId}/passation`,
    pret: pret('', `document.querySelector('.question-q button[aria-pressed]')`),
  },
  {
    nom: 'A · le récapitulatif',
    compte: fichierSecond,
    chemin: `/questionnaires/${ouverte.editionId}/recapitulatif`,
    pret: pret('', `document.querySelector('.recap-q-terminer')`),
  },
];

const nav = await navigateur(9337);
const resultats = [];
try {
  for (const ecran of ECRANS) {
    await nav.seConnecterComme(ecran.compte);
    for (const largeur of LARGEURS) {
      const ligne = { ecran: ecran.nom, largeur };
      try {
        await nav.largeur(largeur);
        await nav.cdp('Network.setCacheDisabled', { cacheDisabled: true });
        nav.commencerPesee();
        const debut = Date.now();
        await nav.allerA(ecran.chemin, ecran.pret, 12000);
        ligne.pretMs = Date.now() - debut;
        await nav.cdp('Network.setCacheDisabled', { cacheDisabled: false });
        Object.assign(ligne, nav.pesee());
        Object.assign(ligne, await nav.evaluer(mesuresEcran(ecran.racine ?? 'body', ecran.remplir ?? null)));
      } catch (erreur) {
        ligne.erreur = erreur.message.slice(0, 160);
      }
      resultats.push(ligne);
      console.error(`${ligne.erreur ? 'ÉCHEC' : 'ok   '} ${ecran.nom} à ${largeur}`);
    }
  }

  // Les clics : du geste au premier affichage de l'écran suivant, puis à son contenu.
  const clics = [];
  const cliquer = async (nom, compte, depart, pretDepart, cible, premier, contenu) => {
    await nav.seConnecterComme(compte);
    await nav.largeur(1280);
    for (let essai = 0; essai < 3; essai++) {
      await nav.allerA(depart, pretDepart);
      await nav.attendreQue(`(() => { const e = ${cible}; return e && Object.keys(e).some((k) => k.startsWith('__reactProps')); })()`);
      clics.push({
        clic: nom,
        ...(await nav.evaluer(String.raw`(async () => {
          const t0 = performance.now();
          (${cible}).click();
          let premier = null;
          while (performance.now() - t0 < 15000) {
            await new Promise((r) => requestAnimationFrame(r));
            if (premier === null && (${premier})) premier = Math.round(performance.now() - t0);
            if (${contenu}) return { premierMs: premier, contenuMs: Math.round(performance.now() - t0) };
          }
          return { premierMs: premier, contenuMs: null };
        })()`)),
      });
    }
  };
  const lien = (texte) => `[...document.querySelectorAll('a')].find((a) => a.textContent.includes(${JSON.stringify(texte)}))`;
  await cliquer(
    'B1 → B2',
    fichierQualite,
    '/qualite',
    pret('Respect et égalité'),
    lien('Respect et égalité'),
    `location.pathname.startsWith('/qualite/questionnaires/')`,
    `location.pathname.startsWith('/qualite/questionnaires/') && !document.querySelector('[aria-busy="true"]') && document.querySelector('main h1')`,
  );
  await cliquer(
    'B6 → B7 (sans préchargement)',
    fichierQualite,
    `/qualite/editions/${etat.editionId}`,
    pret('Camille Recette'),
    lien('Attestation'),
    `document.querySelector('.attestation')`,
    `document.querySelector('.attestation-feuille table')`,
  );
  await cliquer(
    'accueil → une édition',
    fichierSalarie,
    '/questionnaires',
    pret('Mesures : édition ouverte'),
    lien('Commencer'),
    `location.pathname !== '/questionnaires'`,
    `location.pathname !== '/questionnaires' && !document.querySelector('[aria-busy="true"]') && document.body.innerText.includes('Questionnaire de mesure.')`,
  );

  console.log(JSON.stringify({ ecrans: resultats, clics }, null, 1));
} finally {
  await nav.fermer();
}
process.exit(0);
