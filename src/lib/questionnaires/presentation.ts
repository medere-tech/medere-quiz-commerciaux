import type { EtatMail } from '@/lib/questionnaires/envoi';
import { dateDuMail, dateSansAnneeDuMail } from '@/lib/questionnaires/mail';
import { bonnesRequises, type QuestionQuestionnaire } from '@/lib/questionnaires/modele';
import { LIBELLES_ETAT, type EtatSalarie } from '@/lib/questionnaires/rattrapage';
import type { LigneResultat, QuestionRatee } from '@/lib/questionnaires/resultat';

/**
 * Ce que les écrans du salarié disent de ce que le serveur leur rend : les
 * options attendues qui manquaient, les questions sans réponse, les dates et
 * les heures de Paris, les pluriels, la phrase du mail de fin.
 *
 * **Ce module est pur**, comme `modele.ts` : aucun accès à Firestore, aucun
 * `server-only`. Il ne recalcule rien de ce que le serveur décide — ni le
 * pourcentage, ni l'état, ni l'échéance — : il met en mots.
 */

/* ------------------------------------------------------------- correction */

/** Une ligne de la correction d'une réussite, telle que l'écran la reçoit. */
type LigneCorrigee = Pick<QuestionQuestionnaire, 'options' | 'bonnesReponses'> & {
  optionsChoisies: readonly string[];
};

/**
 * Les options attendues que le salarié n'a pas cochées, dans l'ordre
 * d'affichage. Une réponse partielle est fausse : c'est ce qui manquait.
 */
export function optionsManquees(ligne: LigneCorrigee): string[] {
  const choisies = new Set(ligne.optionsChoisies);
  const attendues = new Set(ligne.bonnesReponses);
  return ligne.options.filter((option) => attendues.has(option.id) && !choisies.has(option.id)).map((o) => o.id);
}

/** Une question laissée sans réponse : elle est fausse, et l'écran le dit. */
export function estSansReponse(ligne: { optionsChoisies: readonly string[] }): boolean {
  return ligne.optionsChoisies.length === 0;
}

/* ------------------------------------------------------------- passation */

/**
 * Les positions, à partir de 0, des questions sans réponse dans la tentative
 * en cours. Une réponse effacée n'est plus en base (`repondre` avec une liste
 * vide) : une liste vide et une clé absente disent la même chose.
 */
export function positionsSansReponse(
  questions: readonly { id: string }[],
  reponses: Readonly<Record<string, readonly string[]>>,
): number[] {
  return questions.flatMap((question, position) => ((reponses[question.id]?.length ?? 0) === 0 ? [position] : []));
}

/**
 * La première question sans réponse, à partir de 0, ou `null` si toutes en
 * ont une : là où reprend une tentative, et où mène « Aller à la question ».
 */
export function premiereSansReponse(
  questions: readonly { id: string }[],
  reponses: Readonly<Record<string, readonly string[]>>,
): number | null {
  return positionsSansReponse(questions, reponses)[0] ?? null;
}

/** Au-delà, un énoncé tronqué ne tient plus sur une ligne du récapitulatif. */
export const LONGUEUR_REPERE = 80;

/**
 * Le repère d'une question, dans le récapitulatif et la correction : son
 * intitulé s'il en a un, sinon le début de son énoncé, coupé sur un mot.
 */
export function repereQuestion(
  question: Pick<QuestionQuestionnaire, 'intitule' | 'enonce'>,
  longueur = LONGUEUR_REPERE,
): string {
  if (question.intitule !== undefined) return question.intitule.trim();
  const enonce = question.enonce.replace(/\s+/g, ' ').trim();
  if (enonce.length <= longueur) return enonce;
  const coupe = enonce.slice(0, longueur);
  const dernierBlanc = coupe.lastIndexOf(' ');
  // Un mot plus long que la moitié du repère se coupe là où il tombe.
  const debut = dernierBlanc > longueur / 2 ? coupe.slice(0, dernierBlanc) : coupe;
  return `${debut.replace(/[\s,;:.]+$/, '')}…`;
}

/* ------------------------------------------------------------- mots */

/** « 1 jour », « 2 jours », « 0 jour » : le singulier jusqu'à 1, comme on l'écrit. */
export function pluriel(nombre: number, singulier: string, forme = `${singulier}s`): string {
  return `${nombre} ${Math.abs(nombre) >= 2 ? forme : singulier}`;
}

/* ------------------------------------------------------------- dates */

const FUSEAU = 'Europe/Paris';

const ANNEE = new Intl.DateTimeFormat('fr-FR', { year: 'numeric', timeZone: FUSEAU });

