'use client';

import { Suspense, use } from 'react';

import { FrontiereDeBloc } from '@/composants/admin/FrontiereDeBloc';
import { Groupe, Ligne } from '@/composants/admin/ListeEcartes';
import { Confirmation, EtatErreur } from '@/composants/ds/etats';
import { Carte, Meta } from '@/composants/ds/primitives';
import type { LigneEcartee, MotifEcart } from '@/lib/airtable/commerciaux';
import type { AnnuairePourEcran } from '@/lib/serveur/annuaire';

/**
 * L'annuaire des commerciaux, sur l'écran Formations : qui est retenu, qui est
 * écarté et pourquoi, qui n'a pas d'identifiant Slack.
 *
 * La liste vient du **miroir** que la synchronisation écrit — lu côté serveur,
 * donc présente au rechargement. Le compte rendu d'une synchronisation lancée
 * depuis l'écran s'y ajoute, le temps que la page relise le miroir.
 */

/**
 * Ce que la route rend pour l'annuaire : un rapport, une erreur, ou « ignorée »
 * quand les formations l'ont été. Forme de `RapportAnnuaire`, recopiée ici :
 * ce module-là est réservé au serveur.
 */
export type SortieAnnuaire =
  | { luesAirtable: number; membres: number; ecartees: LigneEcartee[] }
  | { erreur: string }
  | { ignoree: true; motif: string };

export type AnnuaireLu = AnnuairePourEcran;

const MOTIFS_ECART: Record<MotifEcart, string> = {
  sansAdresse: 'sans adresse',
  horsDomaine: 'hors domaine',
  adresseInvalide: 'adresse invalide',
  doublon: 'doublon',
};

const pluriel = (nombre: number) => (nombre > 1 ? 's' : '');

function CompteRendu({ sortie }: { sortie: SortieAnnuaire }) {
  if ('ignoree' in sortie) return null;

  // Une panne de l'annuaire se dit ici, à côté des formations : elle ne les
  // empêche pas de s'afficher.
  if ('erreur' in sortie) {
    return <EtatErreur titre="Annuaire des commerciaux non synchronisé" texte={sortie.erreur} />;
  }

  return (
    <Confirmation>
      Annuaire des commerciaux : {sortie.luesAirtable} ligne{pluriel(sortie.luesAirtable)} lue
      {pluriel(sortie.luesAirtable)} · {sortie.membres} membre{pluriel(sortie.membres)} retenu
      {pluriel(sortie.membres)}
      {sortie.ecartees.length > 0
        ? ` · ${sortie.ecartees.length} écartée${pluriel(sortie.ecartees.length)}`
        : ''}
    </Confirmation>
  );
}

function ListeCommerciaux({ promesse }: { promesse: Promise<AnnuaireLu | null> }) {
  const annuaire = use(promesse);

  if (!annuaire) {
    return (
      <Carte rembourrage="24px 26px">
        <Meta>La liste des commerciaux n&apos;a jamais été synchronisée.</Meta>
      </Carte>
    );
  }

  const { membres, ecartees } = annuaire;
  // `false` seulement : un miroir antérieur au champ ne dit rien, et l'écran non plus.
  const sansSlack = membres.filter((membre) => membre.joignable === false);

  return (
    <Carte rembourrage="24px 26px">
      <Groupe
        titre={`${membres.length} commercia${membres.length > 1 ? 'ux' : 'l'} retenu${pluriel(membres.length)}`}
        aide="Lus dans Airtable à la dernière synchronisation."
        montres={membres.length}
        total={membres.length}
      >
        {membres.map((membre) => (
          <Ligne key={membre.airtableId} titre={membre.nom.trim() || 'Sans nom'} detail={membre.email} />
        ))}
      </Groupe>

      {ecartees.length > 0 && (
        <Groupe
          titre={`${ecartees.length} commercia${ecartees.length > 1 ? 'ux' : 'l'} actif${pluriel(ecartees.length)} écarté${pluriel(ecartees.length)}`}
          aide="Corrigez la ligne dans Airtable, puis relancez la synchronisation."
          montres={ecartees.length}
          total={ecartees.length}
        >
          {ecartees.map((ligne) => (
            <Ligne
              key={ligne.airtableId}
              titre={ligne.nom.trim() || 'Ligne sans nom'}
              identifiant={ligne.airtableId}
              detail={MOTIFS_ECART[ligne.motif]}
            />
          ))}
        </Groupe>
      )}

      {sansSlack.length > 0 && (
        <Groupe
          titre={`${sansSlack.length} commercia${sansSlack.length > 1 ? 'ux' : 'l'} sans identifiant Slack`}
          aide="Le champ est vide dans Airtable."
          montres={sansSlack.length}
          total={sansSlack.length}
        >
          {sansSlack.map((membre) => (
            <Ligne key={membre.airtableId} titre={membre.nom.trim() || 'Sans nom'} detail={membre.email} />
          ))}
        </Groupe>
      )}
    </Carte>
  );
}

export function AnnuaireCommerciauxEcran({
  annuaire,
  sortie,
}: {
  /** Le miroir, lu côté serveur ; `null` tant qu'aucune synchronisation n'a eu lieu. */
  annuaire: Promise<AnnuaireLu | null>;
  /** Le rapport de la synchronisation qu'on vient de lancer, s'il y en a une. */
  sortie?: SortieAnnuaire;
}) {
  return (
    <>
      {sortie && <CompteRendu sortie={sortie} />}
      <FrontiereDeBloc
        repli={
          <EtatErreur
            titre="Liste des commerciaux indisponible"
            texte="Le miroir des commerciaux n'a pas pu être lu. Rechargez la page pour le retrouver."
          />
        }
      >
        <Suspense fallback={null}>
          <ListeCommerciaux promesse={annuaire} />
        </Suspense>
      </FrontiereDeBloc>
    </>
  );
}
