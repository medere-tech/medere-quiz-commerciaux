import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { perimetresActifs } from '../../scripts/nettoyer-recette.ts';

/**
 * La base visée par `.env.local` est la production : un périmètre ne s'active que
 * s'il est nommé, et rien ne se lit tant qu'aucun ne l'est. La fonction est pure,
 * le refus se produit donc avant toute connexion.
 */
describe('Nettoyage de recette : sélection des périmètres', () => {
  it('`--questions=toutes` seul n’active que les questions', () => {
    const resultat = perimetresActifs(['--questions=toutes']);
    expect(resultat).toEqual({ ok: true, actifs: [], questions: 'toutes', confirmation: undefined });
  });

  it('`--seances --questions=a,b` active les séances et les questions', () => {
    const resultat = perimetresActifs(['--seances', '--questions=a,b']);
    expect(resultat).toEqual({ ok: true, actifs: ['seances'], questions: 'a,b', confirmation: undefined });
  });

  it('un périmètre nommé seul n’en active pas d’autre', () => {
    const resultat = perimetresActifs(['--orphelins']);
    expect(resultat).toMatchObject({ ok: true, actifs: ['orphelins'], questions: undefined });
  });

  it('rien de nommé : refus, avec la liste et un exemple', () => {
    const resultat = perimetresActifs([]);
    expect(resultat.ok).toBe(false);
    if (!resultat.ok) {
      expect(resultat.message).toContain('--progression');
      expect(resultat.message).toContain('Exemple');
    }
  });

  it.each(['--seance', '--question=toutes', '--progresion', 'seances'])(
    'argument inconnu `%s` : refus, même accompagné d’un périmètre valide',
    (inconnu) => {
      expect(perimetresActifs([inconnu]).ok).toBe(false);
      expect(perimetresActifs(['--seances', inconnu]).ok).toBe(false);
    },
  );

  it('`--confirmer=EFFACER` seul ne choisit aucun périmètre', () => {
    expect(perimetresActifs(['--confirmer=EFFACER']).ok).toBe(false);
  });

  it('`--confirmer=EFFACER` ne change pas le choix des périmètres', () => {
    const resultat = perimetresActifs(['--synchros', '--confirmer=EFFACER']);
    expect(resultat).toEqual({ ok: true, actifs: ['synchros'], questions: undefined, confirmation: 'EFFACER' });
  });
});

/**
 * La garde d'import : le script s'exécute en processus enfant, sans `--env-file` et
 * avec un environnement sans aucune variable de configuration. Sans configuration, la base ne peut pas s'ouvrir, même
 * par erreur (`application()` lève avant `initializeApp`).
 */
describe('Nettoyage de recette : lancement direct', () => {
  const script = join(process.cwd(), 'scripts', 'nettoyer-recette.ts');
  const lancer = (...arguments_: string[]) =>
    spawnSync(process.execPath, [script, ...arguments_], { env: { NODE_ENV: 'test' }, encoding: 'utf8' });

  it('sans argument : code 1 et message de refus', () => {
    const sortie = lancer();
    expect(sortie.status).toBe(1);
    expect(sortie.stderr).toContain('Aucun périmètre nommé');
  });

  it('argument inconnu : code 1 et message dédié, sans « Aucun périmètre nommé »', () => {
    const sortie = lancer('--seances', '--seance');
    expect(sortie.status).toBe(1);
    expect(sortie.stderr).toContain('Argument inconnu : --seance');
    expect(sortie.stderr).not.toContain('Aucun périmètre nommé');
  });

  it('importé, le module reste inerte : code 0, aucune sortie d’erreur', () => {
    const sortie = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(script).href)})`],
      { env: { NODE_ENV: 'test' }, encoding: 'utf8' },
    );
    expect(sortie.stderr).toBe('');
    expect(sortie.status).toBe(0);
  });
});

describe('Nettoyage de recette : périmètres en lecture seule', () => {
  it('`--progression --confirmer=EFFACER` : refus nommant le périmètre', () => {
    const resultat = perimetresActifs(['--progression', '--confirmer=EFFACER']);
    expect(resultat.ok).toBe(false);
    if (!resultat.ok) {
      expect(resultat.message).toContain('--progression');
      expect(resultat.message).toContain('lecture seule');
    }
  });

  it('`--orphelins --seances --confirmer=EFFACER` : refus de toute la commande', () => {
    const resultat = perimetresActifs(['--orphelins', '--seances', '--confirmer=EFFACER']);
    expect(resultat.ok).toBe(false);
    if (!resultat.ok) {
      expect(resultat.message).toContain('--seances');
      expect(resultat.message).not.toContain('--orphelins');
    }
  });

  it('`--questions=toutes --confirmer=EFFACER` : refus', () => {
    expect(perimetresActifs(['--questions=toutes', '--confirmer=EFFACER']).ok).toBe(false);
  });

  it('`--orphelins --confirmer=EFFACER` : accepté', () => {
    expect(perimetresActifs(['--orphelins', '--confirmer=EFFACER'])).toMatchObject({
      ok: true,
      actifs: ['orphelins'],
      confirmation: 'EFFACER',
    });
  });

  it('`--questions=toutes` sans confirmer : accepté, essai à blanc', () => {
    expect(perimetresActifs(['--questions=toutes'])).toMatchObject({ ok: true, questions: 'toutes' });
  });

  it('`--progression --seances` sans confirmer : accepté', () => {
    expect(perimetresActifs(['--progression', '--seances']).ok).toBe(true);
  });

  it('en processus enfant, `--progression --confirmer=EFFACER` sans env : code 1, base non ouverte', () => {
    const sortie = spawnSync(
      process.execPath,
      [join(process.cwd(), 'scripts', 'nettoyer-recette.ts'), '--progression', '--confirmer=EFFACER'],
      { env: { NODE_ENV: 'test' }, encoding: 'utf8' },
    );
    expect(sortie.status).toBe(1);
    expect(sortie.stderr).toContain('lecture seule');
    expect(sortie.stderr).not.toContain('Configuration incomplète');
  });
});