const HEURE = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: FUSEAU,
});

/**
 * Le jour, à l'heure de Paris : « 3 décembre », « 1er décembre ». **L'année
 * s'ajoute quand elle n'est pas celle de `maintenantMs`** : « 3 décembre 2026 »,
 * relu en juin 2027, ne se confond pas avec le décembre à venir.
 */
export function jourParis(ms: number, maintenantMs: number): string {
  const date = new Date(ms);
  return ANNEE.format(date) === ANNEE.format(new Date(maintenantMs)) ? dateSansAnneeDuMail(date) : dateDuMail(date);
}

/** L'heure de Paris, à la française : « 14 h 30 », « 9 h 02 ». */
export function heureParis(ms: number): string {
  const parties = Object.fromEntries(HEURE.formatToParts(new Date(ms)).map((partie) => [partie.type, partie.value]));
  return `${Number(parties.hour)} h ${parties.minute}`;
}

/** « 18 décembre à 14 h 30 » : une échéance, une fin de tentative, une interruption. */
export function instantParis(ms: number, maintenantMs: number): string {
  return `${jourParis(ms, maintenantMs)} à ${heureParis(ms)}`;
}

/* ------------------------------------------------------------- accueil (A1) */

/**
 * Une édition ouverte vue par le salarié, telle que `editionsOuvertesPourMoi`
 * la rend. Redite ici, champ à champ, pour que ce module reste lisible dans le
 * navigateur sans importer le module serveur qui la produit.
 */
export type EditionALAccueil = {
  editionId: string;
  titre: string;
  total: number;
  etat: EtatSalarie;
  reussiLeMs: number | null;
  echeanceMs: number | null;
  numero: number | null;
  repondues: number | null;
  dernierPourcentage: number | null;
};

/** Le ton de chaque état sur l'accueil du salarié : la correspondance de cet espace. */
export const TON_A_L_ACCUEIL: Readonly<Record<EtatSalarie, 'neutre' | 'accent' | 'sable'>> = {
  aFaire: 'neutre',
  enCours: 'accent',
  reussi: 'accent',
  // Le même ton pour les deux : un délai dépassé n'est pas une alerte, le questionnaire se refait.
  rattrapageAttendu: 'sable',
  delaiDepasse: 'sable',
  rattrapageClos: 'neutre',
  interrompu: 'neutre',
};

export type LigneAccueil = {
  /** Le libellé de l'étiquette : « Réussi le 3 décembre, 92 % ». */
  etiquette: string;
  ton: 'neutre' | 'accent' | 'sable';
  /** Une précision à côté du nombre de questions, ou `null`. */
  precision: string | null;
  action: string;
  /** Une seule action principale sur l'écran : celle de ce qui reste à commencer. */
  variante: 'primaire' | 'secondaire' | 'fantome';
};

/**
 * Ce que dit la carte d'une édition sur l'accueil des questionnaires (A1).
 *
 * Les dates sont des jours, sans heure : la carte dit « avant le 18 décembre »,
 * l'heure exacte vient sur l'écran de l'édition. **« Délai dépassé » garde le
 * ton du rattrapage attendu** : pas de rouge, le questionnaire se refait.
 *
 * La date de réussite est sur la ligne (décision du 30 novembre 2026) : six
 * mois plus tard, la question est « est-ce que je l'ai fait », et la réponse
 * doit se lire sans ouvrir la carte.
 */
