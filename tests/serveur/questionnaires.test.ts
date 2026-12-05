import { createHash } from 'node:crypto';

import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import {
  CollectionReference,
  FieldValue,
  getFirestore,
  Query,
  Timestamp,
  Transaction,
  type Firestore,
} from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { dateParisCourte } from '@/lib/questionnaires/csv';
import { empreinteDe } from '@/lib/questionnaires/empreinte';
import {
  MESSAGE_FAUTES_D_ECRITURE,
  MODELE_RAPPORT_PAR_DEFAUT,
  problemesAvantOuverture,
  type ContenuEdition,
} from '@/lib/questionnaires/modele';
import { ajouterJoursParis } from '@/lib/questionnaires/rattrapage';

/**
 * L'éditeur de questionnaires, côté serveur, sur l'émulateur.
 *
 * Les données sont posées dans une vraie base et les vraies transactions du
 * module tournent dessus : c'est la base qui dit si deux enregistrements
 * concurrents s'écrasent, pas un faux. Seule la session est simulée — c'est
 * l'entrée du module, pas le monde qu'il interroge.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  // Le salarié qui passe le questionnaire, quand un test appelle la passation ;
  // `null` : la session de Justine, de l'équipe qualité.
  salarie: null as { uid: string; email: string; nom: string } | null,
  // `QUALITE_EMAILS` : la graine des destinataires d'un questionnaire créé.
  qualiteEmails: ['justine@medere.fr'] as string[],
}));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    // Un accesseur : un test peut poser une QUALITE_EMAILS à doublon ou invalide.
    get adressesQualite() {
      return etat.qualiteEmails;
    },
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    if (!etat.base) throw new Error('Base de test non initialisée.');
    return etat.base;
  },
}));

vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  const session = () => ({
    uid: 'uid-justine',
    email: 'justine@medere.fr',
    nom: 'Justine',
    ...etat.salarie,
    admin: false,
    qualite: true,
    commercial: false,
    renouvellementConseille: false,
  });
  return {
    ...vrai,
    lireSession: async () => session(),
    exigerSession: async () => session(),
    exigerQualite: async () => session(),
  };
});

const {
  cloreEdition,
  creerQuestionnaire,
  donneesAttestation,
  enregistrerBrouillon,
  exporterCsv,
  listerQuestionnaires,
  lireEdition,
  lireQuestionnaire,
  marquerEchange,
  modifierDestinatairesRapport,
  modifierEffectif,
  nouvelleEdition,
  ouvrirEdition,
  produireRapportFinal,
  resultatsEdition,
  supprimerBrouillon,
  supprimerQuestionnaire,
  archiverQuestionnaire,
  desarchiverQuestionnaire,
} = await import('@/lib/serveur/questionnaires');
const { messageSuppressionRefusee } = await import('@/lib/qualite/questionnaire');
const { ErreurConflit, ErreurEtat, MESSAGE_GRAINE_REFUSEE, ErreurIntrouvable, ErreurReglagesRattrapage, ErreurRequete, ErreurValidation } =
  await import('@/lib/serveur/erreurs-questionnaires');
// La passation, pour vérifier ce qu'un salarié peut encore faire après la clôture.
const {
  commencer,
  editionsOuvertesPourMoi,
  lirePassation,
  repondre,
  terminer,
} = await import(
  '@/lib/serveur/passations'
);
// Les documents de `commencer` et `terminer`, par leur code même : la fixture `poserTentative` les fabrique ainsi.
const { documentTentativeNeuve, finDeTentative } = await import('@/lib/serveur/tentative-ecrite');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'questionnaires');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.salarie = null;
  etat.qualiteEmails = ['justine@medere.fr'];
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'envois', 'journalAudit']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

/** Un contenu ouvrable : `problemesAvantOuverture` n'y trouve rien. */
function contenuComplet(titre = 'Hygiène des mains'): ContenuEdition {
  return {
    titre,
    description: 'Les cinq moments de l’hygiène des mains.',
    questions: [
      {
        id: 'q1',
        type: 'vf',
        enonce: 'La friction hydroalcoolique remplace le lavage sur des mains visiblement sales.',
        options: [
          { id: 'v', libelle: 'Vrai' },
          { id: 'f', libelle: 'Faux' },
        ],
        bonnesReponses: ['f'],
        explication: 'Des mains souillées se lavent à l’eau et au savon.',
      },
      {
        id: 'q2',
        type: 'choixMultiple',
        enonce: 'Quand se frictionner les mains ?',
        options: [
          { id: 'a', libelle: 'Avant le contact patient' },
          { id: 'b', libelle: 'Après le contact patient' },
          { id: 'c', libelle: 'Une fois par jour' },
        ],
        bonnesReponses: ['a', 'b'],
        explication: 'Avant et après chaque contact.',
      },
    ],
    seuil: 90,
    plansAction: {
      reussite: 'Partager les repères en équipe.',
      consolidation: 'Relire le protocole et refaire le questionnaire sous quinze jours.',
    },
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}, vous avez obtenu {score} %.' },
    mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Bonjour {prenom}, refaites-le avant le {echeance}.' },
    mailRapport: {
      objet: 'Rapport : {questionnaire}',
      corps:
        'Ouvert le {ouverteLe}, clôture prévue : {cloturePrevue}.\nConcernés : {concernes}\n' +
        'Terminés : {termines} ({pourcentageTermines})\nRéussis au premier passage : {reussisPremierPassage}\n' +
        'En rattrapage : {enRattrapage}\nDélai dépassé : {delaiDepasse}\nPas commencé : {pasCommence}\n{lien}',
    },
    effectifConcerne: 12,
    cloturePrevueLe: '2026-12-31',
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

async function rejet(promesse: Promise<unknown>): Promise<unknown> {
  return promesse.then(
    () => new Error('La promesse a été tenue alors qu’un refus était attendu.'),
    (erreur: unknown) => erreur,
  );
}

/** Ouvre l'édition telle qu'elle est en base : l'auteur a relu la dernière version. */
async function ouvrir(editionId: string): Promise<{ empreinte: string }> {
  const version = (await lireEdition(editionId))?.version ?? 1;
  return ouvrirEdition(editionId, version);
}

async function journal(): Promise<Record<string, unknown>[]> {
  const instantane = await etat.base!.collection('journalAudit').get();
  return instantane.docs.map((document) => document.data());
}

describe('Créer un questionnaire', () => {
  it('crée le questionnaire et son édition n° 1 en brouillon, au seuil par défaut', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('  Hygiène des mains  ');

    const questionnaire = await etat.base!.collection('questionnaires').doc(questionnaireId).get();
    expect(questionnaire.data()).toMatchObject({ titre: 'Hygiène des mains', creePar: 'justine@medere.fr' });
    // Le rapport d'état part d'abord à QUALITE_EMAILS.
    expect(questionnaire.get('destinatairesRapport')).toEqual(['justine@medere.fr']);

    const edition = await lireEdition(editionId);
    expect(edition).toMatchObject({
      id: editionId,
      questionnaireId,
      numero: 1,
      statut: 'brouillon',
      titre: 'Hygiène des mains',
      description: '',
      questions: [],
      seuil: 90,
      plansAction: { reussite: '', consolidation: '' },
      mail: { objet: '', corps: '' },
      mailRappel: { objet: '', corps: '' },
      // Le rapport d'état part d'un exemple, que la qualité remplace (§13.8).
      mailRapport: MODELE_RAPPORT_PAR_DEFAUT,
      effectifConcerne: null,
      cloturePrevueLe: null,
      // Proposés, pas imposés (§13.10) : la qualité les change avant l'ouverture.
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
      empreinte: null,
      version: 1,
      ouverteLeMs: null,
      ouvertePar: null,
    });
    expect(typeof edition?.creeLeMs).toBe('number');
  });

  it('refuse un titre vide', async () => {
    const erreur = await rejet(creerQuestionnaire('   '));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect((await etat.base!.collection('questionnaires').get()).size).toBe(0);
  });
});

describe('Enregistrer un brouillon', () => {
  it('rend à la relecture le contenu enregistré, et la version suivante', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const contenu = contenuComplet();

    expect(await enregistrerBrouillon(editionId, contenu, 1)).toEqual({ version: 2 });

    const edition = await lireEdition(editionId);
    expect(edition).toMatchObject({ ...contenu, version: 2, statut: 'brouillon' });
  });

  it('deux enregistrements sur la même version : un seul passe, l’autre reçoit un conflit', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const deJustine = contenuComplet('Version de Justine');
    const deHarry = contenuComplet('Version de Harry');

    const issues = await Promise.allSettled([
      enregistrerBrouillon(editionId, deJustine, 1),
      enregistrerBrouillon(editionId, deHarry, 1),
    ]);

    const tenues = issues.filter((issue) => issue.status === 'fulfilled');
    const refusees = issues.filter((issue) => issue.status === 'rejected');
    expect(tenues).toHaveLength(1);
    expect(refusees).toHaveLength(1);
    expect(refusees[0]?.reason).toBeInstanceOf(ErreurConflit);

    // Le contenu est celui de l'enregistrement qui a réussi, en entier.
    const gagnant = issues[0]?.status === 'fulfilled' ? deJustine : deHarry;
    const edition = await lireEdition(editionId);
    expect(edition).toMatchObject({ ...gagnant, version: 2 });
  });

  it('refuse une version périmée sans rien écrire', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet('Première'), 1);

    const erreur = await rejet(enregistrerBrouillon(editionId, contenuComplet('Seconde'), 1));
    expect(erreur).toBeInstanceOf(ErreurConflit);
    expect(erreur).toMatchObject({ statut: 409 });
    expect((await lireEdition(editionId))?.titre).toBe('Première');
  });

  it('refuse une édition ouverte', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    const version = (await lireEdition(editionId))!.version;

    const erreur = await rejet(enregistrerBrouillon(editionId, contenuComplet('Retouche'), version));
    expect(erreur).toBeInstanceOf(ErreurEtat);
    expect((await lireEdition(editionId))?.titre).toBe('Hygiène des mains');
  });

  it('refuse une requête mal formée, sans rien écrire', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    for (const [contenu, versionLue] of [
      [{ ...contenuComplet(), seuil: '90' }, 1],
      [{ ...contenuComplet(), mailRappel: undefined }, 1],
      [{ ...contenuComplet(), mailRappel: { objet: 'Rappel', corps: 3 } }, 1],
      [{ ...contenuComplet(), mailRapport: undefined }, 1],
      [{ ...contenuComplet(), mailRapport: { objet: 'Rapport', corps: null } }, 1],
      [{ ...contenuComplet(), effectifConcerne: undefined }, 1],
      [{ ...contenuComplet(), effectifConcerne: '12' }, 1],
      [{ ...contenuComplet(), cloturePrevueLe: undefined }, 1],
      [{ ...contenuComplet(), cloturePrevueLe: '31/12/2026' }, 1],
      [{ ...contenuComplet(), cloturePrevueLe: '2026-02-30' }, 1],
      [{ ...contenuComplet(), delaiRattrapageJours: undefined }, 1],
      [{ ...contenuComplet(), delaiRattrapageJours: '15' }, 1],
      [{ ...contenuComplet(), rappelAvantEcheanceJours: undefined }, 1],
      [{ ...contenuComplet(), rappelAvantEcheanceJours: Number.POSITIVE_INFINITY }, 1],
      [undefined, 1],
      [contenuComplet(), '1'],
      [contenuComplet(), undefined],
    ]) {
      const erreur = await rejet(enregistrerBrouillon(editionId, contenu, versionLue));
      expect(erreur).toBeInstanceOf(ErreurRequete);
      expect(erreur).toMatchObject({ statut: 400 });
    }
    expect(await rejet(ouvrirEdition(editionId, undefined))).toBeInstanceOf(ErreurRequete);
    expect(await rejet(creerQuestionnaire(undefined))).toBeInstanceOf(ErreurRequete);
    expect((await lireEdition(editionId))?.version).toBe(1);
  });

  it('refuse un identifiant qui sortirait du document visé', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    // `editions/<id>/passations/uid` serait une passation, pas une édition.
    const detourne = `${editionId}/passations/uid`;
    expect(await rejet(enregistrerBrouillon(detourne, contenuComplet(), 1))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(ouvrirEdition(detourne, 1))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(cloreEdition(detourne))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(supprimerBrouillon(detourne))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(nouvelleEdition('a/b'))).toBeInstanceOf(ErreurIntrouvable);
    for (const mauvais of ['', '..', '__x__', 'x'.repeat(200)]) {
      expect(await lireEdition(mauvais)).toBeNull();
    }
    expect(await lireEdition(detourne)).toBeNull();
  });

  it('refuse une édition qui n’existe pas', async () => {
    expect(await rejet(enregistrerBrouillon('absente', contenuComplet(), 1))).toBeInstanceOf(ErreurIntrouvable);
  });
});

describe('Enregistrer un brouillon : un mail mal écrit est refusé dès l’enregistrement', () => {
  /** Refusé avec les messages de l'ouverture, sur le même champ, et rien n'est écrit. */
  async function refuseSansRienEcrire(contenu: ContenuEdition) {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const erreur = await rejet(enregistrerBrouillon(editionId, contenu, 1));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect(erreur).toMatchObject({ statut: 422, message: MESSAGE_FAUTES_D_ECRITURE });
    const edition = await lireEdition(editionId);
    expect(edition?.version).toBe(1);
    expect(edition?.titre).toBe('Hygiène des mains');
    return (erreur as InstanceType<typeof ErreurValidation>).problemes;
  }

  it('une variable mal tapée : {echance} pour {echeance}, nommée, avec la liste du rappel', async () => {
    const problemes = await refuseSansRienEcrire({
      ...contenuComplet(),
      mailRappel: { objet: 'Rappel', corps: 'Refaites le quiz avant le {echance}.' },
    });
    expect(problemes).toEqual([
      {
        champ: 'mailRappel.corps',
        message:
          'Variable inconnue : {echance}. Variables disponibles : {prenom}, {nom}, {questionnaire}, {score}, ' +
          '{seuil}, {date}, {echeance}.',
      },
    ]);
  });

  it('une variable valable dans un autre mail : {echeance} dans l’objet du mail de fin', async () => {
    const problemes = await refuseSansRienEcrire({
      ...contenuComplet(),
      mail: { objet: 'À refaire avant le {echeance}', corps: 'Bonjour {prenom}.' },
    });
    expect(problemes).toEqual([
      {
        champ: 'mail.objet',
        message:
          "La variable {echeance} n'existe que dans le rappel : le mail de fin part avant qu'il y ait une " +
          'échéance. Retirez-la de ce mail.',
      },
    ]);
  });

  it('une accolade seule, ou non fermée', async () => {
    const problemes = await refuseSansRienEcrire({
      ...contenuComplet(),
      mail: { objet: 'Résultat }', corps: 'Bonjour {prenom, voici votre score.' },
    });
    expect(problemes).toEqual([
      {
        champ: 'mail.objet',
        message: "Accolade isolée dans l'objet du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
      {
        champ: 'mail.corps',
        message: "Accolade isolée dans le corps du mail : vérifiez l'écriture des variables, par exemple {prenom}.",
      },
    ]);
  });

  it('un mail vide, lui, s’enregistre : un brouillon peut être incomplet', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const incomplet = { ...contenuComplet(), mail: { objet: '', corps: '' }, mailRappel: { objet: '', corps: '' } };
    expect(await enregistrerBrouillon(editionId, incomplet, 1)).toEqual({ version: 2 });
    expect(await lireEdition(editionId)).toMatchObject({ mail: { objet: '', corps: '' }, version: 2 });
  });

  it('un plan suit la même règle : une variable ou une accolade y est refusée (3 décembre 2026)', async () => {
    const problemes = await refuseSansRienEcrire({
      ...contenuComplet(),
      plansAction: { reussite: 'Bravo {prenom} !', consolidation: 'Relisez { la fiche' },
    });
    expect(problemes).toEqual([
      {
        champ: 'plansAction.reussite',
        message:
          "Le plan de réussite ne peut pas contenir de variable comme {prenom} : l'écran n'en remplace aucune, " +
          "elle s'afficherait telle quelle.",
      },
      {
        champ: 'plansAction.consolidation',
        message: "Le plan de consolidation ne peut pas contenir d'accolade : il s'affiche tel quel à l'écran.",
      },
    ]);
  });

  it('un plan vide ou à moitié tapé, lui, s’enregistre', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const incomplet = { ...contenuComplet(), plansAction: { reussite: '', consolidation: '# \n\n- ' } };
    expect(await enregistrerBrouillon(editionId, incomplet, 1)).toEqual({ version: 2 });
    expect(await lireEdition(editionId)).toMatchObject({ plansAction: incomplet.plansAction, version: 2 });
  });
});

/**
 * Un brouillon tel qu'il pouvait s'écrire **avant** le 2 décembre 2026, quand
 * l'enregistrement laissait passer une variable inconnue : écrit directement,
 * puisque `enregistrerBrouillon` le refuse désormais. L'ouverture doit
 * toujours le refuser.
 */
async function brouillonEcritAvantLaRegle(editionId: string, contenu: ContenuEdition) {
  const reference = etat.base!.collection('editions').doc(editionId);
  await reference.update({ ...contenu, version: FieldValue.increment(1) });
}

