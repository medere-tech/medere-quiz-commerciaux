'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useIntentionDeNavigation } from '@/lib/navigation/intention';

import {
  Bouton,
  Carte,
  Champ,
  EtiquetteStatut,
  Meta,
  Onglets,
  Selecteur,
  TitrePage,
  Touche,
} from '@/composants/ds/primitives';
import { CaseACocher } from '@/composants/ds/CaseACocher';
import { EtatErreur, EtatVide, Squelettes } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import {
  LIBELLES_STATUT,
  LIBELLES_TYPE,
  TONS_STATUT,
  TYPES_QUESTION,
  nomDeSignature,
  type TypeQuestion,
} from '@/lib/questions/modele';
import { chargerFormations, type Formation } from '@/lib/formations/depot';
import {
  chargerPageNumerotee,
  chargerToutesLesQuestions,
  compterQuestions,
  compterQuestionsServies,
  dupliquerQuestion,
  situerQuestion,
  supprimerQuestion,
  PLAFOND_RECHERCHE,
  type FiltresQuestions,
  type Question,
  type Repere,
  type TriQuestions,
} from '@/lib/questions/depot';
import type { QuestionChoisie } from '@/lib/questions/actions-groupees';
import { pageExistante } from '@/lib/pagination';
import { authentification } from '@/lib/firebase/client';
import { echecDeLecture, type EchecDeLecture } from '@/lib/firebase/erreurs';
import { entierBorne, useParametresUrl } from '@/lib/navigation/parametres-url';
import { ActionsGroupees } from '@/composants/admin/ActionsGroupees';
import { Pagination } from '@/composants/admin/Pagination';
import { SupprimerQuestion } from '@/composants/admin/SupprimerQuestion';
import { sansAccentNiCasse } from '@/lib/texte';

/**
 * 06 · Banque de questions.
 *
 * Filtrage par formation, par format et par statut, recherche sur l'énoncé.
 * La recherche se fait dans le navigateur : Firestore ne sait pas chercher
 * dans un texte, et quelques centaines de questions se filtrent sans délai.
 */

type FiltreStatut = 'tout' | 'publiee' | 'aRelire' | 'brouillon';

const ONGLETS_STATUT = [
  { valeur: 'tout' as const, libelle: 'Tout' },
  { valeur: 'publiee' as const, libelle: 'Publiées' },
  { valeur: 'brouillon' as const, libelle: 'Brouillons' },
  { valeur: 'aRelire' as const, libelle: 'À relire' },
];

/**
 * Les routes typées de Next n'acceptent pas toujours un littéral passé
 * directement à `router.push`. L'annoter une fois, comme le fait la coquille
 * pour sa navigation, vaut mieux qu'un cast à chaque appel.
 */
const ROUTE_IMPORT: Route = '/admin/import';

const PAR_PAGE = 20;

const SANS_QUESTION: Question[] = [];
const AUCUNE: ReadonlyMap<string, QuestionChoisie> = new Map();

const enChoisie = ({ id, enonce, statut }: Question): QuestionChoisie => ({ id, enonce, statut });

const TRIS = [
  { valeur: 'recentes', libelle: 'Modifiées en dernier' },
  { valeur: 'anciennes', libelle: 'Modifiées il y a longtemps' },
  { valeur: 'alpha', libelle: 'Énoncé de A à Z' },
] as const;

type Tri = (typeof TRIS)[number]['valeur'];

/**
 * L'état de la liste, tenu par l'URL. Les valeurs par défaut ne s'y écrivent
 * pas : `/admin/questions` reste l'adresse de la vue par défaut.
 */
const DEFAUTS = {
  q: '',
  formation: 'toutes',
  type: 'tous',
  statut: 'tout',
  tri: 'recentes',
  page: '1',
  /** Question qu'on vient de quitter : on la remet sous les yeux. */
  surligne: '',
};

