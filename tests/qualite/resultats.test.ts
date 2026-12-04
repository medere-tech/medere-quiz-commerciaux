import { describe, expect, it } from 'vitest';

import {
  etatEnvoi,
  MESSAGE_EFFECTIF_INCOHERENT,
  phrasesCloture,
  phraseRefuses,
  TEXTE_FIGE_A_LA_CLOTURE,
  TEXTE_TENTATIVES_FERMEES,
  titreRapport,
  vueResultats,
} from '@/lib/qualite/resultats';

import { MAINTENANT, resultats } from '../aide/resultats';

/**
 * B6 · ce que la page met en phrases avant de l'envoyer au navigateur.
 *
 * Les instants sont en UTC ; l'écran parle à l'heure de Paris (UTC+1 en
 * décembre) : `Date.UTC(2026, 11, 1, 8)` est le 1er décembre à 9 h 00.
 */

const JOUR_MS = 24 * 60 * 60 * 1000;

describe('la confirmation de clôture : qui perd quoi, deux libellés pour deux conséquences', () => {
  const cloture = (rattrapageAttendu: number, dontEnCours: number, enCoursSansEchec: number, derniereEcheance: number | null = null) =>
    phrasesCloture({ rattrapageAttendu, dontEnCours, enCoursSansEchec, derniereEcheance }, MAINTENANT);

  it('la phrase demandée le 3 décembre : 3 en rattrapage dont 1 en cours se disent 2 et 1, sans « rattrapage attendu »', () => {
    const { fige, avertissements } = cloture(3, 1, 1, Date.UTC(2026, 11, 18, 13, 30));
    expect(fige).toBe(TEXTE_FIGE_A_LA_CLOTURE);
    expect(avertissements).toEqual([
      '2 salariés perdront leur délai de rattrapage, et 1 perdra la tentative qu’il est en train de passer. La dernière échéance est le 18 décembre.',
      '1 passation en cours, sans échec antérieur, sera fermée.',
      TEXTE_TENTATIVES_FERMEES,
    ]);
    expect(avertissements.join(' ')).not.toContain('rattrapage attendu');
  });

  it('au singulier, et sans la catégorie vide : ni « 0 », ni « et », ni tentatives fermées', () => {
    expect(cloture(1, 0, 0).avertissements).toEqual(['1 salarié perdra son délai de rattrapage.']);
  });

  it('seulement des tentatives de rattrapage en cours : le nom revient, au pluriel', () => {
    expect(cloture(2, 2, 0).avertissements).toEqual([
      '2 salariés perdront la tentative qu’ils sont en train de passer.',
      TEXTE_TENTATIVES_FERMEES,
    ]);
    expect(cloture(1, 1, 0).avertissements[0]).toBe('1 salarié perdra la tentative qu’il est en train de passer.');
  });

  it('plusieurs délais et plusieurs tentatives : les deux au pluriel', () => {
    expect(cloture(5, 2, 0).avertissements[0]).toBe(
      '3 salariés perdront leur délai de rattrapage, et 2 perdront la tentative qu’ils sont en train de passer.',
    );
  });

  it('seulement des passations sans échec : leur phrase seule, au pluriel', () => {
    expect(cloture(0, 0, 2).avertissements).toEqual([
      '2 passations en cours, sans échec antérieur, seront fermées.',
      TEXTE_TENTATIVES_FERMEES,
    ]);
  });

  it('personne de concerné : la confirmation ne parle que de ce qui est figé', () => {
    expect(cloture(0, 0, 0, null)).toEqual({ fige: TEXTE_FIGE_A_LA_CLOTURE, avertissements: [] });
  });

  it('chaque salarié et chaque tentative annoncés une fois : les nombres dits rendent les quatre valeurs', () => {
    for (const [r, d, s] of [[3, 1, 1], [4, 4, 0], [2, 0, 3], [7, 3, 2]] as const) {
      const texte = cloture(r, d, s).avertissements.join(' ');
      const nombres = [...texte.matchAll(/(\d+) (?:salariés?|perdra|perdront|passations?)/g)].map((m) => Number(m[1]));
      // Délai perdu + tentative perdue = rattrapage attendu ; plus les passations sans échec.
      expect(nombres.reduce((a, b) => a + b, 0), texte).toBe(r + s);
    }
  });
});

