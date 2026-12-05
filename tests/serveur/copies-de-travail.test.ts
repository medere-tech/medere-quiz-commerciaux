import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { gzipSync } from 'node:zlib';

import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * La perte de travail dans l'éditeur (B3, décision du 1er décembre 2026), sur
 * l'émulateur et par le vrai module :
 *
 * - **le conflit ne demande plus de recharger** : il dit qui a enregistré ;
 * - **un enregistrement déjà passé, renvoyé après une réponse perdue, n'est pas
 *   un conflit** ;
 * - **la copie de travail d'un autre ne rend que son nom et son instant** —
 *   vérifié sur la valeur entière, pas sur un champ ;
 * - **une copie de plus de trente jours est périmée** : ni proposée, ni
 *   gardée. Plus jeune, elle est proposée, même si le brouillon a été
 *   enregistré depuis ;
 * - les copies partent avec l'enregistrement de leur auteur, l'ouverture et
 *   la suppression.
 */

const etat = vi.hoisted(() => ({
  base: undefined as Firestore | undefined,
  personne: { uid: 'uid-justine', email: 'justine@medere.fr', nom: 'Justine' },
}));

const JUSTINE = { uid: 'uid-justine', email: 'justine@medere.fr', nom: 'Justine' };
const HARRY = { uid: 'uid-harry', email: 'harry@medere.fr', nom: 'Harry' };

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    adressesQualite: ['justine@medere.fr', 'harry@medere.fr'],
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
    ...etat.personne,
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
  creerQuestionnaire,
  enregistrerBrouillon,
  lireEdition,
  lireEditeur,
  ouvrirEdition,
  supprimerBrouillon,
  supprimerQuestionnaire,
} = await import('@/lib/serveur/questionnaires');
const { abandonnerCopieDeTravail, copiesDe, ecrireCopieDeTravail, effacerPerimees } = await import(
  '@/lib/serveur/copies-de-travail'
);
const { ErreurConflit, ErreurEtat, ErreurRequete } = await import('@/lib/serveur/erreurs-questionnaires');
const routeCopie = await import('@/app/api/qualite/editions/[editionId]/copie-de-travail/route');

let app: App;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      'Ces tests exigent l’émulateur Firestore. Lancez-les par `npm test`, ' +
        'qui passe par `firebase emulators:exec`.',
    );
  }
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'copies-de-travail');
  etat.base = getFirestore(app);
});

afterAll(async () => {
  if (app) await deleteApp(app);
});