describe('Ouvrir une édition', () => {
  it('refuse une édition sans rappel, et dit lequel des deux champs manque', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, { ...contenuComplet(), mailRappel: { objet: '', corps: '' } }, 1);

    const erreur = await rejet(ouvrir(editionId));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect((erreur as { problemes: { champ: string }[] }).problemes.map((probleme) => probleme.champ)).toEqual([
      'mailRappel.objet',
      'mailRappel.corps',
    ]);
    expect((await lireEdition(editionId))?.statut).toBe('brouillon');
  });

  it('refuse une édition sans rapport d’état, ou sans effectif concerné', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(
      editionId,
      { ...contenuComplet(), mailRapport: { objet: '', corps: '' }, effectifConcerne: null },
      1,
    );

    const erreur = await rejet(ouvrir(editionId));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect((erreur as { problemes: { champ: string }[] }).problemes.map((probleme) => probleme.champ)).toEqual([
      'mailRapport.objet',
      'mailRapport.corps',
      'effectifConcerne',
    ]);

    // Un nom dans le rapport ne s'enregistre plus (2 décembre 2026) : un brouillon écrit avant cette règle
    // peut encore le porter, et l'ouverture le refuse toujours.
    await brouillonEcritAvantLaRegle(editionId, {
      ...contenuComplet(),
      mailRapport: { objet: 'Rapport', corps: 'Bonjour {prenom}' },
      effectifConcerne: 0,
    });
    const nominatif = await rejet(ouvrir(editionId));
    expect((nominatif as { problemes: { champ: string }[] }).problemes.map((probleme) => probleme.champ)).toEqual([
      'mailRapport.corps',
      'effectifConcerne',
    ]);
    expect((await lireEdition(editionId))?.statut).toBe('brouillon');
  });

  it('refuse un contenu incomplet, avec la liste des problèmes', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    const incomplet = { ...contenuComplet(), plansAction: { reussite: '', consolidation: '' }, mail: { objet: '', corps: 'Bonjour {prénom}' } };
    await brouillonEcritAvantLaRegle(editionId, incomplet);

    const erreur = await rejet(ouvrir(editionId));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect(erreur).toMatchObject({ statut: 422, problemes: problemesAvantOuverture(incomplet) });
    expect((await lireEdition(editionId))?.statut).toBe('brouillon');
    expect(await journal()).toEqual([]);
  });

  it('fige le contenu complet : statut, empreinte, date, auteur, et une entrée au journal', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    const contenu = contenuComplet();
    await enregistrerBrouillon(editionId, contenu, 1);

    const { empreinte } = await ouvrir(editionId);

    expect(empreinte).toBe(empreinteDe(contenu));
    const edition = await lireEdition(editionId);
    expect(edition).toMatchObject({ statut: 'ouverte', empreinte, ouvertePar: 'justine@medere.fr' });
    expect(typeof edition?.ouverteLeMs).toBe('number');

    const entrees = await journal();
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatchObject({
      action: 'ouverture',
      questionnaireId,
      editionId,
      par: 'justine@medere.fr',
      empreinte,
    });
    expect(entrees[0]?.le).toBeInstanceOf(Timestamp);
  });

  it('refuse d’ouvrir un brouillon enregistré depuis la relecture, sans rien ouvrir', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    // L'auteur a relu la version 1 ; quelqu'un enregistre la version 2.
    await enregistrerBrouillon(editionId, contenuComplet(), 1);

    const erreur = await rejet(ouvrirEdition(editionId, 1));
    expect(erreur).toBeInstanceOf(ErreurConflit);
    expect(erreur).toMatchObject({
      message: "Ce brouillon a été modifié depuis que vous l'avez relu. Relisez-le avant de l'ouvrir.",
    });
    expect((await lireEdition(editionId))?.statut).toBe('brouillon');
    expect(await journal()).toEqual([]);
  });

  it('recopie le titre sur le questionnaire à l’ouverture, et seulement à l’ouverture', async () => {
    const base = etat.base!;
    const { questionnaireId, editionId: premiere } = await creerQuestionnaire('Création');
    await enregistrerBrouillon(premiere, contenuComplet('A'), 1);
    // Un brouillon renommé ne touche pas au questionnaire.
    expect((await base.collection('questionnaires').doc(questionnaireId).get()).get('titre')).toBe('Création');

    await ouvrir(premiere);
    expect((await base.collection('questionnaires').doc(questionnaireId).get()).get('titre')).toBe('A');

    const { editionId: seconde } = await nouvelleEdition(questionnaireId);
    await enregistrerBrouillon(seconde, contenuComplet('B'), 1);

    expect((await base.collection('questionnaires').doc(questionnaireId).get()).get('titre')).toBe('A');
    expect((await lireEdition(premiere))?.titre).toBe('A');
    expect((await lireEdition(seconde))?.titre).toBe('B');
    const [resume] = await listerQuestionnaires();
    expect(resume).toMatchObject({ titre: 'A', editionCourante: { id: premiere, titre: 'A', statut: 'ouverte' } });
  });

  it('refuse d’ouvrir une édition déjà ouverte', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);

    expect(await rejet(ouvrir(editionId))).toBeInstanceOf(ErreurEtat);
    expect(await journal()).toHaveLength(1);
  });

  it('refuse l’édition n° 2 tant que la n° 1 est ouverte, l’accepte une fois la n° 1 close', async () => {
    const { questionnaireId, editionId: premiere } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(premiere, contenuComplet(), 1);
    await ouvrir(premiere);
    const { editionId: seconde } = await nouvelleEdition(questionnaireId);

    const erreur = await rejet(ouvrir(seconde));
    expect(erreur).toBeInstanceOf(ErreurEtat);
    expect((await lireEdition(seconde))?.statut).toBe('brouillon');

    await cloreEdition(premiere);
    await ouvrir(seconde);
    expect((await lireEdition(seconde))?.statut).toBe('ouverte');
  });

  it('deux brouillons du même questionnaire ouverts en même temps : un seul s’ouvre', async () => {
    const { questionnaireId, editionId: premiere } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(premiere, contenuComplet(), 1);
    const { editionId: seconde } = await nouvelleEdition(questionnaireId);

    const versions = [(await lireEdition(premiere))!.version, (await lireEdition(seconde))!.version];
    const issues = await Promise.allSettled([
      ouvrirEdition(premiere, versions[0]),
      ouvrirEdition(seconde, versions[1]),
    ]);

    expect(issues.filter((issue) => issue.status === 'fulfilled')).toHaveLength(1);
    const refusees = issues.filter((issue) => issue.status === 'rejected');
    expect(refusees).toHaveLength(1);
    expect(refusees[0]?.reason).toBeInstanceOf(ErreurEtat);

    const ouvertes = await etat.base!
      .collection('editions')
      .where('questionnaireId', '==', questionnaireId)
      .where('statut', '==', 'ouverte')
      .get();
    expect(ouvertes.size).toBe(1);
    expect(await journal()).toHaveLength(1);
  });
});

describe('Clore une édition', () => {
  it('clôt une édition ouverte et l’inscrit au journal', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    const { empreinte } = await ouvrir(editionId);

    expect(await cloreEdition(editionId)).toEqual({ rapportCloture: `${editionId}_rapport_cloture` });

    const edition = await lireEdition(editionId);
    expect(edition).toMatchObject({ statut: 'close', closePar: 'justine@medere.fr', empreinte });
    expect(typeof edition?.closeLeMs).toBe('number');
    const actions = (await journal()).map((entree) => entree.action).sort();
    expect(actions).toEqual(['cloture', 'ouverture']);
  });

  it('refuse un brouillon et une édition déjà close', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    expect(await rejet(cloreEdition(editionId))).toBeInstanceOf(ErreurEtat);

    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    await cloreEdition(editionId);
    expect(await rejet(cloreEdition(editionId))).toBeInstanceOf(ErreurEtat);
  });
});

describe('Nouvelle édition', () => {
  it('copie le contenu de la dernière, en brouillon, avec le numéro suivant', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    const contenu = contenuComplet();
    await enregistrerBrouillon(editionId, contenu, 1);
    await ouvrir(editionId);

    const { editionId: copie } = await nouvelleEdition(questionnaireId);

    expect(copie).not.toBe(editionId);
    expect(await lireEdition(copie)).toMatchObject({
      ...contenu,
      questionnaireId,
      numero: 2,
      statut: 'brouillon',
      empreinte: null,
      version: 1,
      ouverteLeMs: null,
      ouvertePar: null,
    });
  });

  it('reprend chaque champ du contenu, réglages hors défaut et effectif modifié compris, et remet le reste à zéro', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    // Rien ici ne vaut sa valeur par défaut : une copie qui y reviendrait se verrait.
    const contenu: ContenuEdition = {
      ...contenuComplet('Hygiène des mains, édition de printemps'),
      seuil: 80,
      delaiRattrapageJours: 30,
      rappelAvantEcheanceJours: 7,
      effectifConcerne: 40,
      cloturePrevueLe: '2027-03-31',
    };
    await enregistrerBrouillon(editionId, contenu, 1);
    await ouvrir(editionId);
    // Modifié après l'ouverture (§13.9) : la copie prend la valeur en place, pas celle de l'ouverture.
    await modifierEffectif(editionId, 42);
    await cloreEdition(editionId);

    const { editionId: copie } = await nouvelleEdition(questionnaireId);
    const lue = await lireEdition(copie);

    const champsDuContenu: (keyof ContenuEdition)[] = [
      'titre',
      'description',
      'questions',
      'seuil',
      'plansAction',
      'mail',
      'mailRappel',
      'mailRapport',
      'effectifConcerne',
      'cloturePrevueLe',
      'delaiRattrapageJours',
      'rappelAvantEcheanceJours',
    ];
    // La liste est complète : un champ ajouté au contenu sans être ajouté ici fait tomber ce test.
    expect(Object.keys(contenuComplet()).sort()).toEqual([...champsDuContenu].sort());
    for (const champ of champsDuContenu) {
      expect(lue?.[champ], champ).toEqual(champ === 'effectifConcerne' ? 42 : contenu[champ]);
    }
    expect(lue).toMatchObject({
      numero: 2,
      statut: 'brouillon',
      empreinte: null,
      version: 1,
      ouverteLeMs: null,
      closeLeMs: null,
      ouvertePar: null,
      closePar: null,
    });
    expect(lue?.creeLeMs).toEqual(expect.any(Number));
    // Rien de ce que l'édition copiée a vécu : ni tentative, ni marque d'un rapport de clôture en échec.
    const document = await etat.base!.collection('editions').doc(copie).get();
    expect(document.get('rapportClotureEnEchec')).toBeUndefined();
    expect((await document.ref.collection('passations').get()).size).toBe(0);
  });

  it('copie la plus récente par son numéro, même si c’est un brouillon jamais ouvert', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    const { editionId: deuxieme } = await nouvelleEdition(questionnaireId);
    await enregistrerBrouillon(deuxieme, { ...contenuComplet(), seuil: 75 }, 1);

    const { editionId: troisieme } = await nouvelleEdition(questionnaireId);
    expect((await lireEdition(troisieme))?.seuil).toBe(75);
  });

  it('refuse un questionnaire qui n’existe pas', async () => {
    expect(await rejet(nouvelleEdition('absent'))).toBeInstanceOf(ErreurIntrouvable);
  });
});

describe('Supprimer un brouillon', () => {
  it('supprime un brouillon jamais ouvert', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await supprimerBrouillon(editionId);
    expect(await lireEdition(editionId)).toBeNull();
  });

  it('refuse une édition ouverte', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);

    expect(await rejet(supprimerBrouillon(editionId))).toBeInstanceOf(ErreurEtat);
    expect((await lireEdition(editionId))?.statut).toBe('ouverte');
  });
});

describe('La liste des questionnaires', () => {
  it('rend l’édition en cours, les salariés qui l’ont terminée et ses envois en échec', async () => {
    const base = etat.base!;
    const { questionnaireId, editionId: premiere } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(premiere, contenuComplet(), 1);
    await ouvrir(premiere);
    // Une n° 2 en brouillon : l'édition en cours reste celle qui est ouverte.
    await nouvelleEdition(questionnaireId);
    const { questionnaireId: autre, editionId: brouillon } = await creerQuestionnaire('Gestes et postures');

    // Des tentatives telles que `commencer` et `terminer` les écrivent (`poserTentative`).
    // uid-a a échoué puis réussi : deux tentatives terminées, **un** salarié.
    await poserTentative(premiere, 'uid-a', 1, terminee('empreinte-de-fixture', T0, false));
    await poserTentative(premiere, 'uid-a', 2, terminee('empreinte-de-fixture', T0 + JOUR_MS, true));
    await poserTentative(premiere, 'uid-b', 1, {});
    await poserTentative(premiere, 'uid-c', 1, EN_COURS);
    // À trois tentatives, l'échec est définitif : seul « Relancer » le fera repartir.
    // En deçà, la tâche planifiée le reprendra d'elle-même.
    await base.collection('envois').doc(`${premiere}_uid-a`).set({ editionId: premiere, statut: 'echec', tentatives: 3 });
    await base.collection('envois').doc(`${premiere}_uid-b`).set({ editionId: premiere, statut: 'envoye', tentatives: 0 });
    await base.collection('envois').doc(`${premiere}_uid-c`).set({ editionId: premiere, statut: 'echec', tentatives: 1 });
    await base.collection('envois').doc(`${premiere}_uid-d`).set({ editionId: premiere, statut: 'echec', tentatives: 2 });
    await base.collection('envois').doc(`${brouillon}_uid-z`).set({ editionId: brouillon, statut: 'echec', tentatives: 4 });

    const liste = await listerQuestionnaires();
    const parId = new Map(liste.map((resume) => [resume.id, resume]));

    expect(liste).toHaveLength(2);
    expect(parId.get(questionnaireId)).toEqual({
      id: questionnaireId,
      titre: 'Hygiène des mains',
      editionCourante: { id: premiere, numero: 1, statut: 'ouverte', titre: 'Hygiène des mains' },
      salariesAyantTermine: 2,
      envoisEnEchec: 1,
      envoisEnAttenteDeReprise: 2,
      destinatairesRapport: ['justine@medere.fr'],
      historiqueDestinataires: [],
      archive: null,
    });
    expect(parId.get(autre)).toEqual({
      id: autre,
      titre: 'Gestes et postures',
      editionCourante: { id: brouillon, numero: 1, statut: 'brouillon', titre: 'Gestes et postures' },
      salariesAyantTermine: 0,
      envoisEnEchec: 1,
      envoisEnAttenteDeReprise: 0,
      destinatairesRapport: ['justine@medere.fr'],
      historiqueDestinataires: [],
      archive: null,
    });
  });

  it('rend un questionnaire sans édition, sans édition en cours', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await supprimerBrouillon(editionId);

    expect(await listerQuestionnaires()).toEqual([
      {
        id: questionnaireId,
        titre: 'Hygiène des mains',
        editionCourante: null,
        salariesAyantTermine: 0,
        envoisEnEchec: 0,
        envoisEnAttenteDeReprise: 0,
        destinatairesRapport: ['justine@medere.fr'],
        historiqueDestinataires: [],
        archive: null,
      },
    ]);
  });
});

/* ------------------------------------------------- résultats, export, attestation */

const T0 = Date.UTC(2026, 10, 25, 10, 0); // 11 h 00 à Paris

/** Une édition ouverte, avec son empreinte, prête à recevoir des passations. */
async function editionOuverte(): Promise<{ editionId: string; questionnaireId: string; empreinte: string }> {
  const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
  await enregistrerBrouillon(editionId, contenuComplet(), 1);
  const { empreinte } = await ouvrir(editionId);
  return { editionId, questionnaireId, empreinte };
}

/**
 * Des réponses à `contenuComplet()` : toutes justes, ou une juste sur deux. La
 * seconde question est un QCM, et c'est sa réponse **incomplète** qui fait
 * l'échec : 1 sur 2, 50 %.
 */
function reponsesA(reussi: boolean): Record<string, string[]> {
  return { q1: ['f'], q2: reussi ? ['a', 'b'] : ['a'] };
}

/**
 * Une tentative terminée **telle que `terminer` l'écrit** : score, correction et
 * plan calculés par `finDeTentative`, la fonction même de `terminer`, sur des
 * réponses — jamais posés à la main. Le contenu est celui de `contenuComplet()`,
 * celui des éditions ouvertes par `editionOuverte`.
 *
 * Reconstruite ainsi le 1er décembre 2026 (tâche 7 des questionnaires) : la
 * version précédente posait `pourcentage`, `reussi` et `planRemis` en dur, sans
 * `bonnes`, `total` ni `correction` — une tentative qu'aucun vrai chemin ne
 * produit, et qu'un écran de résultat n'aurait pas su relire. CLAUDE.md, « une
 * fixture qui imite un document écrit par le serveur est construite par le code
 * du serveur ».
 */
function terminee(empreinte: string, termineLeMs: number, reussi: boolean): Record<string, unknown> {
  const reponses = reponsesA(reussi);
  return {
    commenceLe: Timestamp.fromMillis(termineLeMs - 60_000),
    reponses,
    ...finDeTentative(contenuComplet(), reponses, empreinte, Timestamp.fromMillis(termineLeMs)).champs,
  };
}

/** La tentative 1 de `uid`, `passations/{uid}_1`, réussie sauf surcharge. */
async function poserPassation(editionId: string, uid: string, champs: Record<string, unknown>): Promise<void> {
  await poserTentative(editionId, uid, 1, champs);
}

/**
 * La tentative `numero` de `uid`, `passations/{uid}_{numero}`. La base est le
 * document que crée `commencer` (`documentTentativeNeuve`) ; sauf `EN_COURS`,
 * elle est terminée par `terminer` (`terminee`), réussie, à `T0 + 60 s`. Les
 * `champs` se posent par-dessus : un nom, une empreinte, un horodatage.
 */
async function poserTentative(
  editionId: string,
  uid: string,
  numero: number,
  champs: Record<string, unknown>,
): Promise<void> {
  const neuve = documentTentativeNeuve({ uid, email: `${uid}@medere.fr`, nom: uid }, numero, Timestamp.fromMillis(T0));
  const empreinte = typeof champs.empreinteEdition === 'string' ? champs.empreinteEdition : 'empreinte-de-fixture';
  const base = champs.statut === 'enCours' ? neuve : { ...neuve, ...terminee(empreinte, T0 + 60_000, true) };
  await etat.base!
    .collection('editions')
    .doc(editionId)
    .collection('passations')
    .doc(`${uid}_${numero}`)
    .set({ ...base, ...champs });
}

/** Une tentative en cours, telle que `commencer` la laisse : ni fin, ni score, ni plan — pas même à `null`. */
const EN_COURS = { statut: 'enCours' } as const;

/** Un rappel tel que `planifierRappels` le laisse, puis surchargé. */
async function poserRappel(
  editionId: string,
  uid: string,
  numero: number,
  champs: Record<string, unknown>,
): Promise<void> {
  await etat.base!
    .collection('envois')
    .doc(`${editionId}_${uid}_${numero}_rappel`)
    .set({
      editionId,
      uid,
      numero,
      type: 'rappel',
      statut: 'aEnvoyer',
      tentatives: 0,
      derniereErreur: null,
      envoyeLe: null,
      ...champs,
    });
}

