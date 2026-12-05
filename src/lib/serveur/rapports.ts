import 'server-only';

import {
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Query,
} from 'firebase-admin/firestore';

import type { StatutEnvoi, TypeEnvoi } from '@/lib/questionnaires/envoi';
import { rendreRapport } from '@/lib/questionnaires/mail';
import {
  chiffresDuRapport,
  lignesDeLEffectif,
  variablesDuRapport,
  type ChangementEffectif,
  type ChiffresRapport,
} from '@/lib/questionnaires/rapport';
import { jourIsoParis, type TentativeResumee } from '@/lib/questionnaires/rattrapage';
import {
  contenuDu,
  effectifDe,
  millisecondes,
  questionnaireDu,
  reglagesDe,
  tentativeResumeeDu,
} from '@/lib/serveur/lecture-edition';

/**
 * Le rapport d'état à la qualité (§13.8), côté serveur : ce qui s'écrit dans
 * l'envoi, à partir d'une édition et de ses tentatives **déjà lues**.
 *
 * **Aucune garde ici, et aucune lecture de la base**, comme `lecture-edition.ts` :
 * la tâche planifiée (`planifierRapports`, envois.ts), la clôture
 * (`cloreEdition`) et le rapport final produit après coup
 * (`produireRapportFinal`, ces deux-là dans questionnaires.ts, derrière
 * `exigerQualite`) lisent chacune à leur façon, puis créent l'envoi que ce
 * module leur rend. Il leur donne seulement la forme des deux requêtes que
 * chacune lit dans sa transaction (`requetesDuRapport`).
 *
 * **L'effectif se lit sur l'édition** (`effectifDe`, §13.9), pas dans le
 * contenu figé : il reste modifiable tant qu'elle est ouverte. Chaque rapport
 * porte celui de son instant ; celui de la clôture, l'effectif figé par elle.
 * **Et il dit, après le corps du modèle, chaque changement d'effectif** depuis
 * le rapport précédent de la même édition (`lignesDeLEffectif`), lu dans le
 * journal : jamais l'auteur du changement.
 *
 * **Le document ne porte aucun nom, aucune adresse, aucun uid de salarié** :
 * ni dans l'objet, ni dans le corps, ni dans les chiffres figés. Les
 * destinataires, eux, se relisent à chaque départ dans le questionnaire de
 * l'édition — `destinatairesRapport`, réglés dans l'espace qualité
 * (`destinatairesDe`, envois.ts).
 */

/** Hebdomadaire (chaque lundi, sans `after()`) ou de clôture (envoyé par `after()`). */
export type MomentRapport = 'hebdomadaire' | 'cloture';

/**
 * Une édition dont le rapport ne peut pas se calculer : contenu, effectif,
 * date d'ouverture, tentative ou adresse de l'application illisibles. La
 * clôture la nomme pour se faire quand même, et pose son `motif` sur
 * l'édition ; la tâche planifiée la compte dans ses erreurs.
 *
 * **`motif` ne porte aucune donnée nominative** : c'est une phrase fixe, qui
 * dit ce qui manque et quoi faire, et qui s'affiche dans l'espace qualité. Le
 * détail — le chemin d'une tentative, donc un uid — reste dans `cause`, pour
 * les journaux du serveur seulement.
 */
export class RapportIllisible extends Error {
  readonly motif: string;

  constructor(motif: string, options?: { cause: unknown }) {
    super(motif, options);
    this.name = 'RapportIllisible';
    this.motif = motif;
  }
}

/** Le repli du développement local, celui de `npm run dev`. */
const ADRESSE_LOCALE = 'http://localhost:3000';

/**
 * Le motif montré à la qualité : ce qui s'est passé et quoi faire, sans nom de
 * variable. Justine ne répare pas la configuration ; elle prévient, puis relance.
 */
export const MESSAGE_SANS_ADRESSE =
  'Le rapport n’a pas pu être produit : l’adresse de l’application n’est pas configurée sur le serveur. ' +
  'Prévenez l’administrateur technique ; une fois la configuration corrigée, utilisez « Produire le rapport final ».';

/**
 * Le même motif, rendu au clic sur « Produire le rapport final » : la consigne
 * du marqueur — « utilisez Produire le rapport final » — vient d'être suivie,
 * la répéter renverrait au bouton qu'on vient de cliquer.
 */
export const MESSAGE_SANS_ADRESSE_RAPPORT_FINAL =
  'Le rapport final ne peut toujours pas être établi : l’adresse de l’application n’est toujours pas ' +
  'configurée sur le serveur. Prévenez l’administrateur technique, puis réessayez une fois la configuration ' +
  'corrigée.';

