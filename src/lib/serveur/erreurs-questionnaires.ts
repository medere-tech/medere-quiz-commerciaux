import 'server-only';

import { NextResponse } from 'next/server';

import { ErreurAcces } from '@/lib/auth/session-serveur';
import type { ProblemeEdition } from '@/lib/questionnaires/modele';
import type { ResultatPassation } from '@/lib/serveur/passations';

/**
 * Les refus du moteur de questionnaires, chacun avec son statut HTTP, sur le
 * modèle d'`ErreurAcces`. L'éditeur (tâche 8) et la passation (tâches 9 à 11)
 * les lèvent ; les routes les traduisent par `reponseDeRefus`.
 *
 * Ce sont des **refus**, pas des pannes : la demande est comprise, l'état de la
 * base ne permet pas de la satisfaire, et rien n'a été écrit. Leurs messages
 * s'affichent tels quels : ils disent ce qui s'est passé et quoi faire.
 */

export const MESSAGE_REQUETE_ILLISIBLE = 'Requête illisible.';
export const MESSAGE_EDITION_INTROUVABLE = "Cette édition n'existe pas, ou elle a été supprimée.";
export const MESSAGE_QUESTIONNAIRE_INTROUVABLE = "Ce questionnaire n'existe pas.";

/**
 * Le refus de création quand la liste initiale des destinataires est refusée.
 * **Un motif fixe, sans nom de variable ni adresse** : il s'affiche dans
 * l'espace qualité, devant Justine, comme celui d'un rapport sans adresse
 * (`MESSAGE_SANS_ADRESSE`). Le détail technique — la variable, l'adresse
 * refusée — part dans les journaux du serveur (décision du 1er décembre 2026).
 */
export const MESSAGE_GRAINE_REFUSEE =
  'Le questionnaire n’a pas été créé : la liste initiale des destinataires du rapport d’état, fixée dans la ' +
  'configuration du serveur, contient une adresse refusée. Prévenez l’administrateur technique ; une fois la ' +
  'configuration corrigée, créez de nouveau le questionnaire.';

/** 409 : un autre enregistrement est passé entre la lecture et l'écriture. */
export class ErreurConflit extends Error {
  readonly statut = 409;

  constructor(message: string) {
    super(message);
    this.name = 'ErreurConflit';
  }
}

/**
 * 409 : l'édition n'est pas dans l'état qu'exige le geste (brouillon, ouverte…).
 * `edition` nomme celle qui empêche le geste, quand ce n'est pas celle qu'on
 * vise — l'archivage d'un questionnaire refusé par une édition encore
 * ouverte : la réponse la porte, et l'écran y mène.
 */
export class ErreurEtat extends Error {
  readonly statut = 409;
  readonly edition: { id: string; numero: number } | null;

  constructor(message: string, edition: { id: string; numero: number } | null = null) {
    super(message);
    this.name = 'ErreurEtat';
    this.edition = edition;
  }
}

/**
 * 409 : la passation est déjà terminée — un double clic sur « Terminer », ou un
 * second onglet. Ce n'est pas une faute du salarié : le refus porte le
 * résultat existant, que l'écran affiche comme si c'était le sien.
 */
export class ErreurDejaTerminee extends Error {
  readonly statut = 409;
  readonly resultat: ResultatPassation;

  constructor(resultat: ResultatPassation) {
    super('Vous avez déjà terminé ce questionnaire : voici votre résultat.');
    this.name = 'ErreurDejaTerminee';
    this.resultat = resultat;
  }
}

/**
 * **Une panne, pas un refus** : un document `envois/` existe pour une passation
 * encore en cours, ce que seul un écrit étranger à la passation peut produire.
 * `reponseDeRefus` ne la traduit pas : elle remonte, se journalise, et rend
 * un 500. On n'écrase pas l'envoi pour passer outre : il est peut-être parti.
 */
