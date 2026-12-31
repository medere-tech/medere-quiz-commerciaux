'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { EtatEnregistrement, type EtatDEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Champ, ZoneDeTexte } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { useOuvrirDiffusion } from '@/composants/qualite/editeur/OuvrirDiffusion';
import { useReservePied } from '@/composants/questionnaires/reserve-pied';
import { SectionMails } from '@/composants/qualite/editeur/SectionMails';
import { SectionPlans } from '@/composants/qualite/editeur/SectionPlans';
import { SectionQuestions } from '@/composants/qualite/editeur/SectionQuestions';
import { SectionEffectif, SectionRattrapage } from '@/composants/qualite/editeur/SectionsReglages';
import { SommaireEditeur } from '@/composants/qualite/editeur/SommaireEditeur';
import { TitreDeSection } from '@/composants/qualite/editeur/TitreDeSection';
import { useCopieDeTravail } from '@/composants/qualite/editeur/useCopieDeTravail';
import {
  ancreDuChamp,
  ancreSection,
  champDeLAncre,
  comparerPourConflit,
  compteParSection,
  contenuSeul,
  libelleEnregistreA,
  listeDesSections,
  memeContenu,
  MESSAGE_ENREGISTREMENT_RESEAU,
  MESSAGE_RELECTURE_IMPOSSIBLE,
  MESSAGE_SAISIES_ILLISIBLES,
  messageAutres,
  messageCopieEnEchec,
  problemesDu,
  problemesVisibles,
  quand,
  questionDuChamp,
  questionNeuve,
  quiDansUnePhrase,
  titreDuResume,
  type EditionRelue,
} from '@/lib/qualite/editeur';
import { dateDuMail } from '@/lib/questionnaires/mail';
import {
  MESSAGE_FAUTES_D_ECRITURE,
  problemesAvantOuverture,
  problemesDEcritureDuBrouillon,
  type ContenuEdition,
  type ProblemeEdition,
} from '@/lib/questionnaires/modele';

// L'aperçu tire les écrans du salarié : il ne se charge qu'au clic sur « Aperçu ».
/**
 * L'aperçu (15 ko) n'est téléchargé qu'à l'intention — survol ou focus du bouton —, ou au clic.
 *
 * **Pas de `next/dynamic` ici, et c'est mesuré.** Un composant paresseux se suspend à son premier
 * rendu même quand son module est déjà là, et React 19 retient alors la révélation d'environ
 * 300 ms : le premier clic sur « Aperçu » prenait 445 à 494 ms, module préchargé ou non, contre
 * 40 à 66 ms aux clics suivants. Le composant est donc gardé dans un état une fois chargé, et
 * rendu directement : rien ne se suspend.
 */
const chargerApercu = () => import('@/composants/qualite/apercu/ApercuEdition');
type ComposantApercu = Awaited<ReturnType<typeof chargerApercu>>['ApercuEdition'];

const TITRE_APERCU_IMPOSSIBLE = 'L’aperçu montre un brouillon complet : corrigez d’abord ce qui manque.';

/** Le délai au-delà duquel un enregistrement sans réponse est tenu pour perdu. */
const DELAI_ENREGISTREMENT_MS = 15_000;

/** Ce que le serveur a, et que l'éditeur a vu en dernier. */
type Enregistre = { contenu: ContenuEdition; version: number; leMs: number | null };

/** La version de l'autre, relue après le refus. `null` : la relecture a échoué. */
type Sienne = { contenu: ContenuEdition; version: number; par: string | null; leMs: number | null };

type Conflit = {
  message: string;
  sienne: Sienne | null;
  /** La version d'où l'on était parti ; `null` quand on ne la connaît plus (copie reprise). */
  depart: ContenuEdition | null;
};

export type ProprietesEditeur = {
  editionId: string;
  questionnaireId: string;
  titreQuestionnaire: string;
  numero: number;
  contenu: ContenuEdition;
  version: number;
  modifieLeMs: number | null;
  modifiePar: string | null;
  /** L'adresse de la personne connectée : un conflit avec soi-même se dit autrement. */
  moi: string;
  /** Sa copie de travail, avec son contenu ; `null` sans copie, ou périmée. */
  maCopie: { contenu: ContenuEdition; versionDeBase: number; ecriteLeMs: number } | null;
  /** Les copies des autres : un nom et un instant, jamais leur contenu. */
  autres: readonly { par: string; ecriteLeMs: number }[];
  /** Les destinataires du rapport d'état ; `null` s'ils sont illisibles. */
  destinatairesRapport: readonly string[] | null;
  /** Le lien de l'édition dans l'espace qualité, que le rapport d'état porte : l'aperçu le montre. */
  lienQualite: string;
};