beforeEach(async () => {
  etat.personne = JUSTINE;
  const base = etat.base!;
  for (const collection of ['questionnaires', 'editions', 'journalAudit']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

/** Un texte qu'on ne doit trouver nulle part ailleurs que chez son auteur. */
const PHRASE_DE_HARRY = 'BROUILLON-NON-RELU-DE-HARRY : une remarque répétée sur la tenue';

function contenuComplet(titre = 'Prévention des violences sexistes'): ContenuEdition {
  return {
    titre,
    description: 'Les repères à connaître.',
    questions: [
      {
        id: 'q1',
        type: 'vf',
        enonce: 'Une remarque répétée sur la tenue peut constituer un harcèlement.',
        options: [
          { id: 'v', libelle: 'Vrai' },
          { id: 'f', libelle: 'Faux' },
        ],
        bonnesReponses: ['v'],
        explication: 'La répétition est l’un des critères.',
      },
    ],
    seuil: 90,
    plansAction: { reussite: 'Partager les repères.', consolidation: 'Relire la charte.' },
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}, {score}.' },
    mailRappel: { objet: 'Rappel : {questionnaire}', corps: 'Avant le {echeance}.' },
    mailRapport: { objet: 'Rapport : {questionnaire}', corps: 'Concernés : {concernes}. {lien}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

function en(personne: typeof JUSTINE) {
  etat.personne = personne;
}

async function rejet(promesse: Promise<unknown>): Promise<unknown> {
  return promesse.then(
    () => new Error('La promesse a été tenue alors qu’un refus était attendu.'),
    (erreur: unknown) => erreur,
  );
}

/**
 * L'émulateur horodate parfois une écriture à la valeur de la validation
 * précédente, de 4 à 9 ms en arrière (CLAUDE.md, « Pièges connus »). Un test
 * qui exige qu'une écriture soit **strictement** postérieure à une autre
 * laisse l'horloge avancer entre les deux ; la règle, elle, reste stricte.
 */
async function laisserLHorlogeAvancer(): Promise<void> {
  await new Promise((resoudre) => setTimeout(resoudre, 25));
}

async function copiesEnBase(editionId: string): Promise<string[]> {
  const copies = await copiesDe(etat.base!.collection('editions').doc(editionId)).get();
  return copies.docs.map((copie) => copie.id).sort();
}

describe('Le conflit d’enregistrement', () => {
  it('nomme qui a enregistré, et ne demande jamais de recharger', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    en(HARRY);
    await enregistrerBrouillon(editionId, contenuComplet('Version de Harry'), 1);

    en(JUSTINE);
    const erreur = await rejet(enregistrerBrouillon(editionId, contenuComplet('Version de Justine'), 1));
    expect(erreur).toBeInstanceOf(ErreurConflit);
    expect((erreur as Error).message).toBe(
      'Ce brouillon a été enregistré par harry@medere.fr pendant que vous le modifiiez. ' +
        "Votre enregistrement n'a pas été fait, pour ne pas écraser le sien.",
    );
    expect((erreur as Error).message).not.toMatch(/[Rr]echarg/);
    // Rien n'a été écrit : la version de Harry est en place, et il est nommé.
    expect(await lireEdition(editionId)).toMatchObject({
      titre: 'Version de Harry',
      version: 2,
      modifiePar: 'harry@medere.fr',
    });
  });

  it('dit « une autre fenêtre » quand c’est la même personne, avec un autre contenu', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await enregistrerBrouillon(editionId, contenuComplet('Onglet A'), 1);

    const erreur = await rejet(enregistrerBrouillon(editionId, contenuComplet('Onglet B'), 1));
    expect(erreur).toBeInstanceOf(ErreurConflit);
    expect((erreur as Error).message).toContain('depuis une autre fenêtre ouverte avec votre compte');
  });

  it('un enregistrement renvoyé après une réponse perdue est rendu comme réussi, sans rien écrire', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    const contenu = contenuComplet();
    expect(await enregistrerBrouillon(editionId, contenu, 1)).toEqual({ version: 2 });
    const avant = (await etat.base!.collection('editions').doc(editionId).get()).updateTime;

    // La réponse s'est perdue : l'éditeur croit toujours à la version 1.
    expect(await enregistrerBrouillon(editionId, contenu, 1)).toEqual({ version: 2 });
    const apres = await etat.base!.collection('editions').doc(editionId).get();
    expect(apres.get('version')).toBe(2);
    expect(apres.updateTime?.isEqual(avant!)).toBe(true);
  });

  it('le même contenu enregistré par quelqu’un d’autre reste un conflit', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    en(HARRY);
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    en(JUSTINE);
    expect(await rejet(enregistrerBrouillon(editionId, contenuComplet(), 1))).toBeInstanceOf(ErreurConflit);
  });
});

describe('La copie de travail', () => {
  it('revient à son auteur avec son contenu et sa version de départ', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await laisserLHorlogeAvancer();
    await ecrireCopieDeTravail(editionId, contenuComplet('Non enregistré'), 1);

    const editeur = await lireEditeur(editionId);
    expect(editeur?.maCopie).toMatchObject({ contenu: { titre: 'Non enregistré' }, versionDeBase: 1 });
    expect(typeof editeur?.maCopie?.ecriteLeMs).toBe('number');
    expect(editeur?.autres).toEqual([]);
    // Le brouillon n'a pas bougé.
    expect(editeur?.edition).toMatchObject({ titre: 'Prévention', version: 1 });
  });

  it('celle d’un autre ne rend que son nom et son instant — vérifié sur la valeur entière', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await laisserLHorlogeAvancer();
    en(HARRY);
    const deHarry = contenuComplet(PHRASE_DE_HARRY);
    deHarry.description = PHRASE_DE_HARRY;
    deHarry.questions[0]!.enonce = PHRASE_DE_HARRY;
    await ecrireCopieDeTravail(editionId, deHarry, 1);

    en(JUSTINE);
    const editeur = await lireEditeur(editionId);
    expect(editeur?.autres).toEqual([{ par: 'harry@medere.fr', ecriteLeMs: expect.any(Number) }]);
    expect(editeur?.maCopie).toBeNull();
    // Toute la valeur que la page reçoit : pas un mot de Harry.
    expect(JSON.stringify(editeur)).not.toContain('BROUILLON-NON-RELU-DE-HARRY');
  });

  it('Justine ferme à 14 h 19, Harry enregistre à 14 h 30 : sa copie lui est toujours proposée', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await laisserLHorlogeAvancer();
    await ecrireCopieDeTravail(editionId, contenuComplet('Vingt minutes de Justine'), 1);
    await laisserLHorlogeAvancer();
    en(HARRY);
    await enregistrerBrouillon(editionId, contenuComplet('Enregistré par Harry'), 1);

    en(JUSTINE);
    const editeur = await lireEditeur(editionId);
    // Son travail, commencé sur la version 1 : l'éditeur la mènera au choix entre les deux versions.
    expect(editeur?.maCopie).toMatchObject({ contenu: { titre: 'Vingt minutes de Justine' }, versionDeBase: 1 });
    expect(editeur?.edition).toMatchObject({ version: 2, modifiePar: 'harry@medere.fr' });
    expect(await copiesEnBase(editionId)).toEqual(['uid-justine']);
  });

  it('au-delà de trente jours, elle est périmée : ni proposée, ni gardée ; à vingt-neuf, elle l’est encore', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    const jour = 24 * 60 * 60 * 1000;
    const copies = copiesDe(etat.base!.collection('editions').doc(editionId));
    // Posées à la main : l'horloge du serveur ne recule pas de trente jours.
    await copies.doc('uid-justine').set({
      par: 'justine@medere.fr',
      contenu: contenuComplet('Abandonné il y a 31 jours'),
      versionDeBase: 1,
      ecriteLe: Timestamp.fromMillis(Date.now() - 31 * jour),
    });
    await copies.doc('uid-harry').set({
      par: 'harry@medere.fr',
      contenu: contenuComplet('Harry il y a 29 jours'),
      versionDeBase: 1,
      ecriteLe: Timestamp.fromMillis(Date.now() - 29 * jour),
    });

    const editeur = await lireEditeur(editionId);
    expect(editeur?.maCopie).toBeNull();
    expect(editeur?.autres).toEqual([{ par: 'harry@medere.fr', ecriteLeMs: expect.any(Number) }]);
    expect(await copiesEnBase(editionId)).toEqual(['uid-harry']);
  });

  it('plus récente que la dernière modification, elle reste proposée, sur sa version de départ', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    en(HARRY);
    await enregistrerBrouillon(editionId, contenuComplet('Harry à 14 h 20'), 1);
    await laisserLHorlogeAvancer();

    en(JUSTINE);
    await ecrireCopieDeTravail(editionId, contenuComplet('Justine à 14 h 25'), 1);
    const editeur = await lireEditeur(editionId);
    // Commencée sur la version 1 : l'éditeur saura qu'un conflit l'attend.
    expect(editeur?.maCopie).toMatchObject({ contenu: { titre: 'Justine à 14 h 25' }, versionDeBase: 1 });
    expect(editeur?.edition.version).toBe(2);
  });

  it('une copie réécrite entre sa lecture et son effacement n’est pas effacée', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await ecrireCopieDeTravail(editionId, contenuComplet('Lue périmée'), 1);
    const lues = await copiesDe(etat.base!.collection('editions').doc(editionId)).get();

    await laisserLHorlogeAvancer();
    await ecrireCopieDeTravail(editionId, contenuComplet('Réécrite depuis'), 1);
    await effacerPerimees(lues.docs);

    expect((await lireEditeur(editionId))?.maCopie?.contenu.titre).toBe('Réécrite depuis');
  });

  it('un enregistrement réussi efface la copie de son auteur, pas celle des autres', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await ecrireCopieDeTravail(editionId, contenuComplet('Justine'), 1);
    en(HARRY);
    await ecrireCopieDeTravail(editionId, contenuComplet('Harry'), 1);
    en(JUSTINE);
    await enregistrerBrouillon(editionId, contenuComplet('Justine'), 1);
    expect(await copiesEnBase(editionId)).toEqual(['uid-harry']);
  });

  it('« Les abandonner » n’efface que la sienne', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await ecrireCopieDeTravail(editionId, contenuComplet('Justine'), 1);
    en(HARRY);
    await ecrireCopieDeTravail(editionId, contenuComplet('Harry'), 1);
    en(JUSTINE);
    await abandonnerCopieDeTravail(editionId);
    expect(await copiesEnBase(editionId)).toEqual(['uid-harry']);
    // Sans copie, rien ne tombe.
    await abandonnerCopieDeTravail(editionId);
  });

  it('l’ouverture, la suppression du brouillon et celle du questionnaire effacent toutes les copies', async () => {
    const premier = await creerQuestionnaire('Ouvert');
    await enregistrerBrouillon(premier.editionId, contenuComplet(), 1);
    await ecrireCopieDeTravail(premier.editionId, contenuComplet('Justine'), 2);
    en(HARRY);
    await ecrireCopieDeTravail(premier.editionId, contenuComplet('Harry'), 2);
    await ouvrirEdition(premier.editionId, 2);
    expect(await copiesEnBase(premier.editionId)).toEqual([]);

    en(JUSTINE);
    const second = await creerQuestionnaire('Supprimé');
    await ecrireCopieDeTravail(second.editionId, contenuComplet(), 1);
    await supprimerBrouillon(second.editionId);
    expect(await copiesEnBase(second.editionId)).toEqual([]);

    const troisieme = await creerQuestionnaire('Questionnaire supprimé');
    await ecrireCopieDeTravail(troisieme.editionId, contenuComplet(), 1);
    await supprimerQuestionnaire(troisieme.questionnaireId);
    expect(await copiesEnBase(troisieme.editionId)).toEqual([]);
  });

  it('ne s’écrit pas sur une édition ouverte, ni sous une forme fausse', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    expect(await rejet(ecrireCopieDeTravail(editionId, { titre: 'x' }, 2))).toBeInstanceOf(ErreurRequete);
    expect(await rejet(ecrireCopieDeTravail(editionId, contenuComplet(), '2'))).toBeInstanceOf(ErreurRequete);
    await ouvrirEdition(editionId, 2);
    expect(await rejet(ecrireCopieDeTravail(editionId, contenuComplet(), 3))).toBeInstanceOf(ErreurEtat);
    expect(await copiesEnBase(editionId)).toEqual([]);
  });

  it('une édition qui n’est plus un brouillon ne propose aucune copie', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    await enregistrerBrouillon(editionId, contenuComplet(), 1);
    await ouvrirEdition(editionId, 2);
    // Une copie posée hors de l'outil, après l'ouverture.
    await copiesDe(etat.base!.collection('editions').doc(editionId))
      .doc('uid-justine')
      .set({ par: 'justine@medere.fr', contenu: contenuComplet(), versionDeBase: 3, ecriteLe: new Date() });
    const editeur = await lireEditeur(editionId);
    expect(editeur).toMatchObject({ maCopie: null, autres: [] });
    expect(await copiesEnBase(editionId)).toEqual([]);
  });
});

