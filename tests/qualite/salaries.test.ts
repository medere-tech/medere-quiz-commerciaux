import { describe, expect, it } from 'vitest';

import { filtresSalaries, phraseAffiches, vueSalaries, type SalarieVue } from '@/lib/qualite/salaries';
import { phraseEchec } from '@/lib/questionnaires/envoi';
import type { ResultatsEdition } from '@/lib/serveur/questionnaires';

import { MAINTENANT, passation, rappel, resultats, salarie } from '../aide/resultats';

type Salarie = ResultatsEdition['salaries'][number];
type Passation = ResultatsEdition['passations'][number];

/**
 * B6 · le tableau des salariés, mis en phrases sur le serveur.
 *
 * Les instants sont en UTC ; l'écran parle à l'heure de Paris (UTC+1 en
 * décembre) : `Date.UTC(2026, 11, 2, 8, 40)` est le 2 décembre à 9 h 40.
 */

const JOUR_MS = 24 * 60 * 60 * 1000;

function vue(salaries: Salarie[], passations: Passation[]): SalarieVue[] {
  return vueSalaries(resultats({ salaries, passations }), MAINTENANT);
}

describe('une ligne par salarié', () => {
  it('reprend le nom, l’adresse, les comptes en clair, l’état et son ton, l’échéance à Paris', () => {
    const [karim] = vue(
      [
        salarie('karim', 'Karim Diallo', {
          echecs: 2,
          reussites: 0,
          etat: 'delaiDepasse',
          echeanceMs: Date.UTC(2026, 11, 16, 17, 10),
          echangeOffert: true,
        }),
      ],
      [],
    );
    expect(karim).toMatchObject({
      uid: 'karim',
      nom: 'Karim Diallo',
      email: 'karim@medere.fr',
      comptes: '2 échecs',
      etat: 'delaiDepasse',
      libelleEtat: 'Délai dépassé',
      ton: 'sable',
      echeance: '16 décembre à 18 h 10',
    });
  });

  it('ne dit jamais un total : « 1 réussite après 1 échec », « 1 échec, 1 tentative non terminée »', () => {
    const lignes = vue(
      [
        salarie('camille', 'Camille Roux', { echecs: 1, reussites: 1 }),
        salarie('lea', 'Léa Fournier', { echecs: 1, reussites: 0, nonTerminees: 1, etat: 'enCours' }),
        salarie('marc', 'Marc Ottavi', { reussites: 0, nonTerminees: 0, etat: 'enCours' }),
      ],
      [],
    );
    expect(lignes.map((l) => l.comptes)).toEqual([
      '1 réussite après 1 échec',
      '1 échec, 1 tentative non terminée',
      'aucune tentative',
    ]);
  });

  it('un seul état se repère : le délai dépassé ; la réussite reste sobre, aucun ton d’erreur', () => {
    const etats = ['enCours', 'reussi', 'rattrapageAttendu', 'delaiDepasse', 'rattrapageClos', 'interrompu'] as const;
    const lignes = vue(
      etats.map((etat) => salarie(etat, etat, { etat })),
      [],
    );
    expect(Object.fromEntries(lignes.map((l) => [l.etat, l.ton]))).toEqual({
      enCours: 'accent',
      reussi: 'discret',
      rattrapageAttendu: 'neutre',
      delaiDepasse: 'sable',
      rattrapageClos: 'neutre',
      interrompu: 'neutre',
    });
  });

  it('garde l’ordre du serveur, trié par nom', () => {
    const lignes = vue([salarie('a', 'Alexandre Benoît'), salarie('b', 'Yanis Belkacem')], []);
    expect(lignes.map((l) => l.nom)).toEqual(['Alexandre Benoît', 'Yanis Belkacem']);
  });
});

describe('la case « Échange avec Vanessa fait »', () => {
  it('n’est offerte qu’après un échec ; sinon rien, pas même une case vide', () => {
    const [sans] = vue([salarie('a', 'Alexandre Benoît')], []);
    expect(sans?.echange).toBeNull();
  });

  it('reste offerte après une réussite qui suit un échec', () => {
    const [camille] = vue([salarie('c', 'Camille Roux', { echecs: 1, reussites: 1, echangeOffert: true })], []);
    expect(camille?.echange).toEqual({ faitLe: null, par: null });
  });

  it('cochée, dit le jour et l’auteur', () => {
    const [camille] = vue(
      [
        salarie('c', 'Camille Roux', {
          echecs: 1,
          echangeOffert: true,
          echange: { faitLeMs: Date.UTC(2026, 11, 5, 9), par: 'justine@medere.fr' },
        }),
      ],
      [],
    );
    expect(camille?.echange).toEqual({ faitLe: '5 décembre', par: 'justine@medere.fr' });
  });
});

