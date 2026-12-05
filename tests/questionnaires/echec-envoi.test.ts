import { describe, expect, it } from 'vitest';

import { estNatureEchec, NATURES_ECHEC, phraseEchec, STATUTS_ENVOI } from '@/lib/questionnaires/envoi';

/**
 * Le motif d'un échec d'envoi tel que la qualité le lit dans B6 : ce qui ne va
 * pas, et qui prévenir. Le texte technique — code SMTP, réponse du serveur,
 * nom de variable — reste au journal du serveur (`journaliserEchec`).
 */

describe('phraseEchec : ce qui ne va pas, et qui prévenir', () => {
  it('le mot de passe révoqué : la cause probable, la conséquence, qui prévenir, puis relancer', () => {
    expect(phraseEchec('echec', 'authentification')).toBe(
      'Le serveur de messagerie refuse la connexion de l’outil : son mot de passe d’envoi a sans doute été ' +
        'révoqué. Aucun mail ne part tant qu’il n’est pas remplacé : prévenez l’administrateur technique, ' +
        'puis relancez.',
    );
  });

  it('la liste des destinataires : la qualité la corrige elle-même, sans prévenir personne', () => {
    const phrase = phraseEchec('echec', 'destinataires');
    expect(phrase).toContain('Corrigez-la sur la page du questionnaire, puis relancez.');
    expect(phrase).not.toContain('administrateur');
  });

  it('un échec plus ancien que le champ dit que son motif n’a pas été enregistré', () => {
    expect(phraseEchec('echec', null)).toBe(
      'Le motif de cet échec n’a pas été enregistré. Relancez ; si l’échec se reproduit, prévenez ' +
        'l’administrateur technique.',
    );
  });

  it('chaque nature a sa phrase, sans code SMTP, sans nom de variable, sans nom de personne', () => {
    const phrases = NATURES_ECHEC.map((nature) => phraseEchec('echec', nature));
    expect(new Set(phrases).size).toBe(NATURES_ECHEC.length);
    for (const phrase of phrases) {
      expect(phrase).not.toMatch(/\d{3}|SMTP|MAIL_|[A-Z]{4,}|Déthié|Harry|Justine|Noémie/);
      expect(phrase).toMatch(/\.$/);
    }
  });

  it('hors d’un échec, aucun motif', () => {
    for (const statut of STATUTS_ENVOI.filter((s) => s !== 'echec')) {
      expect(phraseEchec(statut, 'authentification')).toBeNull();
    }
  });

  it('une nature inconnue en base n’en est pas une', () => {
    expect(estNatureEchec('authentification')).toBe(true);
    expect(estNatureEchec('Authentification')).toBe(false);
    expect(estNatureEchec(null)).toBe(false);
  });
});