function libelleEnregistre(ms: number | null): string | undefined {
  if (ms === null) return undefined;
  return dateDuMail(new Date(ms)) === dateDuMail(new Date()) ? libelleEnregistreA(ms) : `Enregistré le ${dateDuMail(new Date(ms))}`;
}

/** Le refus dit par l'état lui-même, avec le nombre de champs en cause : corriger l'un ne laisse pas croire que tout l'est. */
function libelleRefus(champs: number): string {
  return `Non enregistré : ${champs} ${champs > 1 ? 'champs' : 'champ'} à corriger`;
}

/**
 * Le premier champ en cause **dans l'ordre de la page**, pas dans celui de la
 * validation (les mails avant les plans) : c'est celui qu'on attend en
 * descendant. Un champ d'une question repliée n'a pas encore de nœud : sa
 * question le place. Ce qui n'a aucun nœud passe en dernier.
 */
function premierDansLaPage(champs: readonly string[]): string | null {
  const noeud = (champ: string) => {
    const question = questionDuChamp(champ);
    return document.getElementById(ancreDuChamp(champ)) ?? (question === null ? null : document.getElementById(`question-${question}`));
  };
  const places = champs.map((champ) => ({ champ, element: noeud(champ) }));
  places.sort((a, b) => {
    if (!a.element || !b.element) return a.element ? -1 : b.element ? 1 : 0;
    if (a.element === b.element) return 0;
    return a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  return places[0]?.champ ?? null;
}

/**
 * B3 · Éditer un brouillon (maquette 10, `q-qual-editor.jsx`) : la structure,
 * le sommaire, les sept sections, l'enregistrement et le conflit, les erreurs
 * par section.
 *
 * **Un brouillon peut être incomplet, pas mal écrit** (décision du 2 décembre
 * 2026). Deux choses refusent l'enregistrement, ici avant tout envoi, et au
 * serveur pour ce qui est des mails :
 *
 * - une **faute d'écriture** — dans un mail, une variable qu'il n'a pas ou une
 *   accolade isolée ; dans un plan, toute variable et toute accolade
 *   (`problemesDEcritureDuBrouillon`) —, pointée dans le texte par sa section ;
 * - une **saisie illisible** — « quinze » dans un nombre, une date à moitié
 *   tapée —, que le contenu ne peut pas porter : l'enregistrer, ce serait
 *   enregistrer un champ vide à sa place.
 *
 * Un avis le dit, et mène à chaque champ en cause ; il disparaît dès que tout
 * est corrigé. Rien n'est perdu entre-temps : la copie de travail continue.
 *
 * **Rien de ce qu'elle a tapé ne se perd** (décision du 1er décembre 2026) :
 *
 * - **onglet fermé** : le navigateur demande confirmation tant qu'il reste
 *   des modifications, et la copie de travail les garde côté serveur
 *   (`useCopieDeTravail`) ; au retour, elle est proposée ;
 * - **réseau coupé à l'enregistrement** : rien ne quitte l'écran, l'avis le
 *   dit, et l'enregistrement se relance seul au retour du réseau ;
 * - **conflit** : rien n'est rechargé. L'éditeur relit la version de l'autre,
 *   dit ce que chacun a modifié, section par section, et laisse choisir :
 *   garder la sienne, ou prendre l'autre — ce second choix se confirme.
 *
 * Les problèmes viennent de `problemesAvantOuverture`, la règle même du
 * serveur : chacun à côté de son champ, et un résumé en tête qui mène à
 * chacun.
 */
export function EditeurBrouillon(proprietes: ProprietesEditeur) {
  const { editionId, questionnaireId, titreQuestionnaire, numero, moi, autres } = proprietes;

  const [contenu, setContenu] = useState<ContenuEdition>(proprietes.contenu);
  const [enregistre, setEnregistre] = useState<Enregistre>({
    contenu: proprietes.contenu,
    version: proprietes.version,
    leMs: proprietes.modifieLeMs,
  });
  const [enCours, setEnCours] = useState(false);
  const [panne, setPanne] = useState<string | null>(null);
  const [conflit, setConflit] = useState<Conflit | null>(null);
  const [plusBrouillon, setPlusBrouillon] = useState<string | null>(null);
  const [copieEnSuspens, setCopieEnSuspens] = useState(proprietes.maCopie);
  const [confirmerLaSienne, setConfirmerLaSienne] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [ouverte, setOuverte] = useState<number | null>(proprietes.contenu.questions.length > 0 ? 0 : null);
  // Le champ à rejoindre après un lien du résumé ou un ajout ; le compteur provoque le rendu qui le rejoint.
  const cible = useRef<string | null>(null);
  const [demandesDeFocus, setDemandesDeFocus] = useState(0);
  // Les champs quittés, et la première tentative d'enregistrement : ce qui fait apparaître les problèmes.
  const [quittes, setQuittes] = useState<ReadonlySet<string>>(() => new Set());
  const [tentative, setTentative] = useState(false);
  // Les saisies que le contenu ne peut pas porter, par champ ; et le dernier enregistrement qu'elles ont refusé.
  const [illisibles, setIllisibles] = useState<Readonly<Record<string, string>>>({});
  const [refuse, setRefuse] = useState(false);
  const [apercu, setApercu] = useState(false);
  const [ApercuEdition, setApercuEdition] = useState<ComposantApercu | null>(null);
  // Le module de l'aperçu introuvable au clic : la frontière d'erreur de la page le dit, comme pour tout module.
  const [panneApercu, setPanneApercu] = useState<{ erreur: unknown } | null>(null);
  if (panneApercu) throw panneApercu.erreur;

  const abandon = useRef<AbortController | null>(null);
  const demande = useRef(false);
  const { refPied, styleCorps } = useReservePied<HTMLDivElement>();

  const modifie = !memeContenu(contenu, enregistre.contenu);
  // Une saisie illisible remplace, sur son champ, ce que la règle dirait du `null` qu'elle a laissé.
  const problemes = useMemo(() => {
    const regle = problemesAvantOuverture(contenu).filter((probleme) => !(probleme.champ in illisibles));
    return [...regle, ...Object.entries(illisibles).map(([champ, message]) => ({ champ, message }))];
  }, [contenu, illisibles]);
  // Ce qui refuse l'enregistrement, à l'instant : l'avis de refus suit les corrections.
  const bloquants = useMemo(
    () => [
      ...problemesDEcritureDuBrouillon(contenu),
      ...Object.entries(illisibles).map(([champ, message]) => ({ champ, message })),
    ],
    [contenu, illisibles],
  );
  // Le sommaire informe : il compte tout. Les champs et le résumé n'accusent qu'après coup.
  const erreursParSection = useMemo(() => compteParSection(problemes), [problemes]);
  const visibles = useMemo(() => problemesVisibles(problemes, quittes, tentative), [problemes, quittes, tentative]);

  const { etat: copie, tropLong } = useCopieDeTravail({
    editionId,
    contenu,
    versionDeBase: enregistre.version,
    active: modifie && copieEnSuspens === null && plusBrouillon === null,
  });

  // Onglet fermé ou rechargé avec des modifications : le navigateur demande confirmation.
  useEffect(() => {
    if (!modifie) return;
    const retenir = (evenement: BeforeUnloadEvent) => {
      evenement.preventDefault();
      evenement.returnValue = '';
    };
    window.addEventListener('beforeunload', retenir);
    return () => window.removeEventListener('beforeunload', retenir);
  }, [modifie]);

  useEffect(() => () => abandon.current?.abort(), []);

  // Un lien du résumé : la question se déplie, puis le champ prend le focus.
  useEffect(() => {
    if (cible.current === null) return;
    const element = document.getElementById(cible.current);
    cible.current = null;
    if (!element) return;
    element.scrollIntoView({ block: 'center' });
    const champ =
      element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
        ? element
        : element.querySelector<HTMLElement>('input, textarea, button') ?? element;
    champ.focus({ preventScroll: true });
  }, [demandesDeFocus]);

  function rejoindre(ancre: string) {
    cible.current = ancre;
    setDemandesDeFocus((avant) => avant + 1);
  }

  function modifier(miseAJour: (avant: ContenuEdition) => ContenuEdition) {
    setContenu(miseAJour);
  }

  function remplacerTout(nouveau: ContenuEdition) {
    setContenu(nouveau);
    // Les champs se remontent sur le nouveau contenu : leurs saisies illisibles disparaissent avec eux.
    setIllisibles({});
    setRefuse(false);
    setGeneration((avant) => avant + 1);
    setOuverte(nouveau.questions.length > 0 ? 0 : null);
  }

  /** Après un refus 409 : relire la version en place, pour savoir s'il s'agit d'un conflit. */
  async function relireApresRefus(message: string, depart: ContenuEdition, signal: AbortSignal) {
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}`, { signal });
      const corps = (await reponse.json().catch(() => ({}))) as { edition?: EditionRelue };
      const edition = corps.edition;
      if (!reponse.ok || !edition) {
        setConflit({ message, sienne: null, depart });
        return;
      }
      if (edition.statut !== 'brouillon') {
        setPlusBrouillon(message);
        return;
      }
      setConflit({
        message,
        depart,
        sienne: {
          contenu: contenuSeul(edition),
          version: edition.version,
          par: edition.modifiePar,
          leMs: edition.modifieLeMs,
        },
      });
    } catch (erreur) {
      if (signal.aborted) return;
      console.error('Relecture du brouillon impossible', erreur);
      setConflit({ message, sienne: null, depart });
    }
  }

  function signalerSaisie(champ: string, message: string | null) {
    setIllisibles((avant) => {
      if (message === null) {
        if (!(champ in avant)) return avant;
        const reste = { ...avant };
        delete reste[champ];
        return reste;
      }
      return avant[champ] === message ? avant : { ...avant, [champ]: message };
    });
  }

  /**
   * Depuis le pied du téléphone, l'avis de refus est des milliers de pixels
   * plus haut (6 063 mesurés à 360 px, le 4 décembre 2026) : le refus mène
   * donc au premier champ en cause, défilé jusqu'à lui et focalisé. Depuis la
   * barre du haut, l'avis s'affiche à côté du bouton : rien ne bouge.
   */
  function mener(depuisLePied: boolean) {
    if (!depuisLePied) return;
    const premier = premierDansLaPage(bloquants.map((probleme) => probleme.champ));
    if (premier !== null) allerAuChamp(premier);
  }

  async function enregistrer(versionLue: number = enregistre.version, depuisLePied = false) {
    if (demande.current) return;
    setTentative(true);
    // Refusé ici, sans aller-retour : le serveur refuserait les mêmes fautes, et ne verrait pas les saisies illisibles.
    if (bloquants.length > 0) {
      setRefuse(true);
      setPanne(null);
      mener(depuisLePied);
      return;
    }
    setRefuse(false);
    demande.current = true;
    const envoye = contenu;
    const depart = enregistre.contenu;
    setEnCours(true);
    setPanne(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    const delai = setTimeout(() => controleur.abort(new DOMException('Délai dépassé', 'TimeoutError')), DELAI_ENREGISTREMENT_MS);
    try {
      const reponse = await fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contenu: envoye, versionLue }),
        signal: controleur.signal,
      });
      const corps = (await reponse.json().catch(() => ({}))) as {
        version?: unknown;
        erreur?: unknown;
        problemes?: unknown;
      };
      const message = typeof corps.erreur === 'string' ? corps.erreur : null;
      if (reponse.ok && typeof corps.version === 'number') {
        setEnregistre({ contenu: envoye, version: corps.version, leMs: Date.now() });
        setConflit(null);
      } else if (reponse.status === 409 && message) {
        await relireApresRefus(message, depart, controleur.signal);
      } else if (reponse.status === 422 && Array.isArray(corps.problemes) && bloquants.length > 0) {
        // Le serveur refuse ce que l'écran voit aussi : l'avis de refus le montre, champ par champ.
        setRefuse(true);
        mener(depuisLePied);
      } else {
        setPanne(message ?? MESSAGE_ENREGISTREMENT_RESEAU);
      }
    } catch (erreur) {
      // Démonté : il n'y a plus d'écran. Délai dépassé : c'est une panne de réseau.
      if (controleur.signal.aborted && controleur.signal.reason?.name !== 'TimeoutError') return;
      console.error('Enregistrement du brouillon impossible', erreur);
      setPanne(MESSAGE_ENREGISTREMENT_RESEAU);
    } finally {
      clearTimeout(delai);
      demande.current = false;
    }
    setEnCours(false);
  }

  // Réseau revenu après un enregistrement en échec : une nouvelle tentative, une seule.
  // `useLayoutEffect` : l'écoute commence avec l'avis. Un effet ordinaire la posait un instant plus
  // tard, et un réseau revenu entre les deux ne relançait rien.
  useLayoutEffect(() => {
    if (panne !== MESSAGE_ENREGISTREMENT_RESEAU) return;
    const relancer = () => void enregistrer();
    window.addEventListener('online', relancer, { once: true });
    return () => window.removeEventListener('online', relancer);
  });

  function abandonnerMaCopie() {
    void fetch(`/api/qualite/editions/${encodeURIComponent(editionId)}/copie-de-travail`, { method: 'DELETE' }).then(
      (reponse) => {
        if (!reponse.ok) console.error(`Abandon de la copie de travail refusé : ${reponse.status}.`);
      },
      (erreur: unknown) => console.error('Abandon de la copie de travail impossible', erreur),
    );
  }

  function reprendreLaCopie() {
    const reprise = copieEnSuspens;
    if (!reprise) return;
    setCopieEnSuspens(null);
    remplacerTout(reprise.contenu);
    // Commencée sur une version qui a bougé depuis : le conflit est là, on le dit tout de suite.
    if (reprise.versionDeBase !== proprietes.version) {
      setConflit({
        message:
          `Ce brouillon a été enregistré par ${quiDansUnePhrase(proprietes.modifiePar, moi)} ` +
          `${proprietes.modifieLeMs === null ? '' : `${quand(proprietes.modifieLeMs)} `}` +
          'après le début de vos modifications. Elles n’ont pas encore été enregistrées.',
        depart: null,
        sienne: {
          contenu: proprietes.contenu,
          version: proprietes.version,
          par: proprietes.modifiePar,
          leMs: proprietes.modifieLeMs,
        },
      });
    }
  }

  function prendreLaSienne() {
    const sienne = conflit?.sienne;
    if (!sienne) return;
    setConfirmerLaSienne(false);
    setEnregistre({ contenu: sienne.contenu, version: sienne.version, leMs: sienne.leMs });
    remplacerTout(sienne.contenu);
    setConflit(null);
    abandonnerMaCopie();
  }

  /** Un champ quitté : ses problèmes se montrent. Passer d'une option à l'autre ne quitte pas les options. */
  function surQuitter(evenement: React.FocusEvent<HTMLDivElement>) {
    const porteur = (evenement.target as HTMLElement).closest<HTMLElement>('[id^="champ-"]');
    if (!porteur) return;
    if (evenement.relatedTarget instanceof Node && porteur.contains(evenement.relatedTarget)) return;
    const champ = champDeLAncre(porteur.id);
    if (!champ || quittes.has(champ)) return;
    setQuittes((avant) => new Set(avant).add(champ));
  }

  function allerAuChamp(champ: string) {
    const question = questionDuChamp(champ);
    if (question !== null) setOuverte(question);
    rejoindre(ancreDuChamp(champ));
  }

  const erreursDu = (champ: string) => problemesDu(visibles, champ);

  const refusVisible = refuse && bloquants.length > 0;
  const champsRefuses = new Set(bloquants.map((probleme) => probleme.champ)).size;
  const etat: EtatDEnregistrement = enCours
    ? 'enCours'
    : panne || conflit || refusVisible
      ? 'erreur'
      : modifie
        ? 'modifie'
        : 'enregistre';
  const libelleEtat =
    etat === 'enregistre'
      ? libelleEnregistre(enregistre.leMs)
      : etat === 'erreur' && refusVisible && !panne && !conflit
        ? libelleRefus(champsRefuses)
        : undefined;
  const peutEnregistrer = modifie && !enCours && conflit === null && plusBrouillon === null && copieEnSuspens === null;
  const retour = `/qualite/questionnaires/${encodeURIComponent(questionnaireId)}` as Route;

  const ouverture = useOuvrirDiffusion({
    editionId,
    numero,
    enregistre: enregistre.contenu,
    version: enregistre.version,
    modifie,
    bloque: enCours || conflit !== null || plusBrouillon !== null || copieEnSuspens !== null,
    destinataires: proprietes.destinatairesRapport,
    onAller: allerAuChamp,
  });

  async function chargerLApercu() {
    const charge = await chargerApercu();
    setApercuEdition(() => charge.ApercuEdition);
  }

  function prechargerApercu() {
    if (ApercuEdition) return;
    chargerLApercu().catch(() => {
      // Un préchargement manqué ne dit rien encore : le clic redemande le module, et c'est lui qui rend l'échec.
    });
  }

  function montrerApercu() {
    if (problemes.length > 0) ouverture.montrerManques(problemes, TITRE_APERCU_IMPOSSIBLE);
    else if (ApercuEdition) setApercu(true);
    else chargerLApercu().then(() => setApercu(true), (erreur: unknown) => setPanneApercu({ erreur }));
  }

  const boutonApercu = (taille: 'sm' | 'lg') => (
    <Bouton
      taille={taille}
      variante={taille === 'sm' ? 'secondaire' : 'fantome'}
      iconeGauche={<Icone nom="eye" taille={taille === 'sm' ? 14 : 16} />}
      onPointerEnter={prechargerApercu}
      onFocus={prechargerApercu}
      onClick={montrerApercu}
    >
      Aperçu
    </Bouton>
  );

  const boutonEnregistrer = (depuisLePied: boolean) => (
    <Bouton
      taille="lg"
      variante="secondaire"
      disabled={!peutEnregistrer}
      onClick={() => void enregistrer(enregistre.version, depuisLePied)}
    >
      Enregistrer
    </Bouton>
  );

  return (
    <div className="page-qualite page-editeur" style={styleCorps}>
      <div className="qualite-q-entete">
        <Link href={retour} className="retour-statistiques qualite-retour">
          <Icone nom="chevronRight" taille={16} style={{ transform: 'rotate(180deg)' }} />
          {titreQuestionnaire}
        </Link>
        <h1 className="qualite-titre">Édition n° {numero}</h1>
      </div>

      <div className="editeur-barre">
        <span className="editeur-barre-etat">
          <EtiquetteQuestionnaire ton="neutre">Brouillon</EtiquetteQuestionnaire>
          <span className="editeur-barre-etat-texte">
            <EtatEnregistrement etat={etat} libelle={libelleEtat} />
          </span>
          {/* Au téléphone, les deux gestes de la barre passent à côté de l'étiquette (maquette 10, B3, 375). */}
          <span className="editeur-barre-etroite">
            {boutonApercu('sm')}
            {ouverture.bouton('sm')}
          </span>
        </span>
        <span className="editeur-barre-action">
          {boutonApercu('lg')}
          {boutonEnregistrer(false)}
          {ouverture.bouton('lg')}
        </span>
      </div>
      {copie.statut === 'enEchec' && modifie && <p className="editeur-copie-echec">{messageCopieEnEchec(copie.depuisMs)}</p>}

      <div className="editeur-avis">
        {plusBrouillon && (
          <Avis
            titre="Ce brouillon ne se modifie plus"
            action={
              <Bouton taille="md" variante="secondaire" href={retour}>
                Voir le questionnaire
              </Bouton>
            }
          >
            {plusBrouillon}
          </Avis>
        )}
        {refusVisible && (
          <Avis titre="Vos modifications n’ont pas été enregistrées">
            <span className="editeur-conflit-texte">
              {bloquants.some((probleme) => !(probleme.champ in illisibles))
                ? MESSAGE_FAUTES_D_ECRITURE
                : MESSAGE_SAISIES_ILLISIBLES}
              <ul className="editeur-refus-liste">
                {bloquants.map((probleme, rang) => (
                  <li key={`${probleme.champ}-${rang}`}>
                    <a
                      href={`#${ancreDuChamp(probleme.champ)}`}
                      onClick={(evenement) => {
                        evenement.preventDefault();
                        allerAuChamp(probleme.champ);
                      }}
                    >
                      {probleme.message}
                    </a>
                  </li>
                ))}
              </ul>
            </span>
          </Avis>
        )}
        {panne && (
          <Avis
            titre="Vos modifications n’ont pas été enregistrées"
            action={
              <Bouton taille="md" variante="secondaire" onClick={() => void enregistrer()} disabled={enCours}>
                Réessayer
              </Bouton>
            }
          >
            {panne}
          </Avis>
        )}
        {conflit && <AvisConflit conflit={conflit} contenu={contenu} moi={moi} enCours={enCours}
          onGarder={(version) => void enregistrer(version)}
          onPrendre={() => setConfirmerLaSienne(true)}
          onRelire={() => {
            const controleur = new AbortController();
            abandon.current = controleur;
            void relireApresRefus(conflit.message, conflit.depart ?? enregistre.contenu, controleur.signal);
          }}
        />}
        {tropLong && modifie && (
          <Avis ton="neutre" titre="Enregistrez avant de fermer l’onglet">
            Ce brouillon est trop long pour être copié au moment où vous fermez l’onglet : les dernières secondes de
            frappe pourraient être perdues. La copie régulière continue toutes les cinq secondes.
          </Avis>
        )}
        {autres.length > 0 && !conflit && <Avis ton="info">{messageAutres(autres)}</Avis>}
      </div>

      <div className="editeur-grille">
        <aside className="editeur-colonne-sommaire">
          <SommaireEditeur erreurs={erreursParSection} />
        </aside>
        <div className="editeur-colonne-travail" key={generation} onBlur={surQuitter}>
          {tentative && problemes.length > 0 && <ResumeErreurs problemes={problemes} onAller={allerAuChamp} />}

          <section id={ancreSection('titre')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-titre">
            <TitreDeSection id="titre-titre" numero={1}>
              Titre et description
            </TitreDeSection>
            <div className="editeur-champs">
              <Champ
                id={ancreDuChamp('titre')}
                label="Titre"
                aide="C’est lui que le salarié voit."
                erreurs={problemesDu(visibles, 'titre')}
                value={contenu.titre}
                onChange={(titre) => modifier((avant) => ({ ...avant, titre }))}
              />
              <ZoneDeTexte
                id={ancreDuChamp('description')}
                label="Description"
                aide="Lue par le salarié avant de commencer."
                erreurs={problemesDu(visibles, 'description')}
                lignes={4}
                value={contenu.description}
                onChange={(description) => modifier((avant) => ({ ...avant, description }))}
              />
            </div>
          </section>

          <SectionQuestions
            questions={contenu.questions}
            problemes={visibles}
            ouverte={ouverte}
            onOuvrir={setOuverte}
            onChange={(questions) => modifier((avant) => ({ ...avant, questions }))}
            onAjouter={() => {
              const index = contenu.questions.length;
              modifier((avant) => ({ ...avant, questions: [...avant.questions, questionNeuve()] }));
              setOuverte(index);
              rejoindre(ancreDuChamp(`questions.${index}.enonce`));
            }}
          />

          <SectionSeuil
            seuil={contenu.seuil}
            erreurs={problemesDu(visibles, 'seuil')}
            onChange={(seuil) => modifier((avant) => ({ ...avant, seuil }))}
          />

          <SectionPlans
            plans={contenu.plansAction}
            erreurs={erreursDu}
            montrer={(champ) => tentative || quittes.has(champ)}
            onChange={(plansAction) => modifier((avant) => ({ ...avant, plansAction }))}
          />

          <SectionMails
            contenu={contenu}
            erreurs={erreursDu}
            montrer={(champ) => tentative || quittes.has(champ)}
            onChange={(cle, mail) => modifier((avant) => ({ ...avant, [cle]: mail }))}
          />

          <SectionEffectif
            effectif={contenu.effectifConcerne}
            cloture={contenu.cloturePrevueLe}
            erreurs={erreursDu}
            onEffectif={(effectifConcerne) => modifier((avant) => ({ ...avant, effectifConcerne }))}
            onCloture={(cloturePrevueLe) => modifier((avant) => ({ ...avant, cloturePrevueLe }))}
            signaler={signalerSaisie}
          />

          <SectionRattrapage
            delai={contenu.delaiRattrapageJours}
            rappel={contenu.rappelAvantEcheanceJours}
            erreurs={erreursDu}
            onDelai={(delaiRattrapageJours) => modifier((avant) => ({ ...avant, delaiRattrapageJours }))}
            onRappel={(rappelAvantEcheanceJours) => modifier((avant) => ({ ...avant, rappelAvantEcheanceJours }))}
            signaler={signalerSaisie}
          />
        </div>
      </div>

      <div className="editeur-pied" ref={refPied}>
        <div className="editeur-pied-contenu">
          <span className="editeur-pied-etat">
            <EtatEnregistrement etat={etat} libelle={libelleEtat} taille={12} />
          </span>
          {boutonEnregistrer(true)}
        </div>
      </div>

      {ouverture.dialogue}

      {apercu && ApercuEdition && (
        <ApercuEdition
          contenu={contenu}
          numero={numero}
          destinataires={proprietes.destinatairesRapport ?? []}
          lienQualite={proprietes.lienQualite}
          onQuitter={() => setApercu(false)}
        />
      )}

      <Dialogue
        ouvert={copieEnSuspens !== null}
        onFermer={() => {}}
        fermetureBloquee
        titre="Reprendre vos modifications non enregistrées ?"
        sousTitre={
          copieEnSuspens
            ? `Vous avez modifié ce brouillon ${quand(copieEnSuspens.ecriteLeMs)} sans l’enregistrer. Vos modifications ont été gardées.` +
              (copieEnSuspens.versionDeBase !== proprietes.version
                ? ' Le brouillon a été enregistré depuis : en les reprenant, vous choisirez entre les deux versions.'
                : '')
            : undefined
        }
        actions={
          <>
            <Bouton
              taille="md"
              variante="secondaire"
              onClick={() => {
                setCopieEnSuspens(null);
                abandonnerMaCopie();
              }}
            >
              Les abandonner
            </Bouton>
            <Bouton taille="md" onClick={reprendreLaCopie}>
              Les reprendre
            </Bouton>
          </>
        }
      />

      <Dialogue
        ouvert={confirmerLaSienne}
        onFermer={() => setConfirmerLaSienne(false)}
        titre="Abandonner vos modifications ?"
        sousTitre={`L’éditeur reprend la version enregistrée par ${quiDansUnePhrase(conflit?.sienne?.par ?? null, moi)}. Ce que vous avez modifié depuis est perdu.`}
        actions={
          <>
            <Bouton taille="md" variante="secondaire" onClick={() => setConfirmerLaSienne(false)}>
              Annuler
            </Bouton>
            <Bouton taille="md" onClick={prendreLaSienne}>
              Abandonner mes modifications
            </Bouton>
          </>
        }
      />
    </div>
  );
}