describe('le rappel et les mails, dits sur l’envoi', () => {
  it('le rappel du dernier échec, avec « Relancer » sur un échec définitif seulement', () => {
    const [lea, ines] = vue(
      [
        salarie('lea', 'Léa Fournier', { etat: 'enCours', echangeOffert: true, rappel: rappel('lea', 1, { statut: 'echec', envoyeLeMs: null, definitif: true }) }),
        salarie('ines', 'Inès Morel', { etat: 'rattrapageAttendu', echangeOffert: true, rappel: rappel('ines', 1, { statut: 'echec', envoyeLeMs: null, definitif: false }) }),
      ],
      [],
    );
    // Un échec sans nature enregistrée le dit, plutôt que de se taire.
    expect(lea?.rappel).toEqual({
      envoiId: 'e2_lea_1_rappel',
      ton: 'echec',
      texte: 'En échec',
      motif: phraseEchec('echec', null),
      relancer: true,
    });
    expect(ines?.rappel).toMatchObject({ texte: 'En échec : un nouvel essai partira automatiquement', relancer: false });
  });

  it('« Sans objet, plus dû » porte son motif, tel que le serveur l’écrit, et ne se relance pas', () => {
    const motif = 'Le salarié a réussi le questionnaire depuis.';
    const [camille] = vue(
      [salarie('c', 'Camille Roux', { echangeOffert: true, rappel: rappel('c', 1, { statut: 'caduc', envoyeLeMs: null, motifCaduc: motif }) })],
      [],
    );
    expect(camille?.rappel).toEqual({ envoiId: 'e2_c_1_rappel', ton: 'sansObjet', texte: 'Sans objet, plus dû', motif, relancer: false });
  });

  it('rien quand aucun rappel n’a été planifié', () => {
    expect(vue([salarie('a', 'Alexandre Benoît')], [])[0]?.rappel).toBeNull();
  });

  it('un rappel parti à l’heure de Paris', () => {
    const [karim] = vue([salarie('k', 'Karim Diallo', { echangeOffert: true, rappel: rappel('k', 2) })], []);
    expect(karim?.rappel?.texte).toBe('Envoyé le 11 décembre à 9 h 02');
  });
});