export function ligneAccueil(edition: EditionALAccueil, maintenantMs: number): LigneAccueil {
  const jour = (ms: number | null) => (ms === null ? null : jourParis(ms, maintenantMs));
  const dernier = edition.dernierPourcentage === null ? null : `${edition.dernierPourcentage} %`;
  const ton = TON_A_L_ACCUEIL[edition.etat];

  switch (edition.etat) {
    case 'aFaire':
      return { etiquette: 'À faire', ton, precision: null, action: 'Commencer', variante: 'primaire' };
    case 'enCours': {
      const repondues = edition.repondues ?? 0;
      const echeance = jour(edition.echeanceMs);
      return {
        etiquette: `En cours, ${pluriel(repondues, 'question répondue', 'questions répondues')} sur ${edition.total}`,
        ton,
        // Une tentative de rattrapage en cours garde son échéance en vue.
        precision:
          echeance && edition.numero !== null ? `Tentative ${edition.numero}, à terminer avant le ${echeance}` : null,
        action: 'Reprendre',
        variante: 'secondaire',
      };
    }
    case 'reussi': {
      const le = jour(edition.reussiLeMs);
      return {
        etiquette: ['Réussi', le ? ` le ${le}` : '', dernier ? `, ${dernier}` : ''].join(''),
        ton,
        precision: null,
        action: 'Voir le résultat',
        variante: 'fantome',
      };
    }
    case 'rattrapageAttendu': {
      const echeance = jour(edition.echeanceMs);
      return {
        etiquette: [
          'À refaire',
          echeance ? ` avant le ${echeance}` : '',
          dernier ? `, dernière tentative ${dernier}` : '',
        ].join(''),
        ton,
        precision: null,
        action: 'Refaire le quiz',
        variante: 'secondaire',
      };
    }
    case 'delaiDepasse': {
      const echeance = jour(edition.echeanceMs);
      return {
        etiquette: echeance ? `À refaire, échéance du ${echeance} dépassée` : 'À refaire, échéance dépassée',
        ton,
        precision: dernier ? `Dernière tentative ${dernier}` : null,
        action: 'Refaire le quiz',
        variante: 'secondaire',
      };
    }
    case 'rattrapageClos':
    case 'interrompu':
      // N'arrive pas ici : l'accueil ne liste que les éditions ouvertes, où ces
      // états n'existent pas. S'ils arrivaient, la carte les nommerait sans rien proposer de faux.
      return { etiquette: LIBELLES_ETAT[edition.etat], ton, precision: null, action: 'Voir', variante: 'fantome' };
  }
}

/* ------------------------------------------------------------- une édition (A2, A9) */

/**
 * Ce que l'écran d'une édition lit de `lirePassation`, champ à champ — redit
 * ici pour que ce module reste lisible dans le navigateur.
 */
export type VueALEcran = {
  edition: {
    id: string;
    numero: number;
    titre: string;
    description: string;
    nombreQuestions: number;
    statut: 'ouverte' | 'close';
    seuil: number;
    delaiRattrapageJours: number;
    rappelAvantEcheanceJours: number;
  };
  questions: readonly { id: string }[];
  etat: EtatSalarie;
  echeanceMs: number | null;
  historique: readonly {
    numero: number;
    bonnes: number;
    total: number;
    pourcentage: number;
    reussi: boolean;
    termineLeMs: number;
  }[];
  tentative:
    | { numero: number; statut: 'enCours'; reponses: Readonly<Record<string, readonly string[]>> }
    | { numero: number; statut: 'terminee' }
    | { numero: number; statut: 'interrompue'; interrompueLeMs: number | null }
    | null;
};

export type EcranEdition =
  | { sorte: 'introuvable' }
  | { sorte: 'close' }
  | { sorte: 'interrompue'; numero: number; interrompueLeMs: number | null }
  /** Une tentative terminée qui n'appelle pas de rattrapage : son résultat (A5, A6 sur une édition close). */
  | { sorte: 'resultat' }
  | { sorte: 'introduction'; action: 'commencer' | 'reprendre' | 'refaire' };

/**
 * Quel écran montrer pour une édition, d'après ce que le serveur en dit.
 *
 * - Introuvable : l'édition n'existe pas, ou n'est qu'un brouillon — le
 *   serveur ne distingue pas, et l'écran non plus (un lien vers un brouillon
 *   ne révèle rien).
 * - Close et jamais commencée : rien à faire, et l'écran le dit.
 * - Interrompue par la clôture : la tentative ne se termine plus.
 * - Une tentative en cours : la reprendre.
 * - Sous le seuil, l'édition ouverte : refaire le quiz.
 * - Aucune tentative, l'édition ouverte : commencer.
 * - Le reste — une réussite, un rattrapage clos — montre le résultat.
 */
export function ecranEdition(vue: VueALEcran | null): EcranEdition {
  if (!vue) return { sorte: 'introuvable' };
  const { tentative } = vue;
  if (!tentative) return vue.edition.statut === 'ouverte' ? { sorte: 'introduction', action: 'commencer' } : { sorte: 'close' };
  if (tentative.statut === 'interrompue') {
    return { sorte: 'interrompue', numero: tentative.numero, interrompueLeMs: tentative.interrompueLeMs };
  }
  if (tentative.statut === 'enCours') return { sorte: 'introduction', action: 'reprendre' };
  if (vue.edition.statut === 'ouverte' && (vue.etat === 'rattrapageAttendu' || vue.etat === 'delaiDepasse')) {
    return { sorte: 'introduction', action: 'refaire' };
  }
  return { sorte: 'resultat' };
}

export type RegleIntroduction = { icone: 'check' | 'refresh' | 'clock' | 'play'; titre: string; detail: string };