function AvisConflit({
  conflit,
  contenu,
  moi,
  enCours,
  onGarder,
  onPrendre,
  onRelire,
}: {
  conflit: Conflit;
  contenu: ContenuEdition;
  moi: string;
  enCours: boolean;
  onGarder: (version: number) => void;
  onPrendre: () => void;
  onRelire: () => void;
}) {
  const { sienne } = conflit;
  if (!sienne) {
    return (
      <Avis
        titre={conflit.message}
        action={
          <Bouton taille="md" variante="secondaire" onClick={onRelire}>
            Relire sa version
          </Bouton>
        }
      >
        {MESSAGE_RELECTURE_IMPOSSIBLE}
      </Avis>
    );
  }
  const qui = quiDansUnePhrase(sienne.par, moi);
  const comparaison = comparerPourConflit(conflit.depart, contenu, sienne.contenu);
  return (
    <Avis
      titre={conflit.message}
      action={
        <span className="editeur-conflit-actions">
          <Bouton taille="md" variante="secondaire" onClick={onPrendre} disabled={enCours}>
            Prendre la sienne
          </Bouton>
          <Bouton taille="md" onClick={() => onGarder(sienne.version)} disabled={enCours}>
            Garder ma version
          </Bouton>
        </span>
      }
    >
      <span className="editeur-conflit-texte">
        Vos modifications sont toujours à l’écran : rien n’est perdu.
        {comparaison.connue ? (
          <>
            {/* Avec soi-même, « par vous » des deux côtés ne dirait rien : ce sont deux fenêtres. */}
            <span>
              {sienne.par === moi ? 'Modifiées dans l’autre fenêtre' : `Modifiées par ${qui}`} :{' '}
              {listeDesSections(comparaison.parL_Autre)}.
            </span>
            <span>
              {sienne.par === moi ? 'Modifiées dans celle-ci' : 'Modifiées par vous'} :{' '}
              {listeDesSections(comparaison.parMoi)}.
            </span>
          </>
        ) : (
          <span>Sections qui diffèrent entre les deux versions : {listeDesSections(comparaison.differentes)}.</span>
        )}
        <span>« Garder ma version » remplace la sienne ; « Prendre la sienne » abandonne vos modifications.</span>
      </span>
    </Avis>
  );
}

