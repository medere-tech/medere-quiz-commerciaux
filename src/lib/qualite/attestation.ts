import {
  LIBELLES_STATUT,
  dateParisCourte,
  instantDeProvenance,
  jourParisCourt,
  nomDePiece,
  type StatutPassationLigne,
} from '@/lib/questionnaires/csv';
import type { StatutEnvoi } from '@/lib/questionnaires/envoi';
import { dateDuMail, pourcentageDuMail } from '@/lib/questionnaires/mail';
import type { NaturePlan } from '@/lib/questionnaires/plan';
import { heureParis, pluriel } from '@/lib/questionnaires/presentation';
import type { Taux } from '@/lib/questionnaires/rapport';
import type { StatutEdition } from '@/lib/serveur/lecture-edition';

/**
 * B7 · L'attestation, **mise en phrases sur le serveur**.
 *
 * **C'est une pièce nominative, faite pour sortir de l'outil** : elle se
 * remet à un organisme de contrôle, qui vient constater qui a passé le
 * questionnaire (décision du 4 décembre 2026). Elle suit donc la règle de
 * l'export CSV : son nom dit ce qu'elle est et de quand elle date, sa première
 * phrase dit ce qu'elle contient, à qui elle est destinée, et qu'elle ne se
 * diffuse pas ; et chaque feuille imprimée répète de quoi l'identifier.
 *
 * **Ce qui sort d'ici est la liste exacte de ce que le navigateur reçoit** :
 * le nom de chaque salarié et des phrases. Ni adresse, ni erreur SMTP (qui
 * peut citer une adresse), ni identifiant, ni instant brut : les dates sont
 * déjà écrites, **avec leur année** — une pièce se relit des années après.
 *
 * Les rapports d'état y figurent **sans aucune adresse**, pas même celle d'un
 * destinataire de la qualité refusé : « refusé pour une adresse (code 550) ».
 */

/**
 * Ce que la vue lit des données du serveur (`DonneesAttestation`,
 * questionnaires.ts), redit champ à champ : ce module ne peut pas importer le
 * module serveur. La page passe les vraies données : un écart ne compile pas.
 */
export type AttestationALEcran = {
  edition: {
    titre: string;
    numero: number;
    statut: StatutEdition;
    empreinte: string | null;
    ouverteLeMs: number | null;
    closeLeMs: number | null;
  };
  effectif: { courant: number | null };
  compteurs: {
    pasCommence: number | null;
    tentativesTerminees: number;
    tentativesEnCours: number;
    tentativesInterrompues: number;
    plansRemis: Record<NaturePlan, number>;
  };
  taux: { premierPassage: Taux; final: Taux };
  passations: readonly {
    nom: string;
    numero: number;
    statut: StatutPassationLigne;
    commenceLeMs: number;
    termineLeMs: number | null;
    interrompueLeMs: number | null;
    pourcentage: number | null;
    planRemis: NaturePlan | null;
  }[];
  rapports: readonly {
    moment: 'hebdomadaire' | 'cloture';
    jour: string;
    statut: StatutEnvoi;
    envoyeLeMs: number | null;
    destinatairesRefuses: readonly { codeSmtp: number | null }[];
  }[];
  rapportClotureEnEchec: { motif: string } | null;
  rapportFinal: { aProduire: boolean };
  empreinteVerifiee: boolean;
  passationsEmpreinteDifferente: number;
  genereLeMs: number;
  generePar: string;
  notes: readonly string[];
};

export type LigneTentativeAttestation = {
  salarie: string;
  numero: number;
  statut: string;
  commencee: string;
  /** La fin, ou l'instant de la clôture pour une tentative interrompue ; `—` en cours. */
  terminee: string;
  score: string;
  plan: string;
};

