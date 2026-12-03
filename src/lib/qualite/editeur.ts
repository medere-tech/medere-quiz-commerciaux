import { canonique } from '@/lib/questionnaires/canonique';
import { dateDuMail } from '@/lib/questionnaires/mail';
import {
  fautesDEcriture,
  fautesDuPlan,
  variablesDuMail,
  type CleMail,
  type ContenuEdition,
  type FauteDEcriture,
  type ProblemeEdition,
  type QuestionQuestionnaire,
  type TypeQuestionnaire,
  type VariableRapport,
  type VariableRappel,
} from '@/lib/questionnaires/modele';
import { heureParis } from '@/lib/questionnaires/presentation';

/**
 * B3 · L'éditeur d'un brouillon, ce qui s'y décide sans écran : les sections,
 * le rattachement d'un problème à son champ, les gestes sur les questions, la
 * comparaison de deux versions et les phrases.
 *
 * **Module pur** : ni Firestore, ni `server-only`, ni import du serveur. Le
 * composant le prend dans le navigateur ; les formes que le serveur rend
 * (`EditionComplete`, `MaCopie`, `CopieDUnAutre`) sont reprises ici par leur
 * forme, sans les importer : seul l'espace qualité importe le module serveur
 * (`questionnaires-garde.test.ts`).
 */

/* ----------------------------------------------------------- les sections */

export type CleSection = 'titre' | 'questions' | 'seuil' | 'plans' | 'mails' | 'effectif' | 'rattrapage';

export type Section = {
  cle: CleSection;
  numero: number;
  titre: string;
  /** Les premiers segments des chemins de `ProblemeEdition.champ` qui lui reviennent. */
  champs: readonly (keyof ContenuEdition)[];
};

/** Dans l'ordre de la maquette (`q-qual-editor.jsx`, `ED_SECTIONS`). */
export const SECTIONS: readonly Section[] = [
  { cle: 'titre', numero: 1, titre: 'Titre et description', champs: ['titre', 'description'] },
  { cle: 'questions', numero: 2, titre: 'Questions', champs: ['questions'] },
  { cle: 'seuil', numero: 3, titre: 'Seuil de réussite', champs: ['seuil'] },
  { cle: 'plans', numero: 4, titre: 'Plans', champs: ['plansAction'] },
  { cle: 'mails', numero: 5, titre: 'Mails', champs: ['mail', 'mailRappel', 'mailRapport'] },
  {
    cle: 'effectif',
    numero: 6,
    titre: 'Effectif et clôture',
    champs: ['effectifConcerne', 'cloturePrevueLe'],
  },
  {
    cle: 'rattrapage',
    numero: 7,
    titre: 'Rattrapage et rappel',
    champs: ['delaiRattrapageJours', 'rappelAvantEcheanceJours'],
  },
];

export function sectionDuChamp(champ: string): Section | undefined {
  const tete = champ.split('.')[0];
  return SECTIONS.find((section) => (section.champs as readonly string[]).includes(tete ?? ''));
}

/** L'identifiant d'ancre d'une section : le sommaire et le résumé y mènent. */
export function ancreSection(cle: CleSection): string {
  return `section-${cle}`;
}

/** L'index de question d'un chemin `questions.2.explication`, ou `null`. */
export function questionDuChamp(champ: string): number | null {
  const morceaux = /^questions\.(\d+)(?:\.|$)/.exec(champ);
  return morceaux ? Number(morceaux[1]) : null;
}

/**
 * L'identifiant du champ d'écran qui porte un problème. Un problème sur l'identité
 * ou le type d'une question mène à la question ; « aucune question », à la section.
 */
export function ancreDuChamp(champ: string): string {
  const question = questionDuChamp(champ);
  if (question !== null) {
    const suite = champ.split('.')[2];
    // L'identité et le type n'ont pas de champ à eux : le problème mène à la question.
    if (suite === undefined || suite === 'id' || suite === 'type') return `question-${question}`;
    return `champ-questions-${question}-${suite === 'bonnesReponses' ? 'options' : suite}`;
  }
  if (champ === 'questions') return ancreSection('questions');
  return `champ-${champ.replace(/\./g, '-')}`;
}

