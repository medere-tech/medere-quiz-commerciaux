import { describe, expect, it, vi } from 'vitest';

// Le module tire, par ses imports, la configuration du serveur : elle n'a rien à dire ici.
vi.mock(import('@/lib/env/serveur'), () => ({
  envServeur: {
    projetId: 'demo-medere-quiz',
    clientEmail: '',
    clePrivee: '',
    domaineAutorise: 'medere.fr' as const,
    adressesAdministrateurs: [],
    adressesQualite: [],
    airtable: { jeton: '', baseId: '', tableFormations: '' },
    secretCron: '',
    mail: { expediteur: '', motDePasseApplication: '' },
  },
}));

const { adresseApplication, DETAIL_SANS_ADRESSE, lienDeLEdition, MESSAGE_SANS_ADRESSE } = await import(
  '@/lib/serveur/rapports'
);

/**
 * L'adresse du lien du rapport d'état. **Aucun mail ne part avec un lien local
 * en production** : sans `VERCEL_PROJECT_PRODUCTION_URL`, le rendu lève.
 */
describe('adresseApplication', () => {
  it('en production, avec la variable : le domaine de production, en https, sans barre finale', () => {
    expect(adresseApplication({ NODE_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'quiz.medere.fr' })).toBe(
      'https://quiz.medere.fr',
    );
    expect(adresseApplication({ NODE_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: ' quiz.medere.fr/ ' })).toBe(
      'https://quiz.medere.fr',
    );
  });

  it('en production, sans la variable : lève, et dit quoi faire — même sans VERCEL, absente avec elle', () => {
    for (const env of [
      { NODE_ENV: 'production' },
      { NODE_ENV: 'production', VERCEL: '1' },
      { NODE_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: '  ' },
    ]) {
      expect(() => adresseApplication(env), JSON.stringify(env)).toThrow(DETAIL_SANS_ADRESSE);
    }
    // Le détail technique, pour les journaux : la variable et le réglage Vercel.
    expect(DETAIL_SANS_ADRESSE).toMatch(/Exposez les variables système/);
    expect(() => lienDeLEdition('e1', { NODE_ENV: 'production' })).toThrow(DETAIL_SANS_ADRESSE);
  });

  it('le motif montré à la qualité dit quoi faire, sans nom de variable ni réglage Vercel', () => {
    expect(MESSAGE_SANS_ADRESSE).toBe(
      'Le rapport n’a pas pu être produit : l’adresse de l’application n’est pas configurée sur le serveur. ' +
        'Prévenez l’administrateur technique ; une fois la configuration corrigée, utilisez « Produire le rapport final ».',
    );
    expect(MESSAGE_SANS_ADRESSE).not.toMatch(/VERCEL|NODE_ENV|Vercel|[A-Z]{2,}_[A-Z]/);
  });

  it('en développement, sans la variable : le repli local, et lui seul', () => {
    expect(adresseApplication({ NODE_ENV: 'development' })).toBe('http://localhost:3000');
    expect(adresseApplication({})).toBe('http://localhost:3000');
    expect(lienDeLEdition('e1', { NODE_ENV: 'development' })).toBe('http://localhost:3000/qualite/editions/e1');
    // La variable l'emporte partout où elle est posée.
    expect(adresseApplication({ NODE_ENV: 'development', VERCEL_PROJECT_PRODUCTION_URL: 'quiz.medere.fr' })).toBe(
      'https://quiz.medere.fr',
    );
  });
});
