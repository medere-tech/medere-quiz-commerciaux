/**
 * Le rattrapage d'un questionnaire et son délai (conception, §13.3, §13.10),
 * **pur** : ni base, ni horloge, ni `server-only`. La passation (`passations.ts`),
 * l'espace qualité et le rappel à l'échéance lisent la même règle.
 *
 * Un salarié a, dans une édition, une suite de **tentatives** numérotées à
 * partir de 1. Une nouvelle ne se crée qu'après un échec ; une réussite clôt son
 * parcours. Son état se déduit de la plus récente :
 *
 * - `aFaire` : aucune tentative ;
 * - `enCours` : la plus récente n'est pas terminée ;
 * - `reussi` : la plus récente est terminée et réussie ;
 * - `rattrapageAttendu` : elle est échouée, l'édition est ouverte, et
 *   l'échéance n'est pas dépassée ;
 * - `delaiDepasse` : elle est échouée, l'édition est ouverte, et l'échéance est
 *   dépassée ;
 * - `rattrapageClos` : elle est échouée, et l'édition est close. **Clore coupe
 *   le rattrapage** (§13.3) : il n'y a plus d'échéance, puisqu'aucune nouvelle
 *   tentative ne peut se créer. C'est aussi l'état d'un salarié dont la
 *   tentative la plus récente a été **interrompue par la clôture** après un
 *   échec (§13.7) ;
 * - `interrompu` : la plus récente a été interrompue par la clôture, sans
 *   échec avant elle : jamais terminé, coupé par la clôture (§13.7).
 *
 * **Une tentative `interrompue` est terminale**, comme une tentative terminée :
 * `cloreEdition` la ferme, et plus rien ne la reprend. Elle n'a ni score ni
 * résultat ; elle compte comme une tentative plus récente que l'échec, non
 * échouée.
 *
 * **L'échéance n'est pas imposée** : une nouvelle tentative reste possible
 * après, tant que l'édition est ouverte. Le statut de l'édition est donc une
 * entrée de la règle, `editionOuverte`, que chaque appelant passe : il n'a pas
 * de valeur par défaut, pour qu'aucun ne l'oublie.
 *
 * **Le délai et le rappel sont ceux de l'édition** (§13.10), `ReglagesRattrapage`,
 * que chaque appelant passe aussi : figés à l'ouverture, relus sur l'édition
 * (`reglagesDe`, lecture-edition.ts). Il n'y a ici aucune valeur de repli ;
 * les valeurs que propose le brouillon neuf sont dans `modele.ts`.
 */

/**
 * Le délai de rattrapage et le rappel d'une édition ouverte ou close, déjà
 * jugés valables (`problemesReglages`) : un délai entier d'au moins un jour,
 * un rappel entier d'au moins 1, strictement inférieur au délai.
 */
export type ReglagesRattrapage = {
  /** Jours du calendrier de Paris entre la fin de l'échec et l'échéance, à la même heure locale. */
  delaiRattrapageJours: number;
  /** Jours du calendrier de Paris entre le rappel et l'échéance : au moins 1. */
  rappelAvantEcheanceJours: number;
};

const JOUR_MS = 24 * 60 * 60 * 1000;

const PARTIES_PARIS = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

/** L'heure murale de Paris à cet instant, lue comme si elle était UTC, à la seconde près. */
function muraleParis(instantMs: number): number {
  const p: Record<string, number> = {};
  for (const partie of PARTIES_PARIS.formatToParts(new Date(instantMs))) {
    if (partie.type !== 'literal') p[partie.type] = Number(partie.value);
  }
  return Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0);
}

/** Le jour du calendrier de Paris à cet instant, compté en jours depuis le 1er janvier 1970. */
function jourParis(instantMs: number): number {
  return Math.floor(muraleParis(instantMs) / JOUR_MS);
}

/**
 * La date du calendrier de Paris à cet instant, `AAAA-MM-JJ` : le jour du
 * rapport d'état hebdomadaire à la qualité (§13.8), qui en fait l'identifiant de
 * son envoi, et le lundi qui le déclenche.
 */
export function jourIsoParis(instantMs: number): string {
  return new Date(muraleParis(instantMs)).toISOString().slice(0, 10);
}

/** Les jours de la semaine qui déclenchent quelque chose, comptés comme `getUTCDay` : dimanche vaut 0. */
export const LUNDI = 1;
export const MARDI = 2;

/**
 * `true` si, à cet instant, le calendrier de Paris est à ce jour de la semaine :
 * le lundi du rapport d'état hebdomadaire, le mardi de la relance Slack.
 */
export function estJourDeParis(instantMs: number, jour: number): boolean {
  return new Date(`${jourIsoParis(instantMs)}T12:00:00Z`).getUTCDay() === jour;
}