/** Les problèmes d'un champ exact, dans l'ordre où la validation les rend. */
export function problemesDu(problemes: readonly ProblemeEdition[], champ: string): string[] {
  return problemes.filter((probleme) => probleme.champ === champ).map((probleme) => probleme.message);
}

/** Les problèmes d'une question, tous champs confondus : la ligne repliée les compte. */
export function problemesDeLaQuestion(problemes: readonly ProblemeEdition[], index: number): ProblemeEdition[] {
  return problemes.filter((probleme) => questionDuChamp(probleme.champ) === index);
}

export function compteParSection(problemes: readonly ProblemeEdition[]): Map<CleSection, number> {
  const compte = new Map<CleSection, number>();
  for (const probleme of problemes) {
    const section = sectionDuChamp(probleme.champ);
    if (section) compte.set(section.cle, (compte.get(section.cle) ?? 0) + 1);
  }
  return compte;
}

export function titreDuResume(nombre: number): string {
  return nombre === 1
    ? '1 point à corriger avant d’ouvrir la diffusion'
    : `${nombre} points à corriger avant d’ouvrir la diffusion`;
}

export function libelleErreurs(nombre: number): string {
  return nombre === 1 ? '1 erreur' : `${nombre} erreurs`;
}

/* ---------------------------------------------------------- les questions */

export const LIBELLES_TYPE: Record<TypeQuestionnaire, string> = {
  vf: 'Vrai ou faux',
  choixUnique: 'Choix unique',
  choixMultiple: 'Choix multiple',
};

export const TYPES_DANS_L_ORDRE: readonly TypeQuestionnaire[] = ['vf', 'choixUnique', 'choixMultiple'];

const LIBELLES_VF = ['Vrai', 'Faux'] as const;

function nouvelIdentifiant(prefixe: string): string {
  return `${prefixe}-${crypto.randomUUID()}`;
}

/** Une question neuve, à choix unique, avec deux options vides. */
export function questionNeuve(): QuestionQuestionnaire {
  return {
    id: nouvelIdentifiant('q'),
    type: 'choixUnique',
    enonce: '',
    options: [
      { id: nouvelIdentifiant('o'), libelle: '' },
      { id: nouvelIdentifiant('o'), libelle: '' },
    ],
    bonnesReponses: [],
    explication: '',
  };
}

/**
 * Change le type d'une question (décision du 30 novembre 2026).
 *
 * **Vers « Vrai ou faux »** : les deux premières options restent, libellés
 * tapés compris, les autres sont retirées. Une option sans libellé reçoit
 * « Vrai » ou « Faux » selon sa place ; s'il en manque, elles sont créées.
 * Les bonnes réponses qui désignaient une option retirée disparaissent avec
 * elle. **Rien d'autre n'est effacé** : vers un choix unique, deux bonnes
 * réponses restent deux, et la validation le dit.
 */
export function changerDeType(question: QuestionQuestionnaire, type: TypeQuestionnaire): QuestionQuestionnaire {
  if (type !== 'vf') return { ...question, type };
  const options = question.options.slice(0, 2).map((option, rang) => ({
    ...option,
    libelle: option.libelle.trim() === '' ? LIBELLES_VF[rang] ?? '' : option.libelle,
  }));
  while (options.length < 2) {
    options.push({ id: nouvelIdentifiant('o'), libelle: LIBELLES_VF[options.length] ?? '' });
  }
  const gardees = new Set(options.map((option) => option.id));
  return {
    ...question,
    type,
    options,
    bonnesReponses: question.bonnesReponses.filter((id) => gardees.has(id)),
  };
}

/**
 * Coche ou décoche une bonne réponse. Une question qui n'en accepte qu'une —
 * vrai ou faux, choix unique — passe à celle qu'on coche, comme des boutons
 * radio.
 */
export function basculerBonneReponse(
  question: QuestionQuestionnaire,
  optionId: string,
  coche: boolean,
): QuestionQuestionnaire {
  if (!coche) return { ...question, bonnesReponses: question.bonnesReponses.filter((id) => id !== optionId) };
  if (question.type !== 'choixMultiple') return { ...question, bonnesReponses: [optionId] };
  if (question.bonnesReponses.includes(optionId)) return question;
  return { ...question, bonnesReponses: [...question.bonnesReponses, optionId] };
}

