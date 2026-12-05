import type { TonEtiquette } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { LIBELLE_STATUT_EDITION, TON_STATUT_EDITION } from '@/lib/qualite/liste';
import { dateDuMail, pourcentageDuMail } from '@/lib/questionnaires/mail';
import { heureParis, instantParis, jourParis, pluriel } from '@/lib/questionnaires/presentation';
import type { Taux } from '@/lib/questionnaires/rapport';
import { LIBELLES_ETAT, type EtatSalarie } from '@/lib/questionnaires/rattrapage';
import { phraseEchec, type DestinataireRefuse, type NatureEchec, type StatutEnvoi } from '@/lib/questionnaires/envoi';
import type { NaturePlan } from '@/lib/questionnaires/plan';
import type { StatutEdition } from '@/lib/serveur/lecture-edition';

/**
 * B6 · Les résultats d'une édition, **mis en phrases sur le serveur**.
 *
 * La page passe au navigateur ce que rend `vueResultats`, et rien d'autre :
 * des chaînes et des nombres, **sans aucun nom ni aucune adresse de salarié** :
 * `resultats.salaries` et `resultats.passations` ne sortent pas d'ici. Le
 * tableau nominatif a sa propre vue, `vueSalaries` (salaries.ts), que la page
 * compose à côté de celle-ci.
 *
 * Les dates se composent au moment de la lecture (`maintenantMs`), comme
 * ailleurs dans l'espace qualité : « 7 décembre » cette année, « 7 décembre
 * 2026 » relu l'an prochain.
 *
 * **Rien ici ne classe.** Les états se lisent dans un ordre fixe, celui du
 * parcours, jamais trié par nombre ; aucun chiffre n'est mis en couleur
 * d'alerte. Seuls les envois en échec et la vérification de l'empreinte
 * prennent le ton d'erreur : ils parlent d'un mail ou du contenu, pas d'une
 * personne.
 */

/**
 * Ce que la vue lit des résultats du serveur (`ResultatsEdition`,
 * questionnaires.ts), **redit ici champ à champ** : ce module ne peut pas
 * importer le module serveur des questionnaires, que seuls l'espace qualité et
 * ses routes importent (`questionnaires-garde.test.ts`). La page passe les
 * vrais résultats : un écart entre les deux formes ne compile pas.
 *
 * C'est aussi la liste exacte de ce qui entre dans la vue : **aucun champ
 * nominatif n'y figure** — ni `salaries`, ni `passations`.
 */
export type RapportALEcran = {
  envoiId: string;
  moment: 'hebdomadaire' | 'cloture';
  /** Le jour du constat, date de Paris, `AAAA-MM-JJ`. */
  jour: string;
  statut: StatutEnvoi;
  envoyeLeMs: number | null;
  definitif: boolean;
  natureErreur: NatureEchec | null;
  destinatairesRefuses: DestinataireRefuse[];
};

export type ClotureALEcran = {
  rattrapageAttendu: number;
  dontEnCours: number;
  enCoursSansEchec: number;
  derniereEcheance: number | null;
};

export type ResultatsALEcran = {
  edition: {
    id: string;
    numero: number;
    statut: StatutEdition;
    empreinte: string | null;
    ouverteLeMs: number | null;
    closeLeMs: number | null;
    cloturePrevueLe: string | null;
    delaiRattrapageJours: number | null;
    rappelAvantEcheanceJours: number | null;
  };
  effectif: {
    courant: number | null;
    ouverture: number | null;
    historique: { par: string; leMs: number | null; ancien: number | null; nouveau: number }[];
    incoherent: boolean;
  };
  compteurs: {
    salaries: number;
    pasCommence: number | null;
    parEtat: Record<EtatSalarie, number>;
    tentativesTerminees: number;
    tentativesEnCours: number;
    tentativesInterrompues: number;
    plansRemis: Record<NaturePlan, number>;
  };
  taux: { premierPassage: Taux; final: Taux };
  cloture: ClotureALEcran;
  rapports: RapportALEcran[];
  rapportClotureEnEchec: { motif: string; leMs: number | null } | null;
  rapportFinal: { aProduire: boolean };
  empreinteVerifiee: boolean;
  passationsEmpreinteDifferente: number;
};