function ResumeErreurs({
  problemes,
  onAller,
}: {
  problemes: readonly ProblemeEdition[];
  onAller: (champ: string) => void;
}) {
  return (
    <section className="editeur-resume" aria-labelledby="titre-resume">
      <h2 id="titre-resume" className="editeur-resume-titre">
        <Icone nom="alert" taille={17} />
        {titreDuResume(problemes.length)}
      </h2>
      <ul className="editeur-resume-liste">
        {problemes.map((probleme, rang) => {
          return (
            <li key={`${probleme.champ}-${rang}`}>
              <a
                href={`#${ancreDuChamp(probleme.champ)}`}
                onClick={(evenement) => {
                  evenement.preventDefault();
                  onAller(probleme.champ);
                }}
              >
                {probleme.message}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Section 3, le seuil : un entier de 1 à 100. La saisie vit en texte, pour
 * qu'un champ vidé reste vide à l'écran ; le contenu reçoit le nombre lu, ou
 * 0 — que la validation refuse, avec son message —, jamais une valeur
 * inventée.
 */
function SectionSeuil({
  seuil,
  erreurs,
  onChange,
}: {
  seuil: number;
  erreurs: string[];
  onChange: (seuil: number) => void;
}) {
  const [saisie, setSaisie] = useState(String(seuil));
  return (
    <section id={ancreSection('seuil')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-seuil">
      <TitreDeSection id="titre-seuil" numero={3}>
        Seuil de réussite
      </TitreDeSection>
      <div className="editeur-champs">
        <Champ
          id={ancreDuChamp('seuil')}
          label="Seuil"
          inputMode="numeric"
          style={{ maxWidth: 220 }}
          suffixe={<span className="editeur-suffixe">%</span>}
          aide="Un salarié réussit s’il obtient au moins ce pourcentage de bonnes réponses. Le pourcentage n’est jamais arrondi vers le haut : 26 sur 29 font 89 %."
          erreurs={erreurs}
          value={saisie}
          onChange={(texte) => {
            setSaisie(texte);
            const lu = Number(texte.replace(',', '.'));
            onChange(texte.trim() === '' || !Number.isFinite(lu) ? 0 : lu);
          }}
        />
      </div>
    </section>
  );
}