export function ajouterOption(question: QuestionQuestionnaire): QuestionQuestionnaire {
  return { ...question, options: [...question.options, { id: nouvelIdentifiant('o'), libelle: '' }] };
}

export function retirerOption(question: QuestionQuestionnaire, optionId: string): QuestionQuestionnaire {
  return {
    ...question,
    options: question.options.filter((option) => option.id !== optionId),
    bonnesReponses: question.bonnesReponses.filter((id) => id !== optionId),
  };
}

/** Un champ facultatif — intitulé, mise en situation — vidé redevient absent, comme `formeContenu` le veut. */
export function avecTexteFacultatif(
  question: QuestionQuestionnaire,
  cle: 'intitule' | 'contexte',
  texte: string,
): QuestionQuestionnaire {
  const copie = { ...question };
  if (texte === '') delete copie[cle];
  else copie[cle] = texte;
  return copie;
}

export function deplacer<T>(liste: readonly T[], depuis: number, vers: number): T[] {
  if (vers < 0 || vers >= liste.length || depuis === vers) return [...liste];
  const copie = [...liste];
  const [element] = copie.splice(depuis, 1);
  if (element !== undefined) copie.splice(vers, 0, element);
  return copie;
}

/** Le début de ce qui désigne une question repliée : son intitulé, sinon son énoncé. */
export function resumeQuestion(question: QuestionQuestionnaire): string {
  const texte = (question.intitule?.trim() || question.enonce.trim()).replace(/\s+/g, ' ');
  return texte === '' ? 'Énoncé à écrire' : texte;
}

/* --------------------------------------------- deux versions, comparées */

export function memeContenu(a: ContenuEdition, b: ContenuEdition): boolean {
  return canonique(a) === canonique(b);
}

function partieDe(contenu: ContenuEdition, section: Section): string {
  return canonique(section.champs.map((champ) => contenu[champ]));
}

function sectionsQuiDifferent(a: ContenuEdition, b: ContenuEdition): Section[] {
  return SECTIONS.filter((section) => partieDe(a, section) !== partieDe(b, section));
}

export type ComparaisonConflit =
  | { connue: true; parMoi: Section[]; parL_Autre: Section[] }
  | { connue: false; differentes: Section[] };

/**
 * Ce que chacun a changé, section par section. Avec la version de départ,
 * on sait qui a touché à quoi ; sans elle — une copie reprise sur une version
 * qui a bougé depuis —, on ne sait que ce qui diffère.
 */
export function comparerPourConflit(
  depart: ContenuEdition | null,
  mienne: ContenuEdition,
  sienne: ContenuEdition,
): ComparaisonConflit {
  if (depart === null) return { connue: false, differentes: sectionsQuiDifferent(mienne, sienne) };
  return {
    connue: true,
    parMoi: sectionsQuiDifferent(depart, mienne),
    parL_Autre: sectionsQuiDifferent(depart, sienne),
  };
}

export function listeDesSections(sections: readonly Section[]): string {
  return sections.length === 0 ? 'aucune' : sections.map((section) => section.titre).join(', ');
}

/* ---------------------------------------------------------- les phrases */

/** « le 1er décembre 2026 à 14 h 32 » */
export function quand(ms: number): string {
  return `le ${dateDuMail(new Date(ms))} à ${heureParis(ms)}`;
}

export function libelleEnregistreA(ms: number): string {
  return `Enregistré à ${heureParis(ms)}`;
}

/** Qui, dans une phrase : l'adresse d'un autre, « vous » depuis une autre fenêtre. */
export function quiDansUnePhrase(par: string | null, moi: string): string {
  if (par === null) return 'une autre personne';
  return par === moi ? 'vous, depuis une autre fenêtre' : par;
}

export const MESSAGE_ENREGISTREMENT_RESEAU =
  'Ce brouillon n’a pas été enregistré : le serveur n’a pas répondu. Vos modifications sont toujours à l’écran. ' +
  'Vérifiez votre connexion, puis réessayez.';

