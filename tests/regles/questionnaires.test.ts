import { assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

import { anonyme, connecte, creerEnvironnement, JORDAN, JUSTINE, NOEMIE } from './aide';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await creerEnvironnement();
});

afterEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

/**
 * Les cinq collections du moteur de questionnaires, et les réservations de la
 * relance Slack. Le serveur (SDK Admin) est
 * seul à y toucher : aucun client n'y lit ni n'y écrit, quel que soit son rôle.
 */
const COLLECTIONS = ['questionnaires', 'editions', 'envois', 'annuaire', 'journalAudit', 'relancesSlack'];

const PROFILS: { nom: string; base: () => Firestore }[] = [
  { nom: 'un commercial', base: () => connecte(env, JORDAN) },
  { nom: 'un administrateur', base: () => connecte(env, NOEMIE) },
  { nom: "un membre de l'équipe qualité", base: () => connecte(env, JUSTINE) },
  { nom: 'un visiteur anonyme', base: () => anonyme(env) },
];

/** Un document existe déjà, posé comme le ferait le serveur : lire, modifier et supprimer ont un objet. */
async function semer(collectionId: string): Promise<void> {
  await env.withSecurityRulesDisabled(async (contexte) => {
    const base = contexte.firestore() as unknown as Firestore;
    await setDoc(doc(base, `${collectionId}/existant`), { titre: 'Posé par le serveur' });
    await setDoc(doc(base, `${collectionId}/existant/passations/uid-jordan`), { statut: 'en_cours' });
    await setDoc(doc(base, `${collectionId}/existant/suivis/uid-jordan`), { echangeFaitLe: null, echangePar: null });
  });
}

describe.each(COLLECTIONS)('collection %s', (collectionId) => {
  describe.each(PROFILS)('pour $nom', ({ base }) => {
    it('refuse la lecture d’un document', async () => {
      await semer(collectionId);
      await assertFails(getDoc(doc(base(), `${collectionId}/existant`)));
    });

    it('refuse la liste', async () => {
      await semer(collectionId);
      await assertFails(getDocs(collection(base(), collectionId)));
    });

    it('refuse la création', async () => {
      await assertFails(setDoc(doc(base(), `${collectionId}/nouveau`), { titre: 'Pirate' }));
    });

    it('refuse la modification', async () => {
      await semer(collectionId);
      await assertFails(updateDoc(doc(base(), `${collectionId}/existant`), { titre: 'Pirate' }));
    });

    it('refuse la suppression', async () => {
      await semer(collectionId);
      await assertFails(deleteDoc(doc(base(), `${collectionId}/existant`)));
    });

    it('refuse une sous-collection', async () => {
      await semer(collectionId);
      await assertFails(getDoc(doc(base(), `${collectionId}/existant/passations/uid-jordan`)));
      await assertFails(
        setDoc(doc(base(), `${collectionId}/existant/passations/uid-jordan`), { statut: 'terminee' }),
      );
    });

    // L'échange avec Vanessa (§13.4) : seul le serveur le coche, et il fait partie de la trace d'audit.
    it('refuse le suivi d’un salarié, en lecture comme en écriture', async () => {
      await semer(collectionId);
      const chemin = `${collectionId}/existant/suivis/uid-jordan`;
      await assertFails(getDoc(doc(base(), chemin)));
      await assertFails(getDocs(collection(base(), `${collectionId}/existant/suivis`)));
      await assertFails(setDoc(doc(base(), chemin), { echangeFaitLe: null, echangePar: 'pirate@medere.fr' }));
      await assertFails(deleteDoc(doc(base(), chemin)));
    });
  });
});

describe('requête de groupe', () => {
  it.each(PROFILS)('refuse collectionGroup("passations") à $nom', async ({ base }) => {
    await semer('editions');
    await assertFails(getDocs(collectionGroup(base(), 'passations')));
  });

  it.each(PROFILS)('refuse collectionGroup("suivis") à $nom', async ({ base }) => {
    await semer('editions');
    await assertFails(getDocs(collectionGroup(base(), 'suivis')));
  });
});
