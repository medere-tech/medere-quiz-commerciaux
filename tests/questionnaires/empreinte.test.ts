import { describe, expect, it } from 'vitest';

import { empreinteDe } from '@/lib/questionnaires/empreinte';
import type { ContenuEdition, QuestionQuestionnaire } from '@/lib/questionnaires/modele';

function question(id: string, explication = 'Parce que.'): QuestionQuestionnaire {
  return {
    id,
    type: 'vf',
    enonce: `Énoncé ${id}`,
    options: [
      { id: 'vrai', libelle: 'Vrai' },
      { id: 'faux', libelle: 'Faux' },
    ],
    bonnesReponses: ['vrai'],
    explication,
  };
}

function contenu(remplacements: Partial<ContenuEdition> = {}): ContenuEdition {
  return {
    titre: 'T',
    description: 'D',
    questions: [question('q1'), question('q2')],
    seuil: 90,
    plansAction: { reussite: 'Réussite', consolidation: 'Consolidation' },
    mail: { objet: 'O', corps: 'C' },
    mailRappel: { objet: 'RO', corps: 'RC' },
    mailRapport: { objet: 'QO', corps: 'QC {concernes}' },
    effectifConcerne: 12,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
    ...remplacements,
  };
}

describe('empreinteDe', () => {
  it('rend un SHA-256 hexadécimal minuscule', () => {
    expect(empreinteDe(contenu())).toMatch(/^[0-9a-f]{64}$/);
  });

  it("est stable quand l'ordre des clés d'un objet change", () => {
    const a = contenu();
    const b: ContenuEdition = {
      rappelAvantEcheanceJours: 5,
      delaiRattrapageJours: 15,
      cloturePrevueLe: null,
      effectifConcerne: 12,
      mailRapport: { corps: 'QC {concernes}', objet: 'QO' },
      mailRappel: { corps: 'RC', objet: 'RO' },
      mail: { corps: 'C', objet: 'O' },
      plansAction: { consolidation: 'Consolidation', reussite: 'Réussite' },
      seuil: 90,
      questions: [question('q1'), question('q2')].map((q) => ({
        explication: q.explication,
        bonnesReponses: q.bonnesReponses,
        options: q.options.map((o) => ({ libelle: o.libelle, id: o.id })),
        enonce: q.enonce,
        type: q.type,
        id: q.id,
      })),
      description: 'D',
      titre: 'T',
    };
    expect(empreinteDe(b)).toBe(empreinteDe(a));
  });

  it("change quand l'ordre des questions change", () => {
    const inverse = contenu({ questions: [question('q2'), question('q1')] });
    expect(empreinteDe(inverse)).not.toBe(empreinteDe(contenu()));
  });

  it('change quand une virgule change dans une explication', () => {
    const avec = contenu({ questions: [question('q1', 'Oui, bien sûr.'), question('q2')] });
    const sans = contenu({ questions: [question('q1', 'Oui bien sûr.'), question('q2')] });
    expect(empreinteDe(avec)).not.toBe(empreinteDe(sans));
  });

  it('change quand le rappel change : il fait partie de ce qui est figé', () => {
    const autre = contenu({ mailRappel: { objet: 'RO', corps: 'RC, avant le {echeance}' } });
    expect(empreinteDe(autre)).not.toBe(empreinteDe(contenu()));
  });

  it('change quand le rapport d’état ou la clôture prévue changent : ils sont figés', () => {
    const reference = empreinteDe(contenu());
    expect(empreinteDe(contenu({ mailRapport: { objet: 'QO', corps: 'QC {termines}' } }))).not.toBe(reference);
    expect(empreinteDe(contenu({ cloturePrevueLe: '2026-12-31' }))).not.toBe(reference);
  });

  it('change quand le délai de rattrapage ou le rappel changent : ils sont figés (§13.10)', () => {
    const reference = empreinteDe(contenu());
    expect(empreinteDe(contenu({ delaiRattrapageJours: 30 }))).not.toBe(reference);
    expect(empreinteDe(contenu({ rappelAvantEcheanceJours: 4 }))).not.toBe(reference);
    expect(empreinteDe(contenu({ delaiRattrapageJours: 30 }))).not.toBe(
      empreinteDe(contenu({ rappelAvantEcheanceJours: 30 })),
    );
  });

  it('change quand un seul des deux plans change : ils sont figés tous deux (§13.11)', () => {
    const reference = empreinteDe(contenu());
    const reussite = empreinteDe(contenu({ plansAction: { reussite: 'Réussite.', consolidation: 'Consolidation' } }));
    const consolidation = empreinteDe(
      contenu({ plansAction: { reussite: 'Réussite', consolidation: 'Consolidation.' } }),
    );
    expect(reussite).not.toBe(reference);
    expect(consolidation).not.toBe(reference);
    expect(reussite).not.toBe(consolidation);
    // Les deux textes échangés : ce n'est pas le même contenu.
    expect(empreinteDe(contenu({ plansAction: { reussite: 'Consolidation', consolidation: 'Réussite' } }))).not.toBe(
      reference,
    );
  });

  it('ne dépend pas de l’effectif concerné : il reste modifiable après l’ouverture (§13.9)', () => {
    const reference = empreinteDe(contenu());
    expect(empreinteDe(contenu({ effectifConcerne: 13 }))).toBe(reference);
    expect(empreinteDe(contenu({ effectifConcerne: null }))).toBe(reference);
  });

  it('garde une valeur connue : si la sérialisation change, cette empreinte tombe', () => {
    const petit: ContenuEdition = {
      titre: 'é',
      description: '',
      questions: [],
      seuil: 90,
      plansAction: { reussite: 'P', consolidation: 'K' },
      mail: { objet: 'O', corps: 'C' },
      mailRappel: { objet: 'R', corps: 'S' },
      mailRapport: { objet: 'Q', corps: '{concernes}' },
      effectifConcerne: 12,
      cloturePrevueLe: '2026-12-31',
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
    };
    expect(empreinteDe(petit)).toBe(
      // Calculée à part (SHA-256 en Python), sur le JSON canonique écrit à la main,
      // sans l'effectif concerné, qui n'est pas figé (§13.9) :
      // {"cloturePrevueLe":"2026-12-31","delaiRattrapageJours":15,"description":"",
      // "mail":{"corps":"C","objet":"O"},"mailRappel":{"corps":"S","objet":"R"},
      // "mailRapport":{"corps":"{concernes}","objet":"Q"},
      // "plansAction":{"consolidation":"K","reussite":"P"},"questions":[],
      // "rappelAvantEcheanceJours":5,"seuil":90,"titre":"é"}
      '77522f3f39507a84b74b6e0a017a272c26d8bcd3bc34d26c9fea89eadb13899b',
    );
  });

  it('change quand l’intitulé ou la mise en situation d’une question changent : le salarié les voit', () => {
    const reference = empreinteDe(contenu());
    const avec = (champ: 'intitule' | 'contexte') =>
      empreinteDe(contenu({ questions: [{ ...question('q1'), [champ]: 'Consentement' }, question('q2')] }));
    const avecIntitule = avec('intitule');
    const avecContexte = avec('contexte');
    expect(avecIntitule).not.toBe(reference);
    expect(avecContexte).not.toBe(reference);
    // Le même texte, dans l'un ou dans l'autre : ce n'est pas le même contenu.
    expect(avecIntitule).not.toBe(avecContexte);
  });

  it('garde une valeur connue pour une question qui porte intitulé et mise en situation', () => {
    const avecQuestion: ContenuEdition = {
      titre: 'é',
      description: '',
      questions: [
        {
          id: 'q1',
          type: 'vf',
          intitule: 'Consentement',
          contexte: 'Lors d’un événement.',
          enonce: 'Que conclure ?',
          options: [
            { id: 'v', libelle: 'Vrai' },
            { id: 'f', libelle: 'Faux' },
          ],
          bonnesReponses: ['f'],
          explication: 'E',
        },
      ],
      seuil: 90,
      plansAction: { reussite: 'P', consolidation: 'K' },
      mail: { objet: 'O', corps: 'C' },
      mailRappel: { objet: 'R', corps: 'S' },
      mailRapport: { objet: 'Q', corps: '{concernes}' },
      effectifConcerne: 12,
      cloturePrevueLe: '2026-12-31',
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
    };
    expect(empreinteDe(avecQuestion)).toBe(
      // Calculée à part (SHA-256 en Python, `json.dumps` à clés triées), sur le
      // JSON canonique ; la question s'y écrit :
      // {"bonnesReponses":["f"],"contexte":"Lors d’un événement.","enonce":"Que conclure ?",
      // "explication":"E","id":"q1","intitule":"Consentement","options":[…],"type":"vf"}
      'd0558fbb3ed7bb40e7a50b0c16f0973158706f0cdf9403ee775a8d62a4ba4709',
    );
  });
});
