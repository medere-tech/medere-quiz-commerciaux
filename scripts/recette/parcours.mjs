/**
 * Les deux parcours du lot questionnaires, **joués de bout en bout** sur les
 * émulateurs, avec des comptes jetables :
 *
 * - **la qualité** : création d'un questionnaire, contenu, ouverture, puis —
 *   après les passages du salarié — l'échange avec Vanessa coché à l'écran,
 *   la clôture, et l'attestation ;
 * - **le salarié** : depuis le lien partagé jusqu'au résultat, **au clic, dans
 *   le navigateur** — un échec, le plan de consolidation, puis « Refaire le
 *   quiz » et une réussite.
 *
 *   npm run recette:emulateurs        (un terminal)
 *   npm run build && npm run recette:serveur   (un autre)
 *   npm run recette:parcours
 *   npm run recette:parcours -- --ranger
 *
 * Chaque étape vérifie ce qu'elle doit produire, à l'écran ou en base, et
 * s'arrête à la première qui manque. Les mails sont composés puis jetés : le
 * serveur de recette tourne avec `RECETTE_SANS_SMTP=1` (`serveur.mjs`).
 *
 * **`--envoi-reel=<adresse>`** : un passage court et voulu, **un seul mail**.
 * Le salarié porte cette adresse, termine une tentative en échec, et le mail
 * de fin part par le vrai SMTP — le serveur doit avoir été lancé avec
 * `recette:serveur -- --envoi-reel`. Rien n'est clos : aucun rapport d'état
 * ne part, et les destinataires du rapport sont ramenés à cette seule adresse
 * par précaution. Autorisé le 4 décembre 2026 par Déthié, vers sa propre
 * adresse.
 */
import { appel, attendre, compteJetable, ecrireEtat, lireEtat, navigateur, rangerDossier, sdkAdmin, variable } from './commun.mjs';

const domaine = variable('ALLOWED_EMAIL_DOMAIN');
const QUALITE = { uid: 'recette-qualite', email: `recette-qualite@${domaine}`, nom: 'Recette Qualité', claims: { qualite: true } };
const optionReel = process.argv.find((a) => a.startsWith('--envoi-reel='));
const adresseReelle = optionReel ? optionReel.slice('--envoi-reel='.length).trim().toLowerCase() : null;
const SALARIE = adresseReelle
  ? { uid: 'recette-salarie-reel', email: adresseReelle, nom: 'Recette Envoi Réel', claims: {} }
  : { uid: 'recette-salarie', email: `recette-salarie@${domaine}`, nom: 'Camille Recette', claims: {} };

/* -------------------------------------------------------------- contenu */

function question(n) {
  const type = n % 3 === 0 ? 'choixMultiple' : n % 3 === 1 ? 'vf' : 'choixUnique';
  return {
    id: `q${n}`,
    type,
    ...(n % 2 === 1
      ? {
          intitule: `Situation ${n} · Comportements inappropriés`,
          contexte:
            'Lors d’un salon professionnel, un collègue tient à plusieurs reprises des propos déplacés sur la tenue d’une professionnelle de santé venue à votre stand.',
        }
      : {}),
    enonce:
      type === 'vf'
        ? `Le silence de la personne vaut accord (question ${n}).`
        : `Auprès de qui pouvez-vous signaler ce comportement ? (question ${n})`,
    options:
      type === 'vf'
        ? [
            { id: 'v', libelle: 'Vrai' },
            { id: 'f', libelle: 'Faux' },
          ]
        : [
            { id: 'a', libelle: 'Le référent harcèlement désigné par le comité social et économique' },
            { id: 'b', libelle: 'Les ressources humaines' },
            { id: 'c', libelle: 'Le médecin du travail, tenu au secret médical' },
            { id: 'd', libelle: 'Personne : il faut attendre que la situation se répète' },
          ],
    bonnesReponses: type === 'vf' ? ['f'] : type === 'choixMultiple' ? ['a', 'c'] : ['a'],
    explication: `Le référent et le médecin du travail sont tenus d’agir (question ${n}).`,
  };
}

const QUESTIONS = Array.from({ length: 5 }, (_, i) => question(i + 1));