describe('les tentatives, dépliées', () => {
  it('une ligne par tentative, dans l’ordre des numéros : statut, fin, score, plan, mail et rappel', () => {
    const [karim] = vue(
      [salarie('k', 'Karim Diallo', { echecs: 2, reussites: 0, etat: 'delaiDepasse', echangeOffert: true })],
      [
        passation('k', 2, {
          pourcentage: 75,
          reussi: false,
          planRemis: 'consolidation',
          termineLeMs: Date.UTC(2026, 11, 1, 17, 10),
          mail: { envoiId: 'e2_k_2', statut: 'echec', envoyeLeMs: null, tentatives: 5, derniereErreur: '550 refusé', definitif: true, natureErreur: 'refusServeur' },
          rappel: rappel('k', 2),
        }),
        passation('k', 1, {
          pourcentage: 67,
          reussi: false,
          planRemis: 'consolidation',
          termineLeMs: Date.UTC(2026, 11, 1, 14, 12),
          rappel: rappel('k', 1, {
            statut: 'caduc',
            envoyeLeMs: null,
            motifCaduc: 'Une tentative plus récente a échoué depuis : son propre rappel la remplace.',
          }),
        }),
      ],
    );
    expect(karim?.tentatives).toEqual([
      {
        numero: 1,
        statut: 'Terminée',
        fin: '1er décembre à 15 h 12',
        score: '67 %',
        plan: 'Plan de consolidation',
        mail: { envoiId: 'e2_k_1', ton: 'fait', texte: 'Envoyé le 2 décembre à 9 h 41', motif: null, relancer: false },
        rappel: {
          envoiId: 'e2_k_1_rappel',
          ton: 'sansObjet',
          texte: 'Sans objet, plus dû',
          motif: 'Une tentative plus récente a échoué depuis : son propre rappel la remplace.',
          relancer: false,
        },
      },
      {
        numero: 2,
        statut: 'Terminée',
        fin: '1er décembre à 18 h 10',
        score: '75 %',
        plan: 'Plan de consolidation',
        mail: { envoiId: 'e2_k_2', ton: 'echec', texte: 'En échec', motif: phraseEchec('echec', 'refusServeur'), relancer: true },
        rappel: { envoiId: 'e2_k_2_rappel', ton: 'fait', texte: 'Envoyé le 11 décembre à 9 h 02', motif: null, relancer: false },
      },
    ]);
  });

  it('une tentative en cours : ni fin, ni score, ni plan, ni mail', () => {
    const [marc] = vue(
      [salarie('m', 'Marc Ottavi', { reussites: 0, nonTerminees: 1, etat: 'enCours' })],
      [passation('m', 1, { statut: 'enCours', termineLeMs: null, pourcentage: null, reussi: null, planRemis: null, mail: null })],
    );
    expect(marc?.tentatives).toEqual([{ numero: 1, statut: 'En cours', fin: null, score: null, plan: null, mail: null, rappel: null }]);
  });

  it('une tentative interrompue par la clôture : l’instant de la clôture, et jamais « 0 % »', () => {
    const [emma] = vue(
      [salarie('e', 'Emma Lefort', { reussites: 0, nonTerminees: 1, etat: 'interrompu' })],
      [
        passation('e', 1, {
          statut: 'interrompue',
          termineLeMs: null,
          pourcentage: 0,
          reussi: null,
          planRemis: null,
          mail: null,
          interrompueLeMs: Date.UTC(2026, 11, 19, 17),
        }),
      ],
    );
    expect(emma?.tentatives).toEqual([
      { numero: 1, statut: 'Interrompue par la clôture', fin: '19 décembre à 18 h 00', score: null, plan: null, mail: null, rappel: null },
    ]);
  });

  it('ne range une tentative que sous son salarié', () => {
    const lignes = vue([salarie('a', 'Anne'), salarie('b', 'Bruno')], [passation('b', 1), passation('a', 1), passation('a', 2)]);
    expect(lignes.map((l) => l.tentatives.length)).toEqual([2, 1]);
  });
});

describe('ce qui entre dans la charge de la page', () => {
  it('ni l’erreur SMTP, ni l’horodatage Firestore, ni les instants bruts : seulement des phrases', () => {
    const lignes = vue(
      [salarie('k', 'Karim Diallo', { echangeOffert: true, echeanceMs: MAINTENANT + JOUR_MS })],
      [
        passation('k', 1, {
          mail: { envoiId: 'e2_k_1', statut: 'echec', envoyeLeMs: null, tentatives: 5, derniereErreur: '550 5.1.1 karim@medere.fr inconnu', definitif: true, natureErreur: 'refusServeur' },
        }),
      ],
    );
    const charge = JSON.stringify(lignes);
    expect(charge).not.toContain('550');
    expect(charge).not.toContain('majLe');
    expect(charge).not.toContain('commenceLe');
    expect(charge).not.toContain('echeanceMs');
    expect(charge).not.toMatch(/\d{13}/);
  });
});

describe('le filtre par état', () => {
  const lignes = vue(
    [
      salarie('a', 'A', { etat: 'reussi' }),
      salarie('b', 'B', { etat: 'delaiDepasse' }),
      salarie('c', 'C', { etat: 'delaiDepasse' }),
      salarie('d', 'D', { etat: 'enCours' }),
    ],
    [],
  );

  it('« Tous » d’abord, puis chaque état présent avec son nombre, dans l’ordre du parcours', () => {
    expect(filtresSalaries(lignes)).toEqual([
      { valeur: 'tous', libelle: 'Tous 4' },
      { valeur: 'enCours', libelle: 'En cours 1' },
      { valeur: 'reussi', libelle: 'Réussi 1' },
      { valeur: 'delaiDepasse', libelle: 'Délai dépassé 2' },
    ]);
  });

  it('« X salariés sur Y affichés » ne s’écrit que sous un filtre actif', () => {
    expect(phraseAffiches('tous', 4, 4)).toBeNull();
    expect(phraseAffiches('delaiDepasse', 2, 4)).toBe('2 salariés sur 4 affichés.');
    expect(phraseAffiches('enCours', 1, 4)).toBe('1 salarié sur 4 affiché.');
  });
});
