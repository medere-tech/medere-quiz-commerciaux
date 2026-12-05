import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { cheminsAEffacer, effacer, inventorier } from '../../scripts/effacer-entrainement';

/**
 * L'effacement des données d'entraînement d'un compte nommé, sur l'émulateur :
 * il efface tout le parcours de ce compte, rien de celui d'un autre, et ne
 * touche à aucune séance — il les signale.
 */

let app: App;
let base: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-medere-quiz' }, 'effacer-entrainement');
  base = getFirestore(app);
});

afterAll(async () => {
  await deleteApp(app);
});

beforeEach(async () => {
  for (const collection of ['users', 'sessions', 'classements', 'envois', 'editions']) {
    await base.recursiveDelete(base.collection(collection));
  }
});

/** Un compte qui a joué : document, réponses, états, prix, rang de régularité. */
async function semerCompte(uid: string, email: string): Promise<void> {
  const compte = base.collection('users').doc(uid);
  await compte.set({
    email,
    nom: uid,
    role: 'salarie',
    etoiles: 4,
    seriesTerminees: 1,
    assiduite: { dernierJour: '2026-11-20', serie: 1, record: 2, semaine: [] },
    recompenses: { premiereSerie: '2026-11-20' },
  });
  for (const q of ['q1', 'q2', 'q3']) {
    await compte.collection('reponses').doc(`${q}-r`).set({ questionId: q, correcte: false });
    await compte.collection('etats').doc(q).set({ reussies: 0, tentatives: 1 });
  }
  await compte.collection('prix').doc('s1').set({ rang: 2 });
  await base.doc(`classements/regularite/personnel/${uid}`).set({ rang: 2, ecart: 1 });
}

describe('effacer-entrainement', () => {
  beforeEach(async () => {
    await semerCompte('maylis', 'maylis@medere.fr');
    await semerCompte('camille', 'camille@medere.fr');
    await base.doc('classements/regularite').set({
      lignes: [{ uid: 'maylis', nom: 'Maylis', rang: 1 }],
      autresAuDernierRang: 0,
    });
    const seance = base.collection('sessions').doc('s1');
    await seance.set({ code: 'ABC123', statut: 'terminee', repondants: 2 });
    await seance.collection('participants').doc('maylis').set({ nom: 'Maylis' });
    await seance.collection('reponses').doc('maylis_q1').set({ uid: 'maylis', questionId: 'q1' });
    await seance.collection('reponses').doc('camille_q1').set({ uid: 'camille', questionId: 'q1' });
    await seance.collection('classement').doc('final').set({ lignes: [{ uid: 'camille' }] });
  });

  it('inventorie tout le parcours du compte, et signale les séances et le podium sans les compter', async () => {
    const inventaire = await inventorier(base, ' Maylis@Medere.fr ');

    expect(inventaire.uid).toBe('maylis');
    expect(inventaire.sousCollections.map((c) => [c.chemin, c.documents.length]).sort()).toEqual([
      ['users/maylis/etats', 3],
      ['users/maylis/prix', 1],
      ['users/maylis/reponses', 3],
    ]);
    expect(cheminsAEffacer(inventaire)).toHaveLength(3 + 3 + 1 + 1 + 1);
    expect(cheminsAEffacer(inventaire).at(-1)).toBe('users/maylis');
    expect(inventaire.signales.map((s) => s.chemin).sort()).toEqual([
      'classements/regularite',
      'sessions/s1/participants/maylis',
      'sessions/s1/reponses/maylis_q1',
    ]);
  });

  it('efface ce compte et lui seul, et laisse les séances intactes', async () => {
    const { effaces, restants } = await effacer(base, await inventorier(base, 'maylis@medere.fr'));

    expect(effaces).toHaveLength(9);
    expect(restants).toEqual([]);
    expect((await base.doc('users/maylis').get()).exists).toBe(false);
    expect((await base.collection('users/maylis/reponses').get()).size).toBe(0);
    expect((await base.doc('classements/regularite/personnel/maylis').get()).exists).toBe(false);

    // L'autre compte, entier.
    expect((await base.doc('users/camille').get()).get('etoiles')).toBe(4);
    expect((await base.collection('users/camille/etats').get()).size).toBe(3);
    expect((await base.doc('classements/regularite/personnel/camille').get()).exists).toBe(true);

    // Les séances et le podium publié, intacts : signalés, jamais modifiés.
    expect((await base.doc('sessions/s1/participants/maylis').get()).exists).toBe(true);
    expect((await base.doc('sessions/s1/reponses/maylis_q1').get()).exists).toBe(true);
    expect((await base.doc('sessions/s1').get()).get('repondants')).toBe(2);
    expect((await base.doc('classements/regularite').get()).get('lignes')).toHaveLength(1);
  });

  it('refuse une adresse que porte aucun compte, ou que portent deux comptes', async () => {
    await expect(inventorier(base, 'personne@medere.fr')).rejects.toThrow('Aucun document users/');
    await base.doc('users/double').set({ email: 'maylis@medere.fr' });
    await expect(inventorier(base, 'maylis@medere.fr')).rejects.toThrow('2 documents users/');
  });
});