async function poserEnvoi(editionId: string, uid: string, champs: Record<string, unknown>): Promise<void> {
  await etat.base!
    .collection('envois')
    .doc(`${editionId}_${uid}_1`)
    .set({ editionId, uid, numero: 1, statut: 'aEnvoyer', tentatives: 0, derniereErreur: null, envoyeLe: null, ...champs });
}

describe('Les résultats d’une édition', () => {
  it('compte, trie (terminées par fin croissante, en cours à la fin, puis par nom) et joint le mail', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'zoe', {
      nom: 'Zoé',
      termineLe: Timestamp.fromMillis(T0 + 120_000),
      empreinteEdition: empreinte,
    });
    await poserPassation(editionId, 'anne', {
      nom: 'Anne',
      empreinteEdition: empreinte,
      // Un échec tel que `terminer` le calcule : 1 sur 2, le QCM incomplet.
      ...terminee(empreinte, T0 + 60_000, false),
    });
    await poserPassation(editionId, 'bob', { nom: 'Bob', ...EN_COURS });
    await poserPassation(editionId, 'abel', { nom: 'Abel', ...EN_COURS });
    await poserEnvoi(editionId, 'anne', { statut: 'envoye', envoyeLe: Timestamp.fromMillis(T0 + 90_000) });
    await poserEnvoi(editionId, 'zoe', { statut: 'echec', tentatives: 3, derniereErreur: 'Boîte pleine' });

    const resultats = await resultatsEdition(editionId);

    // Une tentative chacun : ici, salariés et tentatives se confondent.
    expect(resultats.compteurs).toMatchObject({
      salaries: 4,
      tentativesTerminees: 2,
      tentativesEnCours: 2,
      // Un plan par tentative terminée : celui de Zoé, qui a réussi, celui d'Anne, qui a échoué.
      plansRemis: { reussite: 1, consolidation: 1 },
    });
    expect(resultats.passations.map((p) => p.uid)).toEqual(['anne', 'zoe', 'abel', 'bob']);
    expect(resultats.passations[0]).toMatchObject({
      nom: 'Anne',
      email: 'anne@medere.fr',
      statut: 'terminee',
      commenceLeMs: T0,
      termineLeMs: T0 + 60_000,
      pourcentage: 50,
      reussi: false,
      planRemis: 'consolidation',
      mail: { statut: 'envoye', envoyeLeMs: T0 + 90_000 },
    });
    expect(resultats.passations[1]?.mail).toMatchObject({ statut: 'echec', envoyeLeMs: null });
    expect(resultats.empreinteVerifiee).toBe(true);
    expect(resultats.passationsEmpreinteDifferente).toBe(0);
  });

  it('rend l’état du mail que lit l’espace qualité : identifiant, tentatives, erreur, échec définitif ou non', async () => {
    const { editionId, empreinte } = await editionOuverte();
    for (const uid of ['anne', 'bob', 'zoe']) await poserPassation(editionId, uid, { empreinteEdition: empreinte });
    // Une nature restée sur un envoi reparti ne dit rien de vrai : elle n'est pas lue.
    await poserEnvoi(editionId, 'anne', {
      statut: 'envoye',
      envoyeLe: Timestamp.fromMillis(T0 + 90_000),
      natureErreur: 'authentification',
    });
    await poserEnvoi(editionId, 'bob', {
      statut: 'echec',
      tentatives: 2,
      derniereErreur: 'Google a répondu 503',
      natureErreur: 'injoignable',
    });
    await poserEnvoi(editionId, 'zoe', { statut: 'echec', tentatives: 3, derniereErreur: 'Boîte pleine' });

    const { passations } = await resultatsEdition(editionId);
    const parUid = new Map(passations.map((ligne) => [ligne.uid, ligne.mail]));

    expect(parUid.get('anne')).toEqual({
      envoiId: `${editionId}_anne_1`,
      statut: 'envoye',
      envoyeLeMs: T0 + 90_000,
      tentatives: 0,
      derniereErreur: null,
      definitif: false,
      natureErreur: null,
    });
    // Deux tentatives : la reprise automatique le reprendra, « Relancer » n'est pas nécessaire.
    expect(parUid.get('bob')).toEqual({
      envoiId: `${editionId}_bob_1`,
      statut: 'echec',
      envoyeLeMs: null,
      tentatives: 2,
      derniereErreur: 'Google a répondu 503',
      definitif: false,
      natureErreur: 'injoignable',
    });
    expect(parUid.get('zoe')).toEqual({
      envoiId: `${editionId}_zoe_1`,
      statut: 'echec',
      envoyeLeMs: null,
      tentatives: 3,
      derniereErreur: 'Boîte pleine',
      definitif: true,
      // Écrit avant le champ : sans nature, l'écran dit que le motif n'a pas été enregistré.
      natureErreur: null,
    });
  });

  it('expose `majLe`, l’horodatage que Firestore a posé, témoin de l’heure de fin', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte, majLe: Timestamp.fromMillis(T0 + 60_007) });
    await poserPassation(editionId, 'bob', EN_COURS);

    const { passations } = await resultatsEdition(editionId);
    const parUid = new Map(passations.map((ligne) => [ligne.uid, ligne.majLeMs]));

    expect(parUid.get('anne')).toBe(T0 + 60_007);
    // Commencée sans aucune réponse : rien n'a encore été écrit après le début.
    expect(parUid.get('bob')).toBeNull();
  });

  it('lit l’édition, les passations et les envois dans un même instantané', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { ...EN_COURS, empreinteEdition: empreinte });
    const base = etat.base!;
    const passationAnne = base.collection('editions').doc(editionId).collection('passations').doc('anne_1');

    /*
     * Le pire ordre possible : les envois sont lus avant la fin d'Anne, ses
     * passations après. Lues hors instantané, elles diraient « terminée » d'une
     * passation dont l'envoi n'aurait pas encore été vu : une ligne terminée
     * sans mail. La fin est écrite comme `terminer` l'écrit, passation et envoi
     * ensemble, et hors de toute transaction de lecture.
     */
    let finEcrite = false;
    let signalerFin!: () => void;
    const fin = new Promise<void>((resoudre) => (signalerFin = resoudre));
    const terminerAnne = async () => {
      const lot = base.batch();
      // Les champs mêmes de `terminer`, calculés par sa fonction sur des réponses justes.
      lot.update(
        passationAnne,
        finDeTentative(contenuComplet(), reponsesA(true), empreinte, Timestamp.fromMillis(T0 + 60_000)).champs,
      );
      lot.set(base.collection('envois').doc(`${editionId}_anne_1`), {
        editionId,
        uid: 'anne',
        numero: 1,
        statut: 'aEnvoyer',
        tentatives: 0,
        derniereErreur: null,
        envoyeLe: null,
      });
      await lot.commit();
      finEcrite = true;
    };
    /** Les passations attendent la fin ; les envois la déclenchent une fois lus. */
    async function intercepter<T>(cible: unknown, lire: () => Promise<T>): Promise<T> {
      if (cible instanceof CollectionReference && cible.id === 'passations') {
        await fin;
        return lire();
      }
      if (cible instanceof Query && !(cible instanceof CollectionReference)) {
        const lu = await lire();
        await terminerAnne();
        signalerFin();
        return lu;
      }
      return lire();
    }
    const lectureTransaction = Transaction.prototype.get;
    const lectureRequete = Query.prototype.get;
    // Les deux chemins sont interceptés : une lecture sortie de la transaction tomberait dans le second.
    const espionTransaction = vi
      .spyOn(Transaction.prototype, 'get')
      .mockImplementation(function (this: Transaction, cible: never) {
        return intercepter(cible, () => lectureTransaction.call(this, cible));
      } as never);
    const espionRequete = vi.spyOn(Query.prototype, 'get').mockImplementation(function (this: Query) {
      return intercepter(this, () => lectureRequete.call(this));
    } as never);

    try {
      const resultats = await resultatsEdition(editionId);
      expect(finEcrite).toBe(true);
      // L'instantané précède la fin : Anne y est en cours, sans mail — et pas terminée sans mail.
      expect(resultats.passations).toEqual([expect.objectContaining({ uid: 'anne', statut: 'enCours', mail: null })]);
    } finally {
      espionTransaction.mockRestore();
      espionRequete.mockRestore();
    }

    // Relue ensuite, la fin et son mail apparaissent ensemble.
    const apres = await resultatsEdition(editionId);
    expect(apres.passations).toEqual([
      expect.objectContaining({ uid: 'anne', statut: 'terminee', mail: expect.objectContaining({ statut: 'aEnvoyer' }) }),
    ]);
  });

  it('montre une passation en cours avec pourcentage null, sans mail', async () => {
    const { editionId } = await editionOuverte();
    await poserPassation(editionId, 'bob', EN_COURS);

    const { passations } = await resultatsEdition(editionId);

    expect(passations).toEqual([
      expect.objectContaining({
        uid: 'bob',
        statut: 'enCours',
        pourcentage: null,
        termineLeMs: null,
        reussi: null,
        mail: null,
      }),
    ]);
  });

  it('empreinteVerifiee passe à false quand on altère les questions en base après l’ouverture', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte });
    expect((await resultatsEdition(editionId)).empreinteVerifiee).toBe(true);

    const reference = etat.base!.collection('editions').doc(editionId);
    const questions = (await reference.get()).get('questions') as { bonnesReponses: string[] }[];
    questions[0]!.bonnesReponses = ['v'];
    await reference.update({ questions });

    expect((await resultatsEdition(editionId)).empreinteVerifiee).toBe(false);
  });

  it('empreinteVerifiee passe à false, et compte les écarts, quand une passation porte une autre empreinte', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte });
    await poserPassation(editionId, 'zoe', { empreinteEdition: 'f'.repeat(64) });

    const resultats = await resultatsEdition(editionId);

    expect(resultats.empreinteVerifiee).toBe(false);
    expect(resultats.passationsEmpreinteDifferente).toBe(1);
  });

  it('empreinteVerifiee passe à false quand l’empreinte posée sur l’édition est altérée', async () => {
    const { editionId } = await editionOuverte();
    await etat.base!.collection('editions').doc(editionId).update({ empreinte: 'a'.repeat(64) });

    expect((await resultatsEdition(editionId)).empreinteVerifiee).toBe(false);
  });

  it('refuse un brouillon (rien à montrer) et une édition inconnue', async () => {
    const { editionId } = await creerQuestionnaire('Brouillon');
    expect(await rejet(resultatsEdition(editionId))).toBeInstanceOf(ErreurEtat);
    expect(await rejet(resultatsEdition('inconnue'))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(resultatsEdition('a/b'))).toBeInstanceOf(ErreurIntrouvable);
  });
});

describe('L’export CSV', () => {
  it('rend le fichier et inscrit l’export au journal, avec l’empreinte', async () => {
    const { editionId, questionnaireId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { nom: '=SOMME(A1)', empreinteEdition: empreinte });
    await poserEnvoi(editionId, 'anne', { statut: 'envoye', envoyeLe: Timestamp.fromMillis(T0 + 90_000) });

    const { contenu: csv, empreinteFichier, nomFichier } = await exporterCsv(editionId);

    // Le nom et la première ligne disent seuls ce qu'est le fichier : il sort de l'outil.
    expect(nomFichier).toMatch(/^hygiene-des-mains-edition-1-\d{4}-\d{2}-\d{2}\.csv$/);
    const [provenance, entetes] = csv.slice(1).split('\r\n');
    expect(provenance).toMatch(
      /^Résultats nominatifs du questionnaire de conformité « Hygiène des mains », édition n° 1, exportés le \d{2}\/\d{2}\/\d{4} à \d{2}:\d{2} par justine@medere\.fr\. Document confidentiel, destiné à la seule équipe qualité de Médéré\.$/,
    );
    // Le jour du nom est celui de la ligne de provenance : un seul instant.
    const [, jj, mm, aaaa] = /le (\d{2})\/(\d{2})\/(\d{4})/.exec(provenance ?? '') ?? [];
    expect(nomFichier.endsWith(`-${aaaa ?? ''}-${mm ?? ''}-${jj ?? ''}.csv`)).toBe(true);
    expect(entetes?.startsWith('Nom;Adresse;Tentative;Statut;')).toBe(true);
    // L'empreinte du fichier exact, BOM compris : celle d'un CSV qu'on aurait rouvert et réenregistré diffère.
    expect(empreinteFichier).toBe(createHash('sha256').update(csv, 'utf8').digest('hex'));
    expect(empreinteFichier).toMatch(/^[0-9a-f]{64}$/);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain(
      "'=SOMME(A1);anne@medere.fr;1;Terminée;25/11/2026 11:00;25/11/2026 11:01;100 %;Oui;Réussite;" +
        'Envoyé le 25/11/2026 11:01;;Réussi;0;1;0;;;;;\r\n',
    );

    const exports = (await journal()).filter((entree) => entree.action === 'export');
    expect(exports).toEqual([
      expect.objectContaining({
        questionnaireId,
        editionId,
        par: 'justine@medere.fr',
        empreinte,
        details: { format: 'csv', lignes: 1, salaries: 1, empreinteVerifiee: true, empreinteFichier },
      }),
    ]);
    expect(exports[0]?.le).toBeInstanceOf(Timestamp);
  });

  it('refuse un brouillon sans rien journaliser', async () => {
    const { editionId } = await creerQuestionnaire('Brouillon');

    expect(await rejet(exporterCsv(editionId))).toBeInstanceOf(ErreurEtat);
    expect(await journal()).toEqual([]);
  });
});

describe('Les données de l’attestation', () => {
  it('rendent les résultats, l’instant et l’auteur, la note sur termineLe, et journalisent', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte });

    const avant = Date.now();
    const attestation = await donneesAttestation(editionId);

    expect(attestation.generePar).toBe('justine@medere.fr');
    expect(attestation.genereLeMs).toBeGreaterThanOrEqual(avant - 1000);
    expect(attestation.empreinteVerifiee).toBe(true);
    expect(attestation.edition.id).toBe(editionId);
    expect(attestation.notes.join(' ')).toMatch(/horloge du serveur applicatif/);

    const exports = (await journal()).filter((entree) => entree.action === 'export');
    expect(exports).toEqual([
      expect.objectContaining({
        editionId,
        par: 'justine@medere.fr',
        details: { format: 'attestation', lignes: 1, salaries: 1, empreinteVerifiee: true },
      }),
    ]);
  });
});

/* ------------------------------------------------- tentatives, taux, échange avec Vanessa */

const JOUR_MS = 24 * 60 * 60 * 1000;
/**
 * L'échéance de §13.3 : quinze jours du calendrier de Paris, à la même heure
 * locale. Ces tests datent leurs tentatives par rapport à maintenant : une
 * addition de 15 × 24 h tomberait à faux dès qu'un changement d'heure se glisse
 * entre les deux. La règle elle-même, valeurs écrites en dur et passage à
 * l'heure d'hiver compris, est éprouvée par `tests/questionnaires/rattrapage.test.ts`.
 */
const quinzeJoursApres = (ms: number) => ajouterJoursParis(ms, 15);

/** Une tentative terminée à `termineLeMs`, réussie ou échouée, avec l'empreinte de l'édition. */
/**
 * Le jeu de §13.3, daté par rapport à maintenant : l'état d'un salarié se juge
 * à l'instant de la lecture, et l'échéance de chacun est posée en base, sans
 * attendre.
 *
 * - Alice réussit au premier passage ;
 * - Bruno échoue, puis réussit ;
 * - Carla échoue il y a trois jours : rattrapage attendu ;
 * - David échoue il y a seize jours : délai dépassé ;
 * - Emma a commencé, sans terminer.
 */
async function jeuDeTentatives(editionId: string, empreinte: string) {
  const maintenant = Date.now();
  const fins = {
    alice: maintenant - 1 * JOUR_MS,
    bruno1: maintenant - 5 * JOUR_MS,
    bruno2: maintenant - 2 * JOUR_MS,
    carla: maintenant - 3 * JOUR_MS,
    david: maintenant - 16 * JOUR_MS,
  };
  await poserTentative(editionId, 'alice', 1, { nom: 'Alice', ...terminee(empreinte, fins.alice, true) });
  await poserTentative(editionId, 'bruno', 1, { nom: 'Bruno', ...terminee(empreinte, fins.bruno1, false) });
  await poserTentative(editionId, 'bruno', 2, { nom: 'Bruno', ...terminee(empreinte, fins.bruno2, true) });
  await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, fins.carla, false) });
  await poserTentative(editionId, 'david', 1, { nom: 'David', ...terminee(empreinte, fins.david, false) });
  await poserTentative(editionId, 'emma', 1, { nom: 'Emma', ...EN_COURS });
  return fins;
}

