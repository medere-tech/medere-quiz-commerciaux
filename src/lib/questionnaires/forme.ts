import { estDateIso, TYPES_QUESTIONNAIRE, type ContenuEdition, type QuestionQuestionnaire } from '@/lib/questionnaires/modele';

/**
 * La **forme** d'un contenu d'édition, vérifiée sur une valeur inconnue : un
 * corps de requête, ou un document relu dans Firestore.
 *
 * **Ce module est pur**, comme `modele.ts`. Il ne juge pas si le contenu est
 * ouvrable — c'est `problemesAvantOuverture` — mais s'il a la bonne
 * structure : un brouillon a le droit d'être incomplet, pas d'être autre chose
 * qu'un brouillon.
 *
 * **Il rend une copie, réduite aux champs connus.** Une clé de plus dans le
 * corps d'une requête ne doit ni s'écrire dans l'édition, ni entrer dans
 * l'empreinte : celle-ci atteste ce que les salariés ont vu, et rien d'autre.
 */

type Inconnu = Record<string, unknown>;

function estObjet(valeur: unknown): valeur is Inconnu {
  return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur);
}

function estTexte(valeur: unknown): valeur is string {
  return typeof valeur === 'string';
}

function textes(valeur: unknown): string[] | null {
  return Array.isArray(valeur) && valeur.every(estTexte) ? [...valeur] : null;
}

/**
 * Un texte facultatif : le texte, `undefined` s'il est absent, `null` ou
 * blanc, `false` s'il n'est pas un texte. **Un texte blanc devient absent** :
 * l'écran n'a qu'un cas à traiter, et l'empreinte d'une question sans
 * intitulé ni contexte reste celle d'avant l'arrivée des deux champs.
 */
function texteFacultatif(valeur: unknown): string | undefined | false {
  if (valeur === undefined || valeur === null) return undefined;
  if (!estTexte(valeur)) return false;
  return valeur.trim() ? valeur : undefined;
}

function question(valeur: unknown): QuestionQuestionnaire | null {
  if (!estObjet(valeur)) return null;
  const { id, type, enonce, options, bonnesReponses, explication } = valeur;
  if (!estTexte(id) || !estTexte(enonce) || !estTexte(explication)) return null;
  const intitule = texteFacultatif(valeur.intitule);
  const contexte = texteFacultatif(valeur.contexte);
  if (intitule === false || contexte === false) return null;
  const typeConnu = TYPES_QUESTIONNAIRE.find((candidat) => candidat === type);
  if (!typeConnu) return null;
  if (!Array.isArray(options)) return null;

  const optionsLues: QuestionQuestionnaire['options'] = [];
  for (const option of options) {
    if (!estObjet(option) || !estTexte(option.id) || !estTexte(option.libelle)) return null;
    optionsLues.push({ id: option.id, libelle: option.libelle });
  }

  const bonnes = textes(bonnesReponses);
  if (!bonnes) return null;

  return {
    id,
    type: typeConnu,
    // Absents plutôt que `undefined` : la clé n'existe pas, ni en base ni dans l'empreinte.
    ...(intitule === undefined ? {} : { intitule }),
    ...(contexte === undefined ? {} : { contexte }),
    enonce,
    options: optionsLues,
    bonnesReponses: bonnes,
    explication,
  };
}

/** Le contenu, réduit aux champs connus, ou `null` si la forme ne va pas. */
export function formeContenu(valeur: unknown): ContenuEdition | null {
  if (!estObjet(valeur)) return null;
  const {
    titre,
    description,
    questions,
    seuil,
    plansAction,
    mail,
    mailRappel,
    mailRapport,
    effectifConcerne,
    cloturePrevueLe,
    delaiRattrapageJours,
    rappelAvantEcheanceJours,
  } = valeur;
  if (!estTexte(titre) || !estTexte(description)) return null;
  // Les deux plans (§13.11), toujours présents : un brouillon les a vides, jamais absents.
  if (!estObjet(plansAction) || !estTexte(plansAction.reussite) || !estTexte(plansAction.consolidation)) return null;
  if (typeof seuil !== 'number' || !Number.isFinite(seuil)) return null;
  if (!estObjet(mail) || !estTexte(mail.objet) || !estTexte(mail.corps)) return null;
  if (!estObjet(mailRappel) || !estTexte(mailRappel.objet) || !estTexte(mailRappel.corps)) return null;
  if (!estObjet(mailRapport) || !estTexte(mailRapport.objet) || !estTexte(mailRapport.corps)) return null;
  // Un brouillon peut ne pas avoir d'effectif (`null`) ; un entier valable n'est exigé qu'à l'ouverture.
  if (effectifConcerne !== null && (typeof effectifConcerne !== 'number' || !Number.isFinite(effectifConcerne))) {
    return null;
  }
  // Le délai et le rappel aussi (§13.10) : présents, `null` ou un nombre ; l'entier et
  // leur rapport ne sont jugés qu'à l'ouverture (`problemesReglages`).
  for (const reglage of [delaiRattrapageJours, rappelAvantEcheanceJours]) {
    if (reglage !== null && (typeof reglage !== 'number' || !Number.isFinite(reglage))) return null;
  }
  // La clôture prévue est facultative, mais une date mal écrite n'est pas une date.
  if (cloturePrevueLe !== null && !estDateIso(cloturePrevueLe)) return null;
  if (!Array.isArray(questions)) return null;

  const questionsLues: QuestionQuestionnaire[] = [];
  for (const brute of questions) {
    const lue = question(brute);
    if (!lue) return null;
    questionsLues.push(lue);
  }

  return {
    titre,
    description,
    questions: questionsLues,
    seuil,
    plansAction: { reussite: plansAction.reussite, consolidation: plansAction.consolidation },
    mail: { objet: mail.objet, corps: mail.corps },
    mailRappel: { objet: mailRappel.objet, corps: mailRappel.corps },
    mailRapport: { objet: mailRapport.objet, corps: mailRapport.corps },
    // Déjà jugés ci-dessus : `null` ou une valeur valable.
    effectifConcerne: typeof effectifConcerne === 'number' ? effectifConcerne : null,
    delaiRattrapageJours: typeof delaiRattrapageJours === 'number' ? delaiRattrapageJours : null,
    rappelAvantEcheanceJours: typeof rappelAvantEcheanceJours === 'number' ? rappelAvantEcheanceJours : null,
    cloturePrevueLe: estDateIso(cloturePrevueLe) ? cloturePrevueLe : null,
  };
}