/**
 * La règle chiffrée de l'introduction, avec les valeurs de l'édition — jamais
 * celles que propose un brouillon neuf. Les pluriels suivent les valeurs.
 *
 * Pour une reprise, ce qui est déjà fait vient en tête ; pour un rattrapage,
 * la tentative qui va commencer et son échéance.
 */
export function reglesIntroduction(
  vue: VueALEcran,
  action: 'commencer' | 'reprendre' | 'refaire',
  maintenantMs: number,
): RegleIntroduction[] {
  const { seuil, delaiRattrapageJours: delai, rappelAvantEcheanceJours: rappel, nombreQuestions } = vue.edition;
  const seuilRegle: RegleIntroduction = {
    icone: 'check',
    titre: `Le seuil de réussite est de ${seuil} %`,
    detail: 'Une réussite clôt le questionnaire.',
  };
  const consolidation: RegleIntroduction = {
    icone: 'refresh',
    titre: 'Sous le seuil, un plan de consolidation',
    detail: `Vous avez ${pluriel(delai, 'jour')} pour refaire le quiz ; un rappel vous est envoyé ${pluriel(rappel, 'jour')} avant l’échéance.`,
  };
  const enregistrement: RegleIntroduction = {
    icone: 'clock',
    titre: 'Vos réponses sont enregistrées au fil de l’eau',
    detail: 'Vous pouvez vous arrêter et reprendre plus tard.',
  };
  const echeance = vue.echeanceMs === null ? null : instantParis(vue.echeanceMs, maintenantMs);
  const echeancePassee = vue.echeanceMs !== null && vue.echeanceMs < maintenantMs;

  if (action === 'reprendre' && vue.tentative?.statut === 'enCours') {
    const reponses = vue.tentative.reponses;
    const repondues = vue.questions.length - positionsSansReponse(vue.questions, reponses).length;
    const suivante = premiereSansReponse(vue.questions, reponses);
    const ou =
      suivante === null
        ? 'vous avez répondu à toutes les questions, il reste à terminer.'
        : `vous reprenez à la question ${suivante + 1}.`;
    const reprise: RegleIntroduction = {
      icone: 'play',
      titre: `Vous avez répondu à ${pluriel(repondues, 'question')} sur ${nombreQuestions}`,
      detail: `Vos réponses sont enregistrées : ${ou}`,
    };
    // Une tentative de rattrapage en cours garde son échéance en vue.
    if (echeance) {
      return [
        reprise,
        {
          icone: 'refresh',
          titre: `Tentative ${vue.tentative.numero}`,
          detail: echeancePassee
            ? `L’échéance du ${echeance} est passée ; vous pouvez encore terminer tant que le questionnaire est ouvert.`
            : `À terminer avant le ${echeance}.`,
        },
        seuilRegle,
      ];
    }
    return [reprise, seuilRegle, consolidation];
  }

  if (action === 'refaire') {
    const numero = (vue.tentative?.numero ?? 0) + 1;
    return [
      {
        icone: 'refresh',
        titre: `Tentative ${numero}`,
        detail:
          echeance && !echeancePassee
            ? `Refaites le quiz avant le ${echeance}. Un rappel vous est envoyé ${pluriel(rappel, 'jour')} avant.`
            : echeance
              ? `L’échéance du ${echeance} est passée ; vous pouvez encore refaire le quiz tant que le questionnaire est ouvert.`
              : 'Vous pouvez refaire le quiz tant que le questionnaire est ouvert.',
      },
      seuilRegle,
      enregistrement,
    ];
  }

  return [seuilRegle, consolidation, enregistrement];
}

/** La description de l'édition en paragraphes : une ligne vide les sépare, un saut simple n'est qu'une espace. */
export function paragraphesDe(texte: string): string[] {
  return texte
    .split(/\r?\n\s*\r?\n/)
    .map((paragraphe) => paragraphe.replace(/\s*\r?\n\s*/g, ' ').trim())
    .filter((paragraphe) => paragraphe.length > 0);
}

export type LigneHistorique = { numero: number; fin: string; score: string; issue: 'réussie' | 'sous le seuil' };

/**
 * L'historique des tentatives terminées (A8) : le score seul, de la plus
 * ancienne à la plus récente. Ni correction, ni questions ratées, ni plan.
 */
export function lignesHistorique(
  historique: VueALEcran['historique'],
  maintenantMs: number,
): LigneHistorique[] {
  return [...historique]
    .sort((a, b) => a.numero - b.numero)
    .map((tentative) => ({
      numero: tentative.numero,
      fin: `terminée le ${jourParis(tentative.termineLeMs, maintenantMs)}`,
      // Le nombre d'abord, comme la maquette (« 9 sur 12 ») : c'est lui que la règle compte.
      score: `${tentative.bonnes} sur ${tentative.total}, ${tentative.pourcentage} %`,
      issue: tentative.reussi ? 'réussie' : 'sous le seuil',
    }));
}