/** Le détail technique, pour les journaux du serveur seulement (`console.error`). */
export const DETAIL_SANS_ADRESSE =
  'VERCEL_PROJECT_PRODUCTION_URL est absente en production : le rapport d’état ne peut pas donner son lien, ' +
  'et aucun mail ne part avec un lien local. Exposez les variables système dans les réglages du projet ' +
  'Vercel (« Automatically expose System Environment Variables »), puis redéployez.';

/**
 * L'adresse publique de l'application, sans barre finale.
 *
 * Sur Vercel, `VERCEL_PROJECT_PRODUCTION_URL` : disponible à la construction
 * **et à l'exécution**, toujours le domaine de production — le plus court des
 * domaines personnalisés, sinon le `vercel.app` —, même sur une prévisualisation,
 * et sans le protocole (documentation Vercel, « System environment variables »,
 * relue le 28 novembre 2026). Elle n'existe que si le projet expose les
 * variables système.
 *
 * **En production (`NODE_ENV === 'production'`), elle est obligatoire** : sans
 * elle, l'appel lève (`DETAIL_SANS_ADRESSE`, le détail technique), et aucun
 * rapport ne se rend ; le rapport porte alors le motif lisible
 * `MESSAGE_SANS_ADRESSE`.
 * Le garde porte sur `NODE_ENV`, que Next pose lui-même, et non sur `VERCEL` :
 * celle-ci est aussi une variable système, et disparaît avec le même réglage.
 * **Le repli `http://localhost:3000` ne vaut qu'hors production.**
 */
export function adresseApplication(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const production = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (production) return `https://${production.replace(/\/+$/, '')}`;
  if (env.NODE_ENV === 'production') throw new Error(DETAIL_SANS_ADRESSE);
  return ADRESSE_LOCALE;
}

/** Le lien du rapport : l'écran qualité de l'édition. */
export function lienDeLEdition(editionId: string, env?: Readonly<Record<string, string | undefined>>): string {
  return `${adresseApplication(env)}/qualite/editions/${encodeURIComponent(editionId)}`;
}

/**
 * Le lien que la qualité diffuse aux salariés : l'écran de l'édition (A2). Un
 * salarié déconnecté y reçoit la connexion, puis revient sur cet écran.
 */
export function lienSalarieDeLEdition(editionId: string, env?: Readonly<Record<string, string | undefined>>): string {
  return `${adresseApplication(env)}/questionnaires/${encodeURIComponent(editionId)}`;
}

/** Une étape du rapport, dont l'échec se dit par un motif fixe, sans nom. */
function etape<T>(motif: string, calcul: () => T): T {
  try {
    return calcul();
  } catch (erreur) {
    throw new RapportIllisible(motif, { cause: erreur });
  }
}

/**
 * Les tentatives regroupées par salarié. L'uid sert à regrouper, et ne sort pas d'ici.
 *
 * `commeALaCloture` : une tentative `interrompue` se lit `enCours`. Seule la
 * clôture interrompt (§13.7), et elle le fait dans la transaction même où
 * elle établit son rapport, sur les tentatives relues **avant** : chaque
 * tentative interrompue était donc en cours à l'instant du rapport. Relue
 * après coup, elle redevient ce qu'elle était alors.
 */
function groupesDe(
  tentatives: readonly DocumentSnapshot<DocumentData>[],
  commeALaCloture: boolean,
): TentativeResumee[][] {
  const parSalarie = new Map<string, TentativeResumee[]>();
  for (const document of tentatives) {
    const uid: unknown = document.get('uid');
    if (typeof uid !== 'string') throw new Error(`Tentative ${document.ref.path} mal formée : uid.`);
    const siennes = parSalarie.get(uid) ?? [];
    const lue = tentativeResumeeDu(document);
    siennes.push(commeALaCloture && lue.statut === 'interrompue' ? { ...lue, statut: 'enCours' } : lue);
    parSalarie.set(uid, siennes);
  }
  return [...parSalarie.values()];
}

/**
 * Ce que le rapport lit, en plus de l'édition et de ses tentatives, **dans la
 * transaction même où se lit l'effectif** : les modifications de l'effectif
 * journalisées pour l'édition, et ses rapports déjà créés.
 */
export type LecturesDuRapport = {
  modificationsEffectif: readonly DocumentSnapshot<DocumentData>[];
  rapports: readonly DocumentSnapshot<DocumentData>[];
};

/**
 * Les deux requêtes de `LecturesDuRapport`, que l'appelant lit dans sa
 * transaction. Chacune tient en deux égalités : les index d'un seul champ la
 * servent, sans index composite.
 */
