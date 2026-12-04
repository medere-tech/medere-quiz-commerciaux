import type { ResultatsEdition } from '@/lib/serveur/questionnaires';

/**
 * Des résultats d'édition tels que `resultatsEdition` les rend (B6) : l'édition
 * n° 2 de la maquette, ouverte le 1er décembre 2026, quinze salariés ayant
 * commencé. Écrit champ à champ, sans conversion : un champ ajouté au type du
 * serveur ne compile plus ici tant qu'on ne l'a pas posé.
 */

/** Le 17 décembre 2026 à 11 h 00, heure de Paris. */
export const MAINTENANT = Date.UTC(2026, 11, 17, 10);

export function resultats(remplacements: Partial<ResultatsEdition> = {}, edition: Partial<ResultatsEdition['edition']> = {}): ResultatsEdition {
  return {
    edition: {
      titre: 'Comportements inappropriés',
      description: '',
      questions: [],
      seuil: 80,
      plansAction: { reussite: 'R', consolidation: 'C' },
      mail: { objet: 'o', corps: 'c' },
      mailRappel: { objet: 'o', corps: 'c' },
      mailRapport: { objet: 'o', corps: 'c' },
      effectifConcerne: 18,
      cloturePrevueLe: '2027-01-15',
      delaiRattrapageJours: 15,
      rappelAvantEcheanceJours: 5,
      id: 'e2',
      questionnaireId: 'q1',
      numero: 2,
      statut: 'ouverte',
      empreinte: '9f2c4e81d0aa11bb22cc33dd44ee55ffb37a71',
      version: 3,
      creeLeMs: null,
      modifieLeMs: null,
      modifiePar: null,
      ouverteLeMs: Date.UTC(2026, 11, 1, 8),
      closeLeMs: null,
      ouvertePar: 'justine@medere.fr',
      closePar: null,
      ...edition,
    },
    effectif: { courant: 18, ouverture: 15, historique: [], incoherent: false },
    compteurs: {
      salaries: 15,
      pasCommence: 3,
      parEtat: { aFaire: 0, enCours: 2, reussi: 9, rattrapageAttendu: 2, delaiDepasse: 2, rattrapageClos: 0, interrompu: 0 },
      tentativesTerminees: 19,
      tentativesEnCours: 2,
      tentativesInterrompues: 0,
      plansRemis: { reussite: 9, consolidation: 10 },
    },
    taux: {
      premierPassage: { reussis: 6, sur: 14, pourcentage: 43 },
      final: { reussis: 9, sur: 14, pourcentage: 64 },
    },
    cloture: { rattrapageAttendu: 3, dontEnCours: 1, enCoursSansEchec: 1, derniereEcheance: Date.UTC(2026, 11, 18, 13, 30) },
    passations: [],
    salaries: [],
    rapports: [],
    rapportClotureEnEchec: null,
    rapportFinal: { envoiId: 'e2_rapport_cloture', existe: false, statut: null, envoyeLeMs: null, definitif: false, aProduire: false },
    empreinteVerifiee: true,
    passationsEmpreinteDifferente: 0,
    ...remplacements,
  };
}
