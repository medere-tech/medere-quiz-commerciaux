import type { EtatMail } from '@/lib/questionnaires/envoi';
import { dateDuMail, dateSansAnneeDuMail } from '@/lib/questionnaires/mail';
import type { QuestionQuestionnaire } from '@/lib/questionnaires/modele';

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