describe('La page de l’éditeur', () => {
  /**
   * **La charge RSC entière**, pas un champ : la page rend un élément dont
   * les propriétés sont exactement ce que Next sérialise vers le navigateur.
   * La copie de Harry, pleine d'un texte qu'il n'a pas relu, ne doit s'y
   * trouver nulle part ; son nom et son instant, si.
   */
  it('n’envoie au navigateur que le nom et l’instant de la copie d’un autre', async () => {
    const { default: PageEdition } = await import('@/app/qualite/(espace)/editions/[editionId]/page');
    const { editionId } = await creerQuestionnaire('Prévention');
    await laisserLHorlogeAvancer();
    en(HARRY);
    const deHarry = contenuComplet(PHRASE_DE_HARRY);
    deHarry.description = PHRASE_DE_HARRY;
    deHarry.questions[0]!.explication = PHRASE_DE_HARRY;
    await ecrireCopieDeTravail(editionId, deHarry, 1);

    en(JUSTINE);
    const element = await PageEdition({ params: Promise.resolve({ editionId }) });
    const charge = JSON.stringify(element);
    expect(charge).not.toContain('BROUILLON-NON-RELU-DE-HARRY');
    expect(charge).toContain('harry@medere.fr');
    expect(charge).toContain('"titre":"Prévention"');
  });

  it('rend sa propre copie à son auteur', async () => {
    const { default: PageEdition } = await import('@/app/qualite/(espace)/editions/[editionId]/page');
    const { editionId } = await creerQuestionnaire('Prévention');
    await laisserLHorlogeAvancer();
    await ecrireCopieDeTravail(editionId, contenuComplet('Ma copie de Justine'), 1);
    const charge = JSON.stringify(await PageEdition({ params: Promise.resolve({ editionId }) }));
    expect(charge).toContain('Ma copie de Justine');
  });
});