export type VueAttestation = {
  /** Le `<title>` du document : le nom que propose « Enregistrer en PDF ». */
  nomDocument: string;
  /** La première phrase : ce que c'est, de quand, par qui, pour qui, et ne pas diffuser. */
  provenance: string;
  /** Ce que chaque feuille imprimée répète en tête. */
  enTeteRepete: string;
  titre: string;
  numero: number;
  /** « Édition n° 2, ouverte le 1er décembre 2026, close le 19 décembre 2026 à 18 h 00 ». */
  edition: string;
  empreinte: string;
  totaux: { libelle: string; valeur: string }[];
  tentatives: LigneTentativeAttestation[];
  rapports: string[];
  /** Le rapport final manquant d'une édition close ; `null` sinon. */
  rapportManquant: string | null;
  notes: string[];
};

const TIRET = '—';

const LIBELLES_PLAN: Readonly<Record<NaturePlan, string>> = {
  reussite: 'Réussite',
  consolidation: 'Consolidation',
};

/** « 1er décembre 2026 à 18 h 00 » : l'année toujours, l'heure de Paris. */
function instantLong(ms: number): string {
  return `${dateDuMail(new Date(ms))} à ${heureParis(ms)}`;
}

function phraseEdition(a: AttestationALEcran): string {
  const e = a.edition;
  const morceaux = [`Édition n° ${String(e.numero)}`];
  if (e.ouverteLeMs !== null) morceaux.push(`ouverte le ${dateDuMail(new Date(e.ouverteLeMs))}`);
  if (e.statut === 'close') {
    morceaux.push(e.closeLeMs === null ? 'close' : `close le ${instantLong(e.closeLeMs)}`);
  } else {
    morceaux.push(`encore ouverte le ${instantLong(a.genereLeMs)}`);
  }
  return morceaux.join(', ');
}

function phraseEmpreinte(a: AttestationALEcran): string {
  const empreinte = a.edition.empreinte ?? 'non lisible';
  const differentes = a.passationsEmpreinteDifferente;
  const verification = a.empreinteVerifiee
    ? 'contenu vérifié : identique à celui de l’ouverture'
    : differentes > 0
      ? `vérification en échec : ${pluriel(differentes, 'tentative porte', 'tentatives portent')} une autre empreinte`
      : 'vérification en échec : le contenu de l’édition ne redonne plus l’empreinte de l’ouverture';
  return `Empreinte ${empreinte} — ${verification}`;
}

function texteTaux(t: Taux): string {
  return t.pourcentage === null ? TIRET : `${String(t.reussis)} sur ${String(t.sur)}, ${pourcentageDuMail(t.pourcentage)}`;
}

function totaux(a: AttestationALEcran): VueAttestation['totaux'] {
  const c = a.compteurs;
  const effectif = a.effectif.courant;
  return [
    { libelle: 'Tentatives terminées', valeur: String(c.tentativesTerminees) },
    {
      libelle: a.edition.statut === 'close' ? 'En cours à la clôture' : 'En cours',
      valeur: String(c.tentativesEnCours),
    },
    { libelle: 'Interrompues par la clôture', valeur: String(c.tentativesInterrompues) },
    { libelle: 'Plans de réussite', valeur: String(c.plansRemis.reussite) },
    { libelle: 'Plans de consolidation', valeur: String(c.plansRemis.consolidation) },
    {
      libelle: 'N’ont pas commencé',
      // Sans effectif lisible, le serveur ne donne rien : un tiret, pas un « 0 ».
      valeur:
        c.pasCommence === null || effectif === null
          ? TIRET
          : `${String(c.pasCommence)}, d’après l’effectif déclaré (${String(effectif)})`,
    },
    { libelle: 'Réussite au premier passage', valeur: texteTaux(a.taux.premierPassage) },
    { libelle: 'Réussite finale', valeur: texteTaux(a.taux.final) },
  ];
}