describe('Le délai de rattrapage et le rappel, figés à l’ouverture (§13.10)', () => {
  it('un rappel égal au délai refuse l’ouverture, avec son message, sans rien ouvrir ni ajuster', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(
      editionId,
      { ...contenuComplet(), delaiRattrapageJours: 15, rappelAvantEcheanceJours: 15 },
      1,
    );

    const erreur = await rejet(ouvrir(editionId));
    expect(erreur).toBeInstanceOf(ErreurValidation);
    expect((erreur as { problemes: unknown }).problemes).toEqual([
      {
        champ: 'rappelAvantEcheanceJours',
        message:
          "Le rappel doit partir avant l'échéance : 15 jours avant un délai de 15 jours, ce serait le jour même de l'échec.",
      },
    ]);
    expect(await lireEdition(editionId)).toMatchObject({
      statut: 'brouillon',
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 15,
    });
    expect(await journal()).toEqual([]);
  });

  it('les résultats jugent l’échéance sur le délai de l’édition : à 30 jours, J+20 attend encore', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, { ...contenuComplet(), delaiRattrapageJours: 30 }, 1);
    const { empreinte } = await ouvrir(editionId);
    const fin = Date.now() - 20 * JOUR_MS;
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, fin, false) });

    const avant = await resultatsEdition(editionId);
    expect(avant.salaries.map(({ uid, etat, echeanceMs }) => ({ uid, etat, echeanceMs }))).toEqual([
      { uid: 'carla', etat: 'rattrapageAttendu', echeanceMs: ajouterJoursParis(fin, 30) },
    ]);
    expect(avant.empreinteVerifiee).toBe(true);

    // La suivante se règle autrement : son brouillon ne touche pas l'édition ouverte.
    const { editionId: suivante } = await nouvelleEdition(questionnaireId);
    expect(await lireEdition(suivante)).toMatchObject({ delaiRattrapageJours: 30, rappelAvantEcheanceJours: 5 });
    await enregistrerBrouillon(suivante, { ...contenuComplet(), delaiRattrapageJours: 15 }, 1);
    // Et l'édition ouverte ne se modifie plus.
    expect(
      await rejet(enregistrerBrouillon(editionId, { ...contenuComplet(), delaiRattrapageJours: 15 }, 2)),
    ).toBeInstanceOf(ErreurEtat);

    const apres = await resultatsEdition(editionId);
    expect(apres.salaries[0]).toMatchObject({ etat: 'rattrapageAttendu', echeanceMs: ajouterJoursParis(fin, 30) });
    expect(apres.edition).toMatchObject({ delaiRattrapageJours: 30, rappelAvantEcheanceJours: 5 });
  });

  it('une édition ouverte sans délai est une panne nommée, jamais un retour à 15 jours', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, Date.now() - JOUR_MS, false) });
    await etat.base!.collection('editions').doc(editionId).update({ delaiRattrapageJours: FieldValue.delete() });

    const erreur = await rejet(resultatsEdition(editionId));
    expect(erreur).toBeInstanceOf(ErreurReglagesRattrapage);
    expect(erreur).toMatchObject({
      name: 'ErreurReglagesRattrapage',
      problemes: [{ champ: 'delaiRattrapageJours' }],
    });
    expect((erreur as Error).message).toContain(`Édition ${editionId} sans délai de rattrapage ou rappel valables`);
    expect(await rejet(lireEdition(editionId))).toBeInstanceOf(ErreurReglagesRattrapage);

    // Un rappel invalide aussi : 5 avant un délai de 5, ce n'est pas un rappel.
    await etat.base!
      .collection('editions')
      .doc(editionId)
      .update({ delaiRattrapageJours: 5, rappelAvantEcheanceJours: 5 });
    expect(await rejet(resultatsEdition(editionId))).toMatchObject({
      name: 'ErreurReglagesRattrapage',
      problemes: [{ champ: 'rappelAvantEcheanceJours' }],
    });
  });
});

describe('Les résultats par salarié et les deux taux (§13.3)', () => {
  it('donnent l’état de chacun, la réussite au premier passage et la réussite finale, avec leurs dénominateurs', async () => {
    const { editionId, empreinte } = await editionOuverte();
    const fins = await jeuDeTentatives(editionId, empreinte);

    const resultats = await resultatsEdition(editionId);

    // Quatre salariés ont terminé au moins une tentative ; Emma n'entre dans aucun taux.
    expect(resultats.taux).toEqual({
      premierPassage: { reussis: 1, sur: 4, pourcentage: 25 },
      final: { reussis: 2, sur: 4, pourcentage: 50 },
    });
    expect(resultats.compteurs).toEqual({
      salaries: 5,
      // Douze concernés déclarés, cinq ont commencé.
      pasCommence: 7,
      parEtat: {
        aFaire: 0,
        enCours: 1,
        reussi: 2,
        rattrapageAttendu: 1,
        delaiDepasse: 1,
        rattrapageClos: 0,
        interrompu: 0,
      },
      tentativesTerminees: 5,
      tentativesEnCours: 1,
      tentativesInterrompues: 0,
      plansRemis: { reussite: 2, consolidation: 3 },
    });
    // Les comptes en clair : jamais un total de tentatives (§13.8).
    expect(resultats.salaries.map(({ uid, etat, echecs, reussites, nonTerminees, echeanceMs, echangeOffert, echange }) => ({
      uid,
      etat,
      comptes: { echecs, reussites, nonTerminees },
      echeanceMs,
      echangeOffert,
      echange,
    }))).toEqual([
      {
        uid: 'alice',
        etat: 'reussi',
        comptes: { echecs: 0, reussites: 1, nonTerminees: 0 },
        echeanceMs: null,
        echangeOffert: false,
        echange: null,
      },
      {
        uid: 'bruno',
        etat: 'reussi',
        comptes: { echecs: 1, reussites: 1, nonTerminees: 0 },
        echeanceMs: null,
        echangeOffert: true,
        echange: null,
      },
      {
        uid: 'carla',
        etat: 'rattrapageAttendu',
        comptes: { echecs: 1, reussites: 0, nonTerminees: 0 },
        echeanceMs: quinzeJoursApres(fins.carla),
        echangeOffert: true,
        echange: null,
      },
      {
        uid: 'david',
        etat: 'delaiDepasse',
        comptes: { echecs: 1, reussites: 0, nonTerminees: 0 },
        echeanceMs: quinzeJoursApres(fins.david),
        echangeOffert: true,
        echange: null,
      },
      {
        uid: 'emma',
        etat: 'enCours',
        comptes: { echecs: 0, reussites: 0, nonTerminees: 1 },
        echeanceMs: null,
        echangeOffert: false,
        echange: null,
      },
    ]);
    // Le résumé ne porte plus de total.
    expect(resultats.salaries.every((salarie) => !('tentatives' in salarie))).toBe(true);
    // Une ligne par tentative, numérotée.
    expect(resultats.passations.map((ligne) => `${ligne.uid}_${ligne.numero}`)).toEqual([
      'david_1',
      'bruno_1',
      'carla_1',
      'bruno_2',
      'alice_1',
      'emma_1',
    ]);
  });

  it('sans aucune tentative terminée : des taux à zéro sur zéro, sans pourcentage', async () => {
    const { editionId } = await editionOuverte();
    await poserPassation(editionId, 'emma', EN_COURS);

    expect((await resultatsEdition(editionId)).taux).toEqual({
      premierPassage: { reussis: 0, sur: 0, pourcentage: null },
      final: { reussis: 0, sur: 0, pourcentage: null },
    });
  });

  it('avant de clore : les rattrapages attendus et la plus tardive des échéances ; après : plus rien', async () => {
    const { editionId, empreinte } = await editionOuverte();
    const fins = await jeuDeTentatives(editionId, empreinte);
    // Un second rattrapage, plus récent que celui de Carla : c'est son échéance qui est la dernière.
    const finFanny = Date.now() - JOUR_MS;
    await poserTentative(editionId, 'fanny', 1, { nom: 'Fanny', ...terminee(empreinte, finFanny, false) });

    const avant = await resultatsEdition(editionId);
    // David, en délai dépassé, n'est pas compté : son échéance est déjà passée.
    // Emma, en cours sans échec, est comptée à part.
    expect(avant.cloture).toEqual({
      rattrapageAttendu: 2,
      dontEnCours: 0,
      enCoursSansEchec: 1,
      derniereEcheance: quinzeJoursApres(finFanny),
    });
    expect(avant.cloture.derniereEcheance).toBeGreaterThan(quinzeJoursApres(fins.carla));

    // Clore reste possible : l'avertissement est à l'écran.
    await cloreEdition(editionId);

    const apres = await resultatsEdition(editionId);
    expect(apres.cloture).toEqual({ rattrapageAttendu: 0, dontEnCours: 0, enCoursSansEchec: 0, derniereEcheance: null });
    expect(apres.compteurs.parEtat).toMatchObject({
      rattrapageAttendu: 0,
      delaiDepasse: 0,
      rattrapageClos: 3,
      enCours: 0,
      interrompu: 1,
    });
    for (const uid of ['carla', 'david', 'fanny']) {
      expect(apres.salaries.find((salarie) => salarie.uid === uid)).toMatchObject({
        etat: 'rattrapageClos',
        echeanceMs: null,
      });
    }
    // Les taux ne dépendent pas du statut de l'édition.
    expect(apres.taux).toEqual({
      premierPassage: { reussis: 1, sur: 5, pourcentage: 20 },
      final: { reussis: 2, sur: 5, pourcentage: 40 },
    });
  });

  it('un suivi sans aucune tentative est une panne, pas un salarié de plus', async () => {
    const { editionId } = await editionOuverte();
    await etat.base!
      .collection('editions')
      .doc(editionId)
      .collection('suivis')
      .doc('fantome')
      .set({ echangeFaitLe: Timestamp.fromMillis(T0), echangePar: 'justine@medere.fr' });

    await expect(resultatsEdition(editionId)).rejects.toThrow(/fantome/);
  });
});

/** La tentative `numero` de `uid`, relue en base. */
function tentativeEnBase(editionId: string, uid: string, numero: number) {
  return etat.base!.collection('editions').doc(editionId).collection('passations').doc(`${uid}_${numero}`).get();
}

/** Les envois d'une édition qui concernent un salarié : mails de fin et rappels, sans le rapport d'état. */
async function envoisDe(editionId: string) {
  return (await etat.base!.collection('envois').where('editionId', '==', editionId).get()).docs.filter(
    (envoi) => envoi.get('type') !== 'rapport',
  );
}

/** Le rapport d'état de la clôture, tel qu'il est en base. */
function rapportDeCloture(editionId: string) {
  return etat.base!.collection('envois').doc(`${editionId}_rapport_cloture`).get();
}

