import 'server-only';

import { Timestamp } from 'firebase-admin/firestore';

import { DOCUMENT_ANNUAIRE } from '@/lib/airtable/annuaire';
import type { AnnuaireCommerciaux } from '@/lib/airtable/commerciaux';
import { firestoreAdmin } from '@/lib/firebase/admin';

/**
 * Le miroir de l'annuaire existe, mais on n'en tire pas la liste des membres :
 * `membres` manque, n'est pas un tableau, est vide (la synchronisation n'en
 * écrit jamais), ou l'un des membres n'a pas d'adresse. C'est une panne, pas un annuaire vide : le normaliser en `[]`
 * retirerait le claim `commercial` à tout le monde, et vider les statistiques.
 */
export class ErreurAnnuaireIllisible extends Error {
  constructor(detail: string) {
    super(
      `Le miroir de l'annuaire des commerciaux est illisible (${detail}). ` +
        "Relancez la synchronisation depuis l'écran Formations.",
    );
    this.name = 'ErreurAnnuaireIllisible';
  }
}

/**
 * Aucune synchronisation n'a encore écrit l'annuaire. Pour les statistiques
 * d'équipe, qui n'ont alors aucune population à suivre, c'est une erreur ; pour
 * la connexion, c'est un état normal (`lireAnnuaire` rend `null`).
 */
export class ErreurAnnuaireAbsent extends Error {
  constructor() {
    super(
      "La liste des commerciaux n'a jamais été synchronisée depuis Airtable. " +
        "Lancez la synchronisation depuis l'écran Formations.",
    );
    this.name = 'ErreurAnnuaireAbsent';
  }
}

/**
 * Lecture serveur de l'annuaire des commerciaux : le miroir écrit par la
 * synchronisation quotidienne.
 *
 * Rend `null` tant qu'aucune synchronisation n'a eu lieu. La date est en
 * millisecondes : un `Timestamp` ne traverse pas la frontière serveur-client.
 *
 * Un document qui existe sans être lisible lève `ErreurAnnuaireIllisible` : on
 * ne rend jamais une liste vide à la place d'un miroir cassé.
 */
export async function lireAnnuaire(): Promise<(AnnuaireCommerciaux & { syncLeMs: number }) | null> {
  const document = await firestoreAdmin().doc(DOCUMENT_ANNUAIRE).get();
  if (!document.exists) return null;

  const syncLe = document.get('syncLe');
  const membres = document.get('membres');
  const ecartees = document.get('ecartees');

  if (!Array.isArray(membres)) throw new ErreurAnnuaireIllisible('la liste des membres est absente');
  // La synchronisation refuse d'écrire zéro membre : un tableau vide ne vient que d'une altération.
  if (membres.length === 0) throw new ErreurAnnuaireIllisible('la liste des membres est vide');
  for (const [rang, membre] of membres.entries()) {
    const email = (membre as { email?: unknown } | null)?.email;
    if (typeof email !== 'string' || email.trim() === '') {
      throw new ErreurAnnuaireIllisible(`le membre n° ${rang + 1} n'a pas d'adresse`);
    }
  }

  return {
    membres: membres as AnnuaireCommerciaux['membres'],
    ecartees: Array.isArray(ecartees) ? (ecartees as AnnuaireCommerciaux['ecartees']) : [],
    syncLeMs: syncLe instanceof Timestamp ? syncLe.toMillis() : 0,
  };
}

/** Un membre, tel que l'écran Formations le reçoit : joignable ou non, jamais l'identifiant. */
export type MembrePourEcran = {
  airtableId: string;
  email: string;
  nom: string;
  /** Absent tant que le miroir n'a pas été réécrit depuis l'ajout du champ : on ne sait pas. */
  joignable?: boolean;
};

export type AnnuairePourEcran = {
  membres: MembrePourEcran[];
  ecartees: AnnuaireCommerciaux['ecartees'];
  syncLeMs: number;
};

/**
 * L'annuaire destiné au navigateur. Ce qu'une page remet à un composant client
 * part dans la réponse, affiché ou non : l'identifiant Slack s'arrête ici, et
 * chaque champ qui sort est nommé.
 */
export async function lireAnnuairePourEcran(): Promise<AnnuairePourEcran | null> {
  const annuaire = await lireAnnuaire();
  if (annuaire === null) return null;

  return {
    membres: annuaire.membres.map(({ airtableId, email, nom, slack }) => ({
      airtableId,
      email,
      nom,
      ...(slack === undefined ? {} : { joignable: slack !== null }),
    })),
    ecartees: annuaire.ecartees,
    syncLeMs: annuaire.syncLeMs,
  };
}
