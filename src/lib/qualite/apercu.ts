import type { EtatMail } from '@/lib/questionnaires/envoi';
import { dateDuMail, pourcentageDuMail, rendreMail, rendreRappel, rendreRapport } from '@/lib/questionnaires/mail';
import {
  bonnesRequises,
  corriger,
  problemesAvantOuverture,
  type ContenuEdition,
  type ProblemeEdition,
  type QuestionQuestionnaire,
} from '@/lib/questionnaires/modele';
import { taux, variablesDuRapport, type ChiffresRapport } from '@/lib/questionnaires/rapport';
import {
  ajouterJoursParis,
  echeanceRattrapage,
  etatSalarie,
  type ReglagesRattrapage,
  type TentativeResumee,
} from '@/lib/questionnaires/rattrapage';
import { questionPosee, resultatDeLaFin, type ResultatPassation } from '@/lib/questionnaires/resultat';
import type { VuePassation } from '@/lib/serveur/passations';

/**
 * L'aperçu de l'espace qualité (B4) : la passation d'un brouillon, en mémoire.
 *
 * **Aucune règle n'est écrite ici.** La vue que reçoivent les écrans du
 * salarié se construit comme `lirePassation` la construit — `questionPosee`,
 * `etatSalarie`, `echeanceRattrapage` —, et la fin d'une tentative passe par
 * `corriger` puis `resultatDeLaFin`, la fonction même de `terminer`. Si
 * l'aperçu annonçait une réussite là où le serveur compterait un échec, la
 * qualité diffuserait un questionnaire qu'elle croit avoir vérifié (décision du
 * 3 décembre 2026).
 *
 * Rien n'est écrit nulle part : ni Firestore, ni stockage du navigateur. Les
 * tentatives vivent dans l'état de l'écran, et disparaissent avec lui.
 */

/** Une tentative de l'aperçu : ses réponses, et son résultat une fois terminée. */
export type TentativeApercu = {
  numero: number;
  statut: 'enCours' | 'terminee';
  reponses: Record<string, string[]>;
  commenceLeMs: number;
  termineLeMs: number | null;
  resultat: ResultatPassation | null;
};

/** Le salarié de l'exemple, celui des maquettes : il n'existe pas. */
export const SALARIE_EXEMPLE = { prenom: 'Inès', nom: 'Inès Morel', email: 'ines.morel@medere.fr' } as const;

/**
 * Ce qui empêche l'aperçu : **la règle même de l'ouverture**. L'aperçu montre
 * ce que le salarié verra ; un brouillon incomplet n'a pas encore d'écran à
 * montrer — une question sans bonne réponse ne se corrige pas, un mail mal
 * écrit ne se rend pas.
 */
export function problemesDeLApercu(contenu: ContenuEdition): ProblemeEdition[] {
  return problemesAvantOuverture(contenu);
}

/** Le délai et le rappel du brouillon, déjà jugés par `problemesDeLApercu`. */
export function reglagesDuBrouillon(contenu: ContenuEdition): ReglagesRattrapage {
  const { delaiRattrapageJours, rappelAvantEcheanceJours } = contenu;
  if (delaiRattrapageJours === null || rappelAvantEcheanceJours === null) {
    throw new Error('Aperçu d’un brouillon sans délai ou sans rappel : il aurait dû être refusé.');
  }
  return { delaiRattrapageJours, rappelAvantEcheanceJours };
}

function resumees(tentatives: readonly TentativeApercu[]): TentativeResumee[] {
  return tentatives.map((tentative) => ({
    numero: tentative.numero,
    statut: tentative.statut,
    reussi: tentative.resultat ? tentative.resultat.reussi : null,
    termineLeMs: tentative.termineLeMs,
  }));
}

/** Le mail de fin tel que le salarié le lit sous son résultat : en partance. */
const MAIL_EXEMPLE: EtatMail = {
  statut: 'aEnvoyer',
  destinataire: SALARIE_EXEMPLE.email,
  envoyeLeMs: null,
  definitif: false,
};

/**
 * La vue que reçoivent les écrans du salarié, comme si l'édition était
 * ouverte : la forme exacte de `lirePassation`, champ par champ.
 */