describe('La clôture ferme les tentatives en cours (§13.7)', () => {
  /**
   * Trois salariés : Carla en rattrapage attendu, sans tentative en cours ;
   * Bruno en rattrapage, sa tentative 2 en cours ; Emma, sa tentative 1 en cours.
   */
  async function troisSalaries(editionId: string, empreinte: string) {
    const maintenant = Date.now();
    const fins = { carla: maintenant - 3 * JOUR_MS, bruno: maintenant - 2 * JOUR_MS };
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, fins.carla, false) });
    await poserTentative(editionId, 'bruno', 1, { nom: 'Bruno', ...terminee(empreinte, fins.bruno, false) });
    // Les tentatives en cours viennent du vrai chemin : `commencer`, puis `repondre`.
    await enCoursParLaPassation(editionId, 'bruno', 'Bruno', { q1: ['f'] });
    await enCoursParLaPassation(editionId, 'emma', 'Emma', { q1: ['v'], q2: ['a'] });
    return fins;
  }

  /**
   * Une tentative en cours telle que la passation la laisse (CLAUDE.md : une
   * fixture qui imite un document écrit par le serveur est construite par le
   * code du serveur). Après un échec posé en base, c'est la tentative suivante.
   */
  async function enCoursParLaPassation(
    editionId: string,
    uid: string,
    nom: string,
    reponses: Record<string, string[]>,
  ): Promise<void> {
    const avant = etat.salarie;
    etat.salarie = { uid, email: `${uid}@medere.fr`, nom };
    await commencer(editionId);
    for (const [questionId, options] of Object.entries(reponses)) await repondre(editionId, questionId, options);
    etat.salarie = avant;
  }

  /** Les champs d'une tentative terminée, qu'une tentative interrompue ne doit pas porter. */
  const CHAMPS_DE_FIN = ['termineLe', 'pourcentage', 'reussi', 'planRemis', 'correction', 'bonnes', 'total'];

  it('avertit sans bloquer, puis ferme les deux tentatives en cours : états, journal, et plus rien ne se répond', async () => {
    const { editionId, empreinte } = await editionOuverte();
    const fins = await troisSalaries(editionId, empreinte);
    const carlaAvant = await tentativeEnBase(editionId, 'carla', 1);

    const avant = await resultatsEdition(editionId);
    // « 2 salariés en rattrapage attendu, dont 1 en cours de passation », et Emma à part.
    expect(avant.cloture).toEqual({
      rattrapageAttendu: 2,
      dontEnCours: 1,
      enCoursSansEchec: 1,
      derniereEcheance: quinzeJoursApres(fins.bruno),
    });
    // L'état de Bruno, lui, reste « en cours » : seul l'avertissement le compte en rattrapage.
    expect(avant.compteurs.parEtat).toMatchObject({ enCours: 2, rattrapageAttendu: 1, interrompu: 0 });
    expect(avant.compteurs).toMatchObject({ tentativesEnCours: 2, tentativesInterrompues: 0 });
    // Chaque tentative que la clôture fermera est annoncée une fois et une seule.
    expect(avant.cloture.dontEnCours + avant.cloture.enCoursSansEchec).toBe(avant.compteurs.tentativesEnCours);

    await cloreEdition(editionId);

    for (const [uid, numero, reponses] of [
      ['bruno', 2, { q1: ['f'] }],
      ['emma', 1, { q1: ['v'], q2: ['a'] }],
    ] as const) {
      const donnees = (await tentativeEnBase(editionId, uid, numero)).data()!;
      expect(donnees, uid).toMatchObject({
        statut: 'interrompue',
        motifInterruption: 'cloture',
        interrompueLe: expect.any(Timestamp),
        // Les réponses déjà données restent.
        reponses,
      });
      // Ni score ni résultat : la passation n'a posé aucun de ces champs, la clôture non plus.
      for (const champ of CHAMPS_DE_FIN) expect(donnees, `${uid} : ${champ}`).not.toHaveProperty(champ);
    }
    // Carla n'avait rien en cours : sa tentative n'est pas touchée.
    expect((await tentativeEnBase(editionId, 'carla', 1)).updateTime?.isEqual(carlaAvant.updateTime!)).toBe(true);
    // Aucun mail.
    expect(await envoisDe(editionId)).toEqual([]);
    const [cloture] = (await journal()).filter((entree) => entree.action === 'cloture');
    expect(cloture?.details).toEqual({ numero: 1, tentativesInterrompues: 2, effectifConcerne: 12 });
    // Le rapport d'état de la clôture : les chiffres d'avant la fermeture. Carla et
    // Bruno ont terminé (2 sur 12) ; Bruno, en cours après son échec, est en rattrapage
    // comme Carla ; Emma a commencé : 12 − 3 n'ont pas commencé.
    const rapport = await rapportDeCloture(editionId);
    expect(rapport.data()).toMatchObject({
      type: 'rapport',
      moment: 'cloture',
      statut: 'aEnvoyer',
      chiffres: {
        concernes: 12,
        termines: 2,
        pourcentageTermines: 17,
        reussisPremierPassage: 0,
        enRattrapage: 2,
        delaiDepasse: 0,
        pasCommence: 9,
      },
    });
    expect(rapport.get('corps')).toContain('Terminés : 2 (17\u202f%)\nRéussis au premier passage : 0\n');
    expect(rapport.get('corps')).toContain('En rattrapage : 2\nDélai dépassé : 0\nPas commencé : 9\n');
    expect(rapport.get('corps')).toContain(`clôture prévue : 31 décembre 2026.`);
    expect(rapport.get('corps')).toMatch(new RegExp(`/qualite/editions/${editionId}$`));
    // Les résultats le listent, sans aucun nom ; aucun échec de rapport n'est signalé.
    expect((await resultatsEdition(editionId)).rapportClotureEnEchec).toBeNull();
    expect((await resultatsEdition(editionId)).rapports).toEqual([
      {
        envoiId: `${editionId}_rapport_cloture`,
        moment: 'cloture',
        jour: rapport.get('jour'),
        statut: 'aEnvoyer',
        envoyeLeMs: null,
        definitif: false,
        natureErreur: null,
        destinatairesRefuses: [],
      },
    ]);

    const apres = await resultatsEdition(editionId);
    expect(Object.fromEntries(apres.salaries.map((salarie) => [salarie.uid, salarie.etat]))).toEqual({
      bruno: 'rattrapageClos',
      carla: 'rattrapageClos',
      emma: 'interrompu',
    });
    expect(apres.compteurs).toMatchObject({ tentativesEnCours: 0, tentativesInterrompues: 2, tentativesTerminees: 2 });
    expect(apres.compteurs.parEtat).toMatchObject({ enCours: 0, rattrapageClos: 2, interrompu: 1 });
    expect(apres.cloture).toEqual({ rattrapageAttendu: 0, dontEnCours: 0, enCoursSansEchec: 0, derniereEcheance: null });
    expect(apres.passations.find((ligne) => ligne.uid === 'emma')).toMatchObject({
      statut: 'interrompue',
      termineLeMs: null,
      pourcentage: null,
      mail: null,
      interrompueLeMs: ((await tentativeEnBase(editionId, 'emma', 1)).get('interrompueLe') as Timestamp).toMillis(),
    });

    // Terminale : ni réponse, ni fin, ni nouvelle tentative.
    etat.salarie = { uid: 'emma', email: 'emma@medere.fr', nom: 'Emma' };
    expect(await lirePassation(editionId)).toMatchObject({
      etat: 'interrompu',
      echeanceMs: null,
      historique: [],
      tentative: { numero: 1, statut: 'interrompue', interrompueLeMs: expect.any(Number) },
    });
    expect(Object.keys((await lirePassation(editionId))?.tentative ?? {})).not.toContain('reponses');
    // Une édition close ne figure plus dans ce qui est ouvert.
    expect(await editionsOuvertesPourMoi()).toEqual([]);
    const refus = await rejet(repondre(editionId, 'q1', ['f']));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/interrompue par la clôture/);
    expect(await rejet(terminer(editionId))).toBeInstanceOf(ErreurEtat);
    etat.salarie = { uid: 'bruno', email: 'bruno@medere.fr', nom: 'Bruno' };
    expect(await lirePassation(editionId)).toMatchObject({
      etat: 'rattrapageClos',
      echeanceMs: null,
      historique: [{ numero: 1, reussi: false }],
      tentative: { numero: 2, statut: 'interrompue' },
    });
    expect(await rejet(repondre(editionId, 'q1', ['v']))).toBeInstanceOf(ErreurEtat);
    expect(await rejet(terminer(editionId))).toBeInstanceOf(ErreurEtat);
    const commencerRefuse = await rejet(commencer(editionId));
    expect(commencerRefuse).toBeInstanceOf(ErreurEtat);
    expect((commencerRefuse as Error).message).toMatch(/clos/);
    expect((await tentativeEnBase(editionId, 'bruno', 2)).get('reponses')).toEqual({ q1: ['f'] });
    expect((await tentativeEnBase(editionId, 'bruno', 3)).exists).toBe(false);
    expect(await envoisDe(editionId)).toEqual([]);
  });

  it('un salarié en cours après un échec dont l’échéance est passée reste annoncé, sans échéance à venir', async () => {
    const { editionId, empreinte } = await editionOuverte();
    // Bruno échoue il y a vingt jours (échéance passée depuis cinq), puis reprend :
    // l'échéance n'est pas imposée, et la clôture lui coupe sa tentative 2.
    await poserTentative(editionId, 'bruno', 1, {
      nom: 'Bruno',
      ...terminee(empreinte, Date.now() - 20 * JOUR_MS, false),
    });
    await enCoursParLaPassation(editionId, 'bruno', 'Bruno', { q1: ['f'] });

    const { cloture, compteurs } = await resultatsEdition(editionId);

    expect(cloture).toEqual({ rattrapageAttendu: 1, dontEnCours: 1, enCoursSansEchec: 0, derniereEcheance: null });
    expect(cloture.dontEnCours + cloture.enCoursSansEchec).toBe(compteurs.tentativesEnCours);

    // Clos, il compte au rapport comme juste avant la fermeture : en rattrapage,
    // délai dépassé, rattrapage abandonné compris — sa tentative 2, interrompue, en était un.
    await cloreEdition(editionId);
    expect((await rapportDeCloture(editionId)).get('chiffres')).toMatchObject({
      termines: 1,
      enRattrapage: 1,
      delaiDepasse: 1,
      pasCommence: 11,
    });
  });

  it('le rapport de clôture naît dans la même transaction : s’il ne s’écrit pas, rien n’est clos', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await troisSalaries(editionId, empreinte);
    const vrai = Transaction.prototype.create;
    const panne = vi.spyOn(Transaction.prototype, 'create').mockImplementation(function (
      this: Transaction,
      ...args: Parameters<Transaction['create']>
    ) {
      if (args[0].path.startsWith('envois/')) throw new Error('Panne injectée à la création du rapport.');
      return vrai.apply(this, args);
    });
    try {
      expect(await rejet(cloreEdition(editionId))).toMatchObject({ message: 'Panne injectée à la création du rapport.' });
    } finally {
      panne.mockRestore();
    }
    expect((await lireEdition(editionId))?.statut).toBe('ouverte');
    expect((await tentativeEnBase(editionId, 'emma', 1)).get('statut')).toBe('enCours');
    expect((await rapportDeCloture(editionId)).exists).toBe(false);
    expect((await journal()).filter((entree) => entree.action === 'cloture')).toEqual([]);

    // Sans la panne, tout passe ensemble.
    await cloreEdition(editionId);
    expect((await lireEdition(editionId))?.statut).toBe('close');
    expect((await rapportDeCloture(editionId)).exists).toBe(true);
  });

  it('une édition dont le rapport ne s’établit pas se clôt quand même, sans rapport, et le journalise', async () => {
    const { editionId } = await editionOuverte();
    await etat.base!.collection('editions').doc(editionId).update({ effectifConcerne: null });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await cloreEdition(editionId)).toEqual({ rapportCloture: null });
      expect(bruit).toHaveBeenCalledWith(
        `Rapport d'état de clôture de l'édition ${editionId} non créé`,
        expect.objectContaining({ name: 'RapportIllisible' }),
      );
    } finally {
      bruit.mockRestore();
    }
    expect((await lireEdition(editionId))?.statut).toBe('close');
    expect((await rapportDeCloture(editionId)).exists).toBe(false);

    // La perte laisse une trace visible, posée par la même transaction que la clôture.
    const enBase = (await etat.base!.collection('editions').doc(editionId).get()).data()!;
    expect(enBase.rapportClotureEnEchec).toEqual({
      motif: "L'édition n'a pas d'effectif concerné.",
      le: expect.any(Timestamp),
    });
    expect((enBase.closeLe as Timestamp).isEqual(enBase.rapportClotureEnEchec.le as Timestamp)).toBe(true);
    expect((await resultatsEdition(editionId)).rapportClotureEnEchec).toEqual({
      motif: "L'édition n'a pas d'effectif concerné.",
      leMs: (enBase.closeLe as Timestamp).toMillis(),
    });
  });

  it('une édition qui a perdu ses réglages se clôt quand même, sans rapport, avec un motif qui le dit', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, Date.now() - JOUR_MS, false) });
    await etat.base!.collection('editions').doc(editionId).update({ rappelAvantEcheanceJours: FieldValue.delete() });
    const motif =
      "L'édition n'a pas de délai de rattrapage ou de rappel valables : les échéances ne peuvent pas être jugées.";
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await cloreEdition(editionId)).toEqual({ rapportCloture: null });
      expect(bruit).toHaveBeenCalledWith(
        `Rapport d'état de clôture de l'édition ${editionId} non créé`,
        expect.objectContaining({ name: 'RapportIllisible', motif }),
      );
      // Le rapport final ne s'établit pas davantage : refusé, avec le même motif, rien d'écrit.
      const refus = await rejet(produireRapportFinal(editionId));
      expect(refus).toBeInstanceOf(ErreurEtat);
      expect((refus as Error).message).toBe(`Le rapport final ne peut toujours pas être établi. ${motif}`);
    } finally {
      bruit.mockRestore();
    }
    const enBase = (await etat.base!.collection('editions').doc(editionId).get()).data()!;
    expect(enBase.statut).toBe('close');
    expect(enBase.rapportClotureEnEchec).toEqual({ motif, le: expect.any(Timestamp) });
    expect((await rapportDeCloture(editionId)).exists).toBe(false);
  });

  it('le motif d’un rapport de clôture en échec ne nomme personne, même quand une tentative est en cause', async () => {
    const { editionId, empreinte } = await editionOuverte();
    // Une tentative terminée sans résultat : illisible. Son chemin porte l'uid.
    await poserTentative(editionId, 'uid-secret-42', 1, {
      nom: 'Gaëlle Secrète',
      ...terminee(empreinte, Date.now() - JOUR_MS, false),
      reussi: 'peut-être',
    });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await cloreEdition(editionId)).toEqual({ rapportCloture: null });
    } finally {
      bruit.mockRestore();
    }
    const { motif } = (await etat.base!.collection('editions').doc(editionId).get()).get('rapportClotureEnEchec') as {
      motif: string;
    };
    expect(motif).toBe(
      'Une tentative de l’édition est illisible : les chiffres ne peuvent pas être établis. Consultez les journaux du serveur.',
    );
    for (const trace of ['uid-secret-42', 'secret', 'Gaëlle', 'Secrète', '@medere.fr']) expect(motif).not.toContain(trace);
  });

  it('une clôture concurrente d’un « Terminer » : jamais une tentative à la fois terminée et interrompue', async () => {
    const issues: string[] = [];
    for (let tour = 0; tour < 6; tour += 1) {
      const { editionId } = await editionOuverte();
      etat.salarie = { uid: 'emma', email: 'emma@medere.fr', nom: 'Emma' };
      await commencer(editionId);
      await repondre(editionId, 'q1', ['f']);

      // L'ordre de départ alterne : chacun des deux a sa chance de passer en premier.
      const clore = () => cloreEdition(editionId);
      const finir = () => terminer(editionId);
      const [cloture, fin] =
        tour % 2 === 0
          ? await Promise.allSettled([clore(), finir()])
          : await Promise.allSettled([finir(), clore()]).then(([f, c]) => [c, f] as const);

      expect(cloture.status, `tour ${tour}`).toBe('fulfilled');
      const donnees = (await tentativeEnBase(editionId, 'emma', 1)).data()!;
      const envois = await envoisDe(editionId);
      const [entree] = (await journal()).filter((e) => e.action === 'cloture' && e.editionId === editionId);
      if (donnees.statut === 'terminee') {
        expect(fin.status, `tour ${tour}`).toBe('fulfilled');
        expect(Object.keys(donnees)).not.toContain('motifInterruption');
        expect(Object.keys(donnees)).not.toContain('interrompueLe');
        expect(envois).toHaveLength(1);
        expect(entree?.details).toMatchObject({ tentativesInterrompues: 0 });
        // Le rapport de clôture a vu la tentative terminée.
        expect((await rapportDeCloture(editionId)).get('chiffres')).toMatchObject({ termines: 1 });
      } else {
        expect(donnees.statut, `tour ${tour}`).toBe('interrompue');
        expect(fin.status, `tour ${tour}`).toBe('rejected');
        expect((fin as PromiseRejectedResult).reason).toBeInstanceOf(ErreurEtat);
        expect(donnees.motifInterruption).toBe('cloture');
        for (const champ of ['termineLe', 'reussi', 'pourcentage', 'correction']) {
          expect(Object.keys(donnees), champ).not.toContain(champ);
        }
        expect(envois).toEqual([]);
        expect(entree?.details).toMatchObject({ tentativesInterrompues: 1 });
        // Le rapport de clôture l'a vue en cours : rien de terminé, une salariée qui a commencé.
        expect((await rapportDeCloture(editionId)).get('chiffres')).toMatchObject({ termines: 0, pasCommence: 11 });
      }
      issues.push(String(donnees.statut));
    }
    // Les deux issues sont légitimes : seul compte qu'aucune tentative ne soit les deux à la fois.
    expect(issues).toHaveLength(6);
    expect(issues.every((issue) => issue === 'terminee' || issue === 'interrompue')).toBe(true);
    // Deux transactions qui se disputent l'édition : l'émulateur fait attendre la
    // seconde sur le verrou, et un tour peut prendre plusieurs secondes.
  }, 90_000);

  it('l’export et l’attestation portent la ligne de la tentative interrompue, avec son statut et son instant', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await troisSalaries(editionId, empreinte);
    await cloreEdition(editionId);
    const emmaEnBase = await tentativeEnBase(editionId, 'emma', 1);
    const instant = (champ: string) => dateParisCourte((emmaEnBase.get(champ) as Timestamp).toMillis());
    const interrompueLeMs = (emmaEnBase.get('interrompueLe') as Timestamp).toMillis();

    const { contenu } = await exporterCsv(editionId);
    const rangees = contenu
      .slice(1)
      .split('\r\n')
      .filter((rangee) => rangee !== '')
      .slice(1) // la ligne de provenance, avant les en-têtes
      .map((rangee) => rangee.split(';'));
    expect(rangees[0]?.at(-1)).toBe('Interrompue le');
    const emma = rangees.find((rangee) => rangee[0] === 'Emma');
    expect(emma).toEqual([
      'Emma',
      'emma@medere.fr',
      '1',
      'Interrompue par la clôture',
      instant('commenceLe'),
      '',
      '',
      '',
      '',
      '',
      // L'horodatage Firestore : sa dernière réponse, que la clôture ne touche pas.
      instant('majLe'),
      'Interrompu par la clôture',
      '0',
      '0',
      '1',
      '',
      '',
      '',
      '',
      dateParisCourte(interrompueLeMs),
    ]);
    const bruno2 = rangees.find((rangee) => rangee[0] === 'Bruno' && rangee[2] === '2');
    expect([bruno2?.[3], bruno2?.[11], bruno2?.at(-1)]).toEqual([
      'Interrompue par la clôture',
      'Rattrapage clos',
      dateParisCourte(
        ((await tentativeEnBase(editionId, 'bruno', 2)).get('interrompueLe') as Timestamp).toMillis(),
      ),
    ]);
    // Une ligne par tentative, l'interrompue comprise.
    expect(rangees).toHaveLength(1 + 4);

    const attestation = await donneesAttestation(editionId);
    expect(attestation.passations.find((ligne) => ligne.uid === 'emma')).toMatchObject({
      statut: 'interrompue',
      interrompueLeMs,
    });
  });
});

/* ------------------------------------------------- l'effectif modifiable (§13.9) */

