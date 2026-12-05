import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import type { ContenuEdition } from '@/lib/questionnaires/modele';

/**
 * Les garanties de l'éditeur de questionnaires qui se lisent dans le code, sur
 * le modèle de `maitrise-equipe.test.ts`, et la garde par le rôle.
 *
 * Le module lit et écrit par le SDK Admin, qui ignore les règles Firestore : la
 * seule chose qui sépare un salarié des bonnes réponses d'une édition, c'est
 * `exigerQualite()` en tête de chaque fonction. On le vérifie deux fois — dans
 * le texte, et à l'exécution, en comptant les accès à la base.
 */

const SOURCE = readFileSync('src/lib/serveur/questionnaires.ts', 'utf8');
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

const FONCTIONS = [
  'listerQuestionnaires',
  'lireQuestionnaire',
  'creerQuestionnaire',
  'lireEdition',
  'enregistrerBrouillon',
  'lireEditeur',
  'ouvrirEdition',
  'modifierEffectif',
  'modifierDestinatairesRapport',
  'cloreEdition',
  'produireRapportFinal',
  'nouvelleEdition',
  'supprimerBrouillon',
  'supprimerQuestionnaire',
  'archiverQuestionnaire',
  'desarchiverQuestionnaire',
  'resultatsEdition',
  'exporterCsv',
  'donneesAttestation',
  'marquerEchange',
];

