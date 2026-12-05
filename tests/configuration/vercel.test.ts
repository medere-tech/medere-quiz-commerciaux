import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * `vercel.json` ne peut pas dire pourquoi il porte ce qu'il porte : JSON n'a
 * pas de commentaire, et Vercel refuse au déploiement toute clé qu'il ne
 * connaît pas. L'explication vit donc ici, dans la route du cron
 * (`src/app/api/airtable/sync/route.ts`) et au README.
 *
 * **Un seul cron, à 8 h UTC** (conception, §13.7) : 9 h à Paris l'hiver, 10 h
 * l'été. À 4 h, les rappels aux salariés arrivaient sous la pile de la nuit ;
 * la synchronisation n'a besoin que d'un passage par jour. Le plan Hobby n'en
 * autorise pas davantage.
 */

const POURQUOI_L_HEURE =
  'Le cron passe à 8 h UTC, soit 9 h à Paris l’hiver et 10 h l’été : un rappel envoyé plus tôt arrive ' +
  'sous la pile de la nuit (conception, §13.7). Un seul cron, sur /api/airtable/sync.';
const POURQUOI_LES_CLES =
  'Vercel refuse au déploiement toute clé qu’il ne connaît pas, et JSON n’a pas de commentaire : ' +
  'l’explication va dans la route du cron ou au README, jamais dans vercel.json.';

const configuration = JSON.parse(readFileSync('vercel.json', 'utf8')) as Record<string, unknown>;

describe('vercel.json', () => {
  it('ne déclare qu’un cron, sur /api/airtable/sync, à 8 h UTC', () => {
    expect(configuration.crons, POURQUOI_L_HEURE).toEqual([{ path: '/api/airtable/sync', schedule: '0 8 * * *' }]);
  });

  it('n’a aucune clé de premier niveau autre que crons', () => {
    expect(Object.keys(configuration), POURQUOI_LES_CLES).toEqual(['crons']);
  });

  it('aucun cron ne porte de clé autre que path et schedule', () => {
    const crons = Array.isArray(configuration.crons) ? (configuration.crons as Record<string, unknown>[]) : [];
    for (const cron of crons) {
      expect(Object.keys(cron).sort(), POURQUOI_LES_CLES).toEqual(['path', 'schedule']);
    }
  });
});
