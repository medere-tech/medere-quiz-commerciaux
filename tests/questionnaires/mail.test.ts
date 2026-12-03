import { describe, expect, it } from 'vitest';

import {
  dateDuMail,
  dateDuJour,
  identiteDuSalarie,
  pourcentageDuMail,
  prenomDe,
  rendreMail,
  rendreRappel,
  rendreRapport,
} from '@/lib/questionnaires/mail';

const variables = {
  prenom: 'Awa',
  nom: 'Diop',
  questionnaire: 'VSS et handicap',
  score: '83 %',
  seuil: '90 %',
  date: '25 novembre 2026',
};

const modele = { objet: 'Résultat : {questionnaire}', corps: 'Bonjour {prenom}, score {score} sur {seuil}.' };

describe('rendreMail', () => {
  it("remplace les variables dans l'objet et le corps", () => {
    const mail = rendreMail(modele, variables);
    expect(mail.objet).toBe('Résultat : VSS et handicap');
    expect(mail.corps).toBe('Bonjour Awa, score 83 % sur 90 %.');
  });

  it('remplace chaque occurrence, sans réinterpréter les valeurs', () => {
    const mail = rendreMail({ objet: '{prenom} {prenom}', corps: '{nom}' }, { ...variables, prenom: '{nom}' });
    expect(mail.objet).toBe('{nom} {nom}');
  });

  it('lève sur une variable inconnue du modèle', () => {
    expect(() => rendreMail({ objet: 'x', corps: '{montant}' }, variables)).toThrow(/montant/);
  });

  it.each(['{prénom}', '{ prenom }', '{}', '{score %}'])('lève sur la variable mal écrite %s', (v) => {
    expect(() => rendreMail({ objet: 'x', corps: `Bonjour ${v}` }, variables)).toThrow();
    expect(() => rendreMail({ objet: v, corps: 'x' }, variables)).toThrow();
  });

  it.each(['Bonjour {prenom,', 'Bonjour {{prenom}}', 'Bonjour prenom}', '{prenom} } {score}', 'Bonjour {prenom, score }'])(
    "lève sur l'accolade isolée de %s, dans l'objet comme dans le corps",
    (texte) => {
      expect(() => rendreMail({ objet: 'x', corps: texte }, variables)).toThrow(/[Aa]ccolade isolée/);
      expect(() => rendreMail({ objet: texte, corps: 'x' }, variables)).toThrow(/[Aa]ccolade isolée/);
    },
  );

  it('ne lève pas pour une valeur qui porte une accolade : seul le modèle est jugé', () => {
    expect(rendreMail(modele, { ...variables, prenom: 'A{w}a}' }).corps).toBe(
      'Bonjour A{w}a}, score 83 % sur 90 %.',
    );
  });

  it('lève quand une variable connue manque, au lieu de la remplacer par du vide', () => {
    const incomplet: Partial<typeof variables> = { ...variables };
    delete incomplet.score;
    expect(() => rendreMail(modele, incomplet as typeof variables)).toThrow(/score/);
  });
});

describe('rendreRappel', () => {
  it('rend {echeance} avec les variables du mail de fin', () => {
    const rappel = rendreRappel(
      { objet: '{questionnaire} : avant le {echeance}', corps: 'Bonjour {prenom}, le {date} : {score}.' },
      { ...variables, echeance: '1er décembre 2026' },
    );
    expect(rappel).toEqual({
      objet: 'VSS et handicap : avant le 1er décembre 2026',
      corps: 'Bonjour Awa, le 25 novembre 2026 : 83 %.',
    });
  });

  it('lève sur une variable inconnue ou une accolade isolée, comme le mail de fin', () => {
    const avecEcheance = { ...variables, echeance: '1er décembre 2026' };
    expect(() => rendreRappel({ objet: 'x', corps: '{montant}' }, avecEcheance)).toThrow(/montant/);
    expect(() => rendreRappel({ objet: 'x {echeance', corps: 'y' }, avecEcheance)).toThrow(/rappel/);
  });

  it('{echeance} reste refusée au mail de fin, même si une valeur lui est passée', () => {
    expect(() => rendreMail({ objet: 'x', corps: 'avant le {echeance}' }, variables)).toThrow(/echeance/);
  });
});

