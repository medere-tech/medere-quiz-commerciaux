import { afterEach, describe, expect, it, vi } from 'vitest';

import { DOMAINE_DES_REGLES, estDuDomaine } from '@/lib/auth/domaine';
import { ErreurConfiguration, exigerVariables, listeDAdresses } from '@/lib/env/validation';

describe("Validation des variables d'environnement", () => {
  it('laisse passer une configuration complète', () => {
    const variables = exigerVariables('test', { UNE_VARIABLE: 'valeur' });
    expect(variables.UNE_VARIABLE).toBe('valeur');
  });

  it('échoue et nomme les variables absentes ou vides', () => {
    expect(() =>
      exigerVariables('serveur', {
        PRESENTE: 'valeur',
        ABSENTE: undefined,
        VIDE: '   ',
      }),
    ).toThrowError(ErreurConfiguration);

    try {
      exigerVariables('serveur', { PRESENTE: 'valeur', ABSENTE: undefined, VIDE: '' });
      expect.unreachable("la validation aurait dû échouer");
    } catch (erreur) {
      const message = (erreur as Error).message;
      expect(message).toContain('ABSENTE');
      expect(message).toContain('VIDE');
      expect(message).not.toContain('PRESENTE');
      expect(message).toContain('.env.local');
    }
  });

  it('découpe et normalise la liste des administrateurs', () => {
    expect(listeDAdresses(' Noemie@Medere.fr , dethie@medere.fr ,, ')).toEqual([
      'noemie@medere.fr',
      'dethie@medere.fr',
    ]);
  });
});

describe('Restriction de domaine', () => {
  it('accepte une adresse du domaine, quelle que soit la casse', () => {
    expect(estDuDomaine('Jordan@Medere.fr', DOMAINE_DES_REGLES)).toBe(true);
  });

  it('refuse une adresse extérieure', () => {
    expect(estDuDomaine('visiteur@gmail.com', DOMAINE_DES_REGLES)).toBe(false);
  });

  it('refuse un domaine qui imite le domaine autorisé', () => {
    expect(estDuDomaine('pirate@medere.fr.exemple.com', DOMAINE_DES_REGLES)).toBe(false);
    expect(estDuDomaine('pirate@notmedere.fr', DOMAINE_DES_REGLES)).toBe(false);
    expect(estDuDomaine('pirate@medere.fr@gmail.com', DOMAINE_DES_REGLES)).toBe(false);
  });

  it("refuse une adresse absente ou malformée", () => {
    expect(estDuDomaine(undefined, DOMAINE_DES_REGLES)).toBe(false);
    expect(estDuDomaine('', DOMAINE_DES_REGLES)).toBe(false);
    expect(estDuDomaine('@medere.fr', DOMAINE_DES_REGLES)).toBe(false);
  });
});

/**
 * La validation de `src/lib/env/serveur.ts`, au chargement du module, comme au
 * démarrage du serveur. Chaque cas repart d'un module neuf : la validation
 * n'a lieu qu'une fois par chargement.
 */
