import { type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { baseCourante, poserBase } from './aide';
import { connecte, creerEnvironnement, NOEMIE, question, session } from '../regles/aide';

/**
 * Les pages de la banque et ses actions groupées, par le vrai dépôt, sous les
 * vraies règles, sur l'émulateur. **Ce que ce fichier ne prouve pas** : que les
 * index existent. L'émulateur n'en exige aucun ; voir `scripts/verifier-index.ts`.
 */

vi.mock(import('@/lib/firebase/firestore'), () => ({ baseDeDonnees: () => baseCourante() }));

const { chargerPageNumerotee, situerQuestion, marquerStatut, supprimerQuestion, dupliquerQuestion, chargerQuestion } =
  await import('@/lib/questions/depot');
const { appliquerAChacune } = await import('@/lib/questions/actions-groupees');
const { seancesAVenirContenantUne } = await import('@/lib/session/depot');

const NOMBRE = 53;
const PAR_PAGE = 20;
const nom = (rang: number) => `q${String(rang).padStart(2, '0')}`;
/** Du plus récent au plus ancien : q53 d'abord. */
const ATTENDU = Array.from({ length: NOMBRE }, (_, rang) => nom(NOMBRE - rang));

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await creerEnvironnement();
});

afterAll(async () => {
  await env.clearFirestore();
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (contexte) => {
    const base = contexte.firestore();
    await Promise.all(
      ATTENDU.map((id, rang) =>
        setDoc(
          doc(base, `questions/${id}`),
          question({
            enonce: `Énoncé ${id}`,
            statut: rang % 2 ? 'brouillon' : 'publiee',
            modifieeLe: new Date(Date.UTC(2026, 8, 1) - rang * 60_000),
          }),
        ),
      ),
    );
  });
  poserBase(connecte(env, NOEMIE));
});

const ids = (page: { questions: { id: string }[] }) => page.questions.map((lue) => lue.id);

describe('chargerPageNumerotee', () => {
  it('rend les mêmes pages depuis le début, la fin, un repère d’avant ou d’après', async () => {
    const lire = (page: number, reperes: Parameters<typeof chargerPageNumerotee>[2]['reperes'], total: number | null) =>
      chargerPageNumerotee({}, 'recentes', { page, parPage: PAR_PAGE, total, reperes });

    const premiere = await lire(1, [], null);
    expect(ids(premiere)).toEqual(ATTENDU.slice(0, 20));

    const parLaFin = await lire(3, [], NOMBRE);
    expect(ids(parLaFin)).toEqual(ATTENDU.slice(40));

    // Depuis la fin, au-delà d'une page : 33 documents lus, les 20 premiers gardés.
    expect(ids(await lire(2, [], NOMBRE))).toEqual(ATTENDU.slice(20, 40));

    expect(ids(await lire(2, premiere.reperes, NOMBRE))).toEqual(ATTENDU.slice(20, 40));
    expect(ids(await lire(2, parLaFin.reperes, NOMBRE))).toEqual(ATTENDU.slice(20, 40));
    expect(ids(await lire(3, premiere.reperes, null))).toEqual(ATTENDU.slice(40));
  });

  it('rend la page autour d’une question située', async () => {
    const repere = await situerQuestion(nom(NOMBRE - 27), {}, 'recentes');
    expect(repere?.rang).toBe(27);

    const page = await chargerPageNumerotee({}, 'recentes', {
      page: 2, parPage: PAR_PAGE, total: null, reperes: [repere!],
    });
    expect(ids(page)).toEqual(ATTENDU.slice(20, 40));
  });

  it('situe une question dans les trois tris', async () => {
    const rangs = async (tri: 'recentes' | 'anciennes' | 'alpha') =>
      (await situerQuestion(ATTENDU[3]!, {}, tri))?.rang;
    expect(await rangs('recentes')).toBe(3);
    expect(await rangs('anciennes')).toBe(NOMBRE - 4);
    expect(await rangs('alpha')).toBe(NOMBRE - 4);
  });

  it('ne situe pas une question sortie du filtre, ou supprimée', async () => {
    expect(await situerQuestion(ATTENDU[1]!, { statut: 'publiee' }, 'recentes')).toBeNull();
    expect(await situerQuestion('disparue', {}, 'recentes')).toBeNull();
    expect((await situerQuestion(ATTENDU[2]!, { statut: 'publiee' }, 'recentes'))?.rang).toBe(1);
  });
});

describe('les actions groupées', () => {
  const choisie = (id: string) => ({ id, enonce: id, statut: 'brouillon' as const });

  it('publie ce que les règles acceptent et nomme ce qu’elles refusent', async () => {
    await env.withSecurityRulesDisabled(async (contexte) => {
      await setDoc(doc(contexte.firestore(), 'questions/fautive'), question({ statut: 'brouillon', explication: '' }));
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const aPublier = [ATTENDU[1]!, 'fautive', 'disparue', ATTENDU[3]!].map(choisie);

    const { reussies, echouees } = await appliquerAChacune(aPublier, ({ id }) => marquerStatut(id, 'publiee'));

    expect(reussies.map(({ id }) => id).sort()).toEqual([ATTENDU[1], ATTENDU[3]].sort());
    expect(echouees.map(({ id }) => id).sort()).toEqual(['disparue', 'fautive']);
    expect((await chargerQuestion(ATTENDU[1]!))?.statut).toBe('publiee');
  });

  it('supprime plus de questions qu’il n’y a d’écritures de front', async () => {
    const { reussies } = await appliquerAChacune(ATTENDU.slice(0, 30).map(choisie), ({ id }) => supprimerQuestion(id));
    expect(reussies).toHaveLength(30);
    const reste = await chargerPageNumerotee({}, 'recentes', { page: 1, parPage: PAR_PAGE, total: null, reperes: [] });
    expect(ids(reste)).toEqual(ATTENDU.slice(30, 50));
  });

  it('un signal abandonné n’entame plus rien', async () => {
    const controle = new AbortController();
    const ecrire = vi.fn(async () => controle.abort());
    await appliquerAChacune(ATTENDU.map(choisie), ecrire, { signal: controle.signal });
    expect(ecrire.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('trouve les séances à venir qui contiennent une des questions', async () => {
    await env.withSecurityRulesDisabled(async (contexte) => {
      const base = contexte.firestore();
      await setDoc(doc(base, 'sessions/avenir'), session({ statut: 'attente', questionIds: [ATTENDU[0]] }));
      await setDoc(doc(base, 'sessions/autre'), session({ statut: 'attente', questionIds: ['ailleurs'] }));
      await setDoc(doc(base, 'sessions/jouee'), session({ statut: 'terminee', questionIds: [ATTENDU[0]] }));
    });
    const trouvees = await seancesAVenirContenantUne(ATTENDU.slice(0, 3));
    expect(trouvees.map(({ id }) => id)).toEqual(['avenir']);
  });
});

it('« Dupliquer » crée un brouillon, même depuis une question publiée', async () => {
  const origine = (await chargerQuestion(ATTENDU[0]!))!;
  expect(origine.statut).toBe('publiee');
  const copie = await dupliquerQuestion(origine, NOEMIE.uid, NOEMIE.nom);
  const lue = await getDoc(doc(connecte(env, NOEMIE), `questions/${copie}`));
  expect(lue.data()?.statut).toBe('brouillon');
});