describe('les rapports d’état, sans un nom', () => {
  it('le lundi et la clôture se nomment par leur jour de constat, à Paris', () => {
    expect(titreRapport({ moment: 'hebdomadaire', jour: '2026-12-07' }, MAINTENANT)).toBe('Rapport du lundi 7 décembre');
    expect(titreRapport({ moment: 'cloture', jour: '2026-12-01' }, MAINTENANT)).toBe('Rapport de clôture du 1er décembre');
    // Relu l'année suivante, l'année s'ajoute.
    expect(titreRapport({ moment: 'hebdomadaire', jour: '2026-12-07' }, Date.UTC(2027, 5, 1))).toBe(
      'Rapport du lundi 7 décembre 2026',
    );
  });

  it('seul un échec définitif offre « Relancer » ; l’autre attend la reprise automatique', () => {
    expect(etatEnvoi({ statut: 'echec', envoyeLeMs: null, definitif: true }, MAINTENANT)).toEqual({
      ton: 'echec',
      texte: 'En échec',
      relancer: true,
    });
    expect(etatEnvoi({ statut: 'echec', envoyeLeMs: null, definitif: false }, MAINTENANT).relancer).toBe(false);
    expect(etatEnvoi({ statut: 'envoye', envoyeLeMs: Date.UTC(2026, 11, 7, 7), definitif: false }, MAINTENANT)).toEqual({
      ton: 'fait',
      texte: 'Envoyé le 7 décembre à 8 h 00',
      relancer: false,
    });
  });

  it('les destinataires refusés, avec leur code', () => {
    expect(phraseRefuses([])).toBeNull();
    expect(phraseRefuses([{ adresse: 'harry@medere.fr', codeSmtp: 550 }])).toBe(
      'Parti, mais refusé pour harry@medere.fr (code 550). Vérifiez l’adresse dans les destinataires du questionnaire.',
    );
    expect(
      phraseRefuses([
        { adresse: 'a@medere.fr', codeSmtp: 550 },
        { adresse: 'b@medere.fr', codeSmtp: null },
      ]),
    ).toBe('Parti, mais refusé pour a@medere.fr (code 550) et b@medere.fr. Vérifiez les adresses dans les destinataires du questionnaire.');
  });
});

