/**
 * Modèle d'un questionnaire, côté application : types, validation avant
 * ouverture, correction.
 *
 * **Ce module est pur** : aucun accès à Firestore, aucun import de Node, aucun
 * `server-only`. L'éditeur s'en sert dans le navigateur pour afficher les
 * problèmes d'un brouillon ; le serveur s'en sert pour refuser l'ouverture et
 * pour corriger. Les deux lisent donc la même règle.
 */

import { NATURES_PLAN, problemesDEcritureDuPlan, problemesDuPlan, type PlansAction } from '@/lib/questionnaires/plan';

export const TYPES_QUESTIONNAIRE = ['vf', 'choixUnique', 'choixMultiple'] as const;
export type TypeQuestionnaire = (typeof TYPES_QUESTIONNAIRE)[number];

export type QuestionQuestionnaire = {
  /** Stable dans l'édition. */
  id: string;
  type: TypeQuestionnaire;
  /**
   * Un intitulé court, facultatif (« Consentement ») : le libellé de la
   * question dans le récapitulatif, et son repère dans la correction. Absent,
   * l'écran tronque l'énoncé (`repereQuestion`, presentation.ts).
   *
   * **Absent, jamais vide** : `formeContenu` retire un intitulé blanc. Une
   * question sans intitulé n'a donc pas la clé, et l'empreinte d'un contenu
   * qui n'en porte aucun est celle d'avant l'arrivée du champ.
   */
  intitule?: string;
  /**
   * La mise en situation, facultative, affichée au-dessus de l'énoncé et
   * distincte de lui. L'énoncé reste la question elle-même (« Que
   * conclure ? »). Absent, jamais vide, comme l'intitulé.
   */
  contexte?: string;
  enonce: string;
  /** Dans l'ordre d'affichage. */
  options: { id: string; libelle: string }[];
  bonnesReponses: string[];
  /** Obligatoire : affichée à la correction, y compris quand la réponse est juste. */
  explication: string;
};

/** Ce qui est figé à l'ouverture, et dont l'empreinte rend compte. */
export type ContenuEdition = {
  titre: string;
  description: string;
  questions: QuestionQuestionnaire[];
  /** 0 à 100. */
  seuil: number;
  /**
   * Les deux plans d'action (§13.11), en texte structuré (`blocsDuPlan`) :
   * celui de la réussite, remis au seuil ou au-dessus, et celui de la
   * consolidation, remis sous le seuil. Exigés tous deux à l'ouverture, figés
   * avec le contenu.
   */
  plansAction: PlansAction;
  /** Le mail de fin, envoyé à la fin de chaque tentative. */
  mail: { objet: string; corps: string };
  /**
   * Le rappel à l'échéance (§13.5) : un seul, `rappelAvantEcheanceJours`
   * jours avant l'échéance d'une tentative échouée, si le salarié n'a toujours
   * pas refait le questionnaire.
   */
  mailRappel: { objet: string; corps: string };
  /**
   * Le délai de rattrapage, en jours du calendrier de Paris, compté depuis la
   * fin de la tentative échouée la plus récente (§13.3, §13.10). Un entier
   * strictement positif, exigé à l'ouverture, **figé avec le contenu** : il
   * entre dans l'empreinte. `null` dans un brouillon qui ne l'a pas encore.
   */
  delaiRattrapageJours: number | null;
  /**
   * Le rappel, en **jours avant l'échéance** (§13.5, §13.10) : un entier
   * d'au moins 1, strictement inférieur au délai, exigé à l'ouverture et
   * figé avec le contenu. Pas de 0 : l'échéance tombe à l'heure de l'échec, et
   * un rappel le jour même arriverait souvent après elle. `null` dans un
   * brouillon qui ne l'a pas encore.
   */
  rappelAvantEcheanceJours: number | null;
  /**
   * Le rapport d'état à la qualité (§13.8) : chaque lundi tant que l'édition
   * est ouverte, puis à sa clôture, adressé à `QUALITE_EMAILS`. **Il ne nomme
   * personne** : des chiffres et des dates, jamais un nom, une adresse ou un
   * identifiant de salarié.
   */
  mailRapport: { objet: string; corps: string };
  /**
   * Le nombre de salariés à qui l'édition s'adresse, déclaré par la qualité :
   * aucune liste du personnel n'existe dans l'outil. Un entier d'au moins 1,
   * exigé à l'ouverture ; le rapport en déduit ceux qui n'ont pas commencé.
   * `null` dans un brouillon qui ne l'a pas encore.
   */
  effectifConcerne: number | null;
  /** La clôture prévue, `AAAA-MM-JJ`, facultative : « non fixée » dans le rapport. */
  cloturePrevueLe: string | null;
};