export const MESSAGE_RELECTURE_IMPOSSIBLE =
  'La version enregistrée n’a pas pu être relue pour la comparer à la vôtre. Vos modifications sont toujours à ' +
  'l’écran. Vérifiez votre connexion, puis réessayez.';

export function messageCopieEnEchec(depuisMs: number): string {
  return (
    `La copie de secours de vos modifications ne passe plus depuis ${heureParis(depuisMs)} : ` +
    'gardez cet onglet ouvert, et enregistrez dès que la connexion revient.'
  );
}

export function messageAutres(autres: readonly { par: string; ecriteLeMs: number }[]): string {
  const [premier] = autres;
  if (!premier) return '';
  if (autres.length === 1) {
    return (
      `${premier.par} a des modifications non enregistrées sur ce brouillon, ${quand(premier.ecriteLeMs)}. ` +
      'Si vous enregistrez tous les deux, le second devra choisir entre les deux versions.'
    );
  }
  return (
    `${autres.map((autre) => autre.par).join(', ')} ont des modifications non enregistrées sur ce brouillon. ` +
    'Si vous enregistrez chacun de votre côté, le dernier devra choisir entre les versions.'
  );
}

/* --------------------------------------------- ce que l'éditeur reçoit */

const CLES_DU_CONTENU = [
  'titre',
  'description',
  'questions',
  'seuil',
  'plansAction',
  'mail',
  'mailRappel',
  'delaiRattrapageJours',
  'rappelAvantEcheanceJours',
  'mailRapport',
  'effectifConcerne',
  'cloturePrevueLe',
] as const satisfies readonly (keyof ContenuEdition)[];

/**
 * Le seul contenu d'une édition relue — sans identifiant, version ni dates :
 * c'est lui qu'on compare et qu'on renvoie. Le compilateur garde la liste
 * complète : une clé ajoutée à `ContenuEdition` et oubliée ici ne compile pas.
 */
export function contenuSeul(edition: ContenuEdition): ContenuEdition {
  const contenu: Record<string, unknown> = {};
  for (const cle of CLES_DU_CONTENU) contenu[cle] = edition[cle];
  return contenu as ContenuEdition;
}

/** Garde de compilation : `CLES_DU_CONTENU` couvre `ContenuEdition`, ni plus ni moins. */
type Manquantes = Exclude<keyof ContenuEdition, (typeof CLES_DU_CONTENU)[number]>;
const _completude: [Manquantes] extends [never] ? true : Manquantes = true;
void _completude;

/** L'édition relue par `GET /api/qualite/editions/{id}`, réduite à ce que le conflit lit. */
export type EditionRelue = ContenuEdition & {
  statut: 'brouillon' | 'ouverte' | 'close';
  version: number;
  modifieLeMs: number | null;
  modifiePar: string | null;
};

/* ------------------------------------------ quand un problème se montre */

/** Le chemin d'un champ d'après l'identifiant de son élément : `champ-questions-1-enonce` → `questions.1.enonce`. */
export function champDeLAncre(id: string): string | null {
  return id.startsWith('champ-') ? id.slice('champ-'.length).replace(/-/g, '.') : null;
}

/**
 * Un problème se montre **une fois son champ quitté, ou après une première
 * tentative d'enregistrement** (décision du 1er décembre 2026) : un brouillon
 * neuf entièrement rouge ne dit rien d'utile, et décourage avant d'avoir
 * commencé. Les bonnes réponses se jugent avec les options, qui les portent.
 */
export function problemesVisibles(
  problemes: readonly ProblemeEdition[],
  quittes: ReadonlySet<string>,
  tentative: boolean,
): ProblemeEdition[] {
  if (tentative) return [...problemes];
  return problemes.filter((probleme) =>
    quittes.has(probleme.champ.replace(/\.bonnesReponses$/, '.options')),
  );
}

/* -------------------------------------------------------------- les mails */

/**
 * Ce que remplace chaque variable, dit en quelques mots à côté de sa pastille
 * (B3, section 5). Le compilateur garde la liste complète : une variable
 * ajoutée à un mail sans description ne compile pas.
 */