export type LigneCompteur = { valeur: string; libelle: string };
export type CarteCompteurs = { titre: string; lignes: LigneCompteur[] };
export type CarteTaux = { titre: string; pourcentage: string; compte: string | null; aide: string };

export type EtatEnvoiVue = {
  ton: 'fait' | 'attente' | 'echec' | 'sansObjet';
  texte: string;
  /** Un échec définitif : seul « Relancer » le fera repartir. */
  relancer: boolean;
};

export type LigneRapport = {
  envoiId: string;
  titre: string;
  etat: EtatEnvoiVue;
  /** « Parti, mais refusé pour harry@medere.fr (code 550). … » ; `null` si rien n'a été refusé. */
  refuses: string | null;
  /** Sur un échec, ce qui ne va pas et qui prévenir (`phraseEchec`) ; `null` sinon. */
  motif: string | null;
};

export type LigneEffectif = { titre: string; detail: string };

export type VueResultats = {
  editionId: string;
  numero: number;
  statut: 'ouverte' | 'close';
  etiquette: { libelle: string; ton: TonEtiquette };
  /** Ouverture, clôture (faite ou prévue), délai et rappel. */
  dates: string[];
  /** Personne n'a commencé : l'écran montre le lien au lieu des chiffres. */
  aucuneTentative: boolean;
  taux: [CarteTaux, CarteTaux];
  compteurs: [CarteCompteurs, CarteCompteurs, CarteCompteurs];
  effectif: {
    valeur: number | null;
    modifiable: boolean;
    historique: LigneEffectif[];
    /** « Jamais modifié depuis l'ouverture. », ou `null` s'il l'a été. */
    jamaisModifie: string | null;
    incoherence: string | null;
  };
  rapports: LigneRapport[];
  /** Le marqueur d'une édition close sans rapport final ; `null` quand tout va bien. */
  marqueur: { texte: string; produire: boolean } | null;
  empreinte: { complete: string | null; courte: string | null; verification: string; verifiee: boolean };
  /** Les phrases de la confirmation de clôture ; `null` sur une édition close. */
  cloture: PhrasesCloture | null;
};

export type PhrasesCloture = {
  /** Ce que la clôture fige : toujours dit. */
  fige: string;
  /** Ce que la clôture coupe, population par population ; vide si personne n'est concerné. */
  avertissements: string[];
};

const TIRET = '—';

/** L'ordre du parcours d'un salarié, **jamais un ordre de grandeur**. « À faire » n'y est pas (§B6). */
const ORDRE_ETATS: readonly EtatSalarie[] = [
  'enCours',
  'reussi',
  'rattrapageAttendu',
  'delaiDepasse',
  'rattrapageClos',
  'interrompu',
];

/** Les états qu'une édition de ce statut peut porter : ils s'affichent même à zéro. */
const ETATS_ATTENDUS: Readonly<Record<'ouverte' | 'close', readonly EtatSalarie[]>> = {
  ouverte: ['enCours', 'reussi', 'rattrapageAttendu', 'delaiDepasse'],
  close: ['reussi', 'rattrapageClos', 'interrompu'],
};

export const MESSAGE_EFFECTIF_INCOHERENT =
  'L’historique ne retrace pas l’effectif actuel : il a été modifié hors de l’outil. Les résultats restent lisibles.';

export const TEXTE_FIGE_A_LA_CLOTURE =
  'L’effectif, les résultats et les plans remis sont figés. Le rapport de clôture part aux destinataires du questionnaire.';

export const TEXTE_TENTATIVES_FERMEES = 'Les tentatives fermées ne pourront plus être terminées.';

function carteTaux(titre: string, valeur: Taux, ce: string): CarteTaux {
  return {
    titre,
    pourcentage: valeur.pourcentage === null ? TIRET : pourcentageDuMail(valeur.pourcentage),
    compte: valeur.sur === 0 ? null : `${valeur.reussis} sur ${valeur.sur}`,
    aide: `${ce}, parmi ceux qui ont terminé au moins une tentative`,
  };
}

