'use client';

import { useMemo, useRef } from 'react';
import Link from 'next/link';
import type { Route } from 'next';

import { Pagination } from '@/composants/admin/Pagination';
import { AucunResultat, ChampDeRecherche } from '@/composants/admin/Recherche';
import { FormeFormation, Jauge } from '@/composants/ds/parcours';
import { Carte, Meta, Onglets, Selecteur, TitreSection } from '@/composants/ds/primitives';
import { identiteVisuelle } from '@/lib/formations/identite';
import type { Formation } from '@/lib/formations/lecture';
import { ID_FORMATION_TRANSVERSE, PUBLIC_FORMATION_TRANSVERSE } from '@/lib/formations/transverse';
import { useIntentionDeNavigation } from '@/lib/navigation/intention';
import { usePagesEnMemoire } from '@/lib/navigation/pages-en-memoire';
import { entierBorne, useParametresUrl } from '@/lib/navigation/parametres-url';
import { stadeDe, type AvancementFormation, type Stade } from '@/lib/serie/maitrise';
import { rechercheActive, rechercher } from '@/lib/texte';

/** Dix et non vingt : cette liste est une section de l'accueil, pas un écran. */
const PAR_PAGE = 10;

const DEFAUTS = { q: '', avancement: 'toutes', public: 'tous', page: '1' };

const STADES: { valeur: Stade | 'toutes'; libelle: string }[] = [
  { valeur: 'toutes', libelle: 'Toutes' },
  { valeur: 'pasCommencee', libelle: 'Pas commencées' },
  { valeur: 'enCours', libelle: 'En cours' },
  { valeur: 'maitrisee', libelle: 'Maîtrisées' },
];

/** Ce que la carte affiche comme publics, et donc ce que la recherche y trouve. */
const publicsDe = (formation: Formation): readonly string[] =>
  formation.id === ID_FORMATION_TRANSVERSE ? [PUBLIC_FORMATION_TRANSVERSE] : formation.cibles;

/**
 * « Avancement par formation », sur l'accueil.
 *
 * Tout est déjà en mémoire : chercher, filtrer ou tourner une page ne lit rien.
 * L'ordre est celui reçu, les moins avancées d'abord.
 */
