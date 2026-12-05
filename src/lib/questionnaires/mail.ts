import {
  accoladeIsolee,
  messageAccoladeIsolee,
  MOTIF_VARIABLE,
  VARIABLES_MAIL,
  VARIABLES_RAPPEL,
  VARIABLES_RAPPORT,
  type VariableMail,
  type VariableRappel,
  type VariableRapport,
} from '@/lib/questionnaires/modele';

/**
 * Rendu du mail de fin de questionnaire, du rappel à l'échéance et du
 * rapport d'état à la qualité. Pur :
 * utilisable dans le navigateur (aperçu de l'éditeur) comme sur le serveur.
 */

/** Le premier mot du nom Google. Vide si le nom l'est. */
export function prenomDe(nom: string): string {
  return nom.trim().split(/\s+/)[0] ?? '';
}

/**
 * Le nom et le prénom qu'on écrit au salarié : ceux du compte Google, ou, si
 * le nom est vide, l'adresse pour le nom et le début de sa partie locale pour
 * le prénom (`camille.durand@medere.fr` → « Camille »). Le seul endroit de ce
 * repli : la passation copie ce nom, le mail le salue.
 */
export function identiteDuSalarie(nom: string, email: string): { nom: string; prenom: string } {
  const propre = nom.trim();
  if (propre) return { nom: propre, prenom: prenomDe(propre) };
  const debut = (email.split('@')[0] ?? '').split('.')[0] ?? '';
  return { nom: email, prenom: debut.charAt(0).toLocaleUpperCase('fr-FR') + debut.slice(1) };
}

const FORMAT_DATE = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Paris',
});

/**
 * `{date}`, et `{echeance}` du rappel : le jour à l'heure de Paris,
 * « 3 décembre 2026 », « 1er décembre 2026 ».
 */
export function dateDuMail(date: Date): string {
  return avecPremier(FORMAT_DATE, date);
}

const FORMAT_DATE_SANS_ANNEE = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'Europe/Paris',
});

/**
 * Le format de `{date}` sans l'année : « 8 décembre », « 1er décembre ». La
 * ligne du changement d'effectif dans le rapport d'état (§13.8).
 */
export function dateSansAnneeDuMail(date: Date): string {
  return avecPremier(FORMAT_DATE_SANS_ANNEE, date);
}

/** « 1er » pour le premier du mois, comme on l'écrit. */
function avecPremier(format: Intl.DateTimeFormat, date: Date): string {
  return format
    .formatToParts(date)
    .map((partie) => (partie.type === 'day' && partie.value === '1' ? '1er' : partie.value))
    .join('');
}

/** `{score}` et `{seuil}` : « 83 % », avec l'espace insécable fine de la typographie française. */
export function pourcentageDuMail(valeur: number): string {
  return `${valeur} %`;
}

function remplacer(
  texte: string,
  variables: Readonly<Record<string, string>>,
  connues: readonly string[],
  ou: string,
): string {
  // Le modèle seul est jugé : une valeur peut porter une accolade, elle n'est pas réinterprétée.
  if (accoladeIsolee(texte)) {
    throw new Error(`${messageAccoladeIsolee(ou)} L'édition aurait dû être refusée à l'ouverture.`);
  }
  // Un seul passage : une valeur qui contiendrait « {nom} » n'est pas réinterprétée.
  return texte.replace(MOTIF_VARIABLE, (_, nom: string) => {
    if (!connues.includes(nom)) {
      throw new Error(`Variable de mail inconnue : {${nom}}. L'édition aurait dû être refusée à l'ouverture.`);
    }
    const valeur = (variables as Partial<Record<string, string>>)[nom];
    if (typeof valeur !== 'string') {
      // Une variable connue sans valeur est une erreur de programmation : la
      // remplacer par du vide enverrait un mail à trous à un salarié.
      throw new Error(`Variable de mail sans valeur : {${nom}}.`);
    }
    return valeur;
  });
}

/**
 * Rend l'objet et le corps. Le mail est unique et identique pour tous : il ne
 * porte pas le plan d'action, que l'écran remet à la fin de la passation.
 * Une accolade isolée dans le modèle lève : l'ouverture aurait dû la refuser.
 */
export function rendreMail(
  modele: { objet: string; corps: string },
  variables: Record<VariableMail, string>,
): { objet: string; corps: string } {
  return {
    objet: remplacer(modele.objet, variables, VARIABLES_MAIL, "l'objet du mail"),
    corps: remplacer(modele.corps, variables, VARIABLES_MAIL, 'le corps du mail'),
  };
}

/**
 * Rend le rappel à l'échéance (§13.5) : les variables du mail de fin, plus
 * `{echeance}`. Mêmes refus que `rendreMail`.
 */
export function rendreRappel(
  modele: { objet: string; corps: string },
  variables: Record<VariableRappel, string>,
): { objet: string; corps: string } {
  return {
    objet: remplacer(modele.objet, variables, VARIABLES_RAPPEL, "l'objet du rappel"),
    corps: remplacer(modele.corps, variables, VARIABLES_RAPPEL, 'le corps du rappel'),
  };
}

/**
 * `{cloturePrevue}` : une date `AAAA-MM-JJ` au format de `{date}`, « 1er »
 * compris. Lue à midi UTC, elle tombe le même jour à Paris, été comme hiver.
 */
export function dateDuJour(jour: string): string {
  const [annee, mois, quantieme] = jour.split('-').map(Number);
  return dateDuMail(new Date(Date.UTC(annee ?? 0, (mois ?? 1) - 1, quantieme ?? 1, 12)));
}

/**
 * Rend le rapport d'état à la qualité (§13.8) : des chiffres et des dates,
 * aucune variable propre à un salarié. Mêmes refus que `rendreMail`.
 */
export function rendreRapport(
  modele: { objet: string; corps: string },
  variables: Record<VariableRapport, string>,
): { objet: string; corps: string } {
  return {
    objet: remplacer(modele.objet, variables, VARIABLES_RAPPORT, "l'objet du rapport d'état"),
    corps: remplacer(modele.corps, variables, VARIABLES_RAPPORT, "le corps du rapport d'état"),
  };
}