/** Le décalage de Paris sur UTC à cet instant, en millisecondes (une heure l'hiver, deux l'été). */
function decalageParis(instantMs: number): number {
  return muraleParis(instantMs) - Math.floor(instantMs / 1000) * 1000;
}

/**
 * `jours` jours **du calendrier de Paris** plus tard, à la même heure locale.
 * Un passage à l'heure d'été ou d'hiver entre les deux ne déplace donc ni
 * l'heure ni la date affichées : une fin à 0 h 30 le 20 octobre 2026 donne une
 * échéance à 0 h 30 le 4 novembre, là où quinze fois vingt-quatre heures
 * tomberaient à 23 h 30 le 3.
 *
 * Le décalage est celui de l'arrivée, cherché en deux passes. Une heure locale
 * qui n'existe pas (la nuit du passage à l'heure d'été, entre 2 h et 3 h)
 * glisse d'une heure ; une heure qui existe deux fois (celle de l'heure
 * d'hiver) prend l'une des deux. Le jour, lui, reste le bon.
 */
export function ajouterJoursParis(instantMs: number, jours: number): number {
  const arrivee = muraleParis(instantMs) + jours * JOUR_MS + (instantMs - Math.floor(instantMs / 1000) * 1000);
  const approche = arrivee - decalageParis(arrivee);
  return arrivee - decalageParis(approche);
}

export type EtatSalarie =
  | 'aFaire'
  | 'enCours'
  | 'reussi'
  | 'rattrapageAttendu'
  | 'delaiDepasse'
  | 'rattrapageClos'
  | 'interrompu';

/**
 * Le libellé de chaque état, tel que le serveur l'écrit : dans l'export CSV,
 * dans les résultats de la qualité et sur les écrans du salarié. **Exhaustif** :
 * un état ajouté sans libellé ne compile pas. Une seule liste, pour que le
 * badge d'un écran et la colonne de l'export ne disent jamais deux choses.
 */
export const LIBELLES_ETAT: Readonly<Record<EtatSalarie, string>> = {
  aFaire: 'À faire',
  enCours: 'En cours',
  reussi: 'Réussi',
  rattrapageAttendu: 'Rattrapage attendu',
  delaiDepasse: 'Délai dépassé',
  rattrapageClos: 'Rattrapage clos',
  interrompu: 'Interrompu par la clôture',
};

/**
 * Ce que la règle lit d'une tentative. Une ligne de résultats
 * (`LignePassation`) en a la forme : elle s'y passe telle quelle.
 */
export type TentativeResumee = {
  numero: number;
  /** `interrompue` : fermée par la clôture de l'édition, sans score (§13.7). */
  statut: 'enCours' | 'terminee' | 'interrompue';
  /** `null` tant que la tentative est en cours, et pour une tentative interrompue. */
  reussi: boolean | null;
  /** `null` tant que la tentative est en cours, et pour une tentative interrompue. */
  termineLeMs: number | null;
};

/** La tentative au plus grand numéro, ou `null` s'il n'y en a aucune. L'ordre reçu n'importe pas. */
export function derniereTentative<T extends TentativeResumee>(tentatives: readonly T[]): T | null {
  return tentatives.reduce<T | null>(
    (plusRecente, tentative) => (!plusRecente || tentative.numero > plusRecente.numero ? tentative : plusRecente),
    null,
  );
}

/**
 * L'échéance du rattrapage : la fin de la tentative échouée la plus récente,
 * plus le délai de l'édition (`delaiRattrapageJours`) en jours du calendrier
 * de Paris, à la même heure locale (`ajouterJoursParis`). Chaque nouvel échec ouvre un nouveau
 * délai. `null` sans échec, dès qu'une tentative a réussi — il n'y a plus
 * rien à rattraper —, ou sur une édition close — il n'est plus possible de
 * rattraper.
 *
 * Une tentative en cours après un échec ne l'efface pas : l'échéance court
 * toujours, et l'écran peut la rappeler pendant la nouvelle tentative.
 */
export function echeanceRattrapage(
  tentatives: readonly TentativeResumee[],
  editionOuverte: boolean,
  reglages: ReglagesRattrapage,
): number | null {
  const dernierEchec = echecARattraper(tentatives, editionOuverte);
  if (!dernierEchec) return null;
  return ajouterJoursParis(dernierEchec.termineLeMs, reglages.delaiRattrapageJours);
}

type Terminee<T extends TentativeResumee> = T & { termineLeMs: number };

/**
 * La tentative échouée la plus récente, tant qu'il reste quelque chose à
 * rattraper : aucune réussite, aucune interruption après lui, l'édition
 * ouverte.
 */