/* ------------------------------------------------------------- mail de fin */

/**
 * La phrase du mail de fin, sous le résultat (A7), ou `null` quand l'écran
 * n'en dit rien. Sans excuse ni alerte : le résultat ne dépend pas du mail.
 *
 * - **À envoyer ou en cours d'envoi** : une phrase **sans horloge**, vraie
 *   tant que l'écran reste ouvert. « Part dans quelques instants », qui ne
 *   bougeait jamais, promettait un mouvement que rien ne montrait ; l'écran ne
 *   se rafraîchit pas, et l'état réel — échec définitif compris — apparaît au
 *   rechargement. Le mail part dans `after()`, après la réponse de `terminer`.
 * - **En échec** : la promesse d'une reprise n'est faite que si elle aura lieu.
 *   Un échec définitif (`definitif`) ne repart que par « Relancer », dans
 *   l'espace qualité.
 * - **Caduc** : rien. Ce statut est une anomalie pour un mail de fin ; le
 *   serveur la journalise (`etatMailDe`, passations.ts).
 */
export function phraseMail(mail: EtatMail | null): string | null {
  if (!mail) return null;
  switch (mail.statut) {
    case 'envoye':
      return `Un récapitulatif vous a été envoyé à ${mail.destinataire}.`;
    case 'aEnvoyer':
    case 'enCours':
      return "Un récapitulatif vous est envoyé par e-mail.";
    case 'echec':
      return mail.definitif
        ? "Le récapitulatif n'a pas pu partir. Votre résultat, lui, est enregistré ; l'équipe qualité peut " +
            "relancer l'envoi."
        : "Le récapitulatif n'est pas encore parti : son envoi sera retenté automatiquement. Votre résultat, " +
            'lui, est enregistré.';
    case 'caduc':
      return null;
  }
}

/* ------------------------------------------------- le récapitulatif (A4) */

/** Une ligne du récapitulatif : le numéro, le repère, et si la question a une réponse. */
export type LigneRecapitulatif = { numero: number; repere: string; repondue: boolean };

/**
 * Les lignes du récapitulatif, dans l'ordre des questions. Le repère est celui
 * de `repereQuestion` : l'intitulé quand il existe, sinon l'énoncé tronqué. Une
 * question est sans réponse selon `positionsSansReponse` : une sélection vidée
 * (QCM décoché jusqu'au bout) compte comme sans réponse, comme le corrige le
 * serveur.
 */
export function lignesRecapitulatif(
  questions: readonly Pick<QuestionQuestionnaire, 'id' | 'intitule' | 'enonce'>[],
  reponses: Readonly<Record<string, readonly string[]>>,
): LigneRecapitulatif[] {
  // La même règle que la reprise et « Aller à la question » : `positionsSansReponse`.
  const vides = new Set(positionsSansReponse(questions, reponses));
  return questions.map((question, position) => ({
    numero: position + 1,
    repere: repereQuestion(question),
    repondue: !vides.has(position),
  }));
}