export const SEUIL_PAR_DEFAUT = 90;

/**
 * Le délai de rattrapage que le brouillon neuf **propose** (§13.10) : la
 * qualité le change avant l'ouverture. Aucun calcul ne le lit : l'échéance
 * se calcule sur la valeur que porte l'édition.
 */
export const DELAI_RATTRAPAGE_PROPOSE = 15;

/**
 * Le rappel que le brouillon neuf **propose**, en jours avant l'échéance
 * (§13.10) : avec le délai proposé, il tombe à J+10. Aucun calcul ne le lit.
 */
export const RAPPEL_AVANT_ECHEANCE_PROPOSE = 5;

/**
 * Une borne de garde, pas une règle métier : un an. Au-delà, c'est une faute
 * de frappe (150 pour 15), qui se figerait pour toute l'édition sans retour
 * possible. Elle est refusée à l'ouverture, avec son message.
 */
export const DELAI_RATTRAPAGE_MAXIMUM = 365;

function pluriel(jours: number): string {
  return `${jours} jour${Math.abs(jours) >= 2 ? 's' : ''}`;
}

/**
 * Ce qui ne va pas dans le délai de rattrapage et le rappel (§13.10), sur des
 * valeurs **inconnues** : celles d'un contenu, ou celles relues sur une
 * édition ouverte. Une liste vide veut dire « valables » : le délai est un
 * entier strictement positif, d'au plus `DELAI_RATTRAPAGE_MAXIMUM` jours, le
 * rappel un entier d'au moins 1, strictement inférieur au délai. **Aucun ajustement** : une valeur fausse
 * est refusée, jamais ramenée à une valeur admise.
 *
 * Partagé par la validation avant ouverture et la lecture d'une édition
 * ouverte (`reglagesDe`, lecture-edition.ts) : les deux lisent la même règle.
 */
export function problemesReglages(delai: unknown, rappel: unknown): ProblemeEdition[] {
  const problemes: ProblemeEdition[] = [];
  const delaiEntier = typeof delai === 'number' && Number.isInteger(delai) && delai >= 1;
  const delaiValable = delaiEntier && delai <= DELAI_RATTRAPAGE_MAXIMUM;
  if (delai === null || delai === undefined) {
    problemes.push({
      champ: 'delaiRattrapageJours',
      message:
        "Le délai de rattrapage est obligatoire : c'est le nombre de jours laissés à un salarié pour refaire " +
        'le questionnaire après un échec.',
    });
  } else if (!delaiEntier) {
    problemes.push({
      champ: 'delaiRattrapageJours',
      message: `Le délai de rattrapage doit être un nombre entier de jours, d'au moins 1 : ${String(delai)} ne l'est pas.`,
    });
  } else if (!delaiValable) {
    problemes.push({
      champ: 'delaiRattrapageJours',
      message:
        `Le délai de rattrapage ne peut pas dépasser ${DELAI_RATTRAPAGE_MAXIMUM} jours : ${String(delai)} jours, ` +
        "c'est sans doute une faute de frappe. Il ne changera plus une fois l'édition ouverte.",
    });
  }

  if (rappel === null || rappel === undefined) {
    problemes.push({
      champ: 'rappelAvantEcheanceJours',
      message:
        "Le rappel est obligatoire : c'est le nombre de jours avant l'échéance où il part, au moins 1.",
    });
  } else if (typeof rappel !== 'number' || !Number.isInteger(rappel) || rappel < 0) {
    problemes.push({
      champ: 'rappelAvantEcheanceJours',
      message:
        `Le rappel doit être un nombre entier de jours avant l'échéance, d'au moins 1 : ${String(rappel)} ne l'est pas.`,
    });
  } else if (rappel === 0) {
    // Décision de Déthié (§13.10) : l'échéance tombe à l'heure de l'échec, le
    // passage du matin à 9 h ou 10 h. Le jour même, un échec plus matinal
    // n'aurait jamais de rappel : un champ qui accepte 0 promettrait ce qui ne part pas.
    problemes.push({
      champ: 'rappelAvantEcheanceJours',
      message: "Le rappel doit partir au moins un jour avant l'échéance : à 0, il arriverait après elle.",
    });
  } else if (delaiValable && rappel >= delai) {
    problemes.push({
      champ: 'rappelAvantEcheanceJours',
      message:
        rappel === delai
          ? `Le rappel doit partir avant l'échéance : ${pluriel(rappel)} avant un délai de ${pluriel(delai)}, ` +
            "ce serait le jour même de l'échec."
          : `Le rappel doit partir avant l'échéance : ${pluriel(rappel)} avant un délai de ${pluriel(delai)}, ` +
            "ce serait avant même l'échec. Choisissez moins de jours que le délai.",
    });
  }
  return problemes;
}