function echecARattraper<T extends TentativeResumee>(
  tentatives: readonly T[],
  editionOuverte: boolean,
): Terminee<T> | null {
  if (!editionOuverte) return null;
  // Une tentative interrompue est terminale : plus rien à rattraper après elle.
  if (derniereTentative(tentatives)?.statut === 'interrompue') return null;
  if (tentatives.some((tentative) => tentative.statut === 'terminee' && tentative.reussi === true)) return null;
  const echecs = tentatives.filter(
    (tentative): tentative is Terminee<T> =>
      tentative.statut === 'terminee' && tentative.reussi === false && tentative.termineLeMs !== null,
  );
  return derniereTentative(echecs);
}

/**
 * L'état d'un salarié dans une édition, à l'instant `maintenantMs`.
 *
 * **À l'instant même de l'échéance, le rattrapage est encore attendu** : le
 * délai n'est dépassé qu'après. Une tentative terminée sans `reussi` lisible
 * est une panne, pas un échec.
 *
 * Sur une édition close, un échec est `rattrapageClos`. Une tentative
 * interrompue par la clôture donne `rattrapageClos` s'il y a eu un échec avant
 * elle, `interrompu` sinon. Une tentative encore `enCours` sur une édition close
 * ne devrait plus exister, `cloreEdition` les fermant toutes : elle resterait
 * `enCours`.
 */
export function etatSalarie(
  tentatives: readonly TentativeResumee[],
  maintenantMs: number,
  editionOuverte: boolean,
  reglages: ReglagesRattrapage,
): EtatSalarie {
  const derniere = derniereTentative(tentatives);
  if (!derniere) return 'aFaire';
  if (derniere.statut === 'enCours') return 'enCours';
  if (derniere.statut === 'interrompue') {
    const aEchoue = tentatives.some((tentative) => tentative.statut === 'terminee' && tentative.reussi === false);
    return aEchoue ? 'rattrapageClos' : 'interrompu';
  }
  if (derniere.reussi === null || derniere.termineLeMs === null) {
    throw new Error(`Tentative ${derniere.numero} terminée sans résultat lisible.`);
  }
  if (derniere.reussi) return 'reussi';
  if (!editionOuverte) return 'rattrapageClos';
  const echeance = echeanceRattrapage(tentatives, true, reglages);
  if (echeance === null) throw new Error(`Tentative ${derniere.numero} échouée sans échéance.`);
  return maintenantMs <= echeance ? 'rattrapageAttendu' : 'delaiDepasse';
}

/** Ce qu'il faut pour rappeler un salarié : sa tentative échouée, et l'échéance à lui dire. */
export type RappelDu<T extends TentativeResumee> = {
  tentative: Terminee<T>;
  echeanceMs: number;
};

/**
 * Le rappel dû à l'instant `maintenantMs` (§13.5, §13.10), ou `null`. Il est
 * dû quand le salarié est en `rattrapageAttendu` — l'édition ouverte, aucune
 * tentative après l'échec, l'échéance pas encore passée — et que la **date**
 * de Paris de `maintenantMs` atteint celle de l'échéance moins
 * `rappelAvantEcheanceJours` jours. **Il se compte à l'envers, depuis
 * l'échéance** : « cinq jours avant » reste juste quel que soit le délai.
 *
 * L'heure ne compte pas : la tâche planifiée passe vers 9 h ou 10 h à Paris.
 * Avec un délai de 15 jours et un rappel à 5, un échec terminé à 23 h le jour
 * J reçoit son rappel le matin de J+10, avec cinq jours devant lui ; à la
 * même heure, il ne l'aurait reçu qu'à J+11. Avec 30 et 5, le matin de J+25 ;
 * avec un rappel à 1, la veille de l'échéance. L'échéance, elle, reste à la
 * même heure que la fin de l'échec : c'est pourquoi le rappel est d'au moins
 * un jour (`problemesReglages`), le jour même il arriverait souvent après elle.
 *
 * **Au-delà de l'échéance, plus rien** : un salarié passé en `delaiDepasse`
 * sans avoir reçu son rappel (tâche planifiée en panne plusieurs jours) n'en
 * reçoit pas. C'est alors l'espace qualité qui relance, pas l'outil.
 */
export function rappelDu<T extends TentativeResumee>(
  tentatives: readonly T[],
  maintenantMs: number,
  editionOuverte: boolean,
  reglages: ReglagesRattrapage,
): RappelDu<T> | null {
  if (etatSalarie(tentatives, maintenantMs, editionOuverte, reglages) !== 'rattrapageAttendu') return null;
  const echec = echecARattraper(tentatives, editionOuverte);
  if (!echec) return null;
  const echeanceMs = ajouterJoursParis(echec.termineLeMs, reglages.delaiRattrapageJours);
  if (jourParis(maintenantMs) < jourParis(echeanceMs) - reglages.rappelAvantEcheanceJours) return null;
  return { tentative: echec, echeanceMs };
}
