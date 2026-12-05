import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { prendreVerrou } from './verrou-suite';

/**
 * Le verrou des suites Vitest (`verrou-suite.ts`), sur un fichier à part :
 * le vrai est tenu par la suite qui exécute ce test.
 */

let dossier: string;
let chemin: string;

beforeEach(() => {
  dossier = mkdtempSync(join(tmpdir(), 'verrou-'));
  chemin = join(dossier, 'suite.verrou');
});

afterEach(() => {
  rmSync(dossier, { recursive: true, force: true });
});

/** Un processus vivant, qui ne fait rien, le temps du test. */
function processusVivant(): { pid: number; arreter: () => void } {
  const enfant = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  return { pid: enfant.pid!, arreter: () => enfant.kill() };
}

describe('Le verrou des suites', () => {
  it('se prend quand il est libre, et se rend', () => {
    const rendre = prendreVerrou(chemin, 4242);
    expect(JSON.parse(readFileSync(chemin, 'utf8'))).toMatchObject({ pid: 4242 });
    rendre();
    expect(existsSync(chemin)).toBe(false);
  });

  it('refuse une seconde suite tant que la première est vivante, et dit pourquoi', () => {
    const autre = processusVivant();
    try {
      writeFileSync(chemin, JSON.stringify({ pid: autre.pid, depuis: '2026-12-01T17:51:26Z' }));
      expect(() => prendreVerrou(chemin, process.pid)).toThrow(
        `Une autre suite Vitest de ce projet tourne déjà (processus ${autre.pid}, depuis 2026-12-01T17:51:26Z).`,
      );
      // Le verrou de l'autre est intact.
      expect(JSON.parse(readFileSync(chemin, 'utf8'))).toMatchObject({ pid: autre.pid });
    } finally {
      autre.arreter();
    }
  });

  it('reprend un verrou laissé par un processus mort, ou illisible', async () => {
    const mort = processusVivant();
    mort.arreter();
    await new Promise((resoudre) => setTimeout(resoudre, 300));
    writeFileSync(chemin, JSON.stringify({ pid: mort.pid, depuis: 'hier' }));
    prendreVerrou(chemin, process.pid)();

    writeFileSync(chemin, '{"pid":');
    const rendre = prendreVerrou(chemin, process.pid);
    expect(JSON.parse(readFileSync(chemin, 'utf8'))).toMatchObject({ pid: process.pid });
    rendre();
  });

  it('ne rend que le sien : un verrou repris par une autre suite reste en place', () => {
    const rendre = prendreVerrou(chemin, 4242);
    writeFileSync(chemin, JSON.stringify({ pid: 5353, depuis: 'maintenant' }));
    rendre();
    expect(JSON.parse(readFileSync(chemin, 'utf8'))).toMatchObject({ pid: 5353 });
  });
});