describe('L’effectif concerné, modifiable tant que l’édition est ouverte (§13.9)', () => {
  const effectifEnBase = async (editionId: string) =>
    (await etat.base!.collection('editions').doc(editionId).get()).get('effectifConcerne') as unknown;
  const modifications = async () => (await journal()).filter((entree) => entree.action === 'effectif');

  it('l’ouverture recopie l’effectif sur l’édition, hors de l’empreinte, et le journalise', async () => {
    const { editionId, empreinte } = await editionOuverte();
    expect(await effectifEnBase(editionId)).toBe(12);
    expect(empreinte).toBe(empreinteDe({ ...contenuComplet(), effectifConcerne: 99 }));
    const [ouverture] = (await journal()).filter((entree) => entree.action === 'ouverture');
    expect(ouverture?.details).toEqual({ numero: 1, effectifConcerne: 12 });
    expect((await resultatsEdition(editionId)).effectif).toEqual({
      courant: 12,
      ouverture: 12,
      historique: [],
      incoherent: false,
    });
  });

  it('un effectif écrit hors de l’outil rend la chaîne incohérente, sans lever d’erreur', async () => {
    const { editionId } = await editionOuverte();
    // Écrit en base sans passer par `modifierEffectif` : aucun journal.
    await etat.base!.collection('editions').doc(editionId).update({ effectifConcerne: 8 });
    expect((await resultatsEdition(editionId)).effectif).toEqual({
      courant: 8,
      ouverture: 12,
      historique: [],
      incoherent: true,
    });

    // Une modification par l'outil, partie de 8 : son `ancien` n'est pas l'ouverture.
    await modifierEffectif(editionId, 10);
    expect((await resultatsEdition(editionId)).effectif).toMatchObject({
      courant: 10,
      historique: [expect.objectContaining({ ancien: 8, nouveau: 10 })],
      incoherent: true,
    });
  });

  it('une entrée de modification altérée, ou une ouverture sans effectif journalisé : incohérent', async () => {
    const { editionId } = await editionOuverte();
    await modifierEffectif(editionId, 15);
    await modifierEffectif(editionId, 14);
    expect((await resultatsEdition(editionId)).effectif.incoherent).toBe(false);

    const entrees = await etat.base!.collection('journalAudit').where('action', '==', 'effectif').get();
    const premiere = entrees.docs.find((entree) => entree.get('details.nouveau') === 15)!;
    await premiere.ref.update({ 'details.nouveau': 16 });
    expect((await resultatsEdition(editionId)).effectif.incoherent).toBe(true);
    await premiere.ref.update({ 'details.nouveau': 15 });
    expect((await resultatsEdition(editionId)).effectif.incoherent).toBe(false);

    const ouverture = (await etat.base!.collection('journalAudit').where('action', '==', 'ouverture').get()).docs[0]!;
    await ouverture.ref.update({ details: { numero: 1 } });
    expect((await resultatsEdition(editionId)).effectif).toMatchObject({ ouverture: null, incoherent: true });
  });

  it('chaque modification s’écrit et se journalise : qui, quand, l’ancienne valeur et la nouvelle', async () => {
    const { editionId, questionnaireId, empreinte } = await editionOuverte();

    expect(await modifierEffectif(editionId, 15)).toEqual({ effectifConcerne: 15 });
    expect(await modifierEffectif(editionId, 14)).toEqual({ effectifConcerne: 14 });

    expect(await effectifEnBase(editionId)).toBe(14);
    // Dans l'ordre des gestes : chacun est écrit après la fin du précédent.
    const entrees = (await modifications()).sort((a, b) => (a.le as Timestamp).toMillis() - (b.le as Timestamp).toMillis());
    expect(entrees).toHaveLength(2);
    for (const entree of entrees) expect(entree.le).toBeInstanceOf(Timestamp);
    expect(entrees.map((entree) => ({ ...entree, le: undefined }))).toEqual([
      {
        action: 'effectif',
        questionnaireId,
        editionId,
        par: 'justine@medere.fr',
        le: undefined,
        empreinte,
        details: { ancien: 12, nouveau: 15 },
      },
      {
        action: 'effectif',
        questionnaireId,
        editionId,
        par: 'justine@medere.fr',
        le: undefined,
        empreinte,
        details: { ancien: 15, nouveau: 14 },
      },
    ]);

    // Les résultats : l'effectif courant et son historique, dans l'ordre, sans aucun salarié.
    const { effectif, empreinteVerifiee, edition } = await resultatsEdition(editionId);
    const instants = Object.fromEntries(
      entrees.map((entree) => [(entree.details as { nouveau: number }).nouveau, (entree.le as Timestamp).toMillis()]),
    );
    expect(effectif).toEqual({
      courant: 14,
      ouverture: 12,
      historique: [
        { par: 'justine@medere.fr', leMs: instants[15], ancien: 12, nouveau: 15 },
        { par: 'justine@medere.fr', leMs: instants[14], ancien: 15, nouveau: 14 },
      ],
      incoherent: false,
    });
    // L'empreinte n'en dépend plus : elle se vérifie toujours, et n'a pas bougé.
    expect(empreinteVerifiee).toBe(true);
    expect(edition.empreinte).toBe(empreinte);
  });

  it('la même valeur n’écrit rien et ne journalise rien, et rend l’effectif en place', async () => {
    const { editionId } = await editionOuverte();
    const avant = (await etat.base!.collection('editions').doc(editionId).get()).updateTime!;

    expect(await modifierEffectif(editionId, 12)).toEqual({ effectifConcerne: 12 });

    expect((await etat.base!.collection('editions').doc(editionId).get()).updateTime!.isEqual(avant)).toBe(true);
    expect(await modifications()).toEqual([]);
    expect((await resultatsEdition(editionId)).effectif).toEqual({
      courant: 12,
      ouverture: 12,
      historique: [],
      incoherent: false,
    });
  });

  it('refuse un brouillon et une édition close, sans rien écrire', async () => {
    const { editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    const brouillon = await rejet(modifierEffectif(editionId, 20));
    expect(brouillon).toBeInstanceOf(ErreurEtat);
    expect((brouillon as Error).message).toMatch(/brouillon/);

    await ouvrir(editionId);
    await cloreEdition(editionId);
    const close = await rejet(modifierEffectif(editionId, 20));
    expect(close).toBeInstanceOf(ErreurEtat);
    expect((close as Error).message).toMatch(/figé/);

    expect(await effectifEnBase(editionId)).toBe(12);
    expect(await modifications()).toEqual([]);
  });

  it('refuse 0, un négatif et un non-entier (422), une valeur qui n’est pas un nombre (400), sans rien écrire', async () => {
    const { editionId } = await editionOuverte();
    for (const valeur of [0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const refus = await rejet(modifierEffectif(editionId, valeur));
      expect(refus, String(valeur)).toBeInstanceOf(ErreurValidation);
      expect((refus as InstanceType<typeof ErreurValidation>).problemes).toEqual([
        {
          champ: 'effectifConcerne',
          message:
            "L'effectif concerné est un nombre entier d'au moins 1 : celui des salariés à qui s'adresse le questionnaire.",
        },
      ]);
    }
    for (const valeur of ['12', null, undefined, [12], { effectif: 12 }]) {
      expect(await rejet(modifierEffectif(editionId, valeur)), JSON.stringify(valeur)).toBeInstanceOf(ErreurRequete);
    }
    expect(await rejet(modifierEffectif('a/b', 12))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(modifierEffectif('absente', 12))).toBeInstanceOf(ErreurIntrouvable);
    expect(await effectifEnBase(editionId)).toBe(12);
    expect(await modifications()).toEqual([]);
  });
});

/* ------------------------------------------------- les destinataires du rapport d'état (§13.8) */

describe('Les destinataires du rapport d’état, réglés dans l’espace qualité (§13.8)', () => {
  const journal = async () =>
    (await etat.base!.collection('journalAudit').where('action', '==', 'destinatairesRapport').get()).docs.map(
      (entree) => entree.data(),
    );
  const enBase = async (questionnaireId: string) =>
    (await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('destinatairesRapport') as unknown;

  it('une modification : normalisée, écrite, journalisée (qui, quand, ancien, nouveau), et exposée avec son historique', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    const avant = Date.now();

    expect(
      await modifierDestinatairesRapport(questionnaireId, [
        ' Justine@Medere.fr ',
        'direction@medere.fr',
        'JUSTINE@medere.fr',
      ]),
    ).toEqual({ destinatairesRapport: ['justine@medere.fr', 'direction@medere.fr'] });

    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr', 'direction@medere.fr']);
    const [entree, ...autres] = await journal();
    expect(autres).toEqual([]);
    expect(entree).toEqual({
      action: 'destinatairesRapport',
      questionnaireId,
      par: 'justine@medere.fr',
      le: expect.any(Timestamp),
      details: { ancien: ['justine@medere.fr'], nouveau: ['justine@medere.fr', 'direction@medere.fr'] },
    });
    const leMs = (entree!.le as Timestamp).toMillis();
    expect(leMs).toBeGreaterThanOrEqual(avant - 1_000);
    expect(leMs).toBeLessThanOrEqual(Date.now() + 1_000);

    await modifierDestinatairesRapport(questionnaireId, ['direction@medere.fr']);
    const [resume] = await listerQuestionnaires();
    expect(resume).toMatchObject({
      destinatairesRapport: ['direction@medere.fr'],
      historiqueDestinataires: [
        {
          par: 'justine@medere.fr',
          leMs,
          ancien: ['justine@medere.fr'],
          nouveau: ['justine@medere.fr', 'direction@medere.fr'],
        },
        {
          par: 'justine@medere.fr',
          leMs: expect.any(Number),
          ancien: ['justine@medere.fr', 'direction@medere.fr'],
          nouveau: ['direction@medere.fr'],
        },
      ],
    });
  });

  it('la même liste, à la casse, aux espaces, aux doublons ou à l’ordre près, n’écrit rien et ne journalise rien', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    await modifierDestinatairesRapport(questionnaireId, ['justine@medere.fr', 'direction@medere.fr']);
    const reference = etat.base!.collection('questionnaires').doc(questionnaireId);
    const avant = (await reference.get()).updateTime!;

    expect(
      await modifierDestinatairesRapport(questionnaireId, ['DIRECTION@medere.fr ', 'justine@medere.fr', 'justine@medere.fr']),
    ).toEqual({ destinatairesRapport: ['justine@medere.fr', 'direction@medere.fr'] });

    expect((await reference.get()).updateTime!.isEqual(avant)).toBe(true);
    expect(await journal()).toHaveLength(1);
  });

  it('refuse, fail-closed, une adresse hors domaine, mal formée ou vide, et une liste vide : 422, rien d’écrit', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    const cas: [unknown[], string][] = [
      [
        ['justine@medere.fr', 'x@gmail.com'],
        'L\'adresse « x@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées.',
      ],
      [
        ['justine@medere.fr', 'harry medere.fr'],
        'L\'adresse « harry medere.fr » est refusée : seules les adresses du domaine medere.fr sont acceptées.',
      ],
      [
        ['justine@medere.fr', 'x@medere.fr.gmail.com'],
        'L\'adresse « x@medere.fr.gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées.',
      ],
      [['justine@medere.fr', '  '], 'Une adresse est vide. Seules les adresses du domaine medere.fr sont acceptées.'],
      [[], "Le rapport d'état doit partir à au moins une adresse du domaine medere.fr."],
    ];
    for (const [adresses, message] of cas) {
      const refus = await rejet(modifierDestinatairesRapport(questionnaireId, adresses));
      expect(refus, JSON.stringify(adresses)).toBeInstanceOf(ErreurValidation);
      expect((refus as InstanceType<typeof ErreurValidation>).statut).toBe(422);
      expect((refus as InstanceType<typeof ErreurValidation>).problemes).toEqual([
        { champ: 'destinatairesRapport', message },
      ]);
    }
    for (const adresses of ['justine@medere.fr', null, undefined, [42], { adresses: [] }]) {
      expect(await rejet(modifierDestinatairesRapport(questionnaireId, adresses)), JSON.stringify(adresses)).toBeInstanceOf(
        ErreurRequete,
      );
    }
    expect(await rejet(modifierDestinatairesRapport('a/b', ['justine@medere.fr']))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(modifierDestinatairesRapport('absent', ['justine@medere.fr']))).toBeInstanceOf(ErreurIntrouvable);

    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr']);
    expect(await journal()).toEqual([]);
  });

  it('la graine tirée de QUALITE_EMAILS est normalisée comme une modification : casse, espaces, doublons', async () => {
    etat.qualiteEmails = [' Justine@medere.fr', 'justine@medere.fr', 'harry@medere.fr'];
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr', 'harry@medere.fr']);
  });

  it('une QUALITE_EMAILS invalide fait échouer la création sans rien écrire : un motif fixe à l’écran, le détail aux journaux', async () => {
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const qualiteEmails of [['justine@medere.fr', 'x@gmail.com'], ['x y@medere.fr'], ['@medere.fr']]) {
        etat.qualiteEmails = qualiteEmails;
        bruit.mockClear();
        const refus = await rejet(creerQuestionnaire('Hygiène des mains'));
        expect(refus, JSON.stringify(qualiteEmails)).toBeInstanceOf(ErreurEtat);
        // Le motif s'affiche devant la qualité : ni variable, ni adresse.
        expect((refus as Error).message).toBe(MESSAGE_GRAINE_REFUSEE);
        expect((refus as Error).message).not.toMatch(/QUALITE_EMAILS|@|gmail/);
        // Le détail, pour qui corrige la configuration.
        expect(bruit).toHaveBeenCalledWith(expect.stringContaining('Corrigez QUALITE_EMAILS dans la configuration du serveur.'));
      }
    } finally {
      bruit.mockRestore();
    }
    expect((await etat.base!.collection('questionnaires').get()).size).toBe(0);
    expect((await etat.base!.collection('editions').get()).size).toBe(0);
  });

  it("['a','a'] puis ['a','b'] : une vraie modification, écrite et journalisée — les listes se comparent comme des ensembles", async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    // Un doublon en base, posé par un autre chemin que l'outil (aucun n'en écrit plus).
    await etat.base!
      .collection('questionnaires')
      .doc(questionnaireId)
      .update({ destinatairesRapport: ['justine@medere.fr', 'justine@medere.fr'] });

    expect(await modifierDestinatairesRapport(questionnaireId, ['justine@medere.fr', 'harry@medere.fr'])).toEqual({
      destinatairesRapport: ['justine@medere.fr', 'harry@medere.fr'],
    });
    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr', 'harry@medere.fr']);
    expect((await journal()).map((entree) => entree.details)).toEqual([
      { ancien: ['justine@medere.fr', 'justine@medere.fr'], nouveau: ['justine@medere.fr', 'harry@medere.fr'] },
    ]);

    // Et la même liste à un doublon près n'écrit rien : ['a','b'] en base, ['a','b','a'] saisi.
    expect(
      await modifierDestinatairesRapport(questionnaireId, ['justine@medere.fr', 'harry@medere.fr', 'justine@medere.fr']),
    ).toEqual({ destinatairesRapport: ['justine@medere.fr', 'harry@medere.fr'] });
    expect(await journal()).toHaveLength(1);
  });

  it('refuse une adresse qui porte un caractère invisible ou de contrôle : 422, rien d’écrit', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    const invisibles = [
      'harry\u200b@medere.fr',
      'harry\u0000@medere.fr',
      'harry\u2060@medere.fr',
      'har\ufeffry@medere.fr', // en tête, `trim()` l'ôterait comme un espace
      'har\x07ry@medere.fr',
      'harry\x7f@medere.fr',
    ];
    for (const adresse of invisibles) {
      const refus = await rejet(modifierDestinatairesRapport(questionnaireId, [adresse]));
      expect(refus, JSON.stringify(adresse)).toBeInstanceOf(ErreurValidation);
      expect((refus as InstanceType<typeof ErreurValidation>).problemes[0]!.message).toContain(
        'seules les adresses du domaine medere.fr sont acceptées',
      );
    }
    expect(await enBase(questionnaireId)).toEqual(['justine@medere.fr']);
    expect(await journal()).toEqual([]);
  });

  it('un champ illisible ne fait pas tomber la liste : signalé (null), les autres s’affichent ; une modification le répare', async () => {
    const { questionnaireId: abime } = await creerQuestionnaire('Hygiène des mains');
    const { questionnaireId: sain } = await creerQuestionnaire('Gestes et postures');
    await etat.base!.collection('questionnaires').doc(abime).update({ destinatairesRapport: 'justine@medere.fr' });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const parId = new Map((await listerQuestionnaires()).map((resume) => [resume.id, resume]));
      expect(parId.get(abime)?.destinatairesRapport).toBeNull();
      expect(parId.get(sain)?.destinatairesRapport).toEqual(['justine@medere.fr']);
      expect(bruit).toHaveBeenCalledWith(`Questionnaire ${abime} : destinatairesRapport illisible.`);
    } finally {
      bruit.mockRestore();
    }

    expect(await modifierDestinatairesRapport(abime, ['harry@medere.fr'])).toEqual({
      destinatairesRapport: ['harry@medere.fr'],
    });
    expect((await journal())[0]?.details).toEqual({ ancien: null, nouveau: ['harry@medere.fr'] });
    const [resume] = (await listerQuestionnaires()).filter((q) => q.id === abime);
    expect(resume?.destinatairesRapport).toEqual(['harry@medere.fr']);
    expect(resume?.historiqueDestinataires).toEqual([
      { par: 'justine@medere.fr', leMs: expect.any(Number), ancien: null, nouveau: ['harry@medere.fr'] },
    ]);
  });

  it('une entrée de journal illisible est sautée et journalisée : le reste de l’historique reste lisible', async () => {
    const { questionnaireId: abime } = await creerQuestionnaire('Hygiène des mains');
    const { questionnaireId: sain } = await creerQuestionnaire('Gestes et postures');
    await modifierDestinatairesRapport(abime, ['harry@medere.fr']);
    await modifierDestinatairesRapport(sain, ['harry@medere.fr']);
    const illisible = await etat.base!
      .collection('journalAudit')
      .add({ action: 'destinatairesRapport', questionnaireId: abime, par: 'justine@medere.fr', details: { nouveau: 'x' } });
    // Une modification postérieure à l'entrée abîmée : elle ne doit pas disparaître avec elle.
    await modifierDestinatairesRapport(abime, ['noemie@medere.fr']);
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const parId = new Map((await listerQuestionnaires()).map((resume) => [resume.id, resume]));
      expect(parId.get(abime)?.historiqueDestinataires.map((modification) => modification.nouveau)).toEqual([
        ['harry@medere.fr'],
        ['noemie@medere.fr'],
      ]);
      expect(parId.get(abime)?.destinatairesRapport).toEqual(['noemie@medere.fr']);
      expect(parId.get(sain)?.historiqueDestinataires).toHaveLength(1);
      expect(bruit).toHaveBeenCalledWith(
        `Entrée de journal ${illisible.id} illisible : sautée dans l'historique des destinataires de ${abime}.`,
      );
    } finally {
      bruit.mockRestore();
    }
  });

  it('un questionnaire sans le champ se lit comme QUALITE_EMAILS, et sa première modification le journalise ainsi', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    const reference = etat.base!.collection('questionnaires').doc(questionnaireId);
    await reference.update({ destinatairesRapport: FieldValue.delete() });

    expect((await listerQuestionnaires())[0]?.destinatairesRapport).toEqual(['justine@medere.fr']);
    await modifierDestinatairesRapport(questionnaireId, ['harry@medere.fr']);
    expect((await journal())[0]?.details).toEqual({ ancien: ['justine@medere.fr'], nouveau: ['harry@medere.fr'] });
  });
});

/* ------------------------------------------------- le rapport final récupérable (§13.9) */

