import { describe, expect, it, vi } from 'vitest';

import { phraseDuRapport } from '@/composants/qualite/editeur/OuvrirDiffusion';
import {
  commencerDansLApercu,
  issueDansLApercu,
  mailsDExemple,
  repondreDansLApercu,
  reponsesPourLIssue,
  terminerDansLApercu,
  vueDeLApercu,
} from '@/lib/qualite/apercu';
import { dateDuMail } from '@/lib/questionnaires/mail';
import { bonnesRequises, corriger, type ContenuEdition, type QuestionQuestionnaire } from '@/lib/questionnaires/modele';
import { ajouterJoursParis, echeanceRattrapage } from '@/lib/questionnaires/rattrapage';
import { resultatDeLaFin } from '@/lib/questionnaires/resultat';

/**
 * B4 · L'aperçu d'un brouillon, en mémoire : **la règle du serveur, et
 * aucune autre** (décision du 3 décembre 2026).
 *
 * Ce que ces tests gardent : que la bascule « Réussite / Sous le seuil »
 * produise bien l'issue annoncée, par `corriger` ; que la fin passe par
 * `resultatDeLaFin`, la fonction même de `terminer` ; que la vue reçue par les
 * écrans du salarié dise ce que `lirePassation` dirait — état, échéance,
 * historique — ; et que les mails d'exemple partent aux vrais destinataires.
 */

const MAINTENANT = Date.UTC(2026, 11, 3, 13, 30);

function question(rang: number, type: QuestionQuestionnaire['type'] = 'choixUnique'): QuestionQuestionnaire {
  const id = `q${rang}`;
  if (type === 'choixMultiple') {
    return {
      id,
      type,
      enonce: `Énoncé ${rang}`,
      options: [
        { id: `${id}-a`, libelle: 'A' },
        { id: `${id}-b`, libelle: 'B' },
        { id: `${id}-c`, libelle: 'C' },
      ],
      bonnesReponses: [`${id}-a`, `${id}-b`],
      explication: `EXPLICATION-${id}`,
    };
  }
  return {
    id,
    type,
    enonce: `Énoncé ${rang}`,
    options: [
      { id: `${id}-a`, libelle: 'A' },
      { id: `${id}-b`, libelle: 'B' },
    ],
    bonnesReponses: [`${id}-a`],
    explication: `EXPLICATION-${id}`,
  };
}

function contenu(remplacements: Partial<ContenuEdition> = {}): ContenuEdition {
  return {
    titre: 'Comportements inappropriés',
    description: 'Description.',
    questions: Array.from({ length: 10 }, (_, rang) => question(rang + 1, rang % 3 === 0 ? 'choixMultiple' : 'choixUnique')),
    seuil: 90,
    plansAction: { reussite: 'PLAN DE RÉUSSITE', consolidation: 'PLAN DE CONSOLIDATION' },
    mail: { objet: 'Votre résultat : {questionnaire}', corps: 'Bonjour {prenom}, {score} (seuil : {seuil}).' },
    mailRappel: { objet: 'Rappel', corps: 'Bonjour {prenom}, jusqu’au {echeance}.' },
    mailRapport: { objet: 'Rapport : {questionnaire}', corps: 'Concernés : {concernes}. Lien : {lien}' },
    effectifConcerne: 20,
    cloturePrevueLe: null,
    delaiRattrapageJours: 15,
    rappelAvantEcheanceJours: 5,
    ...remplacements,
  };
}