describe('Configuration serveur : les listes de rôles', () => {
  const COMPLETE = {
    NEXT_PUBLIC_FIREBASE_API_KEY: 'factice-api-key',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'demo-medere-quiz.firebaseapp.com',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-medere-quiz',
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'demo-medere-quiz.appspot.com',
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '000000000000',
    NEXT_PUBLIC_FIREBASE_APP_ID: '1:000000000000:web:0000000000000000000000',
    NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY: 'factice-recaptcha',
    FIREBASE_ADMIN_PROJECT_ID: 'demo-medere-quiz',
    FIREBASE_ADMIN_CLIENT_EMAIL: 'factice@demo-medere-quiz.iam.gserviceaccount.com',
    FIREBASE_ADMIN_PRIVATE_KEY: 'FACTICE',
    AIRTABLE_TOKEN: 'patFACTICE',
    AIRTABLE_BASE_ID: 'appFACTICE',
    AIRTABLE_TABLE_FORMATIONS: 'tblFACTICE',
    CRON_SECRET: '0123456789abcdef0123456789abcdef',
    ALLOWED_EMAIL_DOMAIN: 'medere.fr',
    ADMIN_EMAILS: 'noemie@medere.fr, harry@medere.fr, dethie@medere.fr',
    QUALITE_EMAILS: 'Justine@medere.fr, harry@medere.fr, dethie@medere.fr',
    MAIL_EXPEDITEUR: 'Qualite@medere.fr',
    // Factice : seize lettres minuscules, la forme d'un mot de passe d'application.
    MAIL_MOT_DE_PASSE_APPLICATION: 'motdepassefactic',
  };

  async function charger(variables: Record<string, string | undefined>) {
    vi.resetModules();
    for (const [nom, valeur] of Object.entries({ ...COMPLETE, ...variables })) {
      vi.stubEnv(nom, valeur);
    }
    return import('@/lib/env/serveur');
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('expose les adresses qualité, normalisées', async () => {
    const { envServeur } = await charger({});
    expect(envServeur.adressesQualite).toEqual([
      'justine@medere.fr',
      'harry@medere.fr',
      'dethie@medere.fr',
    ]);
    expect(envServeur.adressesAdministrateurs).toEqual([
      'noemie@medere.fr',
      'harry@medere.fr',
      'dethie@medere.fr',
    ]);
  });

  // Après `resetModules`, la classe `ErreurConfiguration` du module rechargé
  // n'est plus celle importée en tête de ce fichier : on compare son nom.
  it('refuse une configuration sans QUALITE_EMAILS', async () => {
    await expect(charger({ QUALITE_EMAILS: undefined })).rejects.toMatchObject({
      name: 'ErreurConfiguration',
      message: expect.stringContaining('QUALITE_EMAILS'),
    });
  });

  it('refuse une QUALITE_EMAILS vide ou sans adresse exploitable', async () => {
    await expect(charger({ QUALITE_EMAILS: '  ' })).rejects.toMatchObject({
      name: 'ErreurConfiguration',
    });
    await expect(charger({ QUALITE_EMAILS: ' , ,' })).rejects.toMatchObject({
      name: 'ErreurConfiguration',
      message: expect.stringContaining('QUALITE_EMAILS'),
    });
  });

  it('refuse une adresse qualité hors du domaine', async () => {
    await expect(
      charger({ QUALITE_EMAILS: 'justine@medere.fr, justine@gmail.com' }),
    ).rejects.toMatchObject({
      name: 'ErreurConfiguration',
      message: expect.stringMatching(/QUALITE_EMAILS[\s\S]*justine@gmail\.com/),
    });
  });

  it('expose la configuration du mail : expéditeur normalisé, mot de passe tel quel', async () => {
    const { envServeur } = await charger({});
    expect(envServeur.mail).toEqual({
      expediteur: 'qualite@medere.fr',
      motDePasseApplication: 'motdepassefactic',
    });
  });

  it('refuse une configuration sans l’une des deux variables du mail', async () => {
    for (const nom of ['MAIL_EXPEDITEUR', 'MAIL_MOT_DE_PASSE_APPLICATION']) {
      await expect(charger({ [nom]: undefined })).rejects.toMatchObject({
        name: 'ErreurConfiguration',
        message: expect.stringContaining(nom),
      });
    }
  });

  it('refuse un expéditeur hors du domaine, sans citer la valeur', async () => {
    const erreur = await charger({ MAIL_EXPEDITEUR: 'qualite@gmail.com' }).then(
      () => null,
      (raison: unknown) => raison,
    );
    expect(erreur).toMatchObject({
      name: 'ErreurConfiguration',
      message: expect.stringMatching(/MAIL_EXPEDITEUR[\s\S]*medere\.fr/),
    });
    expect((erreur as Error).message).not.toContain('qualite@gmail.com');
  });

  it('refuse un expéditeur qui n’est pas une adresse simple, même dans le domaine, sans citer la valeur', async () => {
    for (const adresse of ['qualite@medere.fr\r\nBcc: tous@medere.fr', 'qua lite@medere.fr', 'Qualité <qualite@medere.fr>']) {
      const erreur = await charger({ MAIL_EXPEDITEUR: adresse }).then(
        () => null,
        (raison: unknown) => raison,
      );
      expect(erreur).toMatchObject({
        name: 'ErreurConfiguration',
        message: expect.stringContaining('MAIL_EXPEDITEUR'),
      });
      expect((erreur as Error).message).not.toContain('qualite@medere.fr');
      expect((erreur as Error).message).not.toContain('qua lite');
    }
  });

  /**
   * Le mot de passe d'application : un cas par forme refusée, et la forme
   * acceptée. Aucun message ne cite la valeur — elle ouvre la boîte.
   */
  describe('MAIL_MOT_DE_PASSE_APPLICATION', () => {
    async function refus(valeur: string | undefined): Promise<Error> {
      const erreur = await charger({ MAIL_MOT_DE_PASSE_APPLICATION: valeur }).then(
        () => null,
        (raison: unknown) => raison,
      );
      expect(erreur).toMatchObject({
        name: 'ErreurConfiguration',
        message: expect.stringContaining('MAIL_MOT_DE_PASSE_APPLICATION'),
      });
      if (valeur) expect((erreur as Error).message).not.toContain(valeur.trim());
      return erreur as Error;
    }

    it('absent : refusé', async () => {
      await refus(undefined);
    });

    it('quinze lettres : refusé, avec la forme attendue', async () => {
      expect((await refus('motdepassefacti')).message).toMatch(/seize lettres minuscules/);
    });

    it('dix-sept lettres : refusé', async () => {
      await refus('motdepassefactica');
    });

    it('avec les espaces que Google affiche : refusé, avec la consigne de les retirer, sans nettoyage silencieux', async () => {
      const message = (await refus('motd epas sefa ctic')).message;
      expect(message).toMatch(/espaces/);
      expect(message).toMatch(/quatre/);
      expect(message).toMatch(/retirez-les/);
      expect(message).not.toContain('motdepassefactic');
      // Un espace en bout de valeur, invisible au collage, est refusé de même.
      expect((await refus('motdepassefactic ')).message).toMatch(/retirez-les/);
    });

    it('avec des majuscules : refusé', async () => {
      await refus('MotDePasseFactic');
      await refus('MOTDEPASSEFACTIC');
    });

    it('avec un chiffre ou un tiret : refusé', async () => {
      await refus('motdepassefacti1');
      await refus('motd-epas-sefa-c');
    });

    it('seize lettres minuscules : accepté, tel quel', async () => {
      const { envServeur } = await charger({ MAIL_MOT_DE_PASSE_APPLICATION: 'abcdefghijklmnop' });
      expect(envServeur.mail.motDePasseApplication).toBe('abcdefghijklmnop');
    });
  });

  it('garde les contrôles de ADMIN_EMAILS', async () => {
    await expect(charger({ ADMIN_EMAILS: 'noemie@gmail.com' })).rejects.toMatchObject({
      name: 'ErreurConfiguration',
      message: expect.stringContaining('ADMIN_EMAILS'),
    });
  });
});