function compteurs(resultats: ResultatsALEcran, statut: 'ouverte' | 'close'): VueResultats['compteurs'] {
  const c = resultats.compteurs;
  const etats = ORDRE_ETATS.filter((etat) => c.parEtat[etat] > 0 || ETATS_ATTENDUS[statut].includes(etat));
  return [
    {
      titre: 'Salariés',
      lignes: [
        { valeur: String(c.salaries), libelle: c.salaries >= 2 ? 'ont commencé' : 'a commencé' },
        {
          // Sans effectif lisible, le serveur ne donne rien : un tiret, pas un « 0 ».
          valeur: c.pasCommence === null ? TIRET : String(c.pasCommence),
          libelle:
            c.pasCommence !== null && c.pasCommence >= 2
              ? 'n’ont pas commencé, d’après l’effectif déclaré'
              : 'n’a pas commencé, d’après l’effectif déclaré',
        },
      ],
    },
    {
      titre: 'Par état',
      lignes: etats.map((etat) => ({ valeur: String(c.parEtat[etat]), libelle: LIBELLES_ETAT[etat] })),
    },
    {
      titre: 'Tentatives',
      lignes: [
        { valeur: String(c.tentativesTerminees), libelle: c.tentativesTerminees >= 2 ? 'terminées' : 'terminée' },
        { valeur: String(c.tentativesEnCours), libelle: 'en cours' },
        {
          valeur: String(c.tentativesInterrompues),
          libelle: c.tentativesInterrompues >= 2 ? 'interrompues par la clôture' : 'interrompue par la clôture',
        },
        {
          valeur: `${c.plansRemis.reussite} · ${c.plansRemis.consolidation}`,
          libelle: 'plans de réussite · de consolidation',
        },
      ],
    },
  ];
}

function dates(resultats: ResultatsALEcran): string[] {
  const e = resultats.edition;
  const lignes: string[] = [];
  if (e.ouverteLeMs !== null) lignes.push(`Ouverte le ${dateDuMail(new Date(e.ouverteLeMs))}`);
  if (e.statut === 'close') {
    if (e.closeLeMs !== null) lignes.push(`Close le ${dateDuMail(new Date(e.closeLeMs))} à ${heureParis(e.closeLeMs)}`);
  } else if (e.cloturePrevueLe !== null) {
    lignes.push(`Clôture prévue le ${dateDuMail(new Date(`${e.cloturePrevueLe}T12:00:00Z`))}`);
  }
  // Une édition ouverte les porte toujours (l'ouverture les exige) ; illisibles, la ligne se tait.
  if (e.delaiRattrapageJours !== null && e.rappelAvantEcheanceJours !== null) {
    lignes.push(
      `Rattrapage ${pluriel(e.delaiRattrapageJours, 'jour')}, rappel ${pluriel(e.rappelAvantEcheanceJours, 'jour')} avant`,
    );
  }
  return lignes;
}

function effectif(resultats: ResultatsALEcran, maintenantMs: number): VueResultats['effectif'] {
  const { courant, ouverture, historique, incoherent } = resultats.effectif;
  const ouverteLeMs = resultats.edition.ouverteLeMs;
  const lignes: LigneEffectif[] = [
    {
      titre: `${ouverture === null ? 'Non lisible' : ouverture} à l’ouverture`,
      detail: ouverteLeMs === null ? 'Instant inconnu' : instantParis(ouverteLeMs, maintenantMs),
    },
    ...historique.map((modification) => ({
      titre: `${modification.ancien === null ? 'non lisible' : modification.ancien} à ${modification.nouveau}`,
      detail: `${modification.leMs === null ? 'Instant inconnu' : instantParis(modification.leMs, maintenantMs)}, par ${modification.par}`,
    })),
  ];
  return {
    valeur: courant,
    modifiable: resultats.edition.statut === 'ouverte',
    historique: lignes,
    jamaisModifie: historique.length === 0 ? 'Jamais modifié depuis l’ouverture.' : null,
    incoherence: incoherent ? MESSAGE_EFFECTIF_INCOHERENT : null,
  };
}

/** Le jour du constat, `AAAA-MM-JJ` à Paris, relu à midi UTC : la même date à Paris, quelle que soit la saison. */
function jourDuConstat(jour: string, maintenantMs: number): string {
  return jourParis(Date.parse(`${jour}T12:00:00Z`), maintenantMs);
}