describe('reponsesPourLIssue : la bascule produit l’issue qu’elle annonce', () => {
  it('« Réussite » : toutes justes, et `corriger` dit réussi', () => {
    const edition = contenu();
    const reponses = reponsesPourLIssue(edition, 'reussite');
    expect(reponses).not.toBeNull();
    const corrige = corriger(edition.questions, reponses ?? {}, edition.seuil);
    expect(corrige.reussi).toBe(true);
    expect(corrige.bonnes).toBe(edition.questions.length);
  });

  it('« Sous le seuil » : juste assez de fausses, une bonne de moins que le seuil', () => {
    // 10 questions à 90 % : 9 bonnes requises ; l'échec en montre 8, le plus près du seuil.
    const edition = contenu();
    const corrige = corriger(edition.questions, reponsesPourLIssue(edition, 'echec') ?? {}, edition.seuil);
    expect(corrige.reussi).toBe(false);
    expect(corrige.bonnes).toBe(bonnesRequises(10, 90) - 1);
  });

  it('un choix multiple sans option intruse se rate par une réponse incomplète', () => {
    const toutesBonnes: QuestionQuestionnaire = {
      ...question(1, 'choixMultiple'),
      bonnesReponses: ['q1-a', 'q1-b', 'q1-c'],
    };
    const edition = contenu({ questions: [toutesBonnes], seuil: 100 });
    const reponses = reponsesPourLIssue(edition, 'echec');
    expect(reponses).toEqual({ q1: ['q1-a', 'q1-b'] });
    expect(corriger(edition.questions, reponses ?? {}, 100).reussi).toBe(false);
  });

  it('au seuil de 0 %, personne n’échoue : l’issue est impossible', () => {
    expect(reponsesPourLIssue(contenu({ seuil: 0 }), 'echec')).toBeNull();
    expect(reponsesPourLIssue(contenu({ seuil: 0 }), 'reussite')).not.toBeNull();
  });
});

describe('resultatDeLaFin : la fin du serveur, partagée', () => {
  it('après un échec, l’échéance est celle que la lecture recalculera', () => {
    const edition = contenu();
    const corrige = corriger(edition.questions, reponsesPourLIssue(edition, 'echec') ?? {}, edition.seuil);
    const resultat = resultatDeLaFin({
      contenu: edition,
      corrige,
      numero: 1,
      termineLeMs: MAINTENANT,
      tentatives: [{ numero: 1, statut: 'enCours', reussi: null, termineLeMs: null }],
      reglages: () => ({ delaiRattrapageJours: 15, rappelAvantEcheanceJours: 5 }),
    });
    expect(resultat.reussi).toBe(false);
    if (resultat.reussi) return;
    const relue = echeanceRattrapage(
      [{ numero: 1, statut: 'terminee', reussi: false, termineLeMs: MAINTENANT }],
      true,
      { delaiRattrapageJours: 15, rappelAvantEcheanceJours: 5 },
    );
    expect(resultat.echeanceMs).toBe(relue);
    expect(resultat.echeanceMs).toBe(ajouterJoursParis(MAINTENANT, 15));
  });

  it('après une réussite, les réglages ne sont pas lus', () => {
    const edition = contenu();
    const reglages = vi.fn(() => {
      throw new Error('Réglages lus après une réussite.');
    });
    const corrige = corriger(edition.questions, reponsesPourLIssue(edition, 'reussite') ?? {}, edition.seuil);
    const resultat = resultatDeLaFin({
      contenu: edition,
      corrige,
      numero: 1,
      termineLeMs: MAINTENANT,
      tentatives: [{ numero: 1, statut: 'enCours', reussi: null, termineLeMs: null }],
      reglages,
    });
    expect(resultat.reussi).toBe(true);
    expect(reglages).not.toHaveBeenCalled();
  });
});