/** Les libellés à cliquer : faux (une mauvaise option), ou justes (toutes les bonnes). */
function choix(q, juste) {
  const ids = juste ? q.bonnesReponses : [q.options.find((o) => !q.bonnesReponses.includes(o.id)).id];
  return ids.map((id) => q.options.find((o) => o.id === id).libelle);
}

/* ---------------------------------------------------------------- étapes */

const journal = [];
async function etape(nom, f) {
  const debut = Date.now();
  try {
    const detail = await f();
    journal.push({ etape: nom, ms: Date.now() - debut, ...(detail ? { detail } : {}) });
    console.log(`ok    ${nom} (${Date.now() - debut} ms)${detail ? ` : ${JSON.stringify(detail)}` : ''}`);
  } catch (erreur) {
    console.log(`ÉCHEC ${nom} : ${erreur.message}`);
    throw erreur;
  }
}

function exiger(condition, message) {
  if (!condition) throw new Error(message);
}

/** Le salarié, au clic : une tentative entière, de la question 1 au résultat. */
async function passerAuClic(nav, editionId, juste) {
  for (const [i, q] of QUESTIONS.entries()) {
    await nav.attendreQue(`document.querySelector('.question-q') && document.body.innerText.includes(${JSON.stringify(q.enonce)})`);
    for (const libelle of choix(q, juste)) {
      await nav.cliquerSur(
        `[...document.querySelectorAll('.question-q button[aria-pressed="false"]')].find((e) => e.textContent.includes(${JSON.stringify(libelle)}))`,
      );
      await nav.attendreQue(
        `[...document.querySelectorAll('.question-q button[aria-pressed="true"]')].some((e) => e.textContent.includes(${JSON.stringify(libelle)}))`,
      );
    }
    // La réponse s'enregistre au serveur avant qu'on quitte la question.
    await nav.attendreQue(`document.body.innerText.includes('Réponse enregistrée')`);
    await nav.cliquerSur(`document.querySelector('.question-q-suivante:not([disabled])')`);
    if (i === QUESTIONS.length - 1) break;
  }
  await nav.attendreQue(`location.pathname.endsWith('/recapitulatif')`);
  await nav.cliquerSur(`document.querySelector('.recap-q-terminer:not([disabled])')`);
  await nav.cliquerSur(`[...document.querySelectorAll('[role="dialog"] button')].filter((b) => b.textContent.trim() === 'Terminer').at(-1)`);
  await nav.attendreQue(`location.pathname.endsWith('/resultat')`, 20000);
  await nav.attendreQue(`document.body.innerText.includes(${JSON.stringify(juste ? 'Questionnaire réussi' : 'Votre plan de consolidation')})`);
  return nav.evaluer(`document.title`).then(() => ({ ecran: juste ? 'réussite' : 'échec, plan de consolidation' }));
}

async function envoiDeFin(editionId, uid, numero, attendu, delaiMs = 15000) {
  const { base } = sdkAdmin();
  const ref = base.collection('envois').doc(`${editionId}_${uid}_${numero}`);
  const debut = Date.now();
  while (Date.now() - debut < delaiMs) {
    const doc = await ref.get();
    if (doc.exists && attendu.includes(doc.get('statut'))) return doc;
    await attendre(250);
  }
  const doc = await ref.get();
  throw new Error(`mail de fin ${ref.id} : ${doc.exists ? doc.get('statut') : 'absent'}, attendu ${attendu.join(' ou ')}`);
}

/* -------------------------------------------------------------- parcours */