export function requetesDuRapport(
  base: Firestore,
  editionId: string,
): { modificationsEffectif: Query; rapports: Query } {
  return {
    modificationsEffectif: base
      .collection('journalAudit')
      .where('editionId', '==', editionId)
      .where('action', '==', 'effectif'),
    rapports: base
      .collection('envois')
      .where('editionId', '==', editionId)
      .where('type', '==', 'rapport' satisfies TypeEnvoi),
  };
}

const MOTIF_JOURNAL_ILLISIBLE =
  'Une modification de l’effectif est illisible dans le journal : le rapport ne peut pas dire ce qui a changé. ' +
  'Consultez les journaux du serveur.';

const MOTIF_RAPPORTS_ILLISIBLES =
  'Un rapport d’état précédent de l’édition n’a pas d’instant lisible : le rapport ne peut pas dire ce qui a ' +
  'changé depuis. Consultez les journaux du serveur.';

/**
 * Une entrée `action: 'effectif'` du journal, réduite à ce que le rapport
 * écrit : l'ancienne valeur, la nouvelle et la date. **`par` n'en sort pas.**
 */
function changementDu(entree: DocumentSnapshot<DocumentData>): ChangementEffectif {
  const ancien: unknown = entree.get('details.ancien');
  const nouveau: unknown = entree.get('details.nouveau');
  const leMs = millisecondes(entree.get('le'));
  if ((ancien !== null && typeof ancien !== 'number') || typeof nouveau !== 'number' || leMs === null) {
    throw new Error(`Entrée de journal ${entree.id} mal formée : modification de l'effectif.`);
  }
  return { ancien, nouveau, leMs };
}

/**
 * L'instant du dernier rapport de l'édition créé avant `instantMs`, ou `null`
 * s'il n'y en a aucun : la fenêtre part alors de l'ouverture. Son `instantMs`,
 * départ de la fenêtre suivante ; à défaut, `creeLe`.
 */
function instantDuRapportPrecedent(
  rapports: readonly DocumentSnapshot<DocumentData>[],
  instantMs: number,
): number | null {
  let precedent: number | null = null;
  for (const rapport of rapports) {
    const brut: unknown = rapport.get('instantMs');
    const ms = typeof brut === 'number' ? brut : millisecondes(rapport.get('creeLe'));
    if (ms === null) throw new Error(`Rapport ${rapport.id} sans instant de création.`);
    if (ms < instantMs && (precedent === null || ms > precedent)) precedent = ms;
  }
  return precedent;
}

/**
 * Les champs de l'envoi `type: 'rapport'`, le mail rendu et les chiffres
 * figés à `maintenantMs`, l'édition lue comme ouverte (`chiffresDuRapport`).
 *
 * Lève `RapportIllisible` si l'édition ou une tentative ne se lit pas : un
 * rapport faux serait pire qu'un rapport absent.
 */
