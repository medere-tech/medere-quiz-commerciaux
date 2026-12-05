import { describe, expect, it } from 'vitest';

import { empreinteDe } from '@/lib/questionnaires/empreinte';
import { formeContenu } from '@/lib/questionnaires/forme';

/**
 * La forme d'un contenu, sur l'intitulé et la mise en situation d'une
 * question : facultatifs tous deux, absents plutôt que vides.
 */

function brut(question: Record<string, unknown>): Record<string, unknown> {
  return {
    titre: 'T',
    description: 'D',
    questions: [
      {
        id: 'q1',
        type: 'vf',
        enonce: 'Que conclure ?',
        options: [
          { id: 'v', libelle: 'Vrai' },
          { id: 'f', libelle: 'Faux' },
        ],
        bonnesReponses: ['f'],
        explication: 'E',
        ...question,
      },
    ],
    seuil: 90,
    plansAction: { reussite: 'P', consolidation: 'K' },
    mail: { objet: 'O', corps: 'C' },
    mailRappel: { objet: 'R', corps: 'S' },
    mailRapport: { objet: 'Q', corps: '{concernes}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
  };
}

describe('formeContenu, intitulé et mise en situation', () => {
  it('les garde tels qu’ils ont été tapés', () => {
    const lu = formeContenu(brut({ intitule: 'Consentement', contexte: '  Lors d’un événement Médéré.  ' }));
    expect(lu?.questions[0]).toMatchObject({ intitule: 'Consentement', contexte: '  Lors d’un événement Médéré.  ' });
  });

  it('absents, null ou blancs : la clé n’existe pas', () => {
    for (const valeur of [undefined, null, '', '   ', '\n']) {
      const question = formeContenu(brut({ intitule: valeur, contexte: valeur }))?.questions[0];
      expect(question).toBeDefined();
      expect(question).not.toHaveProperty('intitule');
      expect(question).not.toHaveProperty('contexte');
    }
  });

  it('un intitulé blanc ne change pas l’empreinte : c’est une question sans intitulé', () => {
    const sans = formeContenu(brut({}));
    const blanc = formeContenu(brut({ intitule: '  ', contexte: '' }));
    if (!sans || !blanc) throw new Error('Deux contenus lisibles étaient attendus.');
    expect(empreinteDe(blanc)).toBe(empreinteDe(sans));
  });

  it('autre chose qu’un texte : la forme ne va pas', () => {
    expect(formeContenu(brut({ intitule: 4 }))).toBeNull();
    expect(formeContenu(brut({ contexte: ['Lors d’un événement'] }))).toBeNull();
  });

  it('une clé inconnue de la question ne passe toujours pas', () => {
    expect(formeContenu(brut({ intitule: 'I', indice: 'La réponse est Faux' }))?.questions[0]).not.toHaveProperty(
      'indice',
    );
  });
});