describe('Garanties lues dans le code', () => {
  it('importe server-only', () => {
    expect(CODE).toMatch(/^import 'server-only';/m);
  });

  it('vérifie le rôle qualité avant toute chose, dans chaque fonction exportée', () => {
    const corps = [...CODE.matchAll(/export\s+async\s+function\s+(\w+)\s*\([^)]*\)[^{]*\{\s*([^\n]*)/g)];

    expect(corps.map(([, nom]) => nom)).toEqual(FONCTIONS);
    for (const [, nom, premiereLigne] of corps) {
      // La session peut être gardée (`const session = await exigerQualite();`) :
      // ce qui compte, c'est que rien ne la précède.
      expect(`${nom} : ${premiereLigne?.trim().replace(/^const \w+ = /, '')}`).toBe(
        `${nom} : await exigerQualite();`,
      );
    }
  });

  it('n’exporte rien d’exécutable qui ne soit une fonction asynchrone, donc gardée', () => {
    expect(CODE).not.toMatch(/export\s+function\s/);
    expect(CODE).not.toMatch(/export\s+(const|let|var|class)\s/);
    expect(CODE).not.toMatch(/export\s*\{/);
    expect(CODE).not.toMatch(/export\s+\*/);
  });

  it('n’est importé que par l’espace qualité et ses routes', () => {
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = join(dossier, nom);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (/\.(ts|tsx)$/.test(nom)) fichiers.push(chemin.replace(/\\/g, '/'));
      }
    };
    parcourir('src');

    const importateurs = fichiers.filter(
      (fichier) =>
        fichier !== 'src/lib/serveur/questionnaires.ts' &&
        /serveur\/questionnaires['"]/.test(readFileSync(fichier, 'utf8')),
    );
    // Les routes existent : sans elles, la boucle ci-dessous ne vérifierait rien.
    expect(importateurs.length).toBeGreaterThan(0);
    for (const fichier of importateurs) expect(fichier).toMatch(/^src\/app\/(api\/)?qualite\//);
  });
});

/* ------------------------------------------------------------- exécution */

const etat = vi.hoisted(() => ({ acces: 0 }));

vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: ['harry@medere.fr'],
    adressesQualite: [],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

// Chaque accès à la base passe par `firestoreAdmin()` : le compter, c'est
// compter ce que le module aurait pu lire. Il lève, pour qu'un accès ne passe
// pas pour un succès.
vi.mock(import('@/lib/firebase/admin'), () => ({
  firestoreAdmin: () => {
    etat.acces += 1;
    throw new Error('Aucun accès à la base n’était attendu.');
  },
}));

// Un administrateur sans la qualité : le rôle voisin, celui qu'on pourrait
// confondre. `exigerQualite` est ici un faux qui reprend le prédicat du vrai
// (le claim `qualite`, sinon `ErreurAcces` 403) : ce fichier vérifie que le
// module appelle la garde avant tout, pas que la garde est juste. La vraie
// fonction est éprouvée par `tests/auth/session-serveur.test.ts`.
vi.mock(import('@/lib/auth/session-serveur'), async (original) => {
  const vrai = await original();
  const session = () => ({
    uid: 'uid-harry',
    email: 'harry@medere.fr',
    nom: 'Harry',
    admin: true,
    qualite: false,
    commercial: false,
    renouvellementConseille: false,
  });
  return {
    ...vrai,
    lireSession: async () => session(),
    exigerSession: async () => session(),
    exigerQualite: async () => {
      const courante = session();
      if (!courante.qualite) throw new vrai.ErreurAcces("Cet espace est réservé à l'équipe qualité.", 403);
      return courante;
    },
  };
});

const editeur = await import('@/lib/serveur/questionnaires');
const { ErreurAcces } = await import('@/lib/auth/session-serveur');

const CONTENU: ContenuEdition = {
  titre: 'Hygiène',
  description: '',
  questions: [],
  seuil: 90,
  plansAction: { reussite: '', consolidation: '' },
  mail: { objet: '', corps: '' },
  mailRappel: { objet: '', corps: '' },
  mailRapport: { objet: '', corps: '' },
  effectifConcerne: null,
  cloturePrevueLe: null,
  delaiRattrapageJours: 15,
  rappelAvantEcheanceJours: 5,
};

describe('Avec une session administrateur sans la qualité', () => {
  it('chaque fonction lève un 403, et la base n’est jamais atteinte', async () => {
    const appels: [string, () => Promise<unknown>][] = [
      ['listerQuestionnaires', () => editeur.listerQuestionnaires()],
      ['lireQuestionnaire', () => editeur.lireQuestionnaire('q1')],
      ['creerQuestionnaire', () => editeur.creerQuestionnaire('Hygiène')],
      ['lireEdition', () => editeur.lireEdition('e1')],
      ['enregistrerBrouillon', () => editeur.enregistrerBrouillon('e1', CONTENU, 1)],
      ['lireEditeur', () => editeur.lireEditeur('e1')],
      ['ouvrirEdition', () => editeur.ouvrirEdition('e1', 1)],
      ['modifierEffectif', () => editeur.modifierEffectif('e1', 14)],
      ['modifierDestinatairesRapport', () => editeur.modifierDestinatairesRapport('q1', ['justine@medere.fr'])],
      ['cloreEdition', () => editeur.cloreEdition('e1')],
      ['produireRapportFinal', () => editeur.produireRapportFinal('e1')],
      ['nouvelleEdition', () => editeur.nouvelleEdition('q1')],
      ['supprimerBrouillon', () => editeur.supprimerBrouillon('e1')],
      ['supprimerQuestionnaire', () => editeur.supprimerQuestionnaire('q1')],
      ['archiverQuestionnaire', () => editeur.archiverQuestionnaire('q1')],
      ['desarchiverQuestionnaire', () => editeur.desarchiverQuestionnaire('q1')],
      ['resultatsEdition', () => editeur.resultatsEdition('e1')],
      ['exporterCsv', () => editeur.exporterCsv('e1')],
      ['donneesAttestation', () => editeur.donneesAttestation('e1')],
      ['marquerEchange', () => editeur.marquerEchange('e1', 'uid-camille', true)],
    ];
    expect(appels.map(([nom]) => nom)).toEqual(FONCTIONS);

    for (const [nom, appel] of appels) {
      const erreur = await appel().then(
        () => new Error(`${nom} n'a pas levé`),
        (probleme: unknown) => probleme,
      );
      expect(erreur, nom).toBeInstanceOf(ErreurAcces);
      expect(erreur instanceof ErreurAcces ? erreur.statut : null, nom).toBe(403);
    }
    expect(etat.acces).toBe(0);
  });

  it('le rôle se juge avant la requête : une entrée mal formée reçoit aussi le 403', async () => {
    const appels: (() => Promise<unknown>)[] = [
      () => editeur.creerQuestionnaire(undefined),
      () => editeur.lireEdition('a/b'),
      () => editeur.enregistrerBrouillon('a/b', { intrus: true }, 'x'),
      () => editeur.ouvrirEdition('', undefined),
      () => editeur.modifierEffectif('a/b', 'douze'),
      () => editeur.modifierEffectif('e1', 0),
      () => editeur.modifierDestinatairesRapport('a/b', 'justine@medere.fr'),
      () => editeur.modifierDestinatairesRapport('q1', ['x@gmail.com']),
      () => editeur.modifierDestinatairesRapport('q1', []),
      () => editeur.cloreEdition('a/b'),
      () => editeur.produireRapportFinal('a/b'),
      () => editeur.nouvelleEdition(''),
      () => editeur.supprimerBrouillon('a/b'),
      () => editeur.lireQuestionnaire('a/b'),
      () => editeur.supprimerQuestionnaire('a/b'),
      () => editeur.archiverQuestionnaire('a/b'),
      () => editeur.desarchiverQuestionnaire(''),
      () => editeur.resultatsEdition('a/b'),
      () => editeur.exporterCsv(''),
      () => editeur.donneesAttestation('a/b'),
      () => editeur.marquerEchange('a/b', 'x/y', 'oui'),
      () => editeur.marquerEchange('e1', 'uid-camille', undefined),
    ];
    for (const appel of appels) {
      const erreur = await appel().then(
        () => new Error('aucun refus'),
        (probleme: unknown) => probleme,
      );
      expect(erreur instanceof ErreurAcces ? erreur.statut : erreur).toBe(403);
    }
    expect(etat.acces).toBe(0);
  });
});

/* ------------------------------------------------- les copies de travail */

describe('Les copies de travail', () => {
  const SOURCE_COPIES = readFileSync('src/lib/serveur/copies-de-travail.ts', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');

  it('vérifient le rôle qualité avant toute chose, dans chaque fonction qui prend une édition', () => {
    expect(SOURCE_COPIES).toMatch(/^import 'server-only';/m);
    const corps = [...SOURCE_COPIES.matchAll(/export\s+async\s+function\s+(\w+)\s*\(\s*editionId[^)]*\)[^{]*\{\s*([^\n]*)/g)];
    expect(corps.map(([, nom]) => nom)).toEqual(['ecrireCopieDeTravail', 'abandonnerCopieDeTravail']);
    for (const [, nom, premiereLigne] of corps) {
      expect(`${nom} : ${premiereLigne?.trim().replace(/^const \w+ = /, '')}`).toBe(`${nom} : await exigerQualite();`);
    }
  });

  it('refusent un administrateur sans la qualité, sans atteindre la base', async () => {
    const copies = await import('@/lib/serveur/copies-de-travail');
    const avant = etat.acces;
    for (const appel of [
      () => copies.ecrireCopieDeTravail('e1', CONTENU, 1),
      () => copies.ecrireCopieDeTravail('a/b', { intrus: true }, 'x'),
      () => copies.abandonnerCopieDeTravail('e1'),
    ]) {
      const erreur = await appel().then(
        () => new Error('aucun refus'),
        (probleme: unknown) => probleme,
      );
      expect(erreur instanceof ErreurAcces ? erreur.statut : erreur).toBe(403);
    }
    expect(etat.acces).toBe(avant);
  });

  it('ne sont importées que par le module des questionnaires et l’espace qualité', () => {
    const fichiers: string[] = [];
    const parcourir = (dossier: string) => {
      for (const nom of readdirSync(dossier)) {
        const chemin = join(dossier, nom);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (/\.(ts|tsx)$/.test(nom)) fichiers.push(chemin.replace(/\\/g, '/'));
      }
    };
    parcourir('src');
    const importateurs = fichiers.filter((fichier) =>
      /serveur\/copies-de-travail['"]/.test(readFileSync(fichier, 'utf8')),
    );
    expect(importateurs.length).toBeGreaterThan(0);
    for (const fichier of importateurs) {
      expect(fichier).toMatch(/^src\/(lib\/serveur\/questionnaires\.ts$|app\/(api\/)?qualite\/)/);
    }
  });
});
