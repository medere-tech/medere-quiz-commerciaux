import { describe, expect, it } from 'vitest';

import { chaineCss, vueAttestation } from '@/lib/qualite/attestation';
import type { DonneesAttestation } from '@/lib/serveur/questionnaires';

import { passation, resultats } from '../aide/resultats';

/**
 * B7 · L'attestation mise en phrases. Une pièce nominative qui sort de
 * l'outil (décision du 4 décembre 2026) : les noms y sont, les adresses et
 * les erreurs SMTP n'y sont pas, et elle dit d'elle-même ce qu'elle est.
 */

/** Le 4 décembre 2026 à 15 h 52, heure de Paris. */
const GENERE = Date.UTC(2026, 11, 4, 14, 52);

function donnees(
  remplacements: Partial<DonneesAttestation> = {},
  edition: Partial<DonneesAttestation['edition']> = {},
): DonneesAttestation {
  return {
    ...resultats({}, { titre: 'Respect et égalité', ...edition }),
    genereLeMs: GENERE,
    generePar: 'justine@medere.fr',
    notes: ['Note sur l’horloge.', 'Note sur les tentatives.'],
    ...remplacements,
  };
}

describe('vueAttestation, ce que la pièce dit d’elle-même', () => {
  it('la phrase de provenance, mot pour mot, avec « Ne pas diffuser »', () => {
    expect(vueAttestation(donnees()).provenance).toBe(
      'Attestation nominative du questionnaire de conformité « Respect et égalité », édition n° 2, ' +
        'générée le 04/12/2026 à 15:52 par justine@medere.fr. ' +
        'Document confidentiel, destiné à l’équipe qualité de Médéré et aux organismes de contrôle habilités. ' +
        'Ne pas diffuser.',
    );
  });

  it('le nom du document : titre, édition, nature et jour de Paris', () => {
    expect(vueAttestation(donnees()).nomDocument).toBe('respect-et-egalite-edition-2-attestation-2026-12-04');
    // 23 h 30 UTC le 4 décembre, c'est 0 h 30 le 5 à Paris : le jour du nom est celui de Paris.
    expect(vueAttestation(donnees({ genereLeMs: Date.UTC(2026, 11, 4, 23, 30) })).nomDocument).toBe(
      'respect-et-egalite-edition-2-attestation-2026-12-05',
    );
  });

  it('l’en-tête répété : titre, édition, jour de génération, nominatif et confidentiel', () => {
    expect(vueAttestation(donnees()).enTeteRepete).toBe(
      'Respect et égalité · édition n° 2 · générée le 04/12/2026 · nominatif, confidentiel',
    );
  });

  it('l’édition, avec l’année : close, ou encore ouverte à l’instant du document', () => {
    expect(vueAttestation(donnees()).edition).toBe(
      'Édition n° 2, ouverte le 1er décembre 2026, encore ouverte le 4 décembre 2026 à 15 h 52',
    );
    const close = donnees({}, { statut: 'close', closeLeMs: Date.UTC(2026, 11, 19, 17) });
    expect(vueAttestation(close).edition).toBe(
      'Édition n° 2, ouverte le 1er décembre 2026, close le 19 décembre 2026 à 18 h 00',
    );
  });

  it('l’empreinte entière, et le résultat de sa vérification', () => {
    expect(vueAttestation(donnees()).empreinte).toBe(
      'Empreinte 9f2c4e81d0aa11bb22cc33dd44ee55ffb37a71 — contenu vérifié : identique à celui de l’ouverture',
    );
    expect(vueAttestation(donnees({ empreinteVerifiee: false, passationsEmpreinteDifferente: 2 })).empreinte).toMatch(
      /vérification en échec : 2 tentatives portent une autre empreinte$/,
    );
  });
});

describe('vueAttestation, les totaux', () => {
  it('les huit totaux de la maquette, dans son ordre', () => {
    expect(vueAttestation(donnees()).totaux).toEqual([
      { libelle: 'Tentatives terminées', valeur: '19' },
      { libelle: 'En cours', valeur: '2' },
      { libelle: 'Interrompues par la clôture', valeur: '0' },
      { libelle: 'Plans de réussite', valeur: '9' },
      { libelle: 'Plans de consolidation', valeur: '10' },
      { libelle: 'N’ont pas commencé', valeur: '3, d’après l’effectif déclaré (18)' },
      { libelle: 'Réussite au premier passage', valeur: '6 sur 14, 43 %' },
      { libelle: 'Réussite finale', valeur: '9 sur 14, 64 %' },
    ]);
  });

  it('« En cours à la clôture » sur une édition close ; un tiret sans effectif ni taux', () => {
    const base = donnees({}, { statut: 'close', closeLeMs: GENERE });
    const vue = vueAttestation({
      ...base,
      effectif: { ...base.effectif, courant: null },
      compteurs: { ...base.compteurs, pasCommence: null },
      taux: { premierPassage: { reussis: 0, sur: 0, pourcentage: null }, final: { reussis: 0, sur: 0, pourcentage: null } },
    });
    expect(vue.totaux.map((t) => t.libelle)).toContain('En cours à la clôture');
    expect(vue.totaux.filter((t) => t.valeur === '—').map((t) => t.libelle)).toEqual([
      'N’ont pas commencé',
      'Réussite au premier passage',
      'Réussite finale',
    ]);
  });
});

