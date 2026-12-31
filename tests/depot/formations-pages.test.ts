import { type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { baseCourante, poserBase } from './aide';
import { connecte, creerEnvironnement, formation, NOEMIE } from '../regles/aide';

/**
 * Les pages du référentiel, par le vrai dépôt, sur l'émulateur. Il n'exige
 * aucun index : c'est le sens de lecture demandé qui est vérifié ici.
 */

vi.mock(import('@/lib/firebase/firestore'), () => ({ baseDeDonnees: () => baseCourante() }));
const demandes: { rebours: boolean }[] = [];
vi.mock(import('@/lib/firebase/page-numerotee'), async (original) => {
  const vrai = await original();
  return {
    ...vrai,
    lirePageNumerotee: (requete, demande) => {
      demandes.push(demande);
      return vrai.lirePageNumerotee(requete, demande);
    },
  };
});

const { chargerPageFormations, chargerNomsDeFormations } = await import('@/lib/formations/depot');

const nom = (rang: number) => `Formation ${String(rang).padStart(2, '0')}`;
let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await creerEnvironnement();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (contexte) => {
    await Promise.all(
      Array.from({ length: 53 }, (_, i) =>
        setDoc(doc(contexte.firestore(), `formations/f${i + 1}`), formation({ nom: nom(i + 1), actif: i < 45 })),
      ),
    );
  });
  poserBase(connecte(env, NOEMIE));
});
afterAll(async () => {
  await env.clearFirestore();
  await env.cleanup();
});

const noms = (lue: { formations: { nom: string }[] }) => lue.formations.map((f) => f.nom);
const suite = (de: number, a: number) => Array.from({ length: a - de + 1 }, (_, i) => nom(de + i));

it('rend les mêmes pages depuis le début, la fin ou un repère', async () => {
  const lire = (page: number, reperes: Parameters<typeof chargerPageFormations>[1]['reperes'] = []) =>
    chargerPageFormations('toutes', { page, parPage: 20, total: 53, reperes });
  const premiere = await lire(1);
  expect(noms(premiere)).toEqual(suite(1, 20));
  // Depuis la fin, avec treize lignes de trop à écarter.
  expect(noms(await lire(2))).toEqual(suite(21, 40));
  const derniere = await lire(3);
  expect(noms(derniere)).toEqual(suite(41, 53));
  expect(noms(await lire(2, premiere.reperes))).toEqual(suite(21, 40));
  expect(noms(await lire(2, derniere.reperes))).toEqual(suite(21, 40));
});

it('sous un filtre, ne lit qu’en avant : l’autre sens n’a pas d’index', async () => {
  demandes.length = 0;
  const derniere = await chargerPageFormations('actives', { page: 3, parPage: 20, total: 45, reperes: [] });
  expect(noms(derniere)).toEqual(suite(41, 45));
  await chargerPageFormations('inactives', { page: 1, parPage: 20, total: 8, reperes: [] });
  await chargerPageFormations('toutes', { page: 1, parPage: 20, total: 53, reperes: [] });
  expect(demandes.map(({ rebours }) => rebours)).toEqual([false, false, true]);
});

it('nomme plus de trente formations, et ignore celles que la base n’a pas', async () => {
  const lus = await chargerNomsDeFormations([...Array.from({ length: 35 }, (_, i) => `f${i + 1}`), 'absente']);
  expect(lus.size).toBe(35);
  expect(lus.get('f35')).toBe(nom(35));
});
