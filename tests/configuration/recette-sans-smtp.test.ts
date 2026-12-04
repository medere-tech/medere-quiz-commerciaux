import { describe, expect, it } from 'vitest';

import { jugerRecetteSansSmtp } from '@/lib/env/recette';
import { ErreurConfiguration } from '@/lib/env/validation';

/**
 * La garde du harnais de recette ne peut pas éteindre les mails de la
 * production : posée hors de l'émulateur, ou avec une autre valeur que 1, elle
 * fait refuser le démarrage.
 */
describe('jugerRecetteSansSmtp', () => {
  it('absente ou vide : les mails partent', () => {
    expect(jugerRecetteSansSmtp(undefined, undefined)).toBe(false);
    expect(jugerRecetteSansSmtp('', '127.0.0.1:8080')).toBe(false);
  });

  it('à 1, sur l’émulateur : aucun mail ne part', () => {
    expect(jugerRecetteSansSmtp('1', '127.0.0.1:8080')).toBe(true);
  });

  it('à 1, sans émulateur : le serveur refuse de démarrer', () => {
    expect(() => jugerRecetteSansSmtp('1', undefined)).toThrow(ErreurConfiguration);
    expect(() => jugerRecetteSansSmtp('1', ' ')).toThrow(/sans FIRESTORE_EMULATOR_HOST/);
  });

  it('toute autre valeur est refusée, même sur l’émulateur', () => {
    for (const valeur of ['true', '0', 'oui', ' 1']) {
      expect(() => jugerRecetteSansSmtp(valeur, '127.0.0.1:8080'), valeur).toThrow(ErreurConfiguration);
    }
  });
});