/** Variables fermées du mail de fin : une autre est refusée à l'ouverture. */
export const VARIABLES_MAIL = ['prenom', 'nom', 'questionnaire', 'score', 'seuil', 'date'] as const;
export type VariableMail = (typeof VARIABLES_MAIL)[number];

/**
 * Variables fermées du rappel : celles du mail de fin, plus `{echeance}`, la
 * date limite du rattrapage. Le mail de fin part avant qu'il y ait une
 * échéance : elle y est refusée.
 */
export const VARIABLES_RAPPEL = [...VARIABLES_MAIL, 'echeance'] as const;
export type VariableRappel = (typeof VARIABLES_RAPPEL)[number];

/**
 * Variables fermées du rapport d'état à la qualité (§13.8) : des chiffres et
 * des dates, rien qui désigne un salarié. Les chiffres se rendent en nombres
 * nus, `{pourcentageTermines}` au format de `{score}`.
 */
export const VARIABLES_RAPPORT = [
  'questionnaire',
  'ouverteLe',
  'cloturePrevue',
  'concernes',
  'termines',
  'pourcentageTermines',
  'reussisPremierPassage',
  'enRattrapage',
  'delaiDepasse',
  'pasCommence',
  'lien',
] as const;
export type VariableRapport = (typeof VARIABLES_RAPPORT)[number];

/**
 * Le rapport d'état d'une édition neuve : un exemple, que la qualité remplace.
 * Il présente les chiffres en lignes « libellé : n », ce qui évite tout pluriel
 * faux, et dit que l'effectif est déclaré (§13.8). Il passe la validation.
 */
export const MODELE_RAPPORT_PAR_DEFAUT: Readonly<{ objet: string; corps: string }> = {
  objet: 'Rapport d’état : {questionnaire}',
  corps: [
    'Bonjour,',
    '',
    'Où en est le questionnaire « {questionnaire} » :',
    '',
    'Ouvert le : {ouverteLe}',
    'Clôture prévue : {cloturePrevue}',
    'Salariés concernés (effectif déclaré par la qualité) : {concernes}',
    'Ont terminé : {termines} ({pourcentageTermines})',
    'Au-dessus du seuil au premier passage : {reussisPremierPassage}',
    'En rattrapage : {enRattrapage}',
    'Dont délai dépassé : {delaiDepasse}',
    'N’ont pas commencé : {pasCommence}',
    '',
    'Ce mail ne nomme aucun salarié. Le détail est dans l’espace qualité : {lien}',
  ].join('\n'),
};

/**
 * Les variables propres à un salarié : le rapport n'est adressé à aucun d'eux,
 * et n'en nomme aucun. Elles y sont refusées avec un message qui le dit.
 */
const VARIABLES_D_UN_SALARIE: readonly string[] = ['prenom', 'nom', 'score', 'seuil', 'echeance'];

/**
 * `true` pour une date du calendrier écrite `AAAA-MM-JJ` qui existe :
 * `2026-02-30` est refusée. Partagé par la forme et la validation.
 */
export function estDateIso(valeur: unknown): valeur is string {
  if (typeof valeur !== 'string') return false;
  const trouvaille = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  if (!trouvaille) return false;
  const [annee, mois, jour] = [Number(trouvaille[1]), Number(trouvaille[2]), Number(trouvaille[3])];
  const date = new Date(Date.UTC(annee, mois - 1, jour));
  return date.getUTCFullYear() === annee && date.getUTCMonth() === mois - 1 && date.getUTCDate() === jour;
}