describe('prenomDe', () => {
  it('rend le premier mot du nom', () => {
    expect(prenomDe('Awa Diop')).toBe('Awa');
    expect(prenomDe('  Jean-Pierre  Martin ')).toBe('Jean-Pierre');
    expect(prenomDe('Cher')).toBe('Cher');
  });

  it('rend une chaîne vide pour un nom vide', () => {
    expect(prenomDe('   ')).toBe('');
  });
});

describe('identiteDuSalarie', () => {
  it('prend le nom Google quand il existe', () => {
    expect(identiteDuSalarie('  Awa Diop ', 'awa.diop@medere.fr')).toEqual({ nom: 'Awa Diop', prenom: 'Awa' });
  });

  it('sans nom : l’adresse pour le nom, la partie locale avant le point, capitalisée, pour le prénom', () => {
    expect(identiteDuSalarie('', 'camille.durand@medere.fr')).toEqual({
      nom: 'camille.durand@medere.fr',
      prenom: 'Camille',
    });
    expect(identiteDuSalarie('   ', 'bruno@medere.fr')).toEqual({ nom: 'bruno@medere.fr', prenom: 'Bruno' });
    expect(identiteDuSalarie('', 'élodie.martin@medere.fr').prenom).toBe('Élodie');
  });
});

describe('dateDuMail', () => {
  // Valeurs écrites en dur : ce test ne doit pas reprendre le formateur du code.
  it('« 1er » le premier du mois, à l’heure de Paris', () => {
    // 30 novembre 23 h 30 UTC = 1er décembre 0 h 30 à Paris.
    expect(dateDuMail(new Date('2026-11-30T23:30:00Z'))).toBe('1er décembre 2026');
  });

  it('le numéro seul les autres jours', () => {
    expect(dateDuMail(new Date('2026-12-03T10:00:00Z'))).toBe('3 décembre 2026');
  });
});

describe('le rapport d’état à la qualité', () => {
  const chiffres = {
    questionnaire: 'VSS',
    ouverteLe: '2 novembre 2026',
    cloturePrevue: 'non fixée',
    concernes: '12',
    termines: '5',
    pourcentageTermines: '42\u202f%',
    reussisPremierPassage: '3',
    enRattrapage: '2',
    delaiDepasse: '1',
    pasCommence: '6',
    lien: 'http://localhost:3000/qualite/editions/e1',
  };

  it('rend les onze variables, et ne réinterprète pas une accolade venue d’une valeur', () => {
    expect(
      rendreRapport(
        { objet: '{questionnaire} : {termines} sur {concernes}', corps: '{ouverteLe} {cloturePrevue} {lien}' },
        { ...chiffres, questionnaire: 'VSS {nom}' },
      ),
    ).toEqual({
      objet: 'VSS {nom} : 5 sur 12',
      corps: '2 novembre 2026 non fixée http://localhost:3000/qualite/editions/e1',
    });
  });

  it.each(['prenom', 'nom', 'score', 'liste'])('refuse au rendu {%s}', (nom) => {
    expect(() => rendreRapport({ objet: 'R', corps: `{${nom}}` }, chiffres)).toThrow(
      `Variable de mail inconnue : {${nom}}.`,
    );
  });

  it('dateDuJour : une date AAAA-MM-JJ au format de {date}, « 1er » compris', () => {
    expect(dateDuJour('2026-12-01')).toBe('1er décembre 2026');
    expect(dateDuJour('2027-07-14')).toBe('14 juillet 2027');
  });
});

describe('pourcentageDuMail', () => {
  it('une espace insécable fine avant le signe', () => {
    expect(pourcentageDuMail(83)).toBe('83\u202f%');
    expect(pourcentageDuMail(90)).toBe('90\u202f%');
  });
});