export function vueDeLApercu(
  contenu: ContenuEdition,
  numero: number,
  tentatives: readonly TentativeApercu[],
  maintenantMs: number,
): VuePassation {
  const reglages = reglagesDuBrouillon(contenu);
  const lues = resumees(tentatives);
  const derniere = tentatives.at(-1);
  const reussie = tentatives.find((tentative) => tentative.resultat?.reussi === true);
  return {
    edition: {
      id: 'apercu',
      numero,
      titre: contenu.titre,
      description: contenu.description,
      nombreQuestions: contenu.questions.length,
      statut: 'ouverte',
      seuil: contenu.seuil,
      delaiRattrapageJours: reglages.delaiRattrapageJours,
      rappelAvantEcheanceJours: reglages.rappelAvantEcheanceJours,
    },
    questions: contenu.questions.map(questionPosee),
    etat: etatSalarie(lues, maintenantMs, true, reglages),
    reussiLeMs: reussie?.termineLeMs ?? null,
    echeanceMs: echeanceRattrapage(lues, true, reglages),
    historique: tentatives.flatMap((tentative) =>
      tentative.resultat && tentative.termineLeMs !== null
        ? [
            {
              numero: tentative.numero,
              bonnes: tentative.resultat.bonnes,
              total: tentative.resultat.total,
              pourcentage: tentative.resultat.pourcentage,
              reussi: tentative.resultat.reussi,
              termineLeMs: tentative.termineLeMs,
            },
          ]
        : [],
    ),
    tentative: !derniere
      ? null
      : derniere.statut === 'enCours'
        ? { numero: derniere.numero, statut: 'enCours', commenceLeMs: derniere.commenceLeMs, reponses: derniere.reponses }
        : {
            numero: derniere.numero,
            statut: 'terminee',
            commenceLeMs: derniere.commenceLeMs,
            resultat: resultatOuPanne(derniere),
            mail: MAIL_EXEMPLE,
          },
  };
}

function resultatOuPanne(tentative: TentativeApercu): ResultatPassation {
  if (!tentative.resultat) throw new Error(`Tentative ${tentative.numero} de l’aperçu terminée sans résultat.`);
  return tentative.resultat;
}

/** Commence la tentative suivante, sauf s'il y en a une en cours : on la reprend, comme `commencer`. */
export function commencerDansLApercu(tentatives: readonly TentativeApercu[], maintenantMs: number): TentativeApercu[] {
  const derniere = tentatives.at(-1);
  if (derniere?.statut === 'enCours') return [...tentatives];
  return [
    ...tentatives,
    {
      numero: (derniere?.numero ?? 0) + 1,
      statut: 'enCours',
      reponses: {},
      commenceLeMs: maintenantMs,
      termineLeMs: null,
      resultat: null,
    },
  ];
}

/** Le choix d'une question, sur la tentative en cours. */
export function repondreDansLApercu(
  tentatives: readonly TentativeApercu[],
  questionId: string,
  options: readonly string[],
): TentativeApercu[] {
  return tentatives.map((tentative, rang) =>
    rang === tentatives.length - 1 && tentative.statut === 'enCours'
      ? { ...tentative, reponses: { ...tentative.reponses, [questionId]: [...options] } }
      : tentative,
  );
}

/**
 * Termine la tentative en cours : `corriger`, puis `resultatDeLaFin`, sur les
 * tentatives telles qu'avant la fin — l'enchaînement exact de `terminer`.
 */
export function terminerDansLApercu(
  contenu: ContenuEdition,
  tentatives: readonly TentativeApercu[],
  finMs: number,
): TentativeApercu[] {
  const derniere = tentatives.at(-1);
  if (derniere?.statut !== 'enCours') return [...tentatives];
  const corrige = corriger(contenu.questions, derniere.reponses, contenu.seuil);
  const resultat = resultatDeLaFin({
    contenu,
    corrige,
    numero: derniere.numero,
    termineLeMs: finMs,
    tentatives: resumees(tentatives),
    reglages: () => reglagesDuBrouillon(contenu),
  });
  return [...tentatives.slice(0, -1), { ...derniere, statut: 'terminee', termineLeMs: finMs, resultat }];
}

/** Une réponse fausse à une question : une option qui n'est pas attendue, sinon une réponse incomplète, sinon rien. */
function reponseFausse(question: QuestionQuestionnaire): string[] {
  const attendues = new Set(question.bonnesReponses);
  const intruse = question.options.find((option) => !attendues.has(option.id));
  if (intruse) return [intruse.id];
  return question.bonnesReponses.slice(0, -1);
}

/**
 * Les réponses qui mènent à une issue : **toutes justes** pour la réussite ;
 * pour l'échec, **juste assez de fausses** pour passer sous le seuil — une de
 * moins que `bonnesRequises`. `null` quand l'issue est impossible : au seuil
 * 0 %, personne n'échoue. Le résultat n'est pas décidé ici : il sortira de
 * `corriger`, et la vérification qui suit ne fait que garder la promesse du nom.
 */