async function jouer() {
  const fichierQualite = await compteJetable(QUALITE);
  const fichierSalarie = await compteJetable(SALARIE);
  const ids = {};

  await etape('qualité : créer le questionnaire', async () => {
    const titre = `Respect et égalité au travail (recette ${new Date().toISOString().slice(0, 16)})`;
    Object.assign(ids, await appel(fichierQualite, 'POST', '/api/qualite/questionnaires', { titre }));
    ecrireEtat({ ...ids, qualite: QUALITE.uid, salarie: SALARIE.uid });
    return { editionId: ids.editionId };
  });

  await etape('qualité : écrire le contenu, puis ouvrir la diffusion', async () => {
    const { edition } = await appel(fichierQualite, 'GET', `/api/qualite/editions/${ids.editionId}`);
    const contenu = {
      titre: edition.titre,
      mail: {
        objet: 'Votre résultat au questionnaire « {questionnaire} »',
        corps:
          'Bonjour {prenom},\n\nVous avez obtenu {score} au questionnaire « {questionnaire} », le {date} (seuil de réussite : {seuil}).\n\n' +
          'Votre plan d’action est joint ci-dessous. Accents à vérifier : é è ê à ç ô û ï « » — œ.\n\nL’équipe qualité',
      },
      mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Bonjour {prenom},\n\nVous avez jusqu’au {echeance} pour refaire le questionnaire.' },
      mailRapport: edition.mailRapport,
      cloturePrevueLe: null,
      description: 'Ce questionnaire fait partie de la démarche qualité Qualiopi de Médéré.',
      questions: QUESTIONS,
      seuil: 80,
      plansAction: {
        reussite: '# Ce que vous maîtrisez\nVous connaissez les bons réflexes.',
        consolidation: '# Relire les fondamentaux\nReprenez le guide du référent avant de refaire le quiz.',
      },
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
      effectifConcerne: 12,
    };
    const { version } = await appel(fichierQualite, 'PUT', `/api/qualite/editions/${ids.editionId}`, {
      contenu,
      versionLue: edition.version,
    });
    // Le rapport d'état ne va qu'au compte de recette (ou à l'adresse de l'envoi réel).
    const adresse = adresseReelle ?? QUALITE.email;
    await appel(fichierQualite, 'POST', `/api/qualite/questionnaires/${ids.questionnaireId}/destinataires`, { adresses: [adresse] });
    const { empreinte } = await appel(fichierQualite, 'POST', `/api/qualite/editions/${ids.editionId}/ouvrir`, { versionLue: version });
    exiger(typeof empreinte === 'string' && empreinte.length === 64, 'empreinte absente à l’ouverture');
    return { empreinte: `${empreinte.slice(0, 12)}…` };
  });

  const nav = await navigateur();
  try {
    await nav.largeur(375);
    await nav.seConnecterComme(fichierSalarie);

    await etape('salarié : le lien partagé, « Commencer », cinq réponses fausses, « Terminer »', async () => {
      await nav.allerA(`/questionnaires/${ids.editionId}`, `document.body.innerText.includes('Commencer')`);
      await nav.cliquer('Commencer');
      return passerAuClic(nav, ids.editionId, false);
    });

    await etape('serveur : le mail de fin de l’échec', async () => {
      const doc = await envoiDeFin(ids.editionId, SALARIE.uid, 1, adresseReelle ? ['envoye', 'echec'] : ['envoye']);
      const sortie = { statut: doc.get('statut'), destinataire: doc.get('destinataire') };
      if (adresseReelle) {
        Object.assign(sortie, {
          expediteur: variable('MAIL_EXPEDITEUR'),
          objet: doc.get('objet'),
          corps: doc.get('corps'),
          idMessage: doc.get('idMessage'),
          erreur: doc.get('derniereErreur'),
        });
      }
      return sortie;
    });

    if (adresseReelle) return;

    await nav.seConnecterComme(fichierQualite);
    await nav.largeur(1280);

    await etape('qualité : B6, l’échange avec Vanessa coché à l’écran', async () => {
      await nav.allerA(`/qualite/editions/${ids.editionId}`, `document.body.innerText.includes(${JSON.stringify(SALARIE.nom)})`);
      const libelle = `Échange avec Vanessa fait, pour ${SALARIE.nom}`;
      await nav.cliquerSur(
        `[...document.querySelectorAll('input[type="checkbox"]')].find((e) => e.getAttribute('aria-label') === ${JSON.stringify(libelle)})`,
      );
      await nav.attendreQue(`document.body.innerText.includes('par ${QUALITE.email}')`);
      const { base } = sdkAdmin();
      const entrees = await base.collection('journalAudit').where('editionId', '==', ids.editionId).where('action', '==', 'echange').get();
      exiger(entrees.size === 1, `journal de l’échange : ${entrees.size} entrée(s)`);
      return { journal: 'une entrée « echange »' };
    });

    await nav.seConnecterComme(fichierSalarie);
    await nav.largeur(375);

    await etape('salarié : « Refaire le quiz », cinq réponses justes, réussite', async () => {
      await nav.allerA(`/questionnaires/${ids.editionId}`, `document.body.innerText.includes('Refaire le quiz')`);
      await nav.cliquer('Refaire le quiz');
      return passerAuClic(nav, ids.editionId, true);
    });

    await etape('serveur : le mail de fin de la réussite', async () => {
      const doc = await envoiDeFin(ids.editionId, SALARIE.uid, 2, ['envoye']);
      return { statut: doc.get('statut') };
    });

    await etape('qualité : clore l’édition, le rapport de clôture part', async () => {
      await appel(fichierQualite, 'POST', `/api/qualite/editions/${ids.editionId}/clore`);
      const { base } = sdkAdmin();
      const ref = base.collection('envois').doc(`${ids.editionId}_rapport_cloture`);
      for (let i = 0; i < 60; i++) {
        const doc = await ref.get();
        if (doc.exists && doc.get('statut') === 'envoye') return { rapport: 'envoyé (composé, jeté)' };
        await attendre(250);
      }
      throw new Error('rapport de clôture non envoyé');
    });

    await nav.seConnecterComme(fichierQualite);
    await nav.largeur(1280);

    await etape('qualité : de B6 à l’attestation, une seule entrée au journal', async () => {
      const { base } = sdkAdmin();
      const exports = async () =>
        (await base.collection('journalAudit').where('editionId', '==', ids.editionId).where('action', '==', 'export').get()).docs.filter(
          (d) => d.get('details.format') === 'attestation',
        ).length;
      await nav.allerA(`/qualite/editions/${ids.editionId}`, `document.body.innerText.includes('Attestation')`);
      await attendre(1500);
      const avant = await exports();
      exiger(avant === 0, `B6 seule a journalisé ${avant} attestation(s) : un préchargement ?`);
      await nav.cliquer('Attestation');
      await nav.attendreQue(`document.querySelector('.attestation-feuille table')`, 20000);
      const texte = await nav.texte();
      exiger(texte.includes('Ne pas diffuser.'), 'provenance sans « Ne pas diffuser »');
      exiger(texte.includes(SALARIE.nom), 'le salarié manque à l’attestation');
      exiger(!texte.includes(SALARIE.email), 'une adresse de salarié est dans l’attestation');
      const lignes = await nav.evaluer(`document.querySelectorAll('.attestation-tentatives tbody tr').length`);
      exiger(lignes === 2, `${lignes} ligne(s) de tentative, 2 attendues`);
      await attendre(500);
      const apres = await exports();
      exiger(apres === 1, `${apres} entrée(s) « export attestation », 1 attendue`);
      return { lignes, titre: await nav.evaluer('document.title') };
    });
  } finally {
    await nav.fermer();
  }
}