export const DESCRIPTIONS_VARIABLES: Record<VariableRappel | VariableRapport, string> = {
  prenom: 'le prénom du salarié',
  nom: 'son nom',
  questionnaire: 'le titre du questionnaire',
  score: 'son pourcentage de bonnes réponses',
  seuil: 'le seuil de réussite',
  date: 'la date de fin de la tentative',
  echeance: 'la date limite du rattrapage',
  ouverteLe: 'la date d’ouverture',
  cloturePrevue: 'la clôture prévue, ou « non fixée »',
  concernes: 'l’effectif déclaré',
  termines: 'les salariés qui ont terminé',
  pourcentageTermines: 'leur part de l’effectif',
  reussisPremierPassage: 'au-dessus du seuil au premier passage',
  enRattrapage: 'les salariés en rattrapage',
  delaiDepasse: 'dont le délai est dépassé',
  pasCommence: 'ceux qui n’ont pas commencé',
  lien: 'le lien vers cette édition dans l’espace qualité',
};

export function descriptionDeLaVariable(nom: string): string {
  return (DESCRIPTIONS_VARIABLES as Record<string, string>)[nom] ?? '';
}

/** Le titre et la mention de chaque mail, dans l'ordre de l'éditeur. */
export const PRESENTATION_MAILS: Record<CleMail, { titre: string; mention: string }> = {
  mail: {
    titre: 'Mail de fin',
    mention:
      'Il part au salarié à la fin de chaque tentative, réussie ou non. Il est le même pour tous et ne contient ' +
      'pas le plan, remis à l’écran.',
  },
  mailRappel: {
    titre: 'Mail de rappel',
    mention:
      'Il part au salarié qui n’a pas refait le quiz, le nombre de jours réglé avant l’échéance. Un seul par ' +
      'tentative sous le seuil, jamais après l’échéance.',
  },
  mailRapport: {
    titre: 'Rapport d’état',
    mention:
      'Il part aux destinataires du questionnaire chaque lundi tant que l’édition est ouverte, puis une dernière ' +
      'fois à la clôture. Aucun nom, aucune adresse. Chaque changement d’effectif s’ajoute en fin de mail, une ' +
      'ligne par changement, sans variable à placer.',
  },
};