describe('Le rapport final, produit après coup (§13.9)', () => {
  /**
   * Une édition close dont le rapport n'a pas pu s'établir : une tentative
   * terminée sans résultat lisible, posée sous l'uid `uid-secret-42`. Alice a
   * réussi ; la tentative illisible, une fois réparée, est un échec d'hier.
   */
  async function closeSansRapport(): Promise<{ editionId: string; questionnaireId: string; empreinte: string }> {
    const ouverte = await editionOuverte();
    const { editionId, empreinte } = ouverte;
    await poserTentative(editionId, 'alice', 1, { nom: 'Alice', ...terminee(empreinte, Date.now() - 2 * JOUR_MS, true) });
    await poserTentative(editionId, 'uid-secret-42', 1, {
      nom: 'Gaëlle Secrète',
      email: 'gaelle.secrete@medere.fr',
      ...terminee(empreinte, Date.now() - JOUR_MS, false),
      reussi: 'peut-être',
    });
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await cloreEdition(editionId)).toEqual({ rapportCloture: null });
    } finally {
      bruit.mockRestore();
    }
    return ouverte;
  }

  const editionEnBase = (editionId: string) => etat.base!.collection('editions').doc(editionId).get();
  const reparer = (editionId: string) =>
    etat.base!.collection('editions').doc(editionId).collection('passations').doc('uid-secret-42_1').update({ reussi: false });

  it('une clôture au rapport illisible pose le marqueur ; les résultats disent le rapport final à produire', async () => {
    const { editionId } = await closeSansRapport();
    expect((await editionEnBase(editionId)).get('rapportClotureEnEchec')).toMatchObject({
      motif: expect.stringMatching(/tentative de l’édition est illisible/),
    });
    // Les résultats ne se lisent pas sur une tentative illisible : réparée, la marque reste.
    await reparer(editionId);
    expect((await resultatsEdition(editionId)).rapportClotureEnEchec).not.toBeNull();
    expect((await resultatsEdition(editionId)).rapportFinal).toEqual({
      envoiId: `${editionId}_rapport_cloture`,
      existe: false,
      statut: null,
      envoyeLeMs: null,
      definitif: false,
      aProduire: true,
    });
  });

  it('la donnée réparée : l’envoi est créé aux chiffres de la clôture, le marqueur retiré, le geste journalisé', async () => {
    const { editionId, questionnaireId, empreinte } = await closeSansRapport();
    await reparer(editionId);

    expect(await produireRapportFinal(editionId)).toEqual({ rapportCloture: `${editionId}_rapport_cloture` });

    const enBase = await editionEnBase(editionId);
    const closeLe = enBase.get('closeLe') as Timestamp;
    expect(enBase.get('rapportClotureEnEchec')).toBeUndefined();
    const rapport = (await rapportDeCloture(editionId)).data()!;
    expect(rapport).toMatchObject({
      editionId,
      questionnaireId,
      type: 'rapport',
      moment: 'cloture',
      statut: 'aEnvoyer',
      tentatives: 0,
      // Le jour du constat : celui de la clôture, pas celui où le rapport est produit.
      jour: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(closeLe.toDate()),
      // Alice réussit ; l'échec d'hier est en rattrapage, dans son délai à la clôture.
      chiffres: {
        concernes: 12,
        termines: 2,
        pourcentageTermines: 17,
        reussisPremierPassage: 1,
        enRattrapage: 1,
        delaiDepasse: 0,
        pasCommence: 10,
      },
    });
    for (const trace of ['uid-secret-42', 'Gaëlle', 'Secrète', 'gaelle', 'Alice', '@medere.fr']) {
      expect(`${String(rapport.objet)}\n${String(rapport.corps)}`, trace).not.toContain(trace);
    }

    const [geste] = (await journal()).filter((entree) => entree.action === 'rapportFinal');
    expect(geste).toEqual({
      action: 'rapportFinal',
      questionnaireId,
      editionId,
      par: 'justine@medere.fr',
      le: expect.any(Timestamp),
      empreinte,
      details: { envoiId: `${editionId}_rapport_cloture` },
    });

    const resultats = await resultatsEdition(editionId);
    expect(resultats.rapportClotureEnEchec).toBeNull();
    expect(resultats.rapportFinal).toEqual({
      envoiId: `${editionId}_rapport_cloture`,
      existe: true,
      statut: 'aEnvoyer',
      envoyeLeMs: null,
      definitif: false,
      aProduire: false,
    });
    expect(resultats.rapports.map((entree) => entree.envoiId)).toEqual([`${editionId}_rapport_cloture`]);
  });

  it('une échéance juste après l’instant de la clôture : le rapport final retrouve exactement ses chiffres', async () => {
    const { editionId, empreinte } = await editionOuverte();
    // Bruno a échoué il y a un peu plus de quinze jours : son échéance est
    // passée de dix secondes. La clôture est datée d'une milliseconde avant elle.
    const finBruno = ajouterJoursParis(Date.now(), -15) - 10_000;
    const echeance = quinzeJoursApres(finBruno);
    await poserTentative(editionId, 'bruno', 1, { nom: 'Bruno', ...terminee(empreinte, finBruno, false) });
    // Emma a une tentative en cours : la clôture l'interrompt, au même instant.
    await poserTentative(editionId, 'emma', 1, { nom: 'Emma', ...EN_COURS });
    const clotureMs = echeance - 1;

    const horloge = vi.spyOn(Date, 'now').mockReturnValue(clotureMs);
    try {
      await cloreEdition(editionId);
    } finally {
      horloge.mockRestore();
    }
    const aLaCloture = (await rapportDeCloture(editionId)).get('chiffres') as Record<string, number>;
    // À l'instant de la clôture, Bruno est dans son délai.
    expect(aLaCloture).toMatchObject({ enRattrapage: 1, delaiDepasse: 0 });

    await etat.base!.collection('envois').doc(`${editionId}_rapport_cloture`).delete();
    await produireRapportFinal(editionId);

    // Les chiffres d'abord : produits après coup, ils sont ceux de la clôture.
    expect((await rapportDeCloture(editionId)).get('chiffres')).toEqual(aLaCloture);
    // Un seul instant : celui du calcul, posé sur `closeLe`, l'interruption et le journal.
    const enBase = await etat.base!.collection('editions').doc(editionId).get();
    expect((enBase.get('closeLe') as Timestamp).toMillis()).toBe(clotureMs);
    const [cloture] = (await journal()).filter((entree) => entree.action === 'cloture');
    expect((cloture?.le as Timestamp).toMillis()).toBe(clotureMs);
    expect(((await tentativeEnBase(editionId, 'emma', 1)).get('interrompueLe') as Timestamp).toMillis()).toBe(clotureMs);
  });

  it('un second appel est refusé (409) : le rapport final existe déjà, et rien ne change', async () => {
    const { editionId } = await closeSansRapport();
    await reparer(editionId);
    await produireRapportFinal(editionId);
    const avant = (await rapportDeCloture(editionId)).updateTime!;

    const refus = await rejet(produireRapportFinal(editionId));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as InstanceType<typeof ErreurEtat>).statut).toBe(409);
    expect((refus as Error).message).toMatch(/^Le rapport final existe déjà/);
    expect((await rapportDeCloture(editionId)).updateTime!.isEqual(avant)).toBe(true);
    expect((await journal()).filter((entree) => entree.action === 'rapportFinal')).toHaveLength(1);
  });

  it('une clôture qui avait son rapport : 409 aussi', async () => {
    const { editionId } = await editionOuverte();
    await cloreEdition(editionId);
    expect((await rejet(produireRapportFinal(editionId))) as Error).toMatchObject({
      message: expect.stringMatching(/^Le rapport final existe déjà/),
    });
  });

  it('refuse une édition ouverte, un brouillon et une édition absente, sans rien écrire', async () => {
    const { editionId } = await editionOuverte();
    const ouverte = await rejet(produireRapportFinal(editionId));
    expect(ouverte).toBeInstanceOf(ErreurEtat);
    expect((ouverte as Error).message).toMatch(/encore ouverte/);
    expect((await resultatsEdition(editionId)).rapportFinal.aProduire).toBe(false);

    const brouillon = await creerQuestionnaire('Autre');
    expect(await rejet(produireRapportFinal(brouillon.editionId))).toBeInstanceOf(ErreurEtat);
    expect(await rejet(produireRapportFinal('absente'))).toBeInstanceOf(ErreurIntrouvable);
    expect((await rapportDeCloture(editionId)).exists).toBe(false);
    expect((await journal()).filter((entree) => entree.action === 'rapportFinal')).toEqual([]);
  });

  it('des données encore illisibles : un refus sans aucun nom, rien d’écrit, le marqueur reste', async () => {
    const { editionId } = await closeSansRapport();
    const marqueur = (await editionEnBase(editionId)).get('rapportClotureEnEchec') as unknown;
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    let refus: unknown;
    try {
      refus = await rejet(produireRapportFinal(editionId));
      // La cause, qui porte le chemin de la tentative, va aux journaux seulement.
      expect(bruit).toHaveBeenCalledWith(
        `Rapport final de l'édition ${editionId} non produit`,
        expect.objectContaining({ name: 'RapportIllisible' }),
      );
    } finally {
      bruit.mockRestore();
    }
    expect(refus).toBeInstanceOf(ErreurEtat);
    const message = (refus as Error).message;
    expect(message).toMatch(/^Le rapport final ne peut toujours pas être établi\. Une tentative/);
    for (const trace of ['uid-secret-42', 'secret', 'Gaëlle', 'Secrète', '@medere.fr']) expect(message).not.toContain(trace);
    expect((await rapportDeCloture(editionId)).exists).toBe(false);
    expect((await editionEnBase(editionId)).get('rapportClotureEnEchec')).toEqual(marqueur);
    expect((await journal()).filter((entree) => entree.action === 'rapportFinal')).toEqual([]);
  });
});

/** Le suivi d'un salarié tel qu'il est en base, ou `undefined`. */
async function suiviEnBase(editionId: string, uid: string) {
  return (await etat.base!.collection('editions').doc(editionId).collection('suivis').doc(uid).get()).data();
}

describe('L’échange avec Vanessa (§13.4)', () => {
  it('cocher pose la date et l’auteur, et s’inscrit au journal ; les résultats le montrent', async () => {
    const { editionId, questionnaireId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'carla', terminee(empreinte, T0, false));

    const rendu = await marquerEchange(editionId, 'carla', true);

    const suivi = await suiviEnBase(editionId, 'carla');
    expect(suivi).toEqual({ echangeFaitLe: expect.any(Timestamp), echangePar: 'justine@medere.fr' });
    // L'état écrit, horodatage du serveur compris, est celui que l'écran reçoit.
    expect(rendu).toEqual({
      echangeFaitLe: (suivi?.echangeFaitLe as Timestamp).toMillis(),
      echangePar: 'justine@medere.fr',
    });
    const entrees = (await journal()).filter((entree) => entree.action === 'echange');
    expect(entrees).toEqual([
      {
        action: 'echange',
        questionnaireId,
        editionId,
        par: 'justine@medere.fr',
        le: expect.any(Timestamp),
        empreinte,
        details: { uid: 'carla', fait: true },
      },
    ]);

    const [carla] = (await resultatsEdition(editionId)).salaries;
    expect(carla?.echange).toEqual({
      faitLeMs: (suivi?.echangeFaitLe as Timestamp).toMillis(),
      par: 'justine@medere.fr',
    });
  });

  it('décocher remet les deux champs à null, et s’inscrit aussi au journal', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'carla', terminee(empreinte, T0, false));
    await marquerEchange(editionId, 'carla', true);

    expect(await marquerEchange(editionId, 'carla', false)).toEqual({ echangeFaitLe: null, echangePar: null });

    expect(await suiviEnBase(editionId, 'carla')).toEqual({ echangeFaitLe: null, echangePar: null });
    const gestes = (await journal())
      .filter((entree) => entree.action === 'echange')
      .sort((a, b) => (a.le as Timestamp).toMillis() - (b.le as Timestamp).toMillis())
      .map((entree) => entree.details);
    expect(gestes).toEqual([
      { uid: 'carla', fait: true },
      { uid: 'carla', fait: false },
    ]);
    const [carla] = (await resultatsEdition(editionId)).salaries;
    expect(carla).toMatchObject({ echange: null, echangeOffert: true });
  });

  it('redemander l’état déjà en place n’écrit rien et ne journalise rien, mais rend qui a coché, et quand', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'carla', terminee(empreinte, T0, false));

    // Décocher une case jamais cochée : rien.
    expect(await marquerEchange(editionId, 'carla', false)).toEqual({ echangeFaitLe: null, echangePar: null });
    expect(await suiviEnBase(editionId, 'carla')).toBeUndefined();

    await marquerEchange(editionId, 'carla', true);
    const premier = await suiviEnBase(editionId, 'carla');
    // Un second « cocher », depuis un onglet périmé, apprend qui l'avait fait, et quand.
    expect(await marquerEchange(editionId, 'carla', true)).toEqual({
      echangeFaitLe: (premier?.echangeFaitLe as Timestamp).toMillis(),
      echangePar: 'justine@medere.fr',
    });

    expect(await suiviEnBase(editionId, 'carla')).toEqual(premier);
    expect((await journal()).filter((entree) => entree.action === 'echange')).toHaveLength(1);
  });

  it('se coche aussi sur une édition close, et après une réussite qui a suivi l’échec', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'bruno', 1, terminee(empreinte, T0, false));
    await poserTentative(editionId, 'bruno', 2, terminee(empreinte, T0 + JOUR_MS, true));
    await cloreEdition(editionId);

    await marquerEchange(editionId, 'bruno', true);

    expect(await suiviEnBase(editionId, 'bruno')).toMatchObject({ echangePar: 'justine@medere.fr' });
  });

  it('refuse un salarié sans tentative échouée, sans rien écrire', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'alice', terminee(empreinte, T0, true));
    await poserPassation(editionId, 'emma', EN_COURS);

    for (const uid of ['alice', 'emma', 'inconnu']) {
      const erreur = await rejet(marquerEchange(editionId, uid, true));
      expect(erreur, uid).toBeInstanceOf(ErreurEtat);
      expect(erreur, uid).toMatchObject({ statut: 409 });
      expect(await suiviEnBase(editionId, uid)).toBeUndefined();
    }
    expect((await journal()).filter((entree) => entree.action === 'echange')).toEqual([]);
  });

  it('refuse une requête mal formée, un identifiant impossible, une édition inconnue', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'carla', terminee(empreinte, T0, false));

    for (const fait of [undefined, 'oui', 1, null]) {
      expect(await rejet(marquerEchange(editionId, 'carla', fait))).toBeInstanceOf(ErreurRequete);
    }
    const impossible = await rejet(marquerEchange(editionId, 'carla/x', true));
    expect(impossible).toBeInstanceOf(ErreurIntrouvable);
    // Il dit que l'identifiant est introuvable, pas « aucune tentative » : c'est le cas du 409.
    expect((impossible as Error).message).toMatch(/introuvable/);
    expect((impossible as Error).message).not.toMatch(/tentative/);
    expect(await rejet(marquerEchange('a/b', 'carla', true))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(marquerEchange('inconnue', 'carla', true))).toBeInstanceOf(ErreurIntrouvable);
    expect(await suiviEnBase(editionId, 'carla')).toBeUndefined();
    expect((await journal()).filter((entree) => entree.action === 'echange')).toEqual([]);
  });
});

describe('L’export CSV, une ligne par tentative', () => {
  it('numérote chaque tentative et porte l’état, l’échéance et l’échange du salarié', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'bruno', 1, { nom: 'Bruno', ...terminee(empreinte, T0, false) });
    await poserTentative(editionId, 'bruno', 2, { nom: 'Bruno', ...terminee(empreinte, T0 + JOUR_MS, true) });
    await marquerEchange(editionId, 'bruno', true);
    const faitLeMs = ((await suiviEnBase(editionId, 'bruno'))?.echangeFaitLe as Timestamp).toMillis();

    const { contenu } = await exporterCsv(editionId);
    const rangees = contenu
      .slice(1) // le BOM
      .split('\r\n')
      .filter((rangee) => rangee !== '')
      .slice(1) // la ligne de provenance, avant les en-têtes
      .map((rangee) => rangee.split(';'));

    expect(rangees[0]?.slice(11)).toEqual([
      'État du salarié',
      'Échecs',
      'Réussites',
      'Tentatives non terminées',
      'Échéance',
      'Échange fait le',
      'Échange par',
      'Rappel',
      'Interrompue le',
    ]);
    expect(rangees[0]?.[8]).toBe('Plan remis');
    // Le plan remis suit l'issue de chaque tentative (§13.11).
    expect(rangees.slice(1).map((rangee) => [rangee[0], rangee[2], rangee[3], rangee[7], rangee[8]])).toEqual([
      ['Bruno', '1', 'Terminée', 'Non', 'Consolidation'],
      ['Bruno', '2', 'Terminée', 'Oui', 'Réussite'],
    ]);
    // Ce qui vaut pour le salarié se répète sur chacune de ses lignes.
    for (const rangee of rangees.slice(1)) {
      expect(rangee.slice(11)).toEqual([
        'Réussi',
        '1',
        '1',
        '0',
        '',
        dateParisCourte(faitLeMs),
        'justine@medere.fr',
        '',
        '',
      ]);
    }
    const exports = (await journal()).filter((entree) => entree.action === 'export');
    expect(exports[0]?.details).toMatchObject({ format: 'csv', lignes: 2, salaries: 1 });
  });

  it('porte l’échéance d’un rattrapage attendu', async () => {
    const { editionId, empreinte } = await editionOuverte();
    const fin = Date.now() - JOUR_MS;
    await poserPassation(editionId, 'carla', terminee(empreinte, fin, false));

    const { contenu } = await exporterCsv(editionId);

    expect(contenu).toContain(`;Rattrapage attendu;1;0;0;${dateParisCourte(quinzeJoursApres(fin))};;;;\r\n`);
  });

  it('porte le rappel de chaque tentative sur sa ligne ; le résumé du salarié, celui de son dernier échec', async () => {
    const { editionId, empreinte } = await editionOuverte();
    // Carla : rappel parti. David : rappel en échec définitif. Bruno : un rappel
    // parti pour son premier échec, aucun encore pour le second.
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, T0, false) });
    await poserTentative(editionId, 'david', 1, { nom: 'David', ...terminee(empreinte, T0, false) });
    await poserTentative(editionId, 'bruno', 1, { nom: 'Bruno', ...terminee(empreinte, T0, false) });
    await poserTentative(editionId, 'bruno', 2, { nom: 'Bruno', ...terminee(empreinte, T0 + JOUR_MS, false) });
    await poserRappel(editionId, 'carla', 1, { statut: 'envoye', envoyeLe: Timestamp.fromMillis(T0 + 10 * JOUR_MS) });
    await poserRappel(editionId, 'david', 1, { statut: 'echec', tentatives: 3, derniereErreur: 'Boîte pleine' });
    await poserRappel(editionId, 'bruno', 1, { statut: 'envoye', envoyeLe: Timestamp.fromMillis(T0) });

    const { salaries, passations } = await resultatsEdition(editionId);
    expect(passations.find((ligne) => ligne.uid === 'bruno' && ligne.numero === 1)?.rappel).toMatchObject({
      envoiId: `${editionId}_bruno_1_rappel`,
      statut: 'envoye',
    });
    expect(Object.fromEntries(salaries.map((salarie) => [salarie.uid, salarie.rappel]))).toEqual({
      bruno: null,
      carla: {
        envoiId: `${editionId}_carla_1_rappel`,
        statut: 'envoye',
        envoyeLeMs: T0 + 10 * JOUR_MS,
        definitif: false,
        natureErreur: null,
        motifCaduc: null,
      },
      david: {
        envoiId: `${editionId}_david_1_rappel`,
        statut: 'echec',
        envoyeLeMs: null,
        definitif: true,
        natureErreur: null,
        motifCaduc: null,
      },
    });

    const { contenu } = await exporterCsv(editionId);
    const rangees = contenu
      .slice(1)
      .split('\r\n')
      .filter((rangee) => rangee !== '')
      .slice(1) // la ligne de provenance, avant les en-têtes
      .map((rangee) => rangee.split(';'));
    expect(rangees[0]?.[18]).toBe('Rappel');
    expect(Object.fromEntries(rangees.slice(1).map((rangee) => [`${rangee[0]}_${rangee[2]}`, rangee[18]]))).toEqual({
      // Le rappel parti reste dans l'export, sur la ligne de sa tentative.
      Bruno_1: `Envoyé le ${dateParisCourte(T0)}`,
      Bruno_2: '',
      Carla_1: `Envoyé le ${dateParisCourte(T0 + 10 * JOUR_MS)}`,
      David_1: 'En échec',
    });
    // Un rappel n'est pas un mail de fin : la colonne Mail de ces lignes n'en dit rien.
    expect(rangees.slice(1).every((rangee) => rangee[9] === '')).toBe(true);
  });
});