function dateCourte(valeur: Date | null): string {
  if (!valeur) return '-';
  return valeur.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

export default function PageBanque() {
  const router = useRouter();
  const intention = useIntentionDeNavigation();
  const champRecherche = useRef<HTMLInputElement>(null);

  /**
   * Ce qui est chargé, et ce que cela décrit. Une liste dont la clé n'est plus
   * celle des filtres ne s'affiche pas ; une liste d'une autre page reste à
   * l'écran le temps que la nouvelle arrive.
   */
  const [chargee, setChargee] = useState<{
    cle: string;
    /** `null` en recherche : tout l'ensemble filtré est là. */
    page: number | null;
    version: number;
    questions: Question[];
  }>();
  const [formations, setFormations] = useState<Formation[]>();
  const [erreur, setErreur] = useState<EchecDeLecture>();
  const [duplicationEnCours, setDuplicationEnCours] = useState<string>();
  /*
   * **Seul « une suppression est partie » vit ici.** L'ouverture du panneau de
   * confirmation appartient au panneau lui-même : une seule rangée peut
   * l'ouvrir à la fois, et c'est le navigateur qui le garantit en rendant le
   * fond inerte. Un second état ici n'aurait fait que redire la même chose.
   */
  const [suppressionEnCours, setSuppressionEnCours] = useState<string>();
  /** Totaux exacts, obtenus par agrégat sans lire les documents. */
  const [compte, setCompte] = useState<{ cle: string; total: number }>();
  const [totalBanque, setTotalBanque] = useState(0);
  const [totalServies, setTotalServies] = useState(0);
  const [plafondAtteint, setPlafondAtteint] = useState(false);
  /** Le total du filtre, partagé entre l'en-tête et la lecture d'une page. */
  const comptage = useRef<Promise<number | null>>(Promise.resolve(null));
  /** Des documents dont on connaît le rang : voir `plan-de-page.ts`. */
  const reperes = useRef<{ cle: string; connus: Repere[] }>({ cle: '', connus: [] });
  /** La question surlignée déjà retrouvée, puis déjà ramenée sous les yeux. */
  const situee = useRef('');
  const montree = useRef('');
  /** La prochaine page affichée se lit depuis le haut. */
  const remonter = useRef(false);
  const liste = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{
    cle: string;
    choisies: ReadonlyMap<string, QuestionChoisie>;
  }>({ cle: '', choisies: AUCUNE });
  const [actionEnCours, setActionEnCours] = useState(false);
  const [selectionEnCours, setSelectionEnCours] = useState(false);
  const [rechargements, setRechargements] = useState(0);

  const { valeurs, definir, chaine } = useParametresUrl(DEFAUTS);
  const recherche = valeurs.q;
  const formationId = valeurs.formation;
  const type = valeurs.type;
  const statut = valeurs.statut as FiltreStatut;
  const tri = valeurs.tri as Tri;
  const pageDemandee = entierBorne(valeurs.page, 1, 1);

  /**
   * Filtrer, chercher ou trier repose la question : on repart de la première
   * page. La sélection, elle, ne survit qu'au tri : agir sur des questions
   * qu'un nouveau filtre ne montre plus serait agir à l'aveugle.
   */
  const filtrer = (modifications: Partial<typeof DEFAUTS>) => {
    if (!('tri' in modifications)) setSelection({ cle: '', choisies: AUCUNE });
    definir({ ...modifications, page: '1', surligne: '' });
  };

  const allerALaPage = (page: number) => {
    remonter.current = true;
    definir({ page: String(page), surligne: '' });
  };

  /**
   * Les filtres partent dans la requête. Ce qui vaut « tous » ne s'y écrit
   * pas : une contrainte en moins, c'est un index en moins à déclarer.
   */
  const filtres: FiltresQuestions = useMemo(
    () => ({
      ...(statut === 'tout' ? {} : { statut }),
      ...(type === 'tous' ? {} : { type: type as TypeQuestion }),
      ...(formationId === 'toutes' ? {} : { formationId }),
    }),
    [statut, type, formationId],
  );

  /** Une recherche porte sur l'ensemble filtré, pas sur la page affichée. */
  const enRecherche = recherche.trim().length > 0;

  /* Un filtre vide n'est pas une banque vide : tous les brouillons publiés,
     l'onglet « Brouillons » n'invite pas à écrire la première question. */
  const filtree = Object.keys(filtres).length > 0;

  const cleFiltre = `${statut}|${type}|${formationId}`;
  const cleListe = `${cleFiltre}|${tri}|${enRecherche}`;
  const cleSelection = `${cleFiltre}|${recherche.trim()}`;

  /*
   * Rien n'oblige la liste à attendre les compteurs. Les agrégats partent en
   * même temps qu'elle et se posent dès qu'ils arrivent. Chaque compteur porte
   * son propre `catch` : un total manquant n'est pas une raison de vider
   * l'écran. Déclaré avant l'effet de la liste, qui lit `comptage`.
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

    void poser(chargerFormations(), setFormations);
    comptage.current = poser(compterQuestions(filtres), (total) =>
      setCompte({ cle: cleFiltre, total }),
    );
    // L'en-tête décrit la banque, pas le filtre en cours ni la page chargée :
    // compter les lignes à l'écran donnerait un chiffre faux.
    void poser(compterQuestions({}), setTotalBanque);
    /* Ce que l'en-tête annonce : ce qui **sort** aux commerciaux, publiées et
       à relire. Compter les seules publiées donnerait un chiffre exact et une
       phrase fausse. */
    void poser(compterQuestionsServies(), setTotalServies);

    return () => {
      vivant = false;
    };
    // `cleFiltre` résume `filtres`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleFiltre, rechargements]);

  // En recherche, changer de page ne relit rien : tout est déjà là.
  const pageALire = enRecherche ? null : pageDemandee;

  useEffect(() => {
    let vivant = true;

    async function charger() {
      setErreur(undefined);
      if (reperes.current.cle !== cleListe) reperes.current = { cle: cleListe, connus: [] };

      try {
        if (pageALire === null) {
          // Firestore ne cherche pas dans un texte : pour chercher, il faut
          // avoir sous la main l'ensemble que les filtres ont déjà réduit.
          const { questions: toutes, atteintLePlafond } = await chargerToutesLesQuestions(
            filtres,
            tri as TriQuestions,
          );
          if (!vivant) return;
          setChargee({ cle: cleListe, page: null, version: rechargements, questions: toutes });
          setPlafondAtteint(atteintLePlafond);
          return;
        }

        /*
         * Au retour de l'éditeur, on suit la question et non le numéro :
         * l'enregistrer la fait remonter en tête de « Modifiées en dernier ».
         * Si elle est sortie du filtre, on reste sur la page quittée.
         */
        if (valeurs.surligne && situee.current !== valeurs.surligne) {
          const repere = await situerQuestion(valeurs.surligne, filtres, tri as TriQuestions).catch(
            (probleme) => {
              console.error('Question quittée introuvable dans la liste', probleme);
              return null;
            },
          );
          if (!vivant) return;
          situee.current = valeurs.surligne;
          if (repere) {
            reperes.current.connus.push(repere);
            const saPage = Math.floor(repere.rang / PAR_PAGE) + 1;
            if (saPage !== pageALire) {
              definir({ page: String(saPage) });
              return;
            }
          }
        }

        /*
         * La première page n'attend pas le total. Les autres, si : sans lui,
         * une adresse qui demande la page 900 lirait toute la banque.
         */
        const total = pageALire === 1 ? null : await comptage.current;
        if (!vivant) return;
        if (total !== null) {
          const page = pageExistante(pageALire, total, PAR_PAGE);
          if (page !== pageALire) {
            definir({ page: String(page) });
            return;
          }
        }

        const lue = await chargerPageNumerotee(filtres, tri as TriQuestions, {
          page: pageALire,
          parPage: PAR_PAGE,
          total,
          reperes: reperes.current.connus,
        });
        if (!vivant) return;

        if (lue.questions.length === 0 && pageALire > 1) {
          // La liste a raccourci depuis le comptage : on recompte.
          const frais = await compterQuestions(filtres);
          if (!vivant) return;
          comptage.current = Promise.resolve(frais);
          setCompte({ cle: cleFiltre, total: frais });
          definir({ page: String(Math.min(pageALire - 1, pageExistante(pageALire, frais, PAR_PAGE))) });
          return;
        }

        reperes.current.connus.push(...lue.reperes);
        setChargee({ cle: cleListe, page: pageALire, version: rechargements, questions: lue.questions });
        setPlafondAtteint(false);
      } catch (probleme) {
        if (!vivant) return;
        // La liste précédente ne décrit plus ce qui est demandé : la garder à
        // l'écran ferait passer un filtre en échec pour un filtre appliqué.
        setChargee(undefined);
        setErreur(echecDeLecture(probleme, 'la banque de questions'));
      }
    }

    void charger();
    return () => {
      vivant = false;
    };
    // `cleListe` résume les filtres et le tri ; `surligne` ne se lit qu'à l'arrivée.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleListe, pageALire, rechargements]);

  const aJour = chargee?.cle === cleListe ? chargee : undefined;
  const questions = aJour?.questions ?? SANS_QUESTION;
  const chargement = !aJour && !erreur;
  const enTransit =
    aJour !== undefined && (aJour.version !== rechargements || (!enRecherche && aJour.page !== pageDemandee));

  /** Tout relire. Les rangs connus ne valent plus rien après une écriture. */
  function recharger() {
    reperes.current = { cle: '', connus: [] };
    setRechargements((precedents) => precedents + 1);
  }

  // La barre oblique met le curseur dans la recherche, comme le prévoit la
  // maquette : on balaie la banque au clavier.
  useEffect(() => {
    function surTouche(evenement: KeyboardEvent) {
      const cible = evenement.target as HTMLElement | null;
      const dansUnChamp =
        cible?.tagName === 'INPUT' || cible?.tagName === 'TEXTAREA' || cible?.isContentEditable;
      if (evenement.key === '/' && !dansUnChamp) {
        evenement.preventDefault();
        champRecherche.current?.focus();
      }
    }
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, []);

  const nomsFormations = useMemo(
    () => new Map((formations ?? []).map((formation) => [formation.id, formation.nom])),
    [formations],
  );

  /**
   * Statut, format, formation et tri sont déjà appliqués par Firestore. Il ne
   * reste ici que la recherche plein texte, que Firestore ne sait pas faire :
   * ni sous-chaîne, ni insensibilité aux accents, ni plusieurs champs à la
   * fois. Elle s'applique donc à l'ensemble que les filtres ont déjà réduit.
   */
  const filtrees = useMemo(() => {
    const terme = sansAccentNiCasse(recherche);
    if (terme.length === 0) return questions;

    return questions.filter((question) => {
      // Le nom de la formation est le mot que Noémie a en tête — pas le
      // l'angle, qu'elle a choisi elle-même il y a trois semaines. Chercher
      // « ménopause » sans rien trouver alors que dix questions y sont
      // rattachées, c'est le moment où l'on conclut que l'outil ne marche pas.
      const champs = [
        question.enonce,
        question.theme,
        ...question.formationIds.map((identifiant) => nomsFormations.get(identifiant) ?? ''),
      ];
      return champs.some((champ) => sansAccentNiCasse(champ).includes(terme));
    });
  }, [questions, recherche, nomsFormations]);

  const total = enRecherche ? filtrees.length : compte?.cle === cleFiltre ? compte.total : null;
  const pageAffichee = enRecherche
    ? pageExistante(pageDemandee, filtrees.length, PAR_PAGE)
    : (aJour?.page ?? pageDemandee);
  const visibles = enRecherche
    ? filtrees.slice((pageAffichee - 1) * PAR_PAGE, pageAffichee * PAR_PAGE)
    : filtrees;

  /*
   * En recherche, la page se règle en mémoire : celle de la question qu'on
   * vient de quitter, puis la dernière si la page demandée n'existe plus. Pas
   * avant les formations : leur nom compte dans la recherche, et une liste
   * encore incomplète ferait perdre la bonne page.
   */
  useEffect(() => {
    if (!enRecherche || !aJour || !formations) return;
    if (valeurs.surligne && situee.current !== valeurs.surligne) {
      situee.current = valeurs.surligne;
      const rang = filtrees.findIndex((question) => question.id === valeurs.surligne);
      const saPage = Math.floor(rang / PAR_PAGE) + 1;
      if (rang >= 0 && saPage !== pageDemandee) {
        definir({ page: String(saPage) });
        return;
      }
    }
    if (pageAffichee !== pageDemandee) definir({ page: String(pageAffichee) });
  }, [enRecherche, aJour, formations, filtrees, valeurs.surligne, pageAffichee, pageDemandee, definir]);

  /**
   * Retour d'édition : la question qu'on vient de quitter est ramenée sous
   * les yeux, une fois. Sans cela, revenir d'une correction fait rouvrir la
   * liste en haut, et il faut retrouver à la main la ligne qu'on tenait.
   */
  useEffect(() => {
    if (!valeurs.surligne || montree.current === valeurs.surligne) return;
    const ligne = document.getElementById(`question-${valeurs.surligne}`);
    if (!ligne) return;
    montree.current = valeurs.surligne;
    ligne.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [valeurs.surligne, visibles]);

  /**
   * Une page tournée se lit depuis son début. Le focus suit : resté sur
   * « Suivant », il laisserait le clavier au bas de la liste.
   */
  useEffect(() => {
    if (!remonter.current || enTransit || !liste.current) return;
    remonter.current = false;
    liste.current.focus({ preventScroll: true });
    liste.current.scrollIntoView({ block: 'start', behavior: 'auto' });
  }, [enTransit, pageAffichee, visibles]);

  const choisies = selection.cle === cleSelection ? selection.choisies : AUCUNE;
  const listeChoisies = useMemo(() => [...choisies.values()], [choisies]);
  const pageCochee = visibles.length > 0 && visibles.every((question) => choisies.has(question.id));

  function cocher(concernees: readonly Question[], coche: boolean) {
    const suivantes = new Map(choisies);
    for (const question of concernees) {
      if (coche) suivantes.set(question.id, enChoisie(question));
      else suivantes.delete(question.id);
    }
    setSelection({ cle: cleSelection, choisies: suivantes });
  }

  /** Tout le filtre, pas seulement la page. En recherche, tout est déjà lu. */
  async function selectionnerLeFiltre() {
    if (enRecherche) return cocher(filtrees, true);
    setSelectionEnCours(true);
    try {
      const { questions: toutes } = await chargerToutesLesQuestions(filtres, tri as TriQuestions);
      // Un filtre changé entre-temps a vidé la sélection : on ne la remplit pas.
      setSelection((precedente) =>
        precedente.cle === cleSelection
          ? { cle: cleSelection, choisies: new Map(toutes.map((question) => [question.id, enChoisie(question)])) }
          : precedente,
      );
    } catch (probleme) {
      setErreur(echecDeLecture(probleme, 'les questions du filtre'));
    } finally {
      setSelectionEnCours(false);
    }
  }

  /** Lien vers l'éditeur, en emportant de quoi revenir exactement ici. */
  const versEditeur = (identifiant: string) => {
    const retour = new URLSearchParams(chaine);
    retour.set('surligne', identifiant);
    return `/admin/questions/${identifiant}?retour=${encodeURIComponent(retour.toString())}`;
  };

  const servies = totalServies;

  async function dupliquer(question: Question) {
    const utilisateur = authentification().currentUser;
    if (!utilisateur) return;

    setDuplicationEnCours(question.id);
    try {
      const identifiant = await dupliquerQuestion(
        question,
        utilisateur.uid,
        nomDeSignature(utilisateur),
      );
      router.push(`/admin/questions/${identifiant}`);
    } catch {
      // Un échec d'écriture, pas de lecture : la banque affichée reste valable,
      // et réessayer a du sens.
      setErreur({
        texte: "La copie n'a pas pu être créée. La question d'origine n'a pas été touchée.",
        reessayable: true,
      });
      setDuplicationEnCours(undefined);
    }
  }

  /**
   * Supprimer, une fois la rangée confirmée. La page se relit : la première
   * question de la suivante vient prendre la place. Les repères d'avant la
   * question supprimée gardent leur rang, donc cette relecture reste courte.
   */
  async function supprimer(question: Question) {
    setSuppressionEnCours(question.id);
    try {
      await supprimerQuestion(question.id);
      if (choisies.has(question.id)) cocher([question], false);
      const rang = (pageAffichee - 1) * PAR_PAGE + visibles.indexOf(question);
      const connus = reperes.current.connus.filter((repere) => repere.rang < rang);
      recharger();
      reperes.current = { cle: cleListe, connus };
    } catch (cause) {
      setErreur({
        texte: 'La suppression a échoué. La question est toujours en place.',
        reessayable: true,
      });
      /* **L'échec remonte, il ne s'arrête pas ici.** Le panneau se referme sur
         un appel qui rend la main : s'il absorbait l'erreur, la confirmation
         disparaîtrait en laissant croire que la question est partie, alors
         qu'elle est toujours dans la liste. */
      throw cause;
    } finally {
      setSuppressionEnCours(undefined);
    }
  }

  return (
    <div className="page-admin">
      <TitrePage
        titre="Banque de questions"
        sous={
          chargement
            ? 'Chargement de la banque.'
            : `${totalBanque} question${totalBanque > 1 ? 's' : ''}, dont ${servies} ${servies > 1 ? 'servies' : 'servie'} aux commerciaux. Un brouillon n’entre dans aucune série ; une question à relire, si.`
        }
        actions={
          <>
            <Bouton
              taille="lg"
              variante="secondaire"
              iconeGauche={<Icone nom="upload" taille={16} />}
              href={ROUTE_IMPORT}
            >
              Importer
            </Bouton>
            <Bouton
              taille="lg"
              iconeGauche={<Icone nom="plus" taille={16} />}
              href={'/admin/questions/nouvelle' as Route}
            >
              Nouvelle question
            </Bouton>
          </>
        }
      />

      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        <Champ
          ref={champRecherche}
          value={recherche}
          onChange={(valeur) => filtrer({ q: valeur })}
          placeholder="Rechercher : énoncé, angle ou formation"
          prefixe={<Icone nom="search" taille={17} couleur="var(--neutral-50)" />}
          suffixe={<Touche>/</Touche>}
          style={{ flex: '1 1 240px', minWidth: 0, maxWidth: 340 }}
        />
        <Selecteur
          value={formationId}
          onChange={(valeur) => filtrer({ formation: valeur })}
          style={{ flex: '1 1 200px', minWidth: 0, maxWidth: 240 }}
          options={[
            { valeur: 'toutes', libelle: 'Toutes les formations' },
            ...(formations ?? [])
              .filter((formation) => formation.actif)
              .map((formation) => ({ valeur: formation.id, libelle: formation.nom })),
          ]}
        />
        <Selecteur
          value={type}
          onChange={(valeur) => filtrer({ type: valeur })}
          style={{ flex: '1 1 160px', minWidth: 0, maxWidth: 190 }}
          options={[
            { valeur: 'tous', libelle: 'Tous les formats' },
            ...TYPES_QUESTION.map((valeur) => ({ valeur, libelle: LIBELLES_TYPE[valeur] })),
          ]}
        />
        <Onglets
          items={ONGLETS_STATUT}
          valeur={statut}
          onChange={(valeur) => filtrer({ statut: valeur })}
        />
        <Selecteur
          value={tri}
          onChange={(valeur) => filtrer({ tri: valeur })}
          style={{ flex: '1 1 190px', minWidth: 0, maxWidth: 230 }}
          options={TRIS.map((option) => ({ valeur: option.valeur, libelle: option.libelle }))}
        />
        <span style={{ marginLeft: 'auto' }}>
          <Meta>
            {enRecherche
              ? `${filtrees.length} résultat${filtrees.length > 1 ? 's' : ''} sur ${questions.length} question${questions.length > 1 ? 's' : ''} filtrée${questions.length > 1 ? 's' : ''}`
              : total !== null && `${total} question${total > 1 ? 's' : ''}`}
          </Meta>
        </span>
      </div>

      {erreur && (
        <EtatErreur
          titre="Chargement interrompu"
          texte={erreur.texte}
          action={
            erreur.reessayable ? (
              <Bouton
                variante="secondaire"
                iconeGauche={<Icone nom="refresh" taille={16} />}
                onClick={() => void recharger()}
              >
                Réessayer
              </Bouton>
            ) : undefined
          }
        />
      )}

      {chargement && <Squelettes lignes={6} />}

      {!chargement && !erreur && questions.length === 0 && !filtree && (
        <EtatVide
          icone="layers"
          titre="Aucune question pour le moment"
          texte="Écrivez la première, ou collez un lot entier depuis votre tableur. Une question importée est publiée aussitôt."
          actions={
            <>
              <Bouton
                variante="secondaire"
                iconeGauche={<Icone nom="upload" taille={16} />}
                href={ROUTE_IMPORT}
              >
                Importer un lot
              </Bouton>
              <Bouton
                iconeGauche={<Icone nom="plus" taille={16} />}
                href={'/admin/questions/nouvelle' as Route}
              >
                Nouvelle question
              </Bouton>
            </>
          }
        />
      )}

      {plafondAtteint && (
        <Meta>
          Recherche limitée aux {PLAFOND_RECHERCHE} premières questions du filtre. Restreignez par
          formation, format ou statut pour chercher dans l’ensemble.
        </Meta>
      )}

      {!chargement && !erreur && filtrees.length === 0 && (filtree || questions.length > 0) && (
        <EtatVide
          icone="search"
          titre="Aucune question ne correspond"
          texte="Élargissez la recherche, ou retirez un filtre."
          actions={
            <Bouton
              variante="secondaire"
              onClick={() => {
                filtrer({ q: '', formation: 'toutes', type: 'tous', statut: 'tout' });
              }}
            >
              Effacer les filtres
            </Bouton>
          }
        />
      )}

      {!chargement && filtrees.length > 0 && (
        <div
          ref={liste}
          className="banque-liste"
          role="region"
          aria-label={`Questions, page ${pageAffichee}`}
          aria-busy={enTransit}
          tabIndex={-1}
          style={{ display: 'flex', flexDirection: 'column' }}
        >
          <div className="banque-selection-page">
            <CaseACocher
              coche={pageCochee}
              disabled={actionEnCours || enTransit}
              onChange={(coche) => cocher(visibles, coche)}
            >
              Sélectionner la page
            </CaseACocher>
            {pageCochee && total !== null && choisies.size < Math.min(total, PLAFOND_RECHERCHE) && (
              <Bouton
                variante="secondaire"
                taille="sm"
                disabled={actionEnCours || selectionEnCours || enTransit}
                onClick={() => void selectionnerLeFiltre()}
              >
                {selectionEnCours
                  ? 'Sélection…'
                  : total > PLAFOND_RECHERCHE
                    ? `Sélectionner les ${PLAFOND_RECHERCHE} premières questions du filtre`
                    : `Sélectionner les ${total} questions du filtre`}
              </Bouton>
            )}
          </div>

          <div
            className="entete-colonnes"
            style={{
              display: 'flex',
              gap: 'var(--space-5)',
              padding: '0 20px 10px',
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
              color: 'var(--neutral-60)',
            }}
          >
            <span style={{ width: 22, flex: 'none' }} />
            <span style={{ width: 82, flex: 'none' }}>Statut</span>
            <span style={{ flex: 1 }}>Question</span>
            <span style={{ width: 130, flex: 'none' }}>Format</span>
            <span style={{ width: 110, flex: 'none' }}>Modifiée</span>
            <span style={{ width: 80, flex: 'none' }} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {visibles.map((question) => (
              <div key={question.id} id={`question-${question.id}`}>
              <Carte
                rayon="var(--radius-md)"
                rembourrage="14px 20px"
                elevation="petite"
                className="ligne-tableau"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-5)',
                  // Cadre complet, jamais un filet d'un seul côté : la ligne
                  // qu'on vient de quitter se retrouve d'un coup d'œil.
                  border:
                    valeurs.surligne === question.id
                      ? '1px solid var(--accent-primary)'
                      : '1px solid transparent',
                }}
              >
                {/* La zone de toucher fait 44 px, la case 22 : la marge rend au dessin sa largeur. */}
                <span className="colonne-fixe" style={{ flex: 'none', display: 'flex', margin: '0 -11px' }}>
                  <CaseACocher
                    coche={choisies.has(question.id)}
                    disabled={actionEnCours}
                    onChange={(coche) => cocher([question], coche)}
                    libelleAccessible={`Sélectionner : ${question.enonce}`}
                  />
                </span>
                <span className="colonne-fixe" style={{ width: 82, flex: 'none' }}>
                  <EtiquetteStatut ton={TONS_STATUT[question.statut] ?? 'brouillon'}>
                    {LIBELLES_STATUT[question.statut] ?? question.statut}
                  </EtiquetteStatut>
                </span>
                <span className="colonne-souple" style={{ flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      display: 'block',
                      fontSize: 'var(--body-md-size)',
                      color: 'var(--text-body)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {question.enonce}
                  </span>
                  <Meta style={{ fontSize: 12 }}>
                    {question.formationIds
                      .map((identifiant) => nomsFormations.get(identifiant) ?? 'Formation retirée')
                      .join(' · ') || 'Aucune formation'}
                  </Meta>
                </span>
                <span
                  className="colonne-fixe"
                  style={{
                    width: 130,
                    flex: 'none',
                    fontSize: 'var(--body-sm-size)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {LIBELLES_TYPE[question.type] ?? question.type}
                </span>
                <span
                  className="colonne-fixe"
                  style={{
                    width: 110,
                    flex: 'none',
                    fontSize: 'var(--body-sm-size)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {dateCourte(question.modifieeLe)}
                </span>
                {/*
                  * Trois commandes, donc trois fois 24 px et deux interstices :
                  * 80. La colonne en valait 64, dessinee pour deux, et la
                  * corbeille y entrait a l'etroit.
                  */}
                <span
                  className="colonne-fixe"
                  style={{
                    width: 80,
                    flex: 'none',
                    display: 'flex',
                    gap: 4,
                    justifyContent: 'flex-end',
                    marginLeft: 'auto',
                  }}
                >
                  <button
                    type="button"
                    aria-label={`Modifier : ${question.enonce}`}
                    onClick={() => router.push(versEditeur(question.id) as Route)}
                    {...intention(versEditeur(question.id) as Route)}
                    style={boutonLigne}
                  >
                    <Icone nom="pencil" taille={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Dupliquer : ${question.enonce}`}
                    disabled={duplicationEnCours === question.id}
                    onClick={() => void dupliquer(question)}
                    style={boutonLigne}
                  >
                    <Icone nom="copy" taille={16} />
                  </button>

                  {/*
                    * La suppression demande avant d'effacer, dans un panneau
                    * superpose. Elle a d'abord demande ici meme, entre les
                    * icones : les trois libelles se superposaient dans une
                    * colonne large de deux icones. Voir `SupprimerQuestion`.
                    */}
                  <SupprimerQuestion
                    questionId={question.id}
                    enonce={question.enonce}
                    enCours={suppressionEnCours === question.id}
                    onSupprimer={() => supprimer(question)}
                    style={boutonLigne}
                  />
                </span>
              </Carte>
              </div>
            ))}
          </div>

          {total !== null && (
            <Pagination
              page={pageAffichee}
              total={total}
              parPage={PAR_PAGE}
              nom="questions"
              onPage={allerALaPage}
            />
          )}
        </div>
      )}

      <ActionsGroupees
        choisies={listeChoisies}
        enCours={actionEnCours}
        onEnCours={setActionEnCours}
        onVider={() => setSelection({ cle: cleSelection, choisies: AUCUNE })}
        onTerminee={(restantes, modifie) => {
          setSelection((precedente) =>
            precedente.cle === cleSelection
              ? { cle: cleSelection, choisies: new Map(restantes.map((question) => [question.id, question])) }
              : precedente,
          );
          if (modifie) recharger();
        }}
      />
    </div>
  );
}

const boutonLigne = {
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
  padding: 4,
  borderRadius: 'var(--radius-sm)',
  color: 'var(--neutral-50)',
  display: 'flex',
} as const;