function tentative(p: AttestationALEcran['passations'][number]): LigneTentativeAttestation {
  const terminee = p.statut === 'terminee';
  const finMs = terminee ? p.termineLeMs : p.statut === 'interrompue' ? p.interrompueLeMs : null;
  return {
    salarie: p.nom,
    numero: p.numero,
    statut: LIBELLES_STATUT[p.statut],
    commencee: dateParisCourte(p.commenceLeMs),
    terminee: finMs === null ? TIRET : dateParisCourte(finMs),
    // Jamais « 0 % » pour une tentative interrompue ou en cours.
    score: terminee && p.pourcentage !== null ? pourcentageDuMail(p.pourcentage) : TIRET,
    plan: terminee && p.planRemis !== null ? LIBELLES_PLAN[p.planRemis] : TIRET,
  };
}

function rapport(r: AttestationALEcran['rapports'][number]): string {
  const jour = dateDuMail(new Date(`${r.jour}T12:00:00Z`));
  const quoi = r.moment === 'cloture' ? `De clôture, ${jour}` : `Hebdomadaire, lundi ${jour}`;
  let etat: string;
  switch (r.statut) {
    case 'envoye':
      etat = r.envoyeLeMs === null ? 'envoyé' : `envoyé le ${instantLong(r.envoyeLeMs)}`;
      break;
    case 'echec':
      etat = 'en échec';
      break;
    case 'caduc':
      etat = 'sans objet';
      break;
    case 'aEnvoyer':
    case 'enCours':
      etat = 'pas encore parti';
      break;
  }
  const refuses = r.destinatairesRefuses;
  if (refuses.length > 0) {
    const codes = [...new Set(refuses.flatMap(({ codeSmtp }) => (codeSmtp === null ? [] : [String(codeSmtp)])))];
    const qui = refuses.length === 1 ? 'une adresse' : `${String(refuses.length)} adresses`;
    etat += `, refusé pour ${qui}${codes.length > 0 ? ` (code ${codes.join(', ')})` : ''}`;
  }
  return `${quoi} : ${etat}`;
}

function rapportManquant(a: AttestationALEcran): string | null {
  if (a.edition.statut !== 'close') return null;
  if (!a.rapportFinal.aProduire && a.rapportClotureEnEchec === null) return null;
  const motif = a.rapportClotureEnEchec ? ` Motif : ${a.rapportClotureEnEchec.motif}` : '';
  return `Le rapport de clôture n’a pas été produit.${motif}`;
}

export function vueAttestation(a: AttestationALEcran): VueAttestation {
  const e = a.edition;
  const titre = e.titre.trim() || 'Questionnaire sans titre';
  const numero = String(e.numero);
  return {
    nomDocument: nomDePiece(e.titre, e.numero, a.genereLeMs, 'attestation'),
    provenance:
      `Attestation nominative du questionnaire de conformité « ${titre} », édition n° ${numero}, ` +
      `générée le ${instantDeProvenance(a.genereLeMs)} par ${a.generePar}. ` +
      'Document confidentiel, destiné à l’équipe qualité de Médéré et aux organismes de contrôle habilités. ' +
      'Ne pas diffuser.',
    enTeteRepete: `${titre} · édition n° ${numero} · générée le ${jourParisCourt(a.genereLeMs)} · nominatif, confidentiel`,
    titre,
    numero: e.numero,
    edition: phraseEdition(a),
    empreinte: phraseEmpreinte(a),
    totaux: totaux(a),
    tentatives: a.passations.map(tentative),
    rapports: a.rapports.map(rapport),
    rapportManquant: rapportManquant(a),
    notes: [...a.notes],
  };
}

/**
 * Une chaîne CSS sûre pour `content` : guillemets et barres échappés, retours
 * à la ligne en espaces, et **`<` codé**, pour que le texte écrit dans le
 * `<style>` de la page ne puisse pas le refermer — un titre de questionnaire
 * est une saisie.
 */
export function chaineCss(texte: string): string {
  const echappee = texte
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n\u2028\u2029]+/g, ' ')
    .replace(/</g, '\\3C ');
  return `"${echappee}"`;
}