/* -------------------------------------------------------------- rangement */

async function ranger() {
  const { auth, base } = sdkAdmin();
  let etat = null;
  try {
    etat = lireEtat();
  } catch {
    // Aucun passage enregistré : il reste les comptes à supprimer.
  }
  const questionnaires = await base.collection('questionnaires').where('creePar', '==', QUALITE.email).get();
  for (const q of questionnaires.docs) {
    const editions = await base.collection('editions').where('questionnaireId', '==', q.id).get();
    for (const e of editions.docs) {
      for (const v of (await base.collection('envois').where('editionId', '==', e.id).get()).docs) await v.ref.delete();
      for (const j of (await base.collection('journalAudit').where('editionId', '==', e.id).get()).docs) await j.ref.delete();
      await base.recursiveDelete(e.ref);
    }
    await q.ref.delete();
  }
  for (const uid of [QUALITE.uid, 'recette-salarie', 'recette-salarie-reel', etat?.salarie].filter(Boolean)) {
    await auth.deleteUser(uid).catch(() => {});
  }
  rangerDossier();
  console.log(`rangé : ${questionnaires.size} questionnaire(s), comptes et cookies supprimés`);
}

if (process.argv.includes('--ranger')) {
  await ranger();
} else {
  const debut = Date.now();
  await jouer();
  console.log(`\n${journal.length} étape(s) en ${((Date.now() - debut) / 1000).toFixed(1)} s`);
}
process.exit(0);