function etablirRapport({
  edition,
  tentatives,
  lectures,
  maintenantMs,
  moment,
}: {
  edition: DocumentSnapshot<DocumentData>;
  tentatives: readonly DocumentSnapshot<DocumentData>[];
  lectures: LecturesDuRapport;
  maintenantMs: number;
  moment: MomentRapport;
}): DocumentData & { chiffres: ChiffresRapport } {
  // Le délai et le rappel figés à l'ouverture (§13.10) : sans eux, aucune
  // échéance ne se juge, et le rapport ne s'établit pas. Lus avant le contenu,
  // pour que le motif dise ce qui manque.
  const reglages = etape(
    "L'édition n'a pas de délai de rattrapage ou de rappel valables : les échéances ne peuvent pas être jugées.",
    () => reglagesDe(edition),
  );
  const contenu = etape("Le contenu de l'édition est illisible.", () => contenuDu(edition));
  const ouverteLeMs = millisecondes(edition.get('ouverteLe'));
  if (ouverteLeMs === null) throw new RapportIllisible("L'édition n'a pas de date d'ouverture.");
  // L'effectif de l'édition à l'instant du rapport, pas celui du contenu figé (§13.9).
  const effectif = effectifDe(edition);
  if (effectif === null) throw new RapportIllisible("L'édition n'a pas d'effectif concerné.");
  const chiffres = etape(
    'Une tentative de l’édition est illisible : les chiffres ne peuvent pas être établis. Consultez les journaux du serveur.',
    () => chiffresDuRapport(groupesDe(tentatives, moment === 'cloture'), effectif, maintenantMs, reglages),
  );
  // Le motif de la configuration est fixe et ne nomme personne ; le détail
  // technique (la variable, le réglage Vercel) part dans les journaux, à côté.
  const lien = etape(MESSAGE_SANS_ADRESSE, () => {
    try {
      return lienDeLEdition(edition.id);
    } catch (erreur) {
      console.error(`Rapport de l'édition ${edition.id} : adresse de l'application absente`, erreur);
      throw erreur;
    }
  });
  const mail = etape("Le modèle du rapport d'état ne se rend pas.", () =>
    rendreRapport(
      contenu.mailRapport,
      variablesDuRapport({ titre: contenu.titre, ouverteLeMs, cloturePrevueLe: contenu.cloturePrevueLe, chiffres, lien }),
    ),
  );
  // Les changements d'effectif depuis le rapport précédent de l'édition : tous
  // ceux que la transaction a lus, sans borne haute.
  const changements = etape(MOTIF_JOURNAL_ILLISIBLE, () => lectures.modificationsEffectif.map(changementDu));
  const lignes = lignesDeLEffectif(
    changements,
    etape(MOTIF_RAPPORTS_ILLISIBLES, () => instantDuRapportPrecedent(lectures.rapports, maintenantMs)),
  );
  return {
    questionnaireId: etape("L'édition n'a pas de questionnaire.", () => questionnaireDu(edition)),
    editionId: edition.id,
    type: 'rapport' satisfies TypeEnvoi,
    moment,
    // Le jour du constat, date de Paris.
    jour: jourIsoParis(maintenantMs),
    // Figés à la création, comme le texte : des nombres, aucun nom.
    chiffres,
    objet: mail.objet,
    // Une ligne par changement d'effectif, après le corps du modèle, sans variable à placer.
    corps: lignes.length === 0 ? mail.corps : `${mail.corps.replace(/\n+$/, '')}\n\n${lignes.join('\n')}`,
    statut: 'aEnvoyer' satisfies StatutEnvoi,
    tentatives: 0,
    derniereErreur: null,
    reserveJusquA: null,
    idMessage: null,
    creeLe: FieldValue.serverTimestamp(),
    // L'instant du rapport, d'où part la fenêtre des changements d'effectif du
    // rapport suivant : celui de ses chiffres, ou le dernier changement lu s'il
    // est postérieur — validé pendant le passage, il a déjà sa ligne ici. Le
    // rapport final produit après coup porte `closeLe`, comme celui de la
    // clôture : aucun changement ne suit une clôture.
    instantMs: Math.max(maintenantMs, ...changements.map((changement) => changement.leMs)),
    envoyeLe: null,
  };
}

/**
 * Le rapport hebdomadaire d'une édition ouverte, à `maintenantMs`, avec
 * l'effectif que porte `edition` : la tâche planifiée la relit dans la
 * transaction qui crée l'envoi. Lève `RapportIllisible`.
 */
export function envoiDuRapport({
  edition,
  tentatives,
  lectures,
  maintenantMs,
}: {
  edition: DocumentSnapshot<DocumentData>;
  tentatives: readonly DocumentSnapshot<DocumentData>[];
  lectures: LecturesDuRapport;
  maintenantMs: number;
}): DocumentData & { chiffres: ChiffresRapport } {
  return etablirRapport({ edition, tentatives, lectures, maintenantMs, moment: 'hebdomadaire' });
}

/**
 * **Le** rapport de clôture d'une édition : la seule fonction qui le calcule,
 * que la clôture (`cloreEdition`) l'établisse sur le moment ou que
 * `produireRapportFinal` le reproduise après coup. Les deux donnent donc les
 * mêmes chiffres sur les mêmes données :
 *
 * - **à l'instant `clotureMs`** : le rattrapage et les délais se jugent à la
 *   date de la clôture, jamais à celle où le rapport est produit ;
 * - **avec l'effectif que porte `edition`**, figé par la clôture :
 *   `modifierEffectif` refuse une édition close ;
 * - **tentatives interrompues comprises**, lues comme elles étaient à
 *   l'instant de la clôture : en cours (`groupesDe`) ;
 * - **avec les mêmes changements d'effectif** : ceux d'après le dernier
 *   rapport hebdomadaire, jusqu'à `clotureMs` inclus.
 *
 * Lève `RapportIllisible`, dont le motif ne porte aucune donnée nominative.
 */
export function envoiDuRapportDeCloture({
  edition,
  tentatives,
  lectures,
  clotureMs,
}: {
  edition: DocumentSnapshot<DocumentData>;
  tentatives: readonly DocumentSnapshot<DocumentData>[];
  lectures: LecturesDuRapport;
  clotureMs: number;
}): DocumentData & { chiffres: ChiffresRapport } {
  return etablirRapport({ edition, tentatives, lectures, maintenantMs: clotureMs, moment: 'cloture' });
}

/** `true` le lundi du calendrier de Paris : le seul jour du rapport hebdomadaire. */
export function estLundiAParis(instantMs: number): boolean {
  return new Date(`${jourIsoParis(instantMs)}T12:00:00Z`).getUTCDay() === 1;
}