export function AvancementFormations({ avancements }: { avancements: readonly AvancementFormation[] }) {
  const intention = useIntentionDeNavigation();
  const { valeurs, definir, chaine } = useParametresUrl(DEFAUTS);
  const champ = useRef<HTMLInputElement>(null);

  const publics = useMemo(
    () =>
      [...new Set(avancements.flatMap(({ formation }) => formation.cibles))].sort((a, b) =>
        a.localeCompare(b, 'fr'),
      ),
    [avancements],
  );

  /* Une valeur que l'écran ne propose pas — une adresse ancienne ou modifiée à
     la main — vaut « tout » : la liste ne se vide pas sous un filtre invisible. */
  const stade = STADES.find(({ valeur }) => valeur === valeurs.avancement)?.valeur ?? 'toutes';
  const cible = publics.includes(valeurs.public) ? valeurs.public : DEFAUTS.public;
  const recherche = valeurs.q;

  const trouvees = useMemo(() => {
    const filtrees = avancements.filter(
      (avancement) =>
        (stade === 'toutes' || stadeDe(avancement) === stade) &&
        // « Commune à tous les publics » : la transverse répond à chacun d'eux.
        (cible === DEFAUTS.public ||
          avancement.formation.id === ID_FORMATION_TRANSVERSE ||
          avancement.formation.cibles.includes(cible)),
    );
    return rechercher(filtrees, recherche, ({ formation }) => [formation.nom, ...publicsDe(formation)]);
  }, [avancements, stade, cible, recherche]);

  const { page, visibles, region, tourner } = usePagesEnMemoire(
    trouvees,
    entierBorne(valeurs.page, 1, 1),
    (suivante) => definir({ page: String(suivante) }),
    PAR_PAGE,
  );

  const choisirStade = (valeur: string) => definir({ avancement: valeur, page: '1' });

  return (
    <div>
      <TitreSection
        indice={`${avancements.length} formation${avancements.length > 1 ? 's' : ''} ${avancements.length > 1 ? 'ont' : 'a'} au moins une question`}
      >
        Avancement par formation
      </TitreSection>

      <div className="avancement-filtres">
        <ChampDeRecherche
          valeur={recherche}
          onChange={(q) => definir({ q, page: '1' })}
          libelle="Chercher une formation"
          exemple="Nom ou public"
          champ={champ}
          style={{ flex: '1 1 220px', minWidth: 0 }}
        />
        <Selecteur
          libelle="Filtrer par public"
          value={cible}
          onChange={(valeur) => definir({ public: valeur, page: '1' })}
          options={[
            { valeur: DEFAUTS.public, libelle: 'Tous les publics' },
            ...publics.map((nom) => ({ valeur: nom, libelle: nom })),
          ]}
          style={{ flex: '1 1 200px', minWidth: 0 }}
        />
        {/* Le même filtre sous deux formes : quatre onglets ne tiennent pas sur
            une ligne de téléphone. La feuille de style n'en montre qu'une, et
            `display: none` retire l'autre du clavier et du lecteur d'écran. */}
        <div className="avancement-stade-onglets">
          <Onglets
            libelle="Filtrer par avancement"
            items={STADES}
            valeur={stade}
            onChange={choisirStade}
          />
        </div>
        <div className="avancement-stade-liste">
          <Selecteur
            libelle="Filtrer par avancement"
            value={stade}
            onChange={choisirStade}
            options={STADES.map(({ valeur, libelle }) => ({
              valeur,
              libelle: valeur === 'toutes' ? 'Tous les avancements' : libelle,
            }))}
          />
        </div>
      </div>

      {trouvees.length === 0 && (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <AucunResultat
            recherche={recherche}
            champ={champ}
            titre={
              rechercheActive(recherche)
                ? `Aucune formation pour « ${recherche.trim()} »`
                : 'Aucune formation ne correspond à ces filtres'
            }
            texte="Essayez un autre mot, un autre public ou un autre avancement."
            bouton="Tout effacer"
            onEffacer={() => definir(DEFAUTS)}
          />
        </div>
      )}

      <div
        ref={region}
        className="liste-paginee avancement-liste"
        role="region"
        aria-label={`Formations, page ${page}`}
        tabIndex={-1}
      >
        {visibles.map(({ formation, maitrise: part }) => {
          const identite = identiteVisuelle(formation);
          const carte = (
            <Carte
              key={formation.id}
              rayon="var(--radius-lg)"
              rembourrage="16px var(--avancement-marge)"
              elevation="petite"
              className="ligne-formation"
            >
              <span className="avancement-icone">
                <FormeFormation fichier={identite.fichier} taille={30} />
              </span>
              <span className="avancement-corps">
                <span className="avancement-titre">{formation.nom}</span>
                <Meta style={{ display: 'block', fontSize: 12 }}>
                  {publicsDe(formation).join(', ') || 'Public non précisé'}
                </Meta>
                <span className="avancement-suite">
                  <span className="avancement-jauge">
                    <Jauge valeur={part.pourcentage} ton={identite.couleur} hauteur={5} />
                  </span>
                  <span className="avancement-part">{part.pourcentage} %</span>
                  <Meta className="avancement-compte" style={{ fontSize: 12 }}>
                    {part.total} question{part.total > 1 ? 's' : ''}
                  </Meta>
                </span>
              </span>
            </Carte>
          );

          /*
           * **Une carte mène à la page de son sujet.** L'avancement reste par
           * formation — c'est ce que les états mesurent —, seule la page de
           * destination regroupe. Une fiche sans sujet, la transverse
           * comprise, n'a pas de page : sa carte reste inerte.
           *
           * Un vrai lien, mais **sans préchargement à l'affichage** : dix
           * cartes feraient dix requêtes à chaque ouverture de l'écran le plus
           * visité. On précharge au premier signe d'intention, comme les
           * listes du back-office ; le clic n'attend pas pour autant.
           *
           * L'adresse emporte la vue quittée, pour que le retour la retrouve.
           */
          if (!formation.sujetId) return carte;
          const route =
            `/sujet/${formation.sujetId}${chaine ? `?retour=${encodeURIComponent(chaine)}` : ''}` as Route;
          return (
            <Link
              key={formation.id}
              href={route}
              prefetch={false}
              className="ligne-lien"
              {...intention(route)}
            >
              {carte}
            </Link>
          );
        })}
      </div>

      <Pagination
        page={page}
        total={trouvees.length}
        parPage={PAR_PAGE}
        nom="formations"
        onPage={tourner}
      />
    </div>
  );
}
