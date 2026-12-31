'use client';

import { Suspense, use, useEffect, useMemo, useRef, useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';

import {
  Bouton,
  Carte,
  EtiquetteStatut,
  Meta,
  Onglets,
  TitrePage,
} from '@/composants/ds/primitives';
import { Confirmation, EtatErreur, EtatVide, Squelettes } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import {
  chargerDernierRapport,
  chargerNomsDeFormations,
  chargerPageFormations,
  chargerToutesLesFormations,
  compterFormations,
  type FiltreFormations,
  identiteVisuelle,
  type Formation,
  type RapportSynchronisation,
} from '@/lib/formations/depot';
import {
  compterBrouillonsParFormation,
  compterServiesParFormation,
} from '@/lib/questions/depot';
import { echecDeLecture, type EchecDeLecture } from '@/lib/firebase/erreurs';
import { entierBorne, useParametresUrl } from '@/lib/navigation/parametres-url';
import { useDebutDeListe } from '@/lib/navigation/pages-en-memoire';
import type { Repere } from '@/lib/firebase/page-numerotee';
import { PAR_PAGE, pageExistante } from '@/lib/pagination';
import { rechercheActive, rechercher } from '@/lib/texte';
import { Pagination } from '@/composants/admin/Pagination';
import { AucunResultat, ChampDeRecherche } from '@/composants/admin/Recherche';
import { FrontiereDeBloc } from '@/composants/admin/FrontiereDeBloc';
import { PresentationSujet } from '@/composants/admin/PresentationSujet';
import {
  chargerNomsDeSujets,
  chargerPresentations,
  type Presentation,
} from '@/lib/sujets/depot';
import { Collage } from '@/composants/session/Collage';
import {
  AnnuaireCommerciauxEcran,
  type AnnuaireLu,
  type SortieAnnuaire,
} from '@/composants/admin/AnnuaireCommerciaux';
import { Groupe, Ligne } from '@/composants/admin/ListeEcartes';
import { Picto } from '@/composants/ds/Picto';
import {
  ID_FORMATION_TRANSVERSE,
  NOM_FORMATION_TRANSVERSE,
  ORIGINE_FORMATION_TRANSVERSE,
  PUBLIC_FORMATION_TRANSVERSE,
} from '@/lib/formations/transverse';

/**
 * 11 · Formations.
 *
 * **Écran en lecture seule.** Le référentiel appartient à Airtable ; rien ne
 * se crée ni ne se corrige ici. Une formation fausse se corrige dans Airtable,
 * puis se resynchronise. Le seul geste possible sur cet écran est de
 * déclencher cette synchronisation.
 */

/**
 * Réponse de la route de synchronisation. Elle porte le détail complet, là
 * où le document Firestore relu au chargement borne ses listes.
 */
type Rapport = {
  luesAirtable: number;
  creees: number;
  misesAJour: number;
  desactivees: number;
  rejetees: number;
  rejets?: RapportSynchronisation['rejets'];
  statutsInconnus?: string[];
  statutsAbsentsNombre?: number;
  statutsAbsents?: string[];
  ignoree?: boolean;
  motif?: string;
};

/** Réponse de la route : le rapport des formations, celui de l'annuaire, ou l'erreur des formations. */
type ReponseSynchronisation = {
  formations?: Rapport;
  commerciaux?: SortieAnnuaire;
  erreur?: string;
};

/**
 * Ce qu'Airtable a renvoyé mais qui n'est pas au catalogue.
 *
 * Trois causes distinctes, à ne pas mélanger : un enregistrement rejeté
 * n'existe pas en base, une formation sans statut y est mais hors catalogue,
 * un statut non reconnu vaut hors catalogue par défaut. Les trois se
 * corrigent dans Airtable, et aucune ne se voit ailleurs qu'ici.
 */
type Ecarts = {
  rejetees: number;
  rejets: RapportSynchronisation['rejets'];
  statutsInconnus: string[];
  statutsAbsentsNombre: number;
  statutsAbsents: string[];
};

function ecartsDe(rapport: {
  rejetees: number;
  rejets?: RapportSynchronisation['rejets'];
  statutsInconnus?: string[];
  statutsAbsentsNombre?: number;
  statutsAbsents?: string[];
}): Ecarts {
  return {
    rejetees: rapport.rejetees,
    rejets: rapport.rejets ?? [],
    statutsInconnus: rapport.statutsInconnus ?? [],
    statutsAbsentsNombre: rapport.statutsAbsentsNombre ?? 0,
    statutsAbsents: rapport.statutsAbsents ?? [],
  };
}

const SANS_FORMATION: Formation[] = [];

/**
 * L'état de la liste vit dans l'URL, comme celui de la banque : on revient
 * d'une recherche sans la refaire, et un lien désigne une vue précise.
 */
const DEFAUTS = {
  q: '',
  filtre: 'actives',
  page: '1',
};

const ONGLETS = [
  { valeur: 'actives' as const, libelle: 'Au catalogue' },
  { valeur: 'inactives' as const, libelle: 'Hors catalogue' },
  { valeur: 'toutes' as const, libelle: 'Toutes' },
];

/**
 * Ce qu'Airtable a renvoyé et qui n'est pas arrivé au catalogue.
 *
 * Le compte rendu annonçait « 1 rejetée » sans dire laquelle. Un problème
 * signalé sans sa cause n'est pas signalé, il est seulement inquiétant : le
 * détail existait déjà en base, il manquait à l'écran.
 *
 * Trois listes plutôt qu'une, parce que le geste de correction diffère. Un
 * rejet demande de remplir un champ manquant, un statut vide demande de
 * choisir « Active » ou non, un statut non reconnu demande de corriger une
 * valeur. Les fondre ensemble ferait chercher trois fois.
 */
function Ecartes({ ecarts }: { ecarts: Ecarts }) {
  /*
   * Le document Firestore d'une formation porte son identifiant Airtable :
   * une formation sans statut est en base, on peut donc la nommer. Un
   * enregistrement rejeté, lui, n'y est jamais entré. Les noms se lisent à
   * part : la liste, elle, n'en a qu'une page.
   */
  const [noms, setNoms] = useState<Map<string, string>>(new Map());
  const clefANommer = ecarts.statutsAbsents.join(',');

  useEffect(() => {
    if (clefANommer === '') return;
    let vivant = true;
    chargerNomsDeFormations(clefANommer.split(',')).then(
      (lus) => {
        if (vivant) setNoms(lus);
      },
      (panne: unknown) => {
        console.error('Noms des formations sans statut indisponibles', panne);
      },
    );
    return () => {
      vivant = false;
    };
  }, [clefANommer]);

  const rien =
    ecarts.rejetees === 0 &&
    ecarts.statutsAbsentsNombre === 0 &&
    ecarts.statutsInconnus.length === 0;

  if (rien) return null;

  const pluriel = (nombre: number) => (nombre > 1 ? 's' : '');

  return (
    <Carte rembourrage="24px 26px">
      <div style={{ display: 'flex', gap: 'var(--space-5)', alignItems: 'flex-start' }}>
        <span
          style={{
            width: 44,
            height: 44,
            flex: 'none',
            borderRadius: 999,
            background: 'var(--surface-page)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icone nom="alert" taille={22} couleur="var(--neutral-70)" />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span
            style={{
              display: 'block',
              fontFamily: 'var(--font-display)',
              fontSize: 22,
              lineHeight: 1.2,
              color: 'var(--text-heading)',
            }}
          >
            Écarté du catalogue à la dernière synchronisation
          </span>
          <p
            style={{
              margin: '8px 0 0',
              fontSize: 'var(--body-sm-size)',
              lineHeight: 1.55,
              color: 'var(--neutral-70)',
              textWrap: 'pretty',
            }}
          >
            {"Ces enregistrements ne sont pas proposés aux commerciaux. Corrigez-les dans Airtable, puis relancez la synchronisation : ils reviendront d'eux-mêmes."}
          </p>

          {ecarts.rejetees > 0 && (
            <Groupe
              titre={`${ecarts.rejetees} enregistrement${pluriel(ecarts.rejetees)} rejeté${pluriel(ecarts.rejetees)}`}
              aide="Un champ obligatoire manque : ces enregistrements ne sont pas entrés en base."
              montres={ecarts.rejets.length}
              total={ecarts.rejetees}
            >
              {ecarts.rejets.map((rejet) => (
                <Ligne
                  key={rejet.airtableId}
                  titre={rejet.nom.trim() || 'Enregistrement sans nom'}
                  identifiant={rejet.airtableId}
                  detail={rejet.raisons.join(' · ')}
                />
              ))}
            </Groupe>
          )}

          {ecarts.statutsAbsentsNombre > 0 && (
            <Groupe
              titre={`${ecarts.statutsAbsentsNombre} formation${pluriel(ecarts.statutsAbsentsNombre)} sans statut`}
              aide="La case « Statut » est vide dans Airtable, et tout ce qui n'est pas « Active » reste hors catalogue."
              montres={ecarts.statutsAbsents.length}
              total={ecarts.statutsAbsentsNombre}
            >
              {ecarts.statutsAbsents.map((airtableId) => (
                <Ligne
                  key={airtableId}
                  titre={noms.get(airtableId) || 'Formation sans nom'}
                  identifiant={airtableId}
                />
              ))}
            </Groupe>
          )}

          {ecarts.statutsInconnus.length > 0 && (
            <Groupe
              titre={`${ecarts.statutsInconnus.length} statut${pluriel(ecarts.statutsInconnus.length)} non reconnu${pluriel(ecarts.statutsInconnus.length)}`}
              aide="Ces valeurs ne figurent pas au contrat : les formations qui les portent restent hors catalogue."
              montres={ecarts.statutsInconnus.length}
              total={ecarts.statutsInconnus.length}
            >
              {ecarts.statutsInconnus.map((statut) => (
                <Ligne
                  key={statut}
                  titre={statut}
                  detail="Valeur attendue : « Active », ou une autre valeur du contrat."
                />
              ))}
            </Groupe>
          )}
        </div>
      </div>
    </Carte>
  );
}

/** Le chiffre « maîtrise équipe » d'une carte, quand la lecture serveur arrive. */
function MaitriseEquipe({
  promesse,
  formationId,
}: {
  promesse: Promise<Record<string, number>>;
  formationId: string;
}) {
  const pourcentage = use(promesse)[formationId];
  if (pourcentage === undefined) return null;
  return (
    <span>
      <span
        style={{
          display: 'block',
          fontFamily: 'var(--font-display)',
          fontSize: 24,
          lineHeight: 1,
          color: 'var(--text-heading)',
        }}
      >
        {pourcentage} %
      </span>
      <Meta style={{ fontSize: 12 }}>maîtrise équipe</Meta>
    </span>
  );
}

/** Ne rend rien : lit la promesse pour que son échec, s'il y en a un, se dise une fois. */
function SondeMaitriseEquipe({ promesse }: { promesse: Promise<Record<string, number>> }) {
  use(promesse);
  return null;
}

export function EcranFormations({
  maitriseEquipe,
  annuaire,
}: {
  /** Le miroir des commerciaux, lu côté serveur ; `null` tant qu'aucune synchronisation n'a eu lieu. */
  annuaire: Promise<AnnuaireLu | null>;
  /** Maîtrise d'équipe par formation, en pourcentage. Absente : aucun commercial, ou aucune question. */
  maitriseEquipe: Promise<Record<string, number>>;
}) {
  const routeur = useRouter();
  /**
   * Ce qui est chargé, et ce que cela décrit. Une liste dont la clé n'est plus
   * celle du filtre ne s'affiche pas ; une autre page reste à l'écran le temps
   * que la nouvelle arrive.
   */
  const [chargee, setChargee] = useState<{
    cle: string;
    /** `null` en recherche : tout l'ensemble filtré est là. */
    page: number | null;
    version: number;
    formations: Formation[];
  }>();
  /** Totaux exacts, obtenus par agrégat sans lire les documents. */
  const [total, setTotal] = useState(0);
  const [totalActives, setTotalActives] = useState(0);
  const [compte, setCompte] = useState<{ filtre: string; total: number }>();
  /** Le total du filtre, partagé entre l'écran et la lecture d'une page. */
  const comptage = useRef<Promise<number | null>>(Promise.resolve(null));
  /** Des documents dont on connaît le rang : voir `plan-de-page.ts`. */
  const reperes = useRef<{ cle: string; connus: Repere[] }>({ cle: '', connus: [] });
  const champ = useRef<HTMLInputElement>(null);
  const [rechargements, setRechargements] = useState(0);
  const [erreur, setErreur] = useState<EchecDeLecture>();
  const { valeurs, definir } = useParametresUrl(DEFAUTS);
  const recherche = valeurs.q;
  const filtre = valeurs.filtre as 'actives' | 'inactives' | 'toutes';
  const pageDemandee = entierBorne(valeurs.page, 1, 1);

  /** Chercher ou changer de filtre repose la question : on repart de la première page. */
  const filtrer = (modifications: Partial<typeof DEFAUTS>) =>
    definir({ ...modifications, page: '1' });

  const [synchronisation, setSynchronisation] = useState(false);
  const [rapport, setRapport] = useState<Rapport>();
  const [sortieAnnuaire, setSortieAnnuaire] = useState<SortieAnnuaire>();
  const [ecarts, setEcarts] = useState<Ecarts>();
  const [erreurSync, setErreurSync] = useState<string>();

  /*
   * **Ce que la banque dit de chaque formation.**
   *
   * Deux chiffres, et un seul des trois que la maquette dessine. Le nombre de
   * questions servies et le nombre de brouillons se calculent ; la « maîtrise
   * équipe », non — elle demanderait les scores de chacun, que les règles
   * ferment sans exception administrateur. Voir `docs/design-imports.md`.
   *
   * Vides tant qu'ils ne sont pas arrivés : un compteur qu'on ne sait pas
   * calculer ne s'affiche pas, ni en zéro ni en tiret.
   */
  const [servies, setServies] = useState<Map<string, number>>(new Map());
  const [brouillons, setBrouillons] = useState<Map<string, number>>(new Map());
  const [brouillonsTotal, setBrouillonsTotal] = useState<number | null>(null);
  const [nomsSujets, setNomsSujets] = useState<Map<string, string>>(new Map());
  const [presentations, setPresentations] = useState<Map<string, Presentation>>(new Map());
  /** Sujets déjà lus, présentation trouvée ou non : on ne les redemande pas. */
  const [sujetsLus, setSujetsLus] = useState<Set<string>>(new Set());

  /** Tout relire. Les rangs connus ne valent plus rien après une synchronisation. */
  function charger() {
    reperes.current = { cle: '', connus: [] };
    setRechargements((precedents) => precedents + 1);
  }

  /** Une recherche porte sur l'ensemble filtré, pas sur la page affichée. */
  const enRecherche = rechercheActive(recherche);

  const cleListe = `${filtre}|${enRecherche}`;

  /*
   * Les compteurs partent avec la liste, pas devant elle : ils se posent dès
   * qu'ils arrivent, sans retarder les lignes. Déclaré avant l'effet de la
   * liste, qui lit `comptage`.
   */
  useEffect(() => {
    let vivant = true;
    const poser = <T,>(promesse: Promise<T>, appliquer: (valeur: T) => void) =>
      promesse.then(
        (valeur) => {
          if (vivant) appliquer(valeur);
          return valeur;
        },
        (probleme) => {
          console.error('Compteur indisponible', probleme);
          return null;
        },
      );

    void poser(compterFormations('toutes'), setTotal);
    void poser(compterFormations('actives'), setTotalActives);
    comptage.current = poser(compterFormations(filtre as FiltreFormations), (combien) =>
      setCompte({ filtre, total: combien }),
    );

    return () => {
      vivant = false;
    };
  }, [filtre, rechargements]);

  // Le compte rendu est un complément, pas le contenu de l'écran : s'il
  // manque, les formations s'affichent quand même. Quand c'est la base
  // entière qui refuse, l'erreur de la lecture ci-dessous le dit déjà.
  useEffect(() => {
    let vivant = true;
    chargerDernierRapport().then(
      (releve) => {
        if (vivant && releve) setEcarts(ecartsDe(releve));
      },
      (probleme) => {
        console.error('Compte rendu de synchronisation illisible', probleme);
      },
    );
    return () => {
      vivant = false;
    };
  }, [rechargements]);

  // En recherche, changer de page ne relit rien : tout est déjà là.
  const pageALire = enRecherche ? null : pageDemandee;

  useEffect(() => {
    let vivant = true;

    async function lireListe() {
      setErreur(undefined);
      if (reperes.current.cle !== cleListe) reperes.current = { cle: cleListe, connus: [] };

      try {
        if (pageALire === null) {
          // Firestore ne cherche ni dans un nom ni dans une liste de cibles :
          // la recherche s'applique à l'ensemble que le filtre a réduit.
          const toutes = await chargerToutesLesFormations(filtre as FiltreFormations);
          if (!vivant) return;
          setChargee({ cle: cleListe, page: null, version: rechargements, formations: toutes });
          return;
        }

        // La première page n'attend pas le total. Les autres, si : une adresse
        // qui demande la page 900 lirait sans lui tout le référentiel.
        const totalConnu = pageALire === 1 ? null : await comptage.current;
        if (!vivant) return;
        if (totalConnu !== null) {
          const page = pageExistante(pageALire, totalConnu, PAR_PAGE);
          if (page !== pageALire) {
            definir({ page: String(page) });
            return;
          }
        }

        const lue = await chargerPageFormations(filtre as FiltreFormations, {
          page: pageALire,
          parPage: PAR_PAGE,
          total: totalConnu,
          reperes: reperes.current.connus,
        });
        if (!vivant) return;

        if (lue.formations.length === 0 && pageALire > 1) {
          // La liste a raccourci depuis le comptage : on recompte.
          const frais = await compterFormations(filtre as FiltreFormations);
          if (!vivant) return;
          comptage.current = Promise.resolve(frais);
          setCompte({ filtre, total: frais });
          definir({ page: String(Math.min(pageALire - 1, pageExistante(pageALire, frais, PAR_PAGE))) });
          return;
        }

        reperes.current.connus.push(...lue.reperes);
        setChargee({
          cle: cleListe,
          page: pageALire,
          version: rechargements,
          formations: lue.formations,
        });
      } catch (probleme) {
        if (!vivant) return;
        // Même raison qu'à la banque : une liste périmée sous un filtre en
        // échec se lit comme un filtre appliqué.
        setChargee(undefined);
        setErreur(echecDeLecture(probleme, 'le référentiel des formations'));
      }
    }

    void lireListe();
    return () => {
      vivant = false;
    };
    // `cleListe` résume le filtre et la recherche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleListe, pageALire, rechargements]);

  const aJour = chargee?.cle === cleListe ? chargee : undefined;
  const formations = aJour?.formations ?? SANS_FORMATION;
  const chargement = !aJour && !erreur;
  const enTransit =
    aJour !== undefined && (aJour.version !== rechargements || (!enRecherche && aJour.page !== pageDemandee));

  async function synchroniser() {
    setSynchronisation(true);
    setRapport(undefined);
    setSortieAnnuaire(undefined);
    setErreurSync(undefined);

    try {
      const reponse = await fetch('/api/airtable/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forcer: false }),
      });
      const corps = (await reponse.json()) as ReponseSynchronisation;

      // L'annuaire a son propre sort : il se dit même quand les formations échouent.
      setSortieAnnuaire(corps.commerciaux);

      // La page relit le miroir de l'annuaire : la liste affichée est celle
      // que la synchronisation vient d'écrire, pas celle d'avant. Y compris
      // quand les formations échouent : l'annuaire, lui, a été écrit.
      if (corps.commerciaux && 'membres' in corps.commerciaux) routeur.refresh();

      if (!reponse.ok || !corps.formations) {
        setErreurSync(corps.erreur ?? "La synchronisation n'a pas abouti.");
        return;
      }

      setRapport(corps.formations);
      // La réponse de la route n'est pas bornée : elle remplace un relevé
      // relu en base, qui l'est.
      if (!corps.formations.ignoree) setEcarts(ecartsDe(corps.formations));
      charger();
    } catch {
      setErreurSync(
        "La synchronisation n'a pas pu être lancée. Le référentiel n'a pas été modifié.",
      );
    } finally {
      setSynchronisation(false);
    }
  }

  /**
   * Le filtre « au catalogue » est déjà appliqué par Firestore. Il ne reste
   * ici que la recherche plein texte, que Firestore ne sait pas faire — ni
   * sous-chaîne, ni recherche dans une liste de cibles.
   */
  const filtrees = useMemo(
    () =>
      rechercher(formations, recherche, (formation) => [
        formation.nom,
        formation.numeroActionDpc,
        ...formation.cibles,
      ]),
    [formations, recherche],
  );

  const totalFiltre = compte?.filtre === filtre ? compte.total : null;
  const pageAffichee = enRecherche
    ? pageExistante(pageDemandee, filtrees.length, PAR_PAGE)
    : (aJour?.page ?? pageDemandee);
  const visibles = enRecherche
    ? filtrees.slice((pageAffichee - 1) * PAR_PAGE, pageAffichee * PAR_PAGE)
    : filtrees;

  const { region, remonter } = useDebutDeListe(pageAffichee, enTransit);
  const allerALaPage = (page: number) => {
    remonter();
    definir({ page: String(page) });
  };

  const actives = totalActives;

  /*
   * **Les comptages suivent les cartes affichées, pas le référentiel entier.**
   * Une agrégation par formation visible, par vagues, et rien pour celles des
   * autres pages. La clé est la liste des identifiants.
   */
  /*
   * **On ne compte que ce qu'on ne sait pas encore**, et c'est ce qui rend
   * l'effet sûr à relancer. `visibles` change à chaque frappe de recherche —
   * elle filtre une liste déjà en mémoire — et recompter les mêmes formations
   * à chaque lettre referait vingt agrégations pour un résultat identique.
   * Le compte d'une formation ne bouge pas pendant qu'on la cherche.
   */
  const aCompter = visibles
    .map((formation) => formation.id)
    .filter((identifiant) => !servies.has(identifiant));
  const clefACompter = aCompter.join(',');

  useEffect(() => {
    if (clefACompter === '') return;
    /*
     * **Un signal, pas un drapeau.** Un drapeau `vivant` empêche d'écrire dans
     * un composant démonté ; il n'empêche pas les requêtes suivantes de
     * partir. Les agrégations — soixante par page alors — survivaient donc à l'écran, et la
     * navigation suivante attendait derrière : **24 978 ms mesurées pour
     * atteindre les séances depuis cet écran, contre 1 824 ms sans y passer.**
     */
    const controleur = new AbortController();

    void compterServiesParFormation(clefACompter.split(','), controleur.signal).then(
      (comptes) => {
        /* Fusion plutôt que remplacement : revenir à une page déjà vue ne doit
           rien recompter. */
        if (!controleur.signal.aborted) {
          setServies((precedents) => new Map([...precedents, ...comptes]));
        }
      },
    );

    return () => controleur.abort();
  }, [clefACompter]);

  /* Une synchronisation Airtable change la banque autant que le référentiel :
     les comptes repartent de zéro, sans quoi l'écran garderait les anciens. */
  const [comptesPour, setComptesPour] = useState(rechargements);
  if (comptesPour !== rechargements) {
    setComptesPour(rechargements);
    setServies(new Map());
    setNomsSujets(new Map());
    setPresentations(new Map());
    setSujetsLus(new Set());
  }

  /*
   * **Le sujet de chaque fiche, et sa présentation.** Même discipline que les
   * comptes : on ne lit que les sujets pas encore lus, en une seule vague —
   * un lot de trente par collection —, et rien ne s'écrit dans un écran
   * qu'on a quitté. Un échec ne bloque rien : la carte ne montre pas le bloc.
   */
  const aLireSujets = [
    ...new Set(
      visibles
        .map((formation) => formation.sujetId)
        .filter((id): id is string => id !== null && !sujetsLus.has(id)),
    ),
  ];
  const clefSujets = aLireSujets.join(',');

  useEffect(() => {
    if (clefSujets === '') return;
    const controleur = new AbortController();
    const ids = clefSujets.split(',');

    Promise.all([chargerNomsDeSujets(ids), chargerPresentations(ids)])
      .then(([noms, lues]) => {
        if (controleur.signal.aborted) return;
        setNomsSujets((precedents) => new Map([...precedents, ...noms]));
        setPresentations((precedentes) => new Map([...precedentes, ...lues]));
        setSujetsLus((precedents) => new Set([...precedents, ...ids]));
      })
      .catch((panne: unknown) => {
        console.error('Sujets et présentations indisponibles', panne);
      });

    return () => controleur.abort();
  }, [clefSujets]);

  function presentationModifiee(sujetId: string, presentation: Presentation | null) {
    setPresentations((precedentes) => {
      const suivantes = new Map(precedentes);
      if (presentation) suivantes.set(sujetId, presentation);
      else suivantes.delete(sujetId);
      return suivantes;
    });
  }

  /* Les brouillons, eux, se lisent une fois pour toute la banque : ils sont le
     petit bout de la collection, et le bandeau parle de leur total. */
  useEffect(() => {
    let vivant = true;

    compterBrouillonsParFormation()
      .then(({ parFormation, total: combien }) => {
        if (!vivant) return;
        setBrouillons(parFormation);
        setBrouillonsTotal(combien);
      })
      .catch((panne: unknown) => {
        console.error('Comptage des brouillons indisponible', panne);
      });

    return () => {
      vivant = false;
    };
  }, [rechargements]);

  return (
    <div className="page-admin">
      <TitrePage
        titre="Formations"
        sous={
          chargement
            ? 'Lecture du référentiel.'
            : // La formation transverse est comptée ici comme une autre : elle est
              // active, mais ne se vend pas et ne vient pas d'Airtable. D'où
              // « actives » plutôt que « au catalogue », et l'exception nommée.
              `${total} formations, dont ${actives} actives. Elles viennent d'Airtable, où elles se corrigent, sauf « ${NOM_FORMATION_TRANSVERSE} », qui regroupe les questions sur le DPC et n'existe qu'ici.`
        }
        actions={
          <Bouton
            taille="lg"
            variante="secondaire"
            disabled={synchronisation}
            iconeGauche={<Icone nom="refresh" taille={16} />}
            onClick={() => void synchroniser()}
          >
            {synchronisation ? 'Synchronisation en cours…' : 'Synchroniser depuis Airtable'}
          </Bouton>
        }
      />

      {rapport && !rapport.ignoree && (
        <Confirmation>
          {rapport.luesAirtable} formations lues · {rapport.creees} créées ·{' '}
          {rapport.misesAJour} mises à jour · {rapport.desactivees} retirées du catalogue
          {rapport.rejetees > 0 ? ` · ${rapport.rejetees} rejetées` : ''}
          {rapport.statutsAbsentsNombre
            ? ` · ${rapport.statutsAbsentsNombre} sans statut dans Airtable`
            : ''}
        </Confirmation>
      )}

      {rapport?.ignoree && (
        <EtatVide
          icone="clock"
          titre="Synchronisation ignorée"
          texte={rapport.motif ?? 'Une synchronisation a eu lieu il y a moins de cinq minutes.'}
        />
      )}

      <AnnuaireCommerciauxEcran annuaire={annuaire} sortie={sortieAnnuaire} />

      {ecarts && <Ecartes ecarts={ecarts} />}

      {erreurSync && (
        <EtatErreur
          titre="Synchronisation interrompue"
          texte={erreurSync}
          action={
            <Bouton
              variante="secondaire"
              iconeGauche={<Icone nom="refresh" taille={16} />}
              onClick={() => void synchroniser()}
            >
              Réessayer
            </Bouton>
          }
        />
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        <ChampDeRecherche
          valeur={recherche}
          onChange={(valeur) => filtrer({ q: valeur })}
          libelle="Chercher une formation"
          exemple="Chercher par nom, numéro d'action ou public"
          champ={champ}
        />
        <Onglets items={ONGLETS} valeur={filtre} onChange={(valeur) => filtrer({ filtre: valeur })} />
        <span style={{ marginLeft: 'auto' }}>
          <Meta>
            {enRecherche
              ? aJour && `${filtrees.length} résultat${filtrees.length > 1 ? 's' : ''} sur ${formations.length}`
              : totalFiltre !== null && `${totalFiltre} formation${totalFiltre > 1 ? 's' : ''}`}
          </Meta>
        </span>
      </div>

      {erreur && (
        <EtatErreur
          titre="Lecture impossible"
          texte={erreur.texte}
          action={
            erreur.reessayable ? (
              <Bouton
                variante="secondaire"
                iconeGauche={<Icone nom="refresh" taille={16} />}
                onClick={charger}
              >
                Réessayer
              </Bouton>
            ) : undefined
          }
        />
      )}

      <FrontiereDeBloc
        repli={
          <EtatErreur
            titre="Maîtrise d’équipe indisponible"
            texte="Le chiffre « maîtrise équipe » n’a pas pu être calculé. Les formations restent à jour ; rechargez la page pour le retrouver."
          />
        }
      >
        <Suspense fallback={null}>
          <SondeMaitriseEquipe promesse={maitriseEquipe} />
        </Suspense>
      </FrontiereDeBloc>

      {chargement && <Squelettes lignes={6} />}

      {!chargement && !erreur && !enRecherche && total === 0 && formations.length === 0 && (
        <EtatVide
          icone="book"
          titre="Aucune formation au référentiel"
          texte="La synchronisation Airtable n'a jamais été lancée, ou n'a rien rapporté. Lancez-la pour remplir le catalogue."
          actions={
            <Bouton
              iconeGauche={<Icone nom="refresh" taille={16} />}
              onClick={() => void synchroniser()}
            >
              Synchroniser
            </Bouton>
          }
        />
      )}

      {!chargement && !erreur && enRecherche && filtrees.length === 0 && (
        <AucunResultat recherche={recherche} champ={champ} onEffacer={() => filtrer({ q: '' })} />
      )}

      {!chargement && filtrees.length > 0 && (
        <div
          ref={region}
          className="liste-paginee"
          role="region"
          aria-label={`Formations, page ${pageAffichee}`}
          aria-busy={enTransit}
          tabIndex={-1}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
            gap: 'var(--space-4)',
          }}
        >
          {visibles.map((formation) => {
            const identite = identiteVisuelle(formation);
            const combienServies = servies.get(formation.id);
            const combienBrouillons = brouillons.get(formation.id) ?? 0;
            return (
              <Carte
                key={formation.id}
                rayon="var(--radius-xl)"
                rembourrage="20px 22px"
                style={{ opacity: formation.actif ? 1 : 0.72, position: 'relative', overflow: 'hidden' }}
              >
                {/*
                 * La forme de la formation, en grand, débordant du coin haut
                 * droit : c'est le décor que la maquette pose sur chaque carte.
                 * Même fichier que la pastille de 34 px, même teinte — une
                 * carte ne porte jamais deux formes différentes.
                 */}
                <Collage
                  formes={[
                    { fichier: identite.fichier, taille: 170, x: 250, y: -56, rotation: 14, opacite: 0.85 },
                  ]}
                />

                <span
                  style={{
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                  }}
                >
                  {/* La forme identifie la formation : c'est le repère du
                      système. SVG local de 300 octets, servi tel quel :
                      `next/image` n'a rien à y optimiser. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/formes/${identite.fichier}`}
                    alt=""
                    width={34}
                    height={34}
                    style={{ objectFit: 'contain', flex: 'none' }}
                  />
                  {!formation.actif && <EtiquetteStatut ton="attention">Hors catalogue</EtiquetteStatut>}
                </span>

                <span
                  style={{
                    position: 'relative',
                    display: 'block',
                    marginTop: 14,
                    fontSize: 'var(--heading-sm-size)',
                    fontWeight: 600,
                    lineHeight: 1.3,
                    color: 'var(--text-heading)',
                    textWrap: 'pretty',
                  }}
                >
                  {formation.nom}
                </span>

                <span
                  style={{
                    position: 'relative',
                    display: 'block',
                    marginTop: 6,
                    fontSize: 'var(--body-sm-size)',
                    color: 'var(--neutral-60)',
                  }}
                >
                  {formation.id === ID_FORMATION_TRANSVERSE
                    ? PUBLIC_FORMATION_TRANSVERSE
                    : formation.cibles.length > 0
                      ? formation.cibles.join(', ')
                      : 'Public non renseigné'}
                </span>

                {/*
                  * **Les deux chiffres de la maquette : « 24 questions » et « 92 %
                  * maîtrise équipe ».** Le second, écarté au lot 3 faute de pouvoir
                  * lire les scores individuels, est calculé par le serveur depuis
                  * la décision du 30 septembre 2026 : la moyenne des maîtrises
                  * individuelles, commerciaux qui n'ont pas joué comptés à zéro.
                  * Le nombre de brouillons, qui avait pris sa place, reste à la
                  * suite : c'est le chiffre qui mène au geste — publier.
                  *
                  * Rien ne s'affiche tant que le compte n'est pas arrivé. Un
                  * zéro posé par défaut se lirait « cette formation n'a aucune
                  * question », ce qui est une tout autre nouvelle.
                  */}
                {combienServies !== undefined && (
                  <div
                    style={{
                      position: 'relative',
                      marginTop: 18,
                      display: 'flex',
                      alignItems: 'flex-end',
                      gap: 'var(--space-5)',
                    }}
                  >
                    <span>
                      <span
                        style={{
                          display: 'block',
                          fontFamily: 'var(--font-display)',
                          fontSize: 24,
                          lineHeight: 1,
                          color: 'var(--text-heading)',
                        }}
                      >
                        {combienServies}
                      </span>
                      <Meta style={{ fontSize: 12 }}>
                        question{combienServies > 1 ? 's' : ''} servie
                        {combienServies > 1 ? 's' : ''}
                      </Meta>
                    </span>

                    {/* Un échec se dit une fois, au-dessus de la liste : la
                        carte, elle, se contente de ne pas afficher le chiffre. */}
                    <FrontiereDeBloc repli={null}>
                      <Suspense fallback={null}>
                        <MaitriseEquipe promesse={maitriseEquipe} formationId={formation.id} />
                      </Suspense>
                    </FrontiereDeBloc>

                    {combienBrouillons > 0 && (
                      <span>
                        <span
                          style={{
                            display: 'block',
                            fontFamily: 'var(--font-display)',
                            fontSize: 24,
                            lineHeight: 1,
                            color: 'var(--neutral-70)',
                          }}
                        >
                          {combienBrouillons}
                        </span>
                        <Meta style={{ fontSize: 12 }}>
                          en brouillon
                        </Meta>
                      </span>
                    )}
                  </div>
                )}

                <div
                  style={{
                    position: 'relative',
                    marginTop: 16,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-4)',
                    flexWrap: 'wrap',
                  }}
                >
                  <Meta style={{ fontSize: 12 }}>
                    {formation.id === ID_FORMATION_TRANSVERSE
                      ? ORIGINE_FORMATION_TRANSVERSE
                      : `N° ${formation.numeroActionDpc || '-'}`}
                  </Meta>
                  {formation.format && <Meta style={{ fontSize: 12 }}>{formation.format}</Meta>}
                  {formation.dureeTotale && (
                    <Meta style={{ fontSize: 12 }}>{formation.dureeTotale} h</Meta>
                  )}
                  {formation.urlWebflow && (
                    <a
                      href={formation.urlWebflow}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 'var(--body-sm-size)', marginLeft: 'auto' }}
                    >
                      Fiche publique
                    </a>
                  )}
                </div>

                {formation.sujetId && sujetsLus.has(formation.sujetId) && (
                  <PresentationSujet
                    sujetId={formation.sujetId}
                    nomSujet={nomsSujets.get(formation.sujetId)}
                    presentation={presentations.get(formation.sujetId)}
                    onModifiee={presentationModifiee}
                  />
                )}
              </Carte>
            );
          })}
        </div>
      )}

      {!chargement && (enRecherche || totalFiltre !== null) && (
        <Pagination
          page={pageAffichee}
          total={enRecherche ? filtrees.length : (totalFiltre ?? 0)}
          parPage={PAR_PAGE}
          nom="formations"
          onPage={allerALaPage}
        />
      )}

      {/*
        * **Le bandeau des brouillons, en pied d'écran comme la maquette le
        * pose.**
        *
        * Elle l'ouvre sur un taux de maîtrise — « n'a que 18 % de maîtrise » —
        * qui ne se calcule pas ici. Le bandeau garde donc sa seconde moitié,
        * qui est la seule actionnable : des questions écrites n'entrent pas
        * dans les séries tant qu'elles sont en brouillon, et le geste est à un
        * clic.
        *
        * Il ne paraît pas quand il n'y a rien à publier : un bandeau qui
        * annonce zéro est un bandeau qu'on apprend à ne plus lire.
        */}
      {!chargement && brouillonsTotal !== null && brouillonsTotal > 0 && (
        <Carte
          rayon="var(--radius-lg)"
          rembourrage="18px 22px"
          elevation="petite"
          className="formations-brouillons"
        >
          <Picto nom="calendrier" taille={36} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{
                display: 'block',
                fontSize: 'var(--body-md-size)',
                fontWeight: 600,
                color: 'var(--text-heading)',
                textWrap: 'pretty',
              }}
            >
              {brouillonsTotal === 1
                ? 'Une question est encore en brouillon'
                : `${brouillonsTotal} questions sont encore en brouillon`}
            </span>
            <span
              style={{
                display: 'block',
                marginTop: 4,
                fontSize: 'var(--body-sm-size)',
                lineHeight: 1.5,
                color: 'var(--neutral-70)',
                textWrap: 'pretty',
              }}
            >
              {brouillonsTotal === 1 ? 'Publiez-la' : 'Publiez-les'} pour{' '}
              {brouillonsTotal === 1 ? "qu'elle entre" : "qu'elles entrent"} dans les séries et
              dans les séances du jeudi.
            </span>
          </span>
          <Bouton
            variante="secondaire"
            href={'/admin/questions?statut=brouillon' as Route}
            style={{ whiteSpace: 'nowrap' }}
          >
            Voir les brouillons
          </Bouton>
        </Carte>
      )}

    </div>
  );
}