export class ErreurEnvoiResiduel extends Error {
  constructor(chemin: string) {
    super(`Un envoi existe déjà pour cette passation en cours (${chemin}) : il ne devrait pas exister. Signalez-le.`);
    this.name = 'ErreurEnvoiResiduel';
  }
}

/**
 * **Une panne, pas un refus** : une édition ouverte ou close sans délai de
 * rattrapage ou sans rappel valables (§13.10). L'ouverture les exige et les
 * fige : seul un écrit étranger à l'éditeur peut produire cette édition.
 * **Aucune valeur de repli** ne les remplace — l'échéance d'un salarié
 * dépend de ce que l'édition a figé, et un 15 supposé lui en donnerait une
 * autre que celle de son mail. `reponseDeRefus` ne la traduit pas : elle
 * remonte, se journalise, et rend un 500.
 */
export class ErreurReglagesRattrapage extends Error {
  readonly problemes: ProblemeEdition[];

  constructor(editionId: string, problemes: ProblemeEdition[]) {
    super(
      `Édition ${editionId} sans délai de rattrapage ou rappel valables : ` +
        `${problemes.map((probleme) => probleme.message).join(' ')} ` +
        "Ces valeurs sont figées à l'ouverture, et aucune valeur par défaut ne les remplace.",
    );
    this.name = 'ErreurReglagesRattrapage';
    this.problemes = problemes;
  }
}

/** 422 : le contenu ne remplit pas les conditions, et `problemes` dit lesquelles. */
export class ErreurValidation extends Error {
  readonly statut = 422;
  readonly problemes: ProblemeEdition[];

  constructor(message: string, problemes: ProblemeEdition[]) {
    super(message);
    this.name = 'ErreurValidation';
    this.problemes = problemes;
  }
}

/**
 * 400 : la requête n'a pas la forme attendue — corps illisible, contenu mal
 * formé, version absente. Levée par le module **après** la garde du rôle :
 * un appelant sans le rôle reçoit son 401 ou son 403, jamais un 400 qui lui
 * dirait ce que la route attend.
 */
export class ErreurRequete extends Error {
  readonly statut = 400;

  constructor(message: string = MESSAGE_REQUETE_ILLISIBLE) {
    super(message);
    this.name = 'ErreurRequete';
  }
}

/** 404 : le questionnaire ou l'édition visé n'existe pas, ou plus. */
export class ErreurIntrouvable extends Error {
  readonly statut = 404;

  constructor(message: string) {
    super(message);
    this.name = 'ErreurIntrouvable';
  }
}

/**
 * La réponse JSON `{ erreur, problemes?, resultat?, edition? }` d'un refus nommé, ou
 * `null` pour tout le reste.
 *
 * **`null` veut dire « relancez-la ».** L'appelant écrit
 * `const reponse = reponseDeRefus(erreur); if (reponse) return reponse; throw erreur;` :
 * une panne — base injoignable, document mal formé — n'est pas un refus, et la
 * déguiser en 409 la ferait disparaître des journaux (CLAUDE.md, « Un catch qui
 * rend une valeur normale efface la panne »).
 */
export function reponseDeRefus(erreur: unknown): NextResponse | null {
  if (erreur instanceof ErreurValidation) {
    return NextResponse.json(
      { erreur: erreur.message, problemes: erreur.problemes },
      { status: erreur.statut },
    );
  }
  if (erreur instanceof ErreurDejaTerminee) {
    return NextResponse.json({ erreur: erreur.message, resultat: erreur.resultat }, { status: erreur.statut });
  }
  if (erreur instanceof ErreurEtat && erreur.edition) {
    return NextResponse.json({ erreur: erreur.message, edition: erreur.edition }, { status: erreur.statut });
  }
  if (
    erreur instanceof ErreurAcces ||
    erreur instanceof ErreurConflit ||
    erreur instanceof ErreurEtat ||
    erreur instanceof ErreurIntrouvable ||
    erreur instanceof ErreurRequete
  ) {
    return NextResponse.json({ erreur: erreur.message }, { status: erreur.statut });
  }
  return null;
}