describe('vueDeLApercu : ce que les écrans du salarié reçoivent', () => {
  it('sans tentative : l’introduction d’une édition ouverte', () => {
    const vue = vueDeLApercu(contenu(), 3, [], MAINTENANT);
    expect(vue.edition).toMatchObject({ numero: 3, statut: 'ouverte', seuil: 90, delaiRattrapageJours: 15 });
    expect(vue.tentative).toBeNull();
    expect(vue.historique).toEqual([]);
    // Les questions posées : ni bonnes réponses, ni explication.
    expect(JSON.stringify(vue.questions)).not.toContain('EXPLICATION');
    expect(JSON.stringify(vue.questions)).not.toContain('bonnesReponses');
  });

  it('après « Sous le seuil » : rattrapage attendu, échéance, historique, et rien de la correction', () => {
    const edition = contenu();
    const tentatives = issueDansLApercu(edition, 'echec', MAINTENANT) ?? [];
    const vue = vueDeLApercu(edition, 3, tentatives, MAINTENANT);
    expect(vue.etat).toBe('rattrapageAttendu');
    expect(vue.echeanceMs).toBe(ajouterJoursParis(MAINTENANT, 15));
    expect(vue.historique).toEqual([
      { numero: 1, bonnes: 8, total: 10, pourcentage: 80, reussi: false, termineLeMs: MAINTENANT },
    ]);
    expect(vue.tentative?.statut).toBe('terminee');
    const serialise = JSON.stringify(vue);
    expect(serialise).not.toContain('EXPLICATION');
    expect(serialise).not.toContain('bonnesReponses');
  });

  it('après « Réussite » : réussi, sans échéance, la correction complète', () => {
    const edition = contenu();
    const vue = vueDeLApercu(edition, 3, issueDansLApercu(edition, 'reussite', MAINTENANT) ?? [], MAINTENANT);
    expect(vue.etat).toBe('reussi');
    expect(vue.echeanceMs).toBeNull();
    expect(vue.reussiLeMs).toBe(MAINTENANT);
    const tentative = vue.tentative;
    expect(tentative?.statut === 'terminee' && tentative.resultat.reussi).toBe(true);
  });

  it('commencer, répondre, terminer : l’enchaînement du serveur, tentative après tentative', () => {
    const edition = contenu();
    let tentatives = commencerDansLApercu([], MAINTENANT);
    // Une tentative en cours se reprend, comme `commencer`.
    expect(commencerDansLApercu(tentatives, MAINTENANT)).toHaveLength(1);
    tentatives = repondreDansLApercu(tentatives, 'q2', ['q2-a']);
    expect(tentatives[0]?.reponses).toEqual({ q2: ['q2-a'] });
    tentatives = terminerDansLApercu(edition, tentatives, MAINTENANT);
    expect(tentatives[0]).toMatchObject({ statut: 'terminee', termineLeMs: MAINTENANT });
    expect(tentatives[0]?.resultat).toMatchObject({ bonnes: 1, total: 10, reussi: false });
    // Puis la tentative 2.
    tentatives = commencerDansLApercu(tentatives, MAINTENANT + 1000);
    expect(tentatives.map((tentative) => tentative.numero)).toEqual([1, 2]);
    expect(vueDeLApercu(edition, 3, tentatives, MAINTENANT + 1000).etat).toBe('enCours');
  });
});

describe('mailsDExemple : les trois mails, par les fonctions de l’envoi', () => {
  const mails = mailsDExemple(contenu(), {
    maintenantMs: MAINTENANT,
    destinataires: ['justine@medere.fr', 'harry@medere.fr'],
    lienQualite: 'https://exemple.test/qualite/editions/e3',
  });

  it('le mail de fin et le rappel au salarié de l’exemple, le rapport aux vrais destinataires', () => {
    expect(mails.map((mail) => [mail.titre, mail.a])).toEqual([
      ['Mail de fin', 'ines.morel@medere.fr'],
      ['Mail de rappel', 'ines.morel@medere.fr'],
      ['Rapport d’état', 'justine@medere.fr, harry@medere.fr'],
    ]);
  });

  it('les variables sont rendues : score sous le seuil, échéance du délai, effectif, lien', () => {
    expect(mails[0]?.objet).toBe('Votre résultat : Comportements inappropriés');
    // L'espace fine insécable du pourcentage, comme dans le vrai mail (`pourcentageDuMail`).
    expect(mails[0]?.corps).toBe('Bonjour Inès, 80 % (seuil : 90 %).');
    expect(mails[1]?.corps).toBe(`Bonjour Inès, jusqu’au ${dateDuMail(new Date(ajouterJoursParis(MAINTENANT, 15)))}.`);
    expect(mails[2]?.corps).toBe('Concernés : 20. Lien : https://exemple.test/qualite/editions/e3');
  });
});

describe('phraseDuRapport : à combien de personnes, dans la confirmation d’ouverture', () => {
  it('dit le nombre, au singulier comme au pluriel', () => {
    expect(phraseDuRapport(['a@medere.fr'])).toBe('Le rapport d’état part chaque lundi à 1 destinataire.');
    expect(phraseDuRapport(['a@medere.fr', 'b@medere.fr', 'c@medere.fr'])).toBe(
      'Le rapport d’état part chaque lundi à 3 destinataires.',
    );
  });

  it('dit qu’il ne partira à personne, et qu’une liste illisible est à vérifier', () => {
    expect(phraseDuRapport([])).toContain('ne partira à personne');
    expect(phraseDuRapport(null)).toContain('illisible');
  });
});