export function titreRapport(rapport: Pick<RapportALEcran, 'moment' | 'jour'>, maintenantMs: number): string {
  const jour = jourDuConstat(rapport.jour, maintenantMs);
  return rapport.moment === 'cloture' ? `Rapport de clôture du ${jour}` : `Rapport du lundi ${jour}`;
}

export function etatEnvoi(
  envoi: Pick<RapportALEcran, 'statut' | 'envoyeLeMs' | 'definitif'>,
  maintenantMs: number,
): EtatEnvoiVue {
  switch (envoi.statut) {
    case 'envoye':
      return {
        ton: 'fait',
        texte: envoi.envoyeLeMs === null ? 'Envoyé' : `Envoyé le ${instantParis(envoi.envoyeLeMs, maintenantMs)}`,
        relancer: false,
      };
    case 'aEnvoyer':
      return { ton: 'attente', texte: 'À envoyer', relancer: false };
    case 'enCours':
      return { ton: 'attente', texte: 'En cours d’envoi', relancer: false };
    case 'caduc':
      return { ton: 'sansObjet', texte: 'Sans objet, plus dû', relancer: false };
    case 'echec':
      return envoi.definitif
        ? { ton: 'echec', texte: 'En échec', relancer: true }
        : { ton: 'echec', texte: 'En échec : un nouvel essai partira automatiquement', relancer: false };
  }
}

export function phraseRefuses(refuses: RapportALEcran['destinatairesRefuses']): string | null {
  if (refuses.length === 0) return null;
  const adresses = refuses.map(({ adresse, codeSmtp }) => (codeSmtp === null ? adresse : `${adresse} (code ${codeSmtp})`));
  const liste =
    adresses.length === 1 ? adresses[0] : `${adresses.slice(0, -1).join(', ')} et ${adresses[adresses.length - 1]}`;
  return `Parti, mais refusé pour ${liste}. Vérifiez ${refuses.length === 1 ? 'l’adresse' : 'les adresses'} dans les destinataires du questionnaire.`;
}

function marqueur(resultats: ResultatsALEcran, maintenantMs: number): VueResultats['marqueur'] {
  const enEchec = resultats.rapportClotureEnEchec;
  const produire = resultats.rapportFinal.aProduire;
  if (!enEchec && !produire) return null;
  const closeLeMs = resultats.edition.closeLeMs;
  const depuis = closeLeMs === null ? 'L’édition est close.' : `L’édition est close depuis le ${instantParis(closeLeMs, maintenantMs)}.`;
  const motif = enEchec ? ` Motif : ${enEchec.motif}` : '';
  const suite = produire
    ? ' Corrigez la cause, puis produisez le rapport : il reprend les chiffres de l’instant de la clôture.'
    : '';
  return { texte: `${depuis}${motif}${suite}`, produire };
}

/** Assez pour reconnaître l'empreinte d'un coup d'œil ; la copie prend la chaîne entière. */
function empreinteCourte(empreinte: string): string {
  return empreinte.length <= 18 ? empreinte : `${empreinte.slice(0, 10)}…${empreinte.slice(-6)}`;
}

function empreinte(resultats: ResultatsALEcran): VueResultats['empreinte'] {
  const complete = resultats.edition.empreinte;
  const differentes = resultats.passationsEmpreinteDifferente;
  const verification = resultats.empreinteVerifiee
    ? 'Contenu vérifié : identique à celui de l’ouverture'
    : differentes > 0
      ? `Vérification en échec : ${pluriel(differentes, 'tentative porte', 'tentatives portent')} une autre empreinte.`
      : 'Vérification en échec : le contenu de l’édition ne redonne plus l’empreinte de l’ouverture.';
  return {
    complete,
    courte: complete === null ? null : empreinteCourte(complete),
    verification,
    verifiee: resultats.empreinteVerifiee,
  };
}