describe('La route de la copie', () => {
  function requete(corps: BodyInit, type: string): Request {
    return new Request('http://localhost/api/qualite/editions/e/copie-de-travail', {
      method: 'PUT',
      headers: { 'Content-Type': type },
      body: corps,
    });
  }

  it('accepte un corps compressé, comme l’éditeur l’envoie', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    const corps = gzipSync(JSON.stringify({ contenu: contenuComplet('Compressé'), versionDeBase: 1 }));
    const reponse = await routeCopie.PUT(requete(corps, 'application/gzip'), { params: Promise.resolve({ editionId }) });
    expect(reponse.status).toBe(204);
    expect((await lireEditeur(editionId))?.maCopie?.contenu.titre).toBe('Compressé');
  });

  it('refuse en 400 une compression invalide, ou qui se décompresserait au-delà d’un mégaoctet', async () => {
    const { editionId } = await creerQuestionnaire('Prévention');
    const contexte = { params: Promise.resolve({ editionId }) };
    expect((await routeCopie.PUT(requete('pas du gzip', 'application/gzip'), contexte)).status).toBe(400);
    const enorme = gzipSync(JSON.stringify({ contenu: { titre: 'x'.repeat(2 * 1024 * 1024) }, versionDeBase: 1 }));
    expect(enorme.length).toBeLessThan(10_000);
    expect((await routeCopie.PUT(requete(enorme, 'application/gzip'), { params: Promise.resolve({ editionId }) })).status).toBe(400);
    expect(await copiesEnBase(editionId)).toEqual([]);
  });
});
