import type { EtatMail } from '@/lib/questionnaires/envoi';
import { dateDuMail, dateSansAnneeDuMail } from '@/lib/questionnaires/mail';
import type { QuestionQuestionnaire } from '@/lib/questionnaires/modele';
import { LIBELLES_ETAT, type EtatSalarie } from '@/lib/questionnaires/rattrapage';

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

/* ------------------------------------------------------------- mail de fin */

/**
 * La phrase du mail de fin, sous le résultat (A7), ou `null` quand l'écran
 * n'en dit rien. Sans excuse ni alerte : le résultat ne dépend pas du mail.
 *
 * - **À envoyer ou en cours d'envoi** : une phrase, jamais un indicateur qui
 *   tourne. Le mail part dans `after()`, juste après la réponse de `terminer`.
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
      return "Le récapitulatif part dans quelques instants.";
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