/**
 * La confirmation de clôture (décision du 3 décembre 2026, qui remplace la
 * proposition de la maquette) : **deux conséquences, deux libellés**. Le
 * libellé « rattrapage attendu » appartient à la carte « Par état », qui
 * répond à « où en est chacun maintenant » ; la confirmation répond à « qui
 * perd quoi si je clos », et ne le reprend pas.
 *
 * Les quatre valeurs du serveur (§13.7) se lisent ainsi :
 *
 * - `rattrapageAttendu − dontEnCours` salariés **perdent leur délai** : un
 *   échec, l'échéance pas passée, rien de commencé depuis ;
 * - `dontEnCours` salariés **perdent la tentative qu'ils passent**, celle qui
 *   rattrape leur échec ;
 * - `enCoursSansEchec` passations, sans échec avant elles, **sont fermées**.
 *
 * Personne n'est compté deux fois, et les tentatives annoncées fermées
 * (`dontEnCours + enCoursSansEchec`) sont celles que la clôture fermera :
 * `compteurs.tentativesEnCours`, l'invariant que les tests du serveur tiennent.
 * Une catégorie vide fait tomber sa phrase, ou sa moitié de phrase.
 */
export function phrasesCloture(cloture: ClotureALEcran, maintenantMs: number): PhrasesCloture {
  const delai = cloture.rattrapageAttendu - cloture.dontEnCours;
  const tentative = cloture.dontEnCours;
  const sansEchec = cloture.enCoursSansEchec;
  const avertissements: string[] = [];

  const perdDelai =
    delai === 1 ? '1 salarié perdra son délai de rattrapage' : `${delai} salariés perdront leur délai de rattrapage`;
  const perdTentative = (avecNom: boolean) =>
    tentative === 1
      ? `1${avecNom ? ' salarié' : ''} perdra la tentative qu’il est en train de passer`
      : `${tentative}${avecNom ? ' salariés' : ''} perdront la tentative qu’ils sont en train de passer`;

  if (delai > 0 || tentative > 0) {
    const phrase =
      delai > 0 && tentative > 0 ? `${perdDelai}, et ${perdTentative(false)}` : delai > 0 ? perdDelai : perdTentative(true);
    const echeance =
      cloture.derniereEcheance === null
        ? ''
        : ` La dernière échéance est le ${jourParis(cloture.derniereEcheance, maintenantMs)}.`;
    avertissements.push(`${phrase}.${echeance}`);
  }
  if (sansEchec > 0) {
    avertissements.push(
      sansEchec === 1
        ? '1 passation en cours, sans échec antérieur, sera fermée.'
        : `${sansEchec} passations en cours, sans échec antérieur, seront fermées.`,
    );
  }
  if (tentative > 0 || sansEchec > 0) avertissements.push(TEXTE_TENTATIVES_FERMEES);
  return { fige: TEXTE_FIGE_A_LA_CLOTURE, avertissements };
}

/** Ce que la page passe au navigateur : des phrases, aucun nom. */
export function vueResultats(resultats: ResultatsALEcran, maintenantMs: number): VueResultats {
  const e = resultats.edition;
  if (e.statut === 'brouillon') throw new Error(`Édition ${e.id} : un brouillon n'a pas de résultats.`);
  const statut = e.statut;
  return {
    editionId: e.id,
    numero: e.numero,
    statut,
    etiquette: { libelle: LIBELLE_STATUT_EDITION[statut], ton: TON_STATUT_EDITION[statut] },
    dates: dates(resultats),
    aucuneTentative: resultats.compteurs.salaries === 0,
    taux: [
      carteTaux('Réussite au premier passage', resultats.taux.premierPassage, 'salariés dont la tentative 1 est réussie'),
      carteTaux('Réussite finale', resultats.taux.final, 'salariés dont la dernière tentative terminée est réussie'),
    ],
    compteurs: compteurs(resultats, statut),
    effectif: effectif(resultats, maintenantMs),
    rapports: resultats.rapports.map((rapport) => ({
      envoiId: rapport.envoiId,
      titre: titreRapport(rapport, maintenantMs),
      etat: etatEnvoi(rapport, maintenantMs),
      refuses: phraseRefuses(rapport.destinatairesRefuses),
      motif: phraseEchec(rapport.statut, rapport.natureErreur),
    })),
    marqueur: statut === 'close' ? marqueur(resultats, maintenantMs) : null,
    empreinte: empreinte(resultats),
    cloture: statut === 'ouverte' ? phrasesCloture(resultats.cloture, maintenantMs) : null,
  };
}