describe('vueAttestation, les tentatives', () => {
  const lignes = [
    passation('camille', 1, {
      nom: 'Camille Roux',
      pourcentage: 83,
      reussi: false,
      planRemis: 'consolidation',
      mail: {
        envoiId: 'm1',
        statut: 'echec',
        envoyeLeMs: null,
        tentatives: 3,
        derniereErreur: '550 5.1.1 <camille.roux@medere.fr>: Recipient address rejected',
        definitif: true,
        natureErreur: 'refusServeur',
      },
    }),
    passation('camille', 2, { nom: 'Camille Roux' }),
    passation('lea', 1, {
      nom: 'Léa Fournier',
      statut: 'interrompue',
      termineLeMs: null,
      pourcentage: null,
      reussi: null,
      planRemis: null,
      mail: null,
      interrompueLeMs: Date.UTC(2026, 11, 19, 17),
    }),
    passation('ines', 1, {
      nom: 'Inès Morel',
      statut: 'enCours',
      termineLeMs: null,
      pourcentage: null,
      reussi: null,
      planRemis: null,
      mail: null,
    }),
  ];

  it('une ligne par tentative : nom, numéro, statut, dates avec l’année, score, plan', () => {
    expect(vueAttestation(donnees({ passations: lignes })).tentatives).toEqual([
      {
        salarie: 'Camille Roux',
        numero: 1,
        statut: 'Terminée',
        commencee: '02/12/2026 09:30',
        terminee: '02/12/2026 09:40',
        score: '83 %',
        plan: 'Consolidation',
      },
      {
        salarie: 'Camille Roux',
        numero: 2,
        statut: 'Terminée',
        commencee: '02/12/2026 09:30',
        terminee: '02/12/2026 09:40',
        score: '92 %',
        plan: 'Réussite',
      },
      {
        salarie: 'Léa Fournier',
        numero: 1,
        statut: 'Interrompue par la clôture',
        commencee: '02/12/2026 09:30',
        terminee: '19/12/2026 18:00',
        score: '—',
        plan: '—',
      },
      {
        salarie: 'Inès Morel',
        numero: 1,
        statut: 'En cours',
        commencee: '02/12/2026 09:30',
        terminee: '—',
        score: '—',
        plan: '—',
      },
    ]);
  });

  it('aucune adresse, aucune erreur SMTP, aucun identifiant n’entre dans la vue', () => {
    const charge = JSON.stringify(vueAttestation(donnees({ passations: lignes })));
    // La seule adresse est celle de la personne qui a généré la pièce, dans la provenance.
    expect(charge.match(/[\w.-]+@[\w-]+(?:\.[\w-]+)+/g)).toEqual(['justine@medere.fr']);
    expect(charge).not.toContain('550');
    expect(charge).not.toContain('Recipient');
    expect(charge).not.toContain('camille');
    expect(charge).not.toContain('m1');
  });
});

describe('vueAttestation, les rapports d’état', () => {
  it('sans aucune adresse, pas même celle d’un destinataire refusé', () => {
    const vue = vueAttestation(
      donnees({
        rapports: [
          {
            envoiId: 'r1',
            moment: 'hebdomadaire',
            jour: '2026-12-07',
            statut: 'envoye',
            envoyeLeMs: Date.UTC(2026, 11, 7, 7),
            definitif: false,
            natureErreur: null,
            destinatairesRefuses: [],
          },
          {
            envoiId: 'r2',
            moment: 'hebdomadaire',
            jour: '2026-12-14',
            statut: 'envoye',
            envoyeLeMs: Date.UTC(2026, 11, 14, 7),
            definitif: false,
            natureErreur: null,
            destinatairesRefuses: [{ adresse: 'harry@medere.fr', codeSmtp: 550 }],
          },
          {
            envoiId: 'r3',
            moment: 'cloture',
            jour: '2026-12-19',
            statut: 'echec',
            envoyeLeMs: null,
            definitif: true,
            natureErreur: 'refusServeur',
            destinatairesRefuses: [],
          },
        ],
      }),
    );
    expect(vue.rapports).toEqual([
      'Hebdomadaire, lundi 7 décembre 2026 : envoyé le 7 décembre 2026 à 8 h 00',
      'Hebdomadaire, lundi 14 décembre 2026 : envoyé le 14 décembre 2026 à 8 h 00, refusé pour une adresse (code 550)',
      'De clôture, 19 décembre 2026 : en échec',
    ]);
  });

  it('le rapport de clôture manquant d’une édition close, avec son motif', () => {
    const vue = vueAttestation(
      donnees(
        {
          rapportClotureEnEchec: { motif: 'Les chiffres de la clôture sont illisibles.', leMs: GENERE },
          rapportFinal: { envoiId: 'x', existe: false, statut: null, envoyeLeMs: null, definitif: false, aProduire: true },
        },
        { statut: 'close', closeLeMs: GENERE },
      ),
    );
    expect(vue.rapportManquant).toBe(
      'Le rapport de clôture n’a pas été produit. Motif : Les chiffres de la clôture sont illisibles.',
    );
    expect(vueAttestation(donnees()).rapportManquant).toBeNull();
  });
});

describe('chaineCss', () => {
  it('ne laisse pas un titre refermer le <style> ni la chaîne', () => {
    const chaine = chaineCss('a "b" \\ </style><script>x</script>\nfin');
    expect(chaine).not.toContain('<');
    expect(chaine).toBe('"a \\"b\\" \\\\ \\3C /style>\\3C script>x\\3C /script> fin"');
  });
});