const EN_LETTRES = ['zéro', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

/** « Deux », « Onze » s'écrit « 11 » : en lettres jusqu'à dix, comme on l'écrit. */
function nombreEnTete(nombre: number): string {
  const mot = EN_LETTRES[nombre];
  return mot ? mot.charAt(0).toUpperCase() + mot.slice(1) : String(nombre);
}

/** « la 7 », « la 7 et la 11 », « la 2, la 5 et la 9 ». */
function enumererNumeros(numeros: readonly number[]): string {
  const morceaux = numeros.map((numero) => `la ${numero}`);
  if (morceaux.length <= 1) return morceaux.join('');
  return `${morceaux.slice(0, -1).join(', ')} et ${morceaux[morceaux.length - 1]}`;
}

/** Au-delà, la liste se lit mal : le récapitulatif les montre déjà. */
const NUMEROS_NOMMES_AU_PLUS = 5;

/**
 * Ce que dit la confirmation des questions sans réponse, ou `null` s'il n'y en
 * a pas. La maquette : « Deux questions sont sans réponse, la 7 et la 11. Elles
 * compteront comme fausses. »
 */
export function phraseSansReponse(numeros: readonly number[]): string | null {
  if (numeros.length === 0) return null;
  if (numeros.length === 1) return `Une question est sans réponse, la ${numeros[0]}. Elle comptera comme fausse.`;
  const liste =
    numeros.length <= NUMEROS_NOMMES_AU_PLUS ? `, ${enumererNumeros(numeros)}` : ' : le récapitulatif les signale';
  return `${nombreEnTete(numeros.length)} questions sont sans réponse${liste}. Elles compteront comme fausses.`;
}

/**
 * La phrase d'en-tête du récapitulatif : combien de réponses, et ce que valent
 * les questions laissées vides. La maquette met le compte en gras : la
 * fonction rend la phrase en trois morceaux, l'écran graisse celui du milieu.
 */
export function phraseRecapitulatif(lignes: readonly LigneRecapitulatif[]): {
  avant: string;
  gras: string;
  suite: string;
} {
  const total = lignes.length;
  const repondues = lignes.filter((ligne) => ligne.repondue).length;
  const vides = total - repondues;
  if (vides === 0) return { avant: 'Vous avez répondu ', gras: `aux ${pluriel(total, 'question')}`, suite: '.' };
  if (repondues === 0)
    return {
      avant: 'Vous n’avez répondu à ',
      gras: 'aucune question',
      suite: total === 1 ? '. Sans réponse, elle comptera comme fausse.' : '. Sans réponse, elles compteront toutes comme fausses.',
    };
  return {
    avant: 'Vous avez répondu à ',
    gras: `${pluriel(repondues, 'question')} sur ${total}`,
    suite:
      vides === 1
        ? '. 1 question sans réponse : elle comptera comme fausse.'
        : `. ${vides} questions sans réponse : elles compteront comme fausses.`,
  };
}

/**
 * Ce que dit la confirmation de « Terminer » de ce qui se joue (A4). Sobre,
 * sans dramatiser ni minimiser : combien de bonnes réponses il faut (la règle
 * de Justine se lit « 14 ou 15 bonnes réponses »), ce qui suit en dessous, et,
 * quand le questionnaire a des questions à plusieurs réponses, ce que vaut une
 * réponse incomplète. `bonnesRequises` vient de `bonnesRequises` (modele.ts),
 * la décision même de la correction.
 */
export function enjeuxDeTerminer({
  bonnesRequises,
  total,
  seuil,
  delaiRattrapageJours,
  avecChoixMultiple,
}: {
  bonnesRequises: number;
  total: number;
  seuil: number;
  delaiRattrapageJours: number;
  avecChoixMultiple: boolean;
}): string[] {
  const exigence =
    bonnesRequises === total
      ? `Il faut répondre juste aux ${pluriel(total, 'question')} pour réussir, le seuil étant de ${seuil} %.`
      : `Il faut au moins ${pluriel(bonnesRequises, 'bonne réponse', 'bonnes réponses')} sur ${total} pour réussir, le seuil étant de ${seuil} %.`;
  const enjeux = [
    `${exigence} En dessous, vous recevrez un plan de consolidation et aurez ${pluriel(delaiRattrapageJours, 'jour')} pour refaire le quiz.`,
  ];
  if (avecChoixMultiple)
    enjeux.push(
      'Une question à plusieurs réponses n’est comptée juste que si toutes les bonnes réponses sont cochées, et elles seules : une réponse incomplète est fausse.',
    );
  return enjeux;
}

/**
 * Les propriétés du récapitulatif (A4), d'après les questions posées et les
 * réponses de la tentative en cours : les lignes, l'en-tête, les questions sans
 * réponse nommées, et ce que « Terminer » met en jeu. Composées par la page
 * serveur, et par l'aperçu de la qualité sur sa tentative en mémoire : le seuil
 * en bonnes réponses vient de `bonnesRequises`, la décision même de la correction.
 */
export function proprietesRecapitulatif(
  questions: readonly Pick<QuestionQuestionnaire, 'id' | 'intitule' | 'enonce' | 'type'>[],
  reponses: Readonly<Record<string, readonly string[]>>,
  edition: { seuil: number; delaiRattrapageJours: number },
): {
  lignes: LigneRecapitulatif[];
  phrase: ReturnType<typeof phraseRecapitulatif>;
  avertissement: string | null;
  enjeux: string[];
} {
  const lignes = lignesRecapitulatif(questions, reponses);
  const total = lignes.length;
  return {
    lignes,
    phrase: phraseRecapitulatif(lignes),
    avertissement: phraseSansReponse(lignes.filter((ligne) => !ligne.repondue).map((ligne) => ligne.numero)),
    enjeux: enjeuxDeTerminer({
      bonnesRequises: bonnesRequises(total, edition.seuil),
      total,
      seuil: edition.seuil,
      delaiRattrapageJours: edition.delaiRattrapageJours,
      avecChoixMultiple: questions.some((question) => question.type === 'choixMultiple'),
    }),
  };
}

/* ------------------------------------------------- la fin d'une tentative (A5 à A9) */

/** Le type d'une question, dit comme la consigne de la passation le dit. */
export const LIBELLE_TYPE_QUESTION: Readonly<Record<QuestionQuestionnaire['type'], string>> = {
  vf: 'Vrai ou faux',
  choixUnique: 'Une seule réponse',
  choixMultiple: 'Plusieurs réponses possibles',
};

/** Ce qu'il est advenu d'une question, à la correction d'une réussite. */
export type IssueQuestion = 'juste' | 'incomplete' | 'inexacte' | 'sansReponse';

/**
 * L'issue d'une question corrigée. **Une réponse n'est juste que si l'ensemble
 * choisi est exactement l'ensemble attendu** : la décision est celle du serveur
 * (`correcte`), l'écran ne la refait pas. Pour une question fausse, il dit
 * seulement pourquoi : rien de coché, une option de trop, ou une option qui
 * manquait — un QCM incomplet.
 */
export function issueQuestion(
  ligne: Pick<LigneResultat, 'correcte' | 'optionsChoisies' | 'bonnesReponses'>,
): IssueQuestion {
  if (ligne.correcte) return 'juste';
  if (estSansReponse(ligne)) return 'sansReponse';
  const attendues = new Set(ligne.bonnesReponses);
  return ligne.optionsChoisies.some((id) => !attendues.has(id)) ? 'inexacte' : 'incomplete';
}

/**
 * L'étiquette de chaque issue, et son ton — côté salarié : la bonne réponse en
 * accent, comme « Réussi » ; le reste en neutre. Ni rouge, ni vert.
 */
export const ETIQUETTE_ISSUE: Readonly<Record<IssueQuestion, { texte: string; ton: 'accent' | 'neutre' }>> = {
  juste: { texte: 'Bonne réponse', ton: 'accent' },
  incomplete: { texte: 'Réponse incomplète', ton: 'neutre' },
  inexacte: { texte: 'Réponse inexacte', ton: 'neutre' },
  sansReponse: { texte: 'Sans réponse', ton: 'neutre' },
};

/** Une option d'une question corrigée, telle que la correction la montre. */
export type OptionCorrigee = {
  id: string;
  libelle: string;
  etat: 'juste' | 'inexacte' | 'manquee' | 'inerte';
  /** Ce que dit la ligne sous l'option ; `null` pour une option ni choisie ni attendue. */
  note: string | null;
};

/**
 * Les options d'une question corrigée, dans leur ordre. Une option attendue et
 * non cochée — **ce qui manquait** à un QCM incomplet, ou la bonne réponse d'une
 * question laissée vide — vient d'`optionsManquees`, la règle écrite à la
 * tâche 1.
 */
export function optionsCorrigees(
  ligne: Pick<LigneResultat, 'type' | 'options' | 'bonnesReponses' | 'optionsChoisies'>,
): OptionCorrigee[] {
  const choisies = new Set(ligne.optionsChoisies);
  const attendues = new Set(ligne.bonnesReponses);
  const manquees = new Set(optionsManquees(ligne));
  return ligne.options.map((option): OptionCorrigee => {
    const base = { id: option.id, libelle: option.libelle };
    if (choisies.has(option.id)) {
      return attendues.has(option.id)
        ? { ...base, etat: 'juste', note: 'Votre réponse, juste' }
        : { ...base, etat: 'inexacte', note: 'Votre réponse' };
    }
    if (manquees.has(option.id)) {
      return {
        ...base,
        etat: 'manquee',
        note: ligne.type === 'choixMultiple' ? 'Bonne réponse, non cochée' : 'Bonne réponse',
      };
    }
    return { ...base, etat: 'inerte', note: null };
  });
}

/** Une question à retravailler, après un échec : son numéro dans l'édition et ce que le salarié avait lu. */
export type QuestionARetravailler = QuestionRatee & { numero: number };

/**
 * Les questions ratées d'un échec, numérotées par leur place dans l'édition —
 * la liste du serveur ne porte pas de numéro, l'ordre des questions posées si.
 * Rien d'autre ne s'y ajoute : ni option, ni réponse, ni explication.
 */
export function questionsARetravailler(
  ratees: readonly QuestionRatee[],
  ordre: readonly { id: string }[],
): QuestionARetravailler[] {
  const position = new Map(ordre.map((question, rang) => [question.id, rang + 1]));
  return ratees.map((question) => {
    const numero = position.get(question.id);
    if (numero === undefined) throw new Error(`Question ratée absente de l'édition : ${question.id}.`);
    return { ...question, numero };
  });
}

/** « Tentative 2 », « terminée le 3 décembre à 10 h 42 » : l'en-tête de la carte de score. */
export function enTeteScore(
  numero: number,
  termineLeMs: number,
  maintenantMs: number,
): { tentative: string; fin: string } {
  return { tentative: `Tentative ${numero}`, fin: `terminée le ${instantParis(termineLeMs, maintenantMs)}` };
}

/**
 * La phrase sous le score. Une réussite clôt le questionnaire ; un échec
 * propose de refaire le quiz, sauf si l'édition est close.
 */
export function phraseIssue(reussi: boolean, refaisable: boolean): string {
  if (reussi) return 'Vous avez atteint le seuil de réussite. Ce questionnaire est terminé pour vous.';
  if (!refaisable) return 'Ce questionnaire est clos : il ne peut plus être refait.';
  return 'Le seuil n’est pas atteint cette fois. Un plan de consolidation vous est remis ci-dessous, et vous pouvez refaire le quiz.';
}

/**
 * L'invitation à refaire le quiz, après un échec sur une édition ouverte :
 * **une proposition, jamais une alerte**, même échéance passée — le
 * questionnaire se refait tant que l'édition est ouverte.
 */
export function invitationARefaire(
  echeanceMs: number | null,
  maintenantMs: number,
  tentativeSuivante: number,
  total: number,
): { titre: string; detail: string } {
  const questions = pluriel(total, 'question');
  const reprise = `La tentative ${tentativeSuivante} reprend les ${questions}.`;
  if (echeanceMs === null) return { titre: 'Vous pouvez refaire le quiz.', detail: reprise };
  const jour = jourParis(echeanceMs, maintenantMs);
  if (echeanceMs > maintenantMs) return { titre: `Refaites le quiz avant le ${jour}.`, detail: reprise };
  return {
    titre: `L’échéance du ${jour} est dépassée.`,
    detail: `Vous pouvez toujours refaire le quiz : la tentative ${tentativeSuivante} reprend les ${questions}.`,
  };
}

/**
 * La ligne du mail de fin (A7), découpée pour que l'écran graisse l'adresse,
 * avec son icône ; `null` quand l'écran n'en dit rien. Le texte est celui de
 * `phraseMail`, mot pour mot.
 */
export function ligneMail(
  mail: EtatMail | null,
): { icone: 'mail' | 'clock'; avant: string; destinataire: string | null; apres: string } | null {
  const phrase = phraseMail(mail);
  if (!mail || phrase === null) return null;
  if (mail.statut === 'envoye') {
    const debut = phrase.indexOf(mail.destinataire);
    return {
      icone: 'mail',
      avant: phrase.slice(0, debut),
      destinataire: mail.destinataire,
      apres: phrase.slice(debut + mail.destinataire.length),
    };
  }
  return { icone: mail.statut === 'echec' ? 'clock' : 'mail', avant: phrase, destinataire: null, apres: '' };
}

/** Une question de la correction d'une réussite, prête à dessiner. */
export type QuestionCorrigee = {
  numero: number;
  /** Le repère de la ligne repliée : l'intitulé, sinon l'énoncé tronqué (`repereQuestion`). */
  repere: string;
  libelleType: string;
  multiple: boolean;
  intitule?: string;
  contexte?: string;
  enonce: string;
  issue: IssueQuestion;
  options: OptionCorrigee[];
  /** `null` quand l'équipe qualité n'en a pas écrit. */
  explication: string | null;
};

/**
 * La correction d'une réussite, question par question **dans l'ordre de
 * l'édition**, telle que le serveur la rend : chaque question entière, ce qui a
 * été choisi, et si c'était juste.
 */
export function correctionAffichee(correction: readonly LigneResultat[]): QuestionCorrigee[] {
  return correction.map((ligne, rang) => ({
    numero: rang + 1,
    repere: repereQuestion(ligne),
    libelleType: LIBELLE_TYPE_QUESTION[ligne.type],
    multiple: ligne.type === 'choixMultiple',
    ...(ligne.intitule === undefined ? {} : { intitule: ligne.intitule }),
    ...(ligne.contexte === undefined ? {} : { contexte: ligne.contexte }),
    enonce: ligne.enonce,
    issue: issueQuestion(ligne),
    options: optionsCorrigees(ligne),
    explication: ligne.explication.trim() ? ligne.explication : null,
  }));
}