describe('la vue des résultats', () => {
  it('aucun nom ni aucune adresse de salarié n’entre dans cette vue : ils n’ont que `vueSalaries`', () => {
    const salarie = {
      uid: 'u-karim',
      nom: 'Karim Diallo',
      email: 'karim.diallo@medere.fr',
      echecs: 2,
      reussites: 0,
      nonTerminees: 0,
      etat: 'delaiDepasse' as const,
      echeanceMs: MAINTENANT - JOUR_MS,
      echange: null,
      echangeOffert: true,
      rappel: null,
    };
    const ligne = {
      uid: 'u-karim',
      numero: 1,
      nom: 'Karim Diallo',
      email: 'karim.diallo@medere.fr',
      statut: 'terminee' as const,
      commenceLeMs: MAINTENANT - 20 * JOUR_MS,
      termineLeMs: MAINTENANT - 19 * JOUR_MS,
      pourcentage: 67,
      reussi: false,
      planRemis: 'consolidation' as const,
      majLeMs: null,
      mail: null,
      rappel: null,
      interrompueLeMs: null,
    };
    const charge = JSON.stringify(vueResultats(resultats({ salaries: [salarie], passations: [ligne] }), MAINTENANT));
    expect(charge).not.toContain('Karim');
    expect(charge).not.toContain('karim.diallo');
    expect(charge).not.toContain('u-karim');
  });

  it('taux et compteurs disent sur quoi ils portent ; « 43 % » avec l’espace fine', () => {
    const vue = vueResultats(resultats(), MAINTENANT);
    expect(vue.taux[0]).toEqual({
      titre: 'Réussite au premier passage',
      pourcentage: '43 %',
      compte: '6 sur 14',
      aide: 'salariés dont la tentative 1 est réussie, parmi ceux qui ont terminé au moins une tentative',
    });
    expect(vue.compteurs[0].lignes).toEqual([
      { valeur: '15', libelle: 'ont commencé' },
      { valeur: '3', libelle: 'n’ont pas commencé, d’après l’effectif déclaré' },
    ]);
  });

  it('sans aucune tentative terminée, un tiret, jamais « 0 % » ; sans effectif lisible, un tiret pour ceux qui n’ont pas commencé', () => {
    const base = resultats();
    const vue = vueResultats(
      resultats({
        taux: { premierPassage: { reussis: 0, sur: 0, pourcentage: null }, final: { reussis: 0, sur: 0, pourcentage: null } },
        compteurs: { ...base.compteurs, pasCommence: null },
      }),
      MAINTENANT,
    );
    expect(vue.taux.map((t) => [t.pourcentage, t.compte])).toEqual([
      ['—', null],
      ['—', null],
    ]);
    expect(vue.compteurs[0].lignes[1]?.valeur).toBe('—');
  });

  it('les états dans l’ordre du parcours, jamais par nombre ; ceux d’une édition ouverte même à zéro', () => {
    const base = resultats();
    const vue = vueResultats(
      resultats({
        compteurs: {
          ...base.compteurs,
          parEtat: { aFaire: 0, enCours: 1, reussi: 9, rattrapageAttendu: 0, delaiDepasse: 5, rattrapageClos: 0, interrompu: 0 },
        },
      }),
      MAINTENANT,
    );
    expect(vue.compteurs[1].lignes).toEqual([
      { valeur: '1', libelle: 'En cours' },
      { valeur: '9', libelle: 'Réussi' },
      { valeur: '0', libelle: 'Rattrapage attendu' },
      { valeur: '5', libelle: 'Délai dépassé' },
    ]);
  });

  it('l’en-tête : ouverture, clôture prévue, délai et rappel', () => {
    expect(vueResultats(resultats(), MAINTENANT).dates).toEqual([
      'Ouverte le 1er décembre 2026',
      'Clôture prévue le 15 janvier 2027',
      'Rattrapage 15 jours, rappel 5 jours avant',
    ]);
    const close = vueResultats(resultats({}, { statut: 'close', closeLeMs: Date.UTC(2026, 11, 19, 17) }), MAINTENANT);
    expect(close.dates[1]).toBe('Close le 19 décembre 2026 à 18 h 00');
    expect(close.cloture).toBeNull();
    expect(close.effectif.modifiable).toBe(false);
  });

  it('l’effectif : l’ouverture, puis chaque modification, de combien à combien, qui et quand', () => {
    const vue = vueResultats(
      resultats({
        effectif: {
          courant: 18,
          ouverture: 15,
          historique: [{ par: 'justine@medere.fr', leMs: Date.UTC(2026, 11, 8, 10, 20), ancien: 15, nouveau: 18 }],
          incoherent: true,
        },
      }),
      MAINTENANT,
    );
    expect(vue.effectif.historique).toEqual([
      { titre: '15 à l’ouverture', detail: '1er décembre à 9 h 00' },
      { titre: '15 à 18', detail: '8 décembre à 11 h 20, par justine@medere.fr' },
    ]);
    expect(vue.effectif.jamaisModifie).toBeNull();
    expect(vue.effectif.incoherence).toBe(MESSAGE_EFFECTIF_INCOHERENT);
  });

  it('le marqueur d’une édition close sans rapport final porte l’instant, le motif, et l’offre de le produire', () => {
    const vue = vueResultats(
      resultats(
        {
          rapportClotureEnEchec: { motif: "L'édition n'a pas d'effectif concerné.", leMs: Date.UTC(2026, 11, 19, 17) },
          rapportFinal: { envoiId: 'e2_rapport_cloture', existe: false, statut: null, envoyeLeMs: null, definitif: false, aProduire: true },
        },
        { statut: 'close', closeLeMs: Date.UTC(2026, 11, 19, 17) },
      ),
      MAINTENANT,
    );
    expect(vue.marqueur).toEqual({
      texte:
        "L’édition est close depuis le 19 décembre à 18 h 00. Motif : L'édition n'a pas d'effectif concerné. Corrigez la cause, puis produisez le rapport : il reprend les chiffres de l’instant de la clôture.",
      produire: true,
    });
    // Tout va bien : pas de marqueur.
    expect(vueResultats(resultats({}, { statut: 'close', closeLeMs: Date.UTC(2026, 11, 19, 17) }), MAINTENANT).marqueur).toBeNull();
  });

  it('l’empreinte : tronquée pour l’œil, entière pour la copie, et sa vérification', () => {
    const vue = vueResultats(resultats({ empreinteVerifiee: false, passationsEmpreinteDifferente: 2 }), MAINTENANT);
    expect(vue.empreinte).toEqual({
      complete: '9f2c4e81d0aa11bb22cc33dd44ee55ffb37a71',
      courte: '9f2c4e81d0…b37a71',
      verification: 'Vérification en échec : 2 tentatives portent une autre empreinte.',
      verifiee: false,
    });
  });
});