describe('Les résultats : plans remis, motif d’un rappel caduc, salariés qui n’ont pas commencé (§13.11)', () => {
  it('rend le motif d’un rappel caduc, sans nom, et `null` sur tout autre rappel', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'carla', 1, { nom: 'Carla', ...terminee(empreinte, T0, false) });
    await poserTentative(editionId, 'emma', 1, { nom: 'Emma', ...terminee(empreinte, T0, false) });
    await poserRappel(editionId, 'carla', 1, {
      statut: 'caduc',
      motifCaduc: 'Le salarié a réussi le questionnaire depuis.',
      caducLe: Timestamp.fromMillis(T0 + JOUR_MS),
    });
    await poserRappel(editionId, 'emma', 1, { statut: 'aEnvoyer' });

    const { salaries, passations } = await resultatsEdition(editionId);
    const rappelDe = (uid: string) => passations.find((ligne) => ligne.uid === uid)?.rappel;
    expect(rappelDe('carla')).toEqual({
      envoiId: `${editionId}_carla_1_rappel`,
      statut: 'caduc',
      envoyeLeMs: null,
      definitif: false,
      natureErreur: null,
      motifCaduc: 'Le salarié a réussi le questionnaire depuis.',
    });
    expect(salaries.find((salarie) => salarie.uid === 'carla')?.rappel?.motifCaduc).toBe(
      'Le salarié a réussi le questionnaire depuis.',
    );
    expect(rappelDe('emma')?.motifCaduc).toBeNull();
  });

  it('compte ceux qui n’ont pas commencé sur l’effectif courant, comme le rapport d’état, borné à zéro', async () => {
    // L'effectif d'ouverture vaut 12 (`contenuComplet`).
    const { editionId, empreinte } = await editionOuverte();
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte });
    await poserPassation(editionId, 'bob', { ...EN_COURS });
    expect((await resultatsEdition(editionId)).compteurs.pasCommence).toBe(10);

    await modifierEffectif(editionId, 2);
    expect((await resultatsEdition(editionId)).compteurs.pasCommence).toBe(0);
    await modifierEffectif(editionId, 1);
    expect((await resultatsEdition(editionId)).compteurs.pasCommence).toBe(0);
  });

  it('de bout en bout : une réussite et un échec par `terminer`, `planRemis` en base et la colonne de l’export', async () => {
    const { editionId } = await editionOuverte();
    const avant = etat.salarie;
    try {
      etat.salarie = { uid: 'anne', email: 'anne@medere.fr', nom: 'Anne Martin' };
      await commencer(editionId);
      await repondre(editionId, 'q1', ['f']);
      await repondre(editionId, 'q2', ['a', 'b']);
      const reussite = await terminer(editionId);
      etat.salarie = { uid: 'bob', email: 'bob@medere.fr', nom: 'Bob Petit' };
      await commencer(editionId);
      const echec = await terminer(editionId);

      expect(reussite).toMatchObject({ reussi: true, plan: { nature: 'reussite' } });
      expect(echec).toMatchObject({ reussi: false, plan: { nature: 'consolidation' } });
      expect((await tentativeEnBase(editionId, 'anne', 1)).get('planRemis')).toBe('reussite');
      expect((await tentativeEnBase(editionId, 'bob', 1)).get('planRemis')).toBe('consolidation');
    } finally {
      etat.salarie = avant;
    }

    const resultats = await resultatsEdition(editionId);
    expect(resultats.compteurs.plansRemis).toEqual({ reussite: 1, consolidation: 1 });
    const { contenu } = await exporterCsv(editionId);
    const rangees = contenu
      .slice(1)
      .split('\r\n')
      .filter((rangee) => rangee !== '')
      .slice(1) // la ligne de provenance, avant les en-têtes
      .map((rangee) => rangee.split(';'));
    expect(rangees[0]?.[8]).toBe('Plan remis');
    expect(Object.fromEntries(rangees.slice(1).map((rangee) => [rangee[1], [rangee[7], rangee[8]]]))).toEqual({
      'anne@medere.fr': ['Oui', 'Réussite'],
      'bob@medere.fr': ['Non', 'Consolidation'],
    });
  });

  it('une tentative terminée dont le plan remis ne suit pas l’issue est une panne, pas une ligne', async () => {
    const { editionId, empreinte } = await editionOuverte();
    // Corrompue exprès : une réussite qui porterait le plan de consolidation. Seule surcharge du score à la main.
    await poserPassation(editionId, 'anne', { empreinteEdition: empreinte, planRemis: 'consolidation' });
    expect(await rejet(resultatsEdition(editionId))).toMatchObject({
      message: expect.stringMatching(/plan remis consolidation/),
    });
  });
});

describe('L’attestation, par tentative', () => {
  it('rend chaque tentative avec son numéro, et dit qu’une ligne est une tentative', async () => {
    const { editionId, empreinte } = await editionOuverte();
    await poserTentative(editionId, 'bruno', 1, terminee(empreinte, T0, false));
    await poserTentative(editionId, 'bruno', 2, terminee(empreinte, T0 + JOUR_MS, true));

    const attestation = await donneesAttestation(editionId);

    expect(attestation.passations.map((ligne) => ligne.numero)).toEqual([1, 2]);
    expect(attestation.empreinteVerifiee).toBe(true);
    expect(attestation.notes).toHaveLength(2);
    expect(attestation.notes.join(' ')).toMatch(/horloge du serveur applicatif/);
    expect(attestation.notes.join(' ')).toMatch(/Chaque ligne est une tentative/);
  });
});

/* ------------------------------------------------- la page d'un questionnaire (B2) */

describe('La page d’un questionnaire (B2)', () => {
  it('rend ses éditions de la plus récente à la plus ancienne, avec leurs dates et les salariés qui les ont terminées', async () => {
    const { questionnaireId, editionId: premiere } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(premiere, contenuComplet(), 1);
    await ouvrir(premiere);
    // uid-a a échoué puis réussi : deux tentatives terminées, **un** salarié.
    await poserTentative(premiere, 'uid-a', 1, terminee('empreinte-de-fixture', T0, false));
    await poserTentative(premiere, 'uid-a', 2, terminee('empreinte-de-fixture', T0 + JOUR_MS, true));
    await poserTentative(premiere, 'uid-b', 1, {});
    await poserTentative(premiere, 'uid-c', 1, EN_COURS);
    await cloreEdition(premiere);
    const { editionId: deuxieme } = await nouvelleEdition(questionnaireId);
    await ouvrir(deuxieme);
    const { editionId: troisieme } = await nouvelleEdition(questionnaireId);
    await modifierDestinatairesRapport(questionnaireId, ['justine@medere.fr', 'harry@medere.fr']);

    const detail = await lireQuestionnaire(questionnaireId);

    expect(detail).toEqual({
      id: questionnaireId,
      titre: 'Hygiène des mains',
      editions: [
        { id: troisieme, numero: 3, statut: 'brouillon', ouverteLeMs: null, closeLeMs: null, salariesAyantTermine: 0 },
        {
          id: deuxieme,
          numero: 2,
          statut: 'ouverte',
          ouverteLeMs: expect.any(Number),
          closeLeMs: null,
          salariesAyantTermine: 0,
        },
        {
          id: premiere,
          numero: 1,
          statut: 'close',
          ouverteLeMs: expect.any(Number),
          closeLeMs: expect.any(Number),
          salariesAyantTermine: 2,
        },
      ],
      destinatairesRapport: ['justine@medere.fr', 'harry@medere.fr'],
      historiqueDestinataires: [
        {
          par: 'justine@medere.fr',
          leMs: expect.any(Number),
          ancien: ['justine@medere.fr'],
          nouveau: ['justine@medere.fr', 'harry@medere.fr'],
        },
      ],
      archive: null,
    });
  });

  it('ne rend que l’historique de ce questionnaire, et le rend vide quand rien n’a changé', async () => {
    const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
    const { questionnaireId: autre } = await creerQuestionnaire('Gestes et postures');
    await modifierDestinatairesRapport(autre, ['harry@medere.fr']);

    expect(await lireQuestionnaire(questionnaireId)).toMatchObject({ historiqueDestinataires: [] });
    expect((await lireQuestionnaire(autre))?.historiqueDestinataires).toHaveLength(1);
  });

  it('dit illisibles des destinataires abîmés en base, et saute une entrée d’historique abîmée, sans tomber', async () => {
    const bruit = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { questionnaireId } = await creerQuestionnaire('Hygiène des mains');
      await modifierDestinatairesRapport(questionnaireId, ['harry@medere.fr']);
      await etat.base!.collection('questionnaires').doc(questionnaireId).update({ destinatairesRapport: 'justine' });
      const illisible = await etat.base!.collection('journalAudit').add({
        action: 'destinatairesRapport',
        questionnaireId,
        par: 'justine@medere.fr',
        details: { ancien: null, nouveau: 42 },
      });

      const detail = await lireQuestionnaire(questionnaireId);
      expect(detail?.destinatairesRapport).toBeNull();
      expect(detail?.historiqueDestinataires.map((modification) => modification.nouveau)).toEqual([
        ['harry@medere.fr'],
      ]);
      expect(bruit).toHaveBeenCalledWith(
        `Entrée de journal ${illisible.id} illisible : sautée dans l'historique des destinataires de ${questionnaireId}.`,
      );
    } finally {
      bruit.mockRestore();
    }
  });

  it('rend null pour un questionnaire inconnu ou un identifiant impossible', async () => {
    expect(await lireQuestionnaire('absent')).toBeNull();
    expect(await lireQuestionnaire('a/b')).toBeNull();
  });
});

describe('Supprimer un questionnaire : seulement si aucune édition n’a jamais été ouverte', () => {
  const compter = async (collection: string) => (await etat.base!.collection(collection).get()).size;
  const existe = async (questionnaireId: string) =>
    (await etat.base!.collection('questionnaires').doc(questionnaireId).get()).exists;
  const suppressionsJournalisees = async () =>
    (await journal()).filter((entree) => entree.action === 'suppressionQuestionnaire');

  async function refusAttendu(questionnaireId: string, ouvertes: number): Promise<void> {
    const refus = await rejet(supprimerQuestionnaire(questionnaireId));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as InstanceType<typeof ErreurEtat>).statut).toBe(409);
    expect((refus as Error).message).toBe(messageSuppressionRefusee(ouvertes));
    // Aucun contournement proposé : ni clore, ni supprimer d'abord.
    expect((refus as Error).message).not.toMatch(/clore|clôtur|d’abord|d'abord|supprimez/i);
    expect(await suppressionsJournalisees()).toEqual([]);
  }

  it('jamais ouvert : le questionnaire et tous ses brouillons disparaissent, et la suppression est journalisée', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    const { editionId: copie } = await nouvelleEdition(questionnaireId);
    const { questionnaireId: voisin } = await creerQuestionnaire('Gestes et postures');

    await supprimerQuestionnaire(questionnaireId);

    expect(await existe(questionnaireId)).toBe(false);
    expect(await lireEdition(editionId)).toBeNull();
    expect(await lireEdition(copie)).toBeNull();
    // Le voisin n'est pas touché.
    expect(await existe(voisin)).toBe(true);
    expect(await compter('editions')).toBe(1);
    expect(await suppressionsJournalisees()).toEqual([
      {
        action: 'suppressionQuestionnaire',
        questionnaireId,
        par: 'justine@medere.fr',
        le: expect.any(Timestamp),
        details: { titre: 'Hygiène des mains', brouillonsSupprimes: 2 },
      },
    ]);
  });

  it('une édition ouverte : refus qui en compte une, et rien n’est supprimé, tentatives comprises', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    await poserTentative(editionId, 'uid-a', 1, {});
    const { editionId: brouillon } = await nouvelleEdition(questionnaireId);

    await refusAttendu(questionnaireId, 1);

    expect(await existe(questionnaireId)).toBe(true);
    expect((await lireEdition(editionId))?.statut).toBe('ouverte');
    expect((await lireEdition(brouillon))?.statut).toBe('brouillon');
    expect((await etat.base!.collection('editions').doc(editionId).collection('passations').get()).size).toBe(1);
  });

  it('une édition close a été ouverte : elle compte', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    await cloreEdition(editionId);
    await nouvelleEdition(questionnaireId);

    await refusAttendu(questionnaireId, 1);
    expect(await compter('editions')).toBe(2);
  });

  it('une close, une ouverte et un brouillon : le refus en compte deux, et nomme ce nombre', async () => {
    const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrir(editionId);
    await cloreEdition(editionId);
    const { editionId: deuxieme } = await nouvelleEdition(questionnaireId);
    await ouvrir(deuxieme);
    await nouvelleEdition(questionnaireId);

    await refusAttendu(questionnaireId, 2);
    expect(messageSuppressionRefusee(2)).toContain('2 de ses éditions ont été ouvertes');
    expect(await compter('editions')).toBe(3);
  });

  it('chaque trace d’ouverture suffit seule : le statut, la date d’ouverture, l’empreinte', async () => {
    // Posées hors de l'outil, une à une : une close ou une ouverte sans date ni
    // empreinte, un brouillon qui en porte une. Chacune compte comme ouverte.
    const traces: Record<string, unknown>[] = [
      { statut: 'close', ouverteLe: null, empreinte: null },
      { statut: 'ouverte', ouverteLe: null, empreinte: null },
      { ouverteLe: Timestamp.fromMillis(T0) },
      { empreinte: 'empreinte-de-fixture' },
    ];
    for (const trace of traces) {
      const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
      await etat.base!.collection('editions').doc(editionId).update(trace);

      await refusAttendu(questionnaireId, 1);
      expect(await existe(questionnaireId), JSON.stringify(trace)).toBe(true);
    }
  });

  it('refuse un questionnaire inconnu et un identifiant impossible (404)', async () => {
    expect(await rejet(supprimerQuestionnaire('absent'))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(supprimerQuestionnaire('a/b'))).toBeInstanceOf(ErreurIntrouvable);
  });

  // Quarante secondes au lieu des vingt de la configuration : sur l'émulateur de cette machine, les quatre
  // tours de transactions concurrentes ont pris 12,3, 18,2 et 20,3 s (3 décembre 2026) — vingt ne laissaient
  // aucune marge. C'est le chronomètre qui s'allonge ; la règle testée, elle, ne bouge pas.
  it('concurrente d’une ouverture : jamais un questionnaire supprimé dont une édition s’est ouverte', async () => {
    for (let tour = 0; tour < 4; tour += 1) {
      const { questionnaireId, editionId } = await creerQuestionnaire('Hygiène des mains');
      await enregistrerBrouillon(editionId, contenuComplet(), 1);

      const [suppression, ouverture] = await Promise.allSettled([
        supprimerQuestionnaire(questionnaireId),
        ouvrirEdition(editionId, 2),
      ]);

      // Un seul des deux passe : soit tout a disparu, soit l'édition est ouverte et le questionnaire reste.
      const reussis = [suppression, ouverture].filter((issue) => issue.status === 'fulfilled');
      expect(reussis, `tour ${tour}`).toHaveLength(1);
      if (suppression.status === 'fulfilled') {
        expect(await existe(questionnaireId)).toBe(false);
        expect(await lireEdition(editionId)).toBeNull();
      } else {
        expect(suppression.reason).toBeInstanceOf(ErreurEtat);
        expect(await existe(questionnaireId)).toBe(true);
        expect((await lireEdition(editionId))?.statut).toBe('ouverte');
      }
    }
  }, 40_000);
});

describe('Archiver un questionnaire : toutes ses éditions closes, rien n’est effacé, et cela se défait', () => {
  it('une édition ouverte, puis un brouillon : chacun refuse, nommé et porté par le refus', async () => {
    const { questionnaireId, editionId } = await editionOuverte();
    const ouverte = await rejet(archiverQuestionnaire(questionnaireId));
    expect(ouverte).toBeInstanceOf(ErreurEtat);
    expect((ouverte as InstanceType<typeof ErreurEtat>).edition).toEqual({ id: editionId, numero: 1 });
    expect((ouverte as Error).message).toMatch(/^L’édition n° 1 est encore ouverte\./);

    await cloreEdition(editionId);
    const { editionId: brouillon } = await nouvelleEdition(questionnaireId);
    const refus = await rejet(archiverQuestionnaire(questionnaireId));
    expect((refus as InstanceType<typeof ErreurEtat>).edition).toEqual({ id: brouillon, numero: 2 });
    expect((refus as Error).message).toMatch(/^L’édition n° 2 est un brouillon\. .*supprimez ce brouillon/);
    expect((await etat.base!.collection('questionnaires').doc(questionnaireId).get()).get('archive')).toBeUndefined();
    expect((await journal()).filter((entree) => entree.action === 'archivage')).toEqual([]);
  });

  it('archivé : qui et quand, au document et au journal ; la liste et la page le disent ; rien n’est effacé', async () => {
    const { questionnaireId, editionId } = await editionOuverte();
    await poserTentative(editionId, 'uid-a', 1, terminee('empreinte-de-fixture', T0, true));
    await cloreEdition(editionId);
    const envoisAvant = (await etat.base!.collection('envois').get()).size;

    const archive = await archiverQuestionnaire(questionnaireId);

    expect(archive).toEqual({ leMs: expect.any(Number), par: 'justine@medere.fr' });
    expect((await journal()).filter((entree) => entree.action === 'archivage')).toEqual([
      { action: 'archivage', questionnaireId, par: 'justine@medere.fr', le: expect.any(Timestamp) },
    ]);
    expect((await lireQuestionnaire(questionnaireId))?.archive).toEqual(archive);
    expect((await listerQuestionnaires()).find((q) => q.id === questionnaireId)?.archive).toEqual(archive);
    // Les résultats, leurs tentatives et leurs envois restent.
    expect((await lireEdition(editionId))?.statut).toBe('close');
    expect((await resultatsEdition(editionId)).compteurs.salaries).toBe(1);
    expect((await etat.base!.collection('envois').get()).size).toBe(envoisAvant);
  });

  it('archivé, il ne reçoit plus d’édition ; désarchivé, il en reçoit de nouveau, et le journal garde les deux gestes', async () => {
    const { questionnaireId, editionId } = await editionOuverte();
    await cloreEdition(editionId);
    await archiverQuestionnaire(questionnaireId);

    const refus = await rejet(nouvelleEdition(questionnaireId));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/archivé/);
    expect(await rejet(archiverQuestionnaire(questionnaireId))).toBeInstanceOf(ErreurEtat);

    await desarchiverQuestionnaire(questionnaireId);
    expect((await lireQuestionnaire(questionnaireId))?.archive).toBeNull();
    expect(await rejet(desarchiverQuestionnaire(questionnaireId))).toBeInstanceOf(ErreurEtat);
    const { editionId: suivante } = await nouvelleEdition(questionnaireId);
    expect((await lireEdition(suivante))?.numero).toBe(2);
    expect((await journal()).map((entree) => entree.action).filter((a) => a === 'archivage' || a === 'desarchivage')).toEqual(
      expect.arrayContaining(['archivage', 'desarchivage']),
    );
  });

  it('un brouillon glissé sous un questionnaire archivé, hors de l’outil : il ne s’ouvre pas', async () => {
    const { questionnaireId, editionId } = await editionOuverte();
    await cloreEdition(editionId);
    const { editionId: brouillon } = await nouvelleEdition(questionnaireId);
    // L'archivage refuserait ce brouillon : il est posé directement en base.
    await etat.base!.collection('questionnaires').doc(questionnaireId).update({
      archive: { le: Timestamp.now(), par: 'justine@medere.fr' },
    });
    const refus = await rejet(ouvrir(brouillon));
    expect(refus).toBeInstanceOf(ErreurEtat);
    expect((refus as Error).message).toMatch(/archivé/);
    expect((await lireEdition(brouillon))?.statut).toBe('brouillon');
  });

  it('exige la qualité, et un questionnaire qui existe', async () => {
    expect(await rejet(archiverQuestionnaire('absent'))).toBeInstanceOf(ErreurIntrouvable);
    expect(await rejet(desarchiverQuestionnaire('a/b'))).toBeInstanceOf(ErreurIntrouvable);
  });
});