export function reponsesPourLIssue(
  contenu: ContenuEdition,
  issue: 'reussite' | 'echec',
): Record<string, string[]> | null {
  const { questions, seuil } = contenu;
  const requises = bonnesRequises(questions.length, seuil);
  if (issue === 'echec' && requises === 0) return null;
  const fausses = issue === 'reussite' ? 0 : questions.length - requises + 1;
  const reponses = Object.fromEntries(
    questions.map((question, rang) => [question.id, rang < fausses ? reponseFausse(question) : [...question.bonnesReponses]]),
  );
  return corriger(questions, reponses, seuil).reussi === (issue === 'reussite') ? reponses : null;
}

/**
 * Montre une issue d'un geste : une seule tentative, remplie pour l'issue
 * demandée, puis terminée par la règle du serveur. `null` si l'issue est impossible.
 */
export function issueDansLApercu(
  contenu: ContenuEdition,
  issue: 'reussite' | 'echec',
  maintenantMs: number,
): TentativeApercu[] | null {
  const reponses = reponsesPourLIssue(contenu, issue);
  if (!reponses) return null;
  const commencee = commencerDansLApercu([], maintenantMs).map((tentative) => ({ ...tentative, reponses }));
  return terminerDansLApercu(contenu, commencee, maintenantMs);
}

export type MailDExemple = { titre: string; a: string; objet: string; corps: string };

/**
 * Les chiffres d'exemple du rapport d'état, tirés de l'effectif déclaré : des
 * proportions plausibles, qui se tiennent entre elles. Ce ne sont pas des
 * résultats : l'écran dit qu'il s'agit d'exemples.
 */
export function chiffresDExemple(effectif: number): ChiffresRapport {
  const termines = Math.round(effectif * 0.75);
  const enRattrapage = Math.round(termines * 0.3);
  return {
    concernes: effectif,
    termines,
    pourcentageTermines: taux(termines, effectif).pourcentage ?? 0,
    reussisPremierPassage: termines - enRattrapage,
    enRattrapage,
    delaiDepasse: Math.floor(enRattrapage / 2),
    pasCommence: effectif - termines,
  };
}

/**
 * Les trois mails, rendus par les fonctions mêmes de l'envoi (`rendreMail`,
 * `rendreRappel`, `rendreRapport`), avec des valeurs d'exemple : le salarié de
 * l'exemple, un score sous le seuil quand c'est possible, l'échéance que
 * donnerait un échec aujourd'hui, et le rapport aux vrais destinataires du
 * questionnaire.
 */
export function mailsDExemple(
  contenu: ContenuEdition,
  {
    maintenantMs,
    destinataires,
    lienQualite,
  }: { maintenantMs: number; destinataires: readonly string[]; lienQualite: string },
): MailDExemple[] {
  const reglages = reglagesDuBrouillon(contenu);
  const echec = reponsesPourLIssue(contenu, 'echec');
  const score = echec ? corriger(contenu.questions, echec, contenu.seuil).pourcentage : 100;
  const salarie = {
    prenom: SALARIE_EXEMPLE.prenom,
    nom: SALARIE_EXEMPLE.nom,
    questionnaire: contenu.titre,
    score: pourcentageDuMail(score),
    seuil: pourcentageDuMail(contenu.seuil),
    date: dateDuMail(new Date(maintenantMs)),
  };
  const fin = rendreMail(contenu.mail, salarie);
  const rappel = rendreRappel(contenu.mailRappel, {
    ...salarie,
    echeance: dateDuMail(new Date(ajouterJoursParis(maintenantMs, reglages.delaiRattrapageJours))),
  });
  const rapport = rendreRapport(
    contenu.mailRapport,
    variablesDuRapport({
      titre: contenu.titre,
      ouverteLeMs: maintenantMs,
      cloturePrevueLe: contenu.cloturePrevueLe,
      chiffres: chiffresDExemple(contenu.effectifConcerne ?? 0),
      lien: lienQualite,
    }),
  );
  return [
    { titre: 'Mail de fin', a: SALARIE_EXEMPLE.email, ...fin },
    { titre: 'Mail de rappel', a: SALARIE_EXEMPLE.email, ...rappel },
    { titre: 'Rapport d’état', a: destinataires.join(', '), ...rapport },
  ];
}