function sansAccentNiCasse(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function distance(a: string, b: string): number {
  let precedente = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const courante = [i];
    for (let j = 1; j <= b.length; j += 1) {
      courante[j] = Math.min(
        (precedente[j] ?? 0) + 1,
        (courante[j - 1] ?? 0) + 1,
        (precedente[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    precedente = courante;
  }
  return precedente[b.length] ?? 0;
}

/**
 * La variable de **ce mail** que `nom` voulait sans doute écrire, ou `null` :
 * `{prénom}`, `{ Prenom }` → `prenom` ; `{echance}` → `echeance`. Accents,
 * casse et espaces ignorés, puis deux fautes de frappe au plus, et une seule
 * candidate : deux variables aussi proches l'une que l'autre, ce serait deviner.
 * Une variable d'un **autre** mail n'est jamais proposée : `{echeance}` dans le
 * mail de fin n'a pas d'équivalent, elle se retire.
 */
export function variableVoulue(nom: string, connues: readonly string[]): string | null {
  const lu = sansAccentNiCasse(nom);
  if (lu.length === 0) return null;
  const exacte = connues.find((connue) => sansAccentNiCasse(connue) === lu);
  if (exacte) return exacte;
  if (lu.length < 4) return null;
  const proches = connues
    .map((connue) => ({ connue, ecart: distance(lu, sansAccentNiCasse(connue)) }))
    .filter(({ ecart }) => ecart <= 2)
    .sort((a, b) => a.ecart - b.ecart);
  const [premiere, seconde] = proches;
  if (!premiere || (seconde && seconde.ecart === premiere.ecart)) return null;
  return premiere.connue;
}

export type RepereDeFaute = FauteDEcriture & {
  /** 1 pour la première ligne. */
  ligne: number;
  /** La faute dans sa ligne, avec un peu de contexte de part et d'autre. */
  avant: string;
  faute: string;
  apres: string;
  /** Pour une variable : celle de ce mail qu'elle voulait sans doute être. */
  suggestion: string | null;
};

const CONTEXTE = 28;

/**
 * Chaque faute d'écriture d'un champ de mail, **située** : sa ligne, et
 * l'extrait où elle se trouve. L'éditeur s'en sert pour la pointer dans le
 * texte : un message qui nomme `{echance}` laisse encore la chercher dans un
 * corps de vingt lignes.
 */
export function reperesDesFautes(cle: CleMail, texte: string): RepereDeFaute[] {
  return situer(fautesDEcriture(cle, texte), texte, variablesDuMail(cle));
}

/**
 * Les fautes d'un plan, situées de même. Jamais de suggestion : un plan
 * n'a aucune variable vers laquelle corriger, la faute se retire.
 */
export function reperesDuPlan(texte: string): RepereDeFaute[] {
  return situer(fautesDuPlan(texte), texte, []);
}

function situer(fautes: FauteDEcriture[], texte: string, connues: readonly string[]): RepereDeFaute[] {
  return fautes.map((faute) => {
    const debutLigne = texte.lastIndexOf('\n', faute.debut - 1) + 1;
    const finLigne = texte.indexOf('\n', faute.fin);
    const bout = finLigne === -1 ? texte.length : finLigne;
    const depuis = Math.max(debutLigne, faute.debut - CONTEXTE);
    const jusqua = Math.min(bout, faute.fin + CONTEXTE);
    const morceau = texte.slice(faute.debut, faute.fin);
    return {
      ...faute,
      ligne: texte.slice(0, faute.debut).split('\n').length,
      avant: (depuis > debutLigne ? '…' : '') + texte.slice(depuis, faute.debut),
      faute: morceau,
      apres: texte.slice(faute.fin, jusqua).replace(/\r$/, '') + (jusqua < bout ? '…' : ''),
      suggestion: faute.nature === 'variable' ? variableVoulue(morceau.slice(1, -1), connues) : null,
    };
  });
}

/**
 * `{nom}` inséré dans `texte` à la place de la sélection `[debut, fin)`, et la
 * position du curseur juste après lui.
 */
export function insererVariable(
  texte: string,
  debut: number,
  fin: number,
  nom: string,
): { texte: string; curseur: number } {
  const variable = `{${nom}}`;
  const a = Math.max(0, Math.min(debut, texte.length));
  const b = Math.max(a, Math.min(fin, texte.length));
  return { texte: texte.slice(0, a) + variable + texte.slice(b), curseur: a + variable.length };
}

/* ------------------------------------------------------------ les réglages */

/**
 * Un nombre tapé : `null` pour un champ vide, le nombre lu, ou `illisible`.
 *
 * **Rien n'est ajusté** : `2,5` reste 2,5, `-1` reste -1, et c'est la
 * validation qui les refuse, en les citant. Ce qui n'est pas un nombre du
 * tout — `quinze`, `15 j` — ne peut pas entrer dans le contenu, qui ne porte
 * que des nombres : l'écran le dit lui-même, et refuse l'enregistrement tant
 * qu'il reste, plutôt que d'enregistrer un champ vide à la place.
 */
export function lireNombre(saisie: string): { valeur: number | null } | { illisible: true } {
  const propre = saisie.trim();
  if (propre === '') return { valeur: null };
  if (!/^[+-]?\d+(?:[.,]\d+)?$/.test(propre)) return { illisible: true };
  return { valeur: Number(propre.replace(',', '.')) };
}

/** Ce qu'on affiche d'un nombre du contenu : vide pour `null`, la virgule française. */
export function saisieDuNombre(valeur: number | null): string {
  return valeur === null ? '' : String(valeur).replace('.', ',');
}

export function messageNombreIllisible(saisie: string, exemple: string): string {
  return `« ${saisie.trim()} » n’est pas un nombre : écrivez-le en chiffres, par exemple ${exemple}.`;
}

export const MESSAGE_DATE_INCOMPLETE = 'Cette date est incomplète : complétez-la, ou videz le champ.';

/**
 * Le refus local d'un enregistrement quand une saisie ne peut pas entrer dans
 * le contenu : enregistrer quand même écrirait un champ vide à sa place.
 */
export const MESSAGE_SAISIES_ILLISIBLES =
  'Ce brouillon n’a pas été enregistré : un champ contient une valeur qui ne peut pas l’être. Corrigez-la, ' +
  'puis enregistrez.';