/**
 * Ce qui, entre accolades, se lit comme une variable. Le motif est large sur
 * l'écriture d'un nom : `{prénom}`, `{ prenom }`, `{score %}` ou `{}` doivent
 * être vus pour être refusés comme variables inconnues, pas ignorés puis
 * envoyés tels quels au salarié. Partagé par la validation et le rendu.
 *
 * **Il ne franchit ni une ligne, ni une ponctuation de phrase, ni quarante
 * caractères** (2 décembre 2026). Sans cette borne, une accolade oubliée se
 * refermait sur la suivante : `Bonjour {prenom, votre score } est là` donnait
 * « Variable inconnue : {prenom, votre score } », et une accolade ouverte au
 * premier paragraphe recopiait tout le mail dans le message. Ce qui n'est plus
 * lu comme une variable reste refusé, comme accolade isolée
 * (`accoladeIsolee`) : l'ensemble des modèles acceptés ne change pas, seul le
 * message devient juste.
 */
export const MOTIF_VARIABLE = /\{([^{}\r\n,;:!?«»"()]{0,40})\}/g;

/**
 * Les variables d'un texte qui ne figurent pas dans `connues` — par défaut,
 * celles du mail de fin —, sans doublon, dans l'ordre où elles apparaissent.
 */
export function variablesInconnues(texte: string, connues: readonly string[] = VARIABLES_MAIL): string[] {
  const inconnues: string[] = [];
  for (const trouvaille of texte.matchAll(MOTIF_VARIABLE)) {
    const nom = trouvaille[1] ?? '';
    if (!connues.includes(nom) && !inconnues.includes(nom)) inconnues.push(nom);
  }
  return inconnues;
}

/**
 * `true` si une accolade reste une fois retirées les variables bien formées
 * (connues ou non : les inconnues sont signalées à part). `Bonjour {prenom,`
 * ou `{{prenom}}` partiraient sinon tels quels au salarié : le motif ne voit
 * pas la première, et ne voit que l'intérieur de la seconde.
 */
export function accoladeIsolee(texte: string): boolean {
  return /[{}]/.test(texte.replace(MOTIF_VARIABLE, ''));
}

/** Le message d'une accolade isolée, partagé par la validation et le rendu. */
export function messageAccoladeIsolee(ou: string): string {
  return `Accolade isolée dans ${ou} : vérifiez l'écriture des variables, par exemple {prenom}.`;
}

export type ProblemeEdition = {
  /** Chemin stable (`questions.2.explication`, `mail.corps`, `mailRappel.objet`, `mailRapport.corps`, `effectifConcerne`, `seuil`…) que l'écran rattache à un champ. */
  champ: string;
  message: string;
};

function liste(variables: readonly string[]): string {
  return variables.map((nom) => `{${nom}}`).join(', ');
}

function vide(valeur: unknown): boolean {
  return typeof valeur !== 'string' || valeur.trim().length === 0;
}

/* --------------------------------------------- l'écriture des trois mails */

/** Les trois modèles de mail d'une édition, dans l'ordre de l'éditeur. */
export const CLES_MAIL = ['mail', 'mailRappel', 'mailRapport'] as const;
export type CleMail = (typeof CLES_MAIL)[number];
export const CHAMPS_MAIL = ['objet', 'corps'] as const;
export type ChampMail = (typeof CHAMPS_MAIL)[number];

type ReglesDUnMail = {
  /** Ses variables, et elles seules : l'objet et le corps ont les mêmes. */
  variables: readonly string[];
  /** « l'objet du rappel », « le corps du rapport d'état » : pour le message d'une accolade isolée. */
  ou: Record<ChampMail, string>;
  vide: (champ: ChampMail) => string;
  /** Le message d'une variable que ce mail n'a pas. */
  inconnue: (nom: string) => string;
};

const LIBELLES_CHAMP: Record<ChampMail, string> = { objet: "L'objet", corps: 'Le corps' };

/**
 * Ce que chaque mail accepte, et ce qu'il répond à une variable qu'il n'a
 * pas. Une variable **valable dans un autre mail** reste refusée dans celui-ci,
 * avec un message qui dit pourquoi : `{echeance}` dans le mail de fin,
 * `{prenom}` dans le rapport d'état.
 */
const MAILS: Record<CleMail, ReglesDUnMail> = {
  mail: {
    variables: VARIABLES_MAIL,
    ou: { objet: "l'objet du mail", corps: 'le corps du mail' },
    vide: (champ) => `${LIBELLES_CHAMP[champ]} du mail est vide.`,
    inconnue: (nom) =>
      nom === 'echeance'
        ? "La variable {echeance} n'existe que dans le rappel : le mail de fin part avant qu'il y ait une " +
          'échéance. Retirez-la de ce mail.'
        : `Variable inconnue : {${nom}}. Variables disponibles : ${liste(VARIABLES_MAIL)}.`,
  },
  mailRappel: {
    variables: VARIABLES_RAPPEL,
    ou: { objet: "l'objet du rappel", corps: 'le corps du rappel' },
    vide: (champ) =>
      `${LIBELLES_CHAMP[champ]} du rappel est vide : il part avant l'échéance aux salariés qui n'ont pas refait ` +
      'le questionnaire après un échec.',
    inconnue: (nom) => `Variable inconnue : {${nom}}. Variables disponibles : ${liste(VARIABLES_RAPPEL)}.`,
  },
  mailRapport: {
    variables: VARIABLES_RAPPORT,
    ou: { objet: "l'objet du rapport d'état", corps: "le corps du rapport d'état" },
    vide: (champ) =>
      `${LIBELLES_CHAMP[champ]} du rapport d'état est vide : il part à la qualité chaque lundi, puis à la clôture.`,
    inconnue: (nom) =>
      VARIABLES_D_UN_SALARIE.includes(nom)
        ? `La variable {${nom}} est propre à un salarié : le rapport d'état part à la qualité et ne nomme ` +
          'personne. Retirez-la : il ne donne que des chiffres et des dates.'
        : `Variable inconnue : {${nom}}. Variables disponibles : ${liste(VARIABLES_RAPPORT)}.`,
  },
};

/** Les variables d'un mail : l'éditeur montre celles-là, et pas une liste générale. */
export function variablesDuMail(cle: CleMail): readonly string[] {
  return MAILS[cle].variables;
}

/**
 * Les fautes d'écriture d'un champ de mail : chaque variable qu'il n'a pas,
 * une fois, puis une accolade isolée. **Rien sur un champ vide** : vide, il est
 * incomplet, pas mal écrit — c'est l'ouverture qui l'exige.
 */
function problemesDEcriture(cle: CleMail, champ: ChampMail, texte: string): ProblemeEdition[] {
  const regles = MAILS[cle];
  const problemes = variablesInconnues(texte, regles.variables).map((nom) => ({
    champ: `${cle}.${champ}`,
    message: regles.inconnue(nom),
  }));
  if (accoladeIsolee(texte)) problemes.push({ champ: `${cle}.${champ}`, message: messageAccoladeIsolee(regles.ou[champ]) });
  return problemes;
}

/**
 * Ce qui empêche d'**enregistrer** un brouillon : dans un mail, une variable
 * inconnue, une variable d'un autre mail, une accolade isolée (décision du
 * 2 décembre 2026) ; dans un plan, toute variable et toute accolade (décision
 * du 3 décembre 2026).
 *
 * Un brouillon a le droit d'être incomplet — un mail vide, un plan vide ou à
 * moitié tapé s'enregistrent —, pas d'être mal écrit : `{echance}` enregistré,
 * c'est `{echance}` qu'on relira dans six mois, et mieux vaut le corriger en
 * l'écrivant que buter dessus le jour où l'on veut diffuser. Ces fautes se
 * refusent donc dès l'enregistrement, avec le même message qu'à l'ouverture,
 * sur le même champ.
 */
export const MESSAGE_FAUTES_D_ECRITURE =
  "Ce brouillon n'a pas été enregistré : un mail ou un plan contient une variable qu'il ne peut pas avoir, " +
  'ou une accolade isolée. Corrigez-la, puis enregistrez : sinon, elle apparaîtrait telle quelle à son lecteur.';

export function problemesDEcritureDesMails(
  contenu: Pick<ContenuEdition, CleMail>,
): ProblemeEdition[] {
  return CLES_MAIL.flatMap((cle) =>
    CHAMPS_MAIL.flatMap((champ) => {
      const texte = contenu[cle][champ];
      return vide(texte) ? [] : problemesDEcriture(cle, champ, texte);
    }),
  );
}

/** Les fautes d'écriture de tout le brouillon : les mails, puis les plans. */
export function problemesDEcritureDuBrouillon(
  contenu: Pick<ContenuEdition, CleMail | 'plansAction'>,
): ProblemeEdition[] {
  return [
    ...problemesDEcritureDesMails(contenu),
    ...NATURES_PLAN.flatMap((nature) => problemesDEcritureDuPlan(nature, contenu.plansAction[nature])),
  ];
}

export type FauteDEcriture = {
  /** Position dans le texte, en unités de code, comme `setSelectionRange`. */
  debut: number;
  fin: number;
  /** `variable` : une variable que ce mail n'a pas, `{nom}` compris ; `accolade` : une accolade isolée. */
  nature: 'variable' | 'accolade';
};

/**
 * **Où** sont les fautes d'un champ de mail, chacune à sa place, dans l'ordre
 * du texte : chaque occurrence d'une variable que le mail n'a pas, et chaque
 * accolade isolée. La validation dit quoi ; ceci dit où, pour que l'éditeur
 * pointe la faute dans le texte au lieu de la laisser chercher.
 *
 * Une accolade est isolée si elle n'appartient à aucune paire `{…}` bien
 * formée : c'est la règle d'`accoladeIsolee`, lue position par position.
 *
 * **Une ouvrante isolée suivie, sur la même ligne, d'une fermante isolée font
 * une seule faute** (3 décembre 2026) : `{prenom, votre score }` est une
 * variable mal fermée, pas deux accolades. Deux repères au même extrait
 * feraient croire à l'auteur qui en corrige un que l'autre est un défaut de
 * l'éditeur.
 */
export function fautesDEcriture(cle: CleMail, texte: string): FauteDEcriture[] {
  return fautesDansLeTexte(MAILS[cle].variables, texte);
}

/**
 * Les fautes d'un plan : **toute** variable et toute accolade, puisque l'écran
 * du salarié n'en remplace aucune (`problemesDuPlan`). Même lecture que pour
 * les mails, mêmes réunions.
 */
export function fautesDuPlan(texte: string): FauteDEcriture[] {
  return fautesDansLeTexte([], texte);
}

function fautesDansLeTexte(connues: readonly string[], texte: string): FauteDEcriture[] {
  const fautes: FauteDEcriture[] = [];
  const couvertes = new Set<number>();
  for (const trouvaille of texte.matchAll(MOTIF_VARIABLE)) {
    const debut = trouvaille.index;
    const fin = debut + trouvaille[0].length;
    couvertes.add(debut);
    couvertes.add(fin - 1);
    if (!connues.includes(trouvaille[1] ?? '')) fautes.push({ debut, fin, nature: 'variable' });
  }
  for (let position = 0; position < texte.length; position += 1) {
    const caractere = texte[position];
    if ((caractere === '{' || caractere === '}') && !couvertes.has(position)) {
      fautes.push({ debut: position, fin: position + 1, nature: 'accolade' });
    }
  }
  fautes.sort((a, b) => a.debut - b.debut);

  const reunies: FauteDEcriture[] = [];
  for (let index = 0; index < fautes.length; index += 1) {
    const faute = fautes[index] as FauteDEcriture;
    const suivante = fautes[index + 1];
    const memeLigne = suivante !== undefined && !/[\r\n]/.test(texte.slice(faute.fin, suivante.debut));
    if (
      memeLigne &&
      faute.nature === 'accolade' &&
      texte[faute.debut] === '{' &&
      suivante.nature === 'accolade' &&
      texte[suivante.debut] === '}'
    ) {
      reunies.push({ debut: faute.debut, fin: suivante.fin, nature: 'accolade' });
      index += 1;
    } else {
      reunies.push(faute);
    }
  }
  return reunies;
}

/**
 * Ce qui empêche d'ouvrir l'édition. Une liste vide veut dire « ouvrable ».
 *
 * Les messages disent quoi corriger : ils s'affichent tels quels à l'auteur.
 * Les numéros de question commencent à 1 dans le message, à 0 dans le chemin.
 */
export function problemesAvantOuverture(contenu: ContenuEdition): ProblemeEdition[] {
  const problemes: ProblemeEdition[] = [];
  const ajouter = (champ: string, message: string) => problemes.push({ champ, message });

  if (vide(contenu.titre)) ajouter('titre', "Le titre est obligatoire : c'est lui que le salarié voit.");

  if (contenu.questions.length === 0) {
    ajouter('questions', 'Le questionnaire ne contient aucune question. Ajoutez-en au moins une.');
  }

  const identifiantsVus = new Set<string>();

  contenu.questions.forEach((question, index) => {
    const prefixe = `questions.${index}`;
    const numero = index + 1;
    const nom = `La question ${numero}`;

    if (vide(question.id) || identifiantsVus.has(question.id)) {
      ajouter(`${prefixe}.id`, `${nom} a un identifiant vide ou déjà utilisé par une autre question.`);
    }
    identifiantsVus.add(question.id);

    if (!TYPES_QUESTIONNAIRE.includes(question.type)) {
      ajouter(`${prefixe}.type`, `${nom} n'a pas de type valide.`);
    }

    if (vide(question.enonce)) ajouter(`${prefixe}.enonce`, `${nom} n'a pas d'énoncé.`);

    const optionIds = question.options.map((option) => option.id);

    if (question.type === 'vf') {
      if (question.options.length !== 2) {
        ajouter(
          `${prefixe}.options`,
          `${nom} est un vrai ou faux : elle doit avoir exactement deux options, elle en a ${question.options.length}.`,
        );
      }
    } else if (question.options.length < 2) {
      ajouter(`${prefixe}.options`, `${nom} a besoin d'au moins deux options de réponse.`);
    }

    if (question.options.some((option) => vide(option.libelle))) {
      ajouter(`${prefixe}.options`, `${nom} a une option sans libellé.`);
    }

    // Défauts de l'éditeur, que l'auteur ne peut pas corriger lui-même.
    if (question.options.some((option) => vide(option.id))) {
      ajouter(
        `${prefixe}.options`,
        `${nom} est mal formée (identifiant d'option vide). Rechargez l'éditeur ; si cela persiste, signalez-le.`,
      );
    }
    if (new Set(optionIds).size !== optionIds.length) {
      ajouter(
        `${prefixe}.options`,
        `${nom} est mal formée (identifiant d'option en double). Rechargez l'éditeur ; si cela persiste, signalez-le.`,
      );
    }

    const bonnes = [...new Set(question.bonnesReponses)];
    if (bonnes.length !== question.bonnesReponses.length) {
      ajouter(`${prefixe}.bonnesReponses`, `${nom} cite deux fois la même bonne réponse.`);
    }
    if (bonnes.length === 0) {
      ajouter(`${prefixe}.bonnesReponses`, `${nom} n'a pas de bonne réponse. Désignez-en au moins une.`);
    } else if (bonnes.some((id) => !optionIds.includes(id))) {
      ajouter(
        `${prefixe}.bonnesReponses`,
        `${nom} désigne une bonne réponse qui n'est pas parmi ses options. Vérifiez les options.`,
      );
    } else if (question.type !== 'choixMultiple' && bonnes.length !== 1) {
      ajouter(
        `${prefixe}.bonnesReponses`,
        `${nom} n'accepte qu'une seule bonne réponse, elle en désigne ${bonnes.length}.`,
      );
    }

    if (vide(question.explication)) {
      ajouter(`${prefixe}.explication`, `${nom} n'a pas d'explication.`);
    }
  });

  // De 1 à 100 : à 0, tout le monde réussirait, même sans une seule bonne réponse.
  if (!Number.isInteger(contenu.seuil) || contenu.seuil < 1 || contenu.seuil > 100) {
    ajouter('seuil', 'Le seuil doit être un nombre entier entre 1 et 100.');
  }

  for (const nature of NATURES_PLAN) problemes.push(...problemesDuPlan(nature, contenu.plansAction[nature]));

  for (const cle of CLES_MAIL) {
    for (const champ of CHAMPS_MAIL) {
      const texte = contenu[cle][champ];
      if (vide(texte)) ajouter(`${cle}.${champ}`, MAILS[cle].vide(champ));
      else problemes.push(...problemesDEcriture(cle, champ, texte));
    }
  }

  const effectif = contenu.effectifConcerne;
  if (effectif === null || !Number.isInteger(effectif) || effectif < 1) {
    ajouter(
      'effectifConcerne',
      "L'effectif concerné est obligatoire : un nombre entier d'au moins 1, celui des salariés à qui " +
        "s'adresse le questionnaire. Le rapport d'état en déduit ceux qui n'ont pas commencé.",
    );
  }

  problemes.push(...problemesReglages(contenu.delaiRattrapageJours, contenu.rappelAvantEcheanceJours));

  if (contenu.cloturePrevueLe !== null && !estDateIso(contenu.cloturePrevueLe)) {
    ajouter('cloturePrevueLe', 'La clôture prévue doit être une date au format AAAA-MM-JJ, ou rester vide.');
  }

  return problemes;
}

export type CorrectionQuestion = {
  questionId: string;
  optionsChoisies: string[];
  correcte: boolean;
};

export type ResultatCorrection = {
  correction: CorrectionQuestion[];
  bonnes: number;
  total: number;
  /**
   * **Tronqué** à l'entier inférieur (§13.11) : `floor(bonnes × 100 / total)`.
   * Le seuil étant entier, pour `total > 0`, `pourcentage >= seuil` équivaut
   * alors exactement à `reussi` : l'affichage ne contredit jamais la décision.
   * 26 sur 29 font 89 %, pas un 90 % suivi d'un échec. Avec `total = 0`, que
   * l'ouverture interdit, `pourcentage` vaut 0 et `reussi` `false`.
   */
  pourcentage: number;
  /**
   * `bonnes × 100 >= seuil × total`, **sans arrondi** (§13.11) : 9 sur 10
   * réussissent au seuil 90, 26 sur 29 (89,66 %, affiché 89 %) échouent.
   */
  reussi: boolean;
};

/**
 * La décision, en entiers et **sans arrondi** (§13.11) : `bonnes × 100 >= seuil × total`.
 * 9 sur 10 réussissent au seuil 90, 26 sur 29 (89,66 %) échouent. Sans question, rien ne réussit.
 */
export function estReussi(bonnes: number, total: number, seuil: number): boolean {
  return total > 0 && bonnes * 100 >= seuil * total;
}

/**
 * Le nombre de bonnes réponses qu'exige le seuil : le plus petit qui réussit,
 * selon la décision même de `corriger`, pas un arrondi recalculé à côté. 14 sur
 * 15 au seuil 90 ; 9 sur 10 ; 27 sur 29. C'est ce que dit la confirmation de
 * « Terminer » (A4), en reprenant la règle de Justine : « 14 ou 15 bonnes réponses ».
 */
export function bonnesRequises(total: number, seuil: number): number {
  for (let bonnes = 0; bonnes <= total; bonnes++) if (estReussi(bonnes, total, seuil)) return bonnes;
  return total;
}

/**
 * Corrige une passation. **Une réponse n'est juste que si l'ensemble choisi est
 * exactement l'ensemble attendu** : une réponse partielle est fausse, comme dans
 * le quiz. Les doublons sont ignorés, l'ordre aussi. Une question sans réponse
 * est fausse.
 */
export function corriger(
  questions: QuestionQuestionnaire[],
  reponses: Record<string, string[]>,
  seuil: number,
): ResultatCorrection {
  const correction = questions.map((question) => {
    const optionsChoisies = [...new Set(reponses[question.id] ?? [])];
    const attendues = new Set(question.bonnesReponses);
    const correcte =
      optionsChoisies.length > 0 &&
      optionsChoisies.length === attendues.size &&
      optionsChoisies.every((id) => attendues.has(id));
    return { questionId: question.id, optionsChoisies, correcte };
  });

  const total = questions.length;
  const bonnes = correction.filter((ligne) => ligne.correcte).length;
  // Tronqué, la multiplication d'abord : `Math.floor(bonnes / total * 100)`
  // donnerait 57 pour 29 sur 50, 0,58 × 100 valant 57,99999999999999 en flottant.
  const pourcentage = total === 0 ? 0 : Math.floor((bonnes * 100) / total);
  // En entiers, exactement : c'est elle qui décide, pas le pourcentage affiché.
  // Un pourcentage arrondi faisait passer 26 sur 29 (89,66 %) au seuil 90.
  const reussi = estReussi(bonnes, total, seuil);

  return { correction, bonnes, total, pourcentage, reussi };
}
