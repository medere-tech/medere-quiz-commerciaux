'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { ChoixSegmente } from '@/composants/ds/ChoixSegmente';
import { Icone } from '@/composants/ds/Icone';
import { Carte } from '@/composants/ds/primitives';
import { FournisseurApercu, type CanalApercu, type Destination } from '@/composants/questionnaires/canal';
import { EcranEdition } from '@/composants/questionnaires/EcranEdition';
import { EnTeteFocus } from '@/composants/questionnaires/EnTeteFocus';
import { Passation } from '@/composants/questionnaires/Passation';
import { Recapitulatif } from '@/composants/questionnaires/Recapitulatif';
import { estTerminee, proprietesResultat, ResultatTentative } from '@/composants/questionnaires/ResultatTentative';
import {
  commencerDansLApercu,
  issueDansLApercu,
  mailsDExemple,
  repondreDansLApercu,
  reponsesPourLIssue,
  terminerDansLApercu,
  vueDeLApercu,
  type TentativeApercu,
} from '@/lib/qualite/apercu';
import type { ContenuEdition } from '@/lib/questionnaires/modele';
import { premiereSansReponse, proprietesRecapitulatif } from '@/lib/questionnaires/presentation';

/**
 * B4 · L'aperçu d'un brouillon (maquette `q-qual-misc.jsx`, B4Preview et
 * B4Mails) : **les écrans mêmes du salarié**, A2 à A8, sur une passation en
 * mémoire (`canal.tsx`, `apercu.ts`).
 *
 * - **Le contenu est celui de l'éditeur**, enregistré ou non : l'aperçu montre
 *   ce qu'on vient d'écrire. Rien n'est écrit, ni en base ni dans le navigateur.
 * - **Les deux fins se voient d'un geste** : « Réussite » ou « Sous le seuil »
 *   remplit une tentative pour cette issue et la termine par la règle du
 *   serveur — le résultat affiché est celui que le serveur rendrait pour ces
 *   réponses. On peut aussi répondre soi-même.
 * - **Les trois mails**, rendus par les fonctions de l'envoi, avec des valeurs
 *   d'exemple.
 * - **Au bureau, la largeur d'un téléphone** : un cadre de 375 px, où les
 *   règles de média du parcours s'appliquent pour de vrai. Il tient sa propre
 *   passation, qui repart de l'introduction (décision du 3 décembre 2026).
 *
 * Posé sur la page, par-dessus l'éditeur, qui reste monté : on le quitte et
 * l'on retrouve l'éditeur tel quel, défilement compris.
 */

export type ProprietesApercu = {
  contenu: ContenuEdition;
  numero: number;
  /** Les destinataires du rapport d'état, tels que le questionnaire les porte. */
  destinataires: readonly string[];
  /** Le lien que le rapport d'état met vers l'édition dans l'espace qualité. */
  lienQualite: string;
};

type Ecran = 'edition' | 'passation' | 'recapitulatif' | 'resultat';
type Vue = 'passation' | 'mails';
type Issue = 'reussite' | 'echec';
/** Une issue demandée : le jeton change à chaque demande, même répétée. */
type DemandeIssue = { issue: Issue; jeton: number };

const ITEMS_ISSUE = [
  { valeur: 'reussite', libelle: 'Réussite' },
  { valeur: 'echec', libelle: 'Sous le seuil' },
] as const;
const ITEMS_LARGEUR = [
  { valeur: 'bureau', libelle: 'Bureau' },
  { valeur: 'telephone', libelle: 'Téléphone' },
] as const;
const ITEMS_VUE = [
  { valeur: 'passation', libelle: 'Passation' },
  { valeur: 'mails', libelle: 'Mails' },
] as const;

/** Le message que le cadre du téléphone reçoit de l'aperçu qui le porte. */
export type MessageCadre = {
  type: 'apercu-questionnaire';
  proprietes: ProprietesApercu;
  vue: Vue;
  demande: DemandeIssue | null;
};

export const MESSAGE_CADRE_PRET = 'apercu-questionnaire-pret';

const MESSAGE_ECHEC_IMPOSSIBLE = 'Au seuil de 0 %, aucune tentative ne peut être sous le seuil.';

/**
 * L'aperçu complet : bandeau, commandes, et la passation au bureau ou dans le
 * cadre du téléphone. Monté par l'éditeur au clic sur « Aperçu ».
 */
export function ApercuEdition({ onQuitter, ...proprietes }: ProprietesApercu & { onQuitter: () => void }) {
  const [vue, setVue] = useState<Vue>('passation');
  const [largeur, setLargeur] = useState<'bureau' | 'telephone'>('bureau');
  const [demande, setDemande] = useState<DemandeIssue | null>(null);
  const [issueAffichee, setIssueAffichee] = useState<Issue | null>(null);
  const [impossible, setImpossible] = useState(false);
  // Monté seulement dans le navigateur (`dynamic`, sans rendu serveur) : le document existe.
  const [hote] = useState(() => {
    const element = document.createElement('div');
    element.className = 'apercu-q';
    return element;
  });
  const cadre = useRef<HTMLIFrameElement | null>(null);

  // Posé sur la page : un hôte au bout du document, le reste masqué, le défilement rendu à la sortie.
  useEffect(() => {
    document.body.appendChild(hote);
    const defilement = window.scrollY;
    // Le bouton qui a ouvert l'aperçu est masqué avec la page : sans ce relais, le focus
    // tomberait sur le corps du document, à l'entrée comme à la sortie.
    const ouvreur = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.documentElement.classList.add('apercu-q-actif');
    window.scrollTo(0, 0);
    hote.querySelector<HTMLElement>('.apercu-q-quitter')?.focus({ preventScroll: true });
    return () => {
      document.documentElement.classList.remove('apercu-q-actif');
      hote.remove();
      window.scrollTo(0, defilement);
      if (ouvreur?.isConnected) ouvreur.focus({ preventScroll: true });
    };
  }, [hote]);

  function demander(issue: Issue) {
    // Au seuil de 0 %, aucune tentative n'est sous le seuil : on le dit, sans rien rejouer.
    const possible = reponsesPourLIssue(proprietes.contenu, issue) !== null;
    setImpossible(!possible);
    if (!possible) return;
    window.scrollTo(0, 0);
    setVue('passation');
    setDemande((avant) => ({ issue, jeton: (avant?.jeton ?? 0) + 1 }));
    // Le cadre du téléphone tient sa propre passation : la bascule montre la demande.
    if (largeur === 'telephone') setIssueAffichee(issue);
  }

  // Changer de largeur repart de l'introduction : chaque largeur tient sa passation.
  function changerLargeur(nouvelle: 'bureau' | 'telephone') {
    setLargeur(nouvelle);
    setDemande(null);
    setIssueAffichee(null);
    setImpossible(false);
  }

  // Le cadre du téléphone reçoit le contenu quand il est prêt, puis chaque changement de vue ou d'issue.
  const message: MessageCadre = useMemo(
    () => ({ type: 'apercu-questionnaire', proprietes, vue, demande }),
    // `proprietes` est recréé à chaque rendu de l'éditeur, mais l'éditeur est masqué : il ne change pas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vue, demande],
  );
  useEffect(() => {
    if (largeur !== 'telephone') return;
    const envoyer = () => cadre.current?.contentWindow?.postMessage(message, window.location.origin);
    envoyer();
    const surMessage = (evenement: MessageEvent) => {
      if (evenement.origin !== window.location.origin || evenement.source !== cadre.current?.contentWindow) return;
      if (evenement.data === MESSAGE_CADRE_PRET) envoyer();
    };
    window.addEventListener('message', surMessage);
    return () => window.removeEventListener('message', surMessage);
  }, [largeur, message]);

  const commandes = (
    <span className="apercu-q-commandes">
      {vue === 'passation' && (
        <ChoixSegmente
          items={ITEMS_ISSUE}
          valeur={(issueAffichee ?? 'aucune') as Issue}
          onChange={demander}
          libelle="Fin de la tentative à montrer"
          taille="sm"
        />
      )}
      {/* À l'étroit, la largeur est déjà celle d'un téléphone : la bascule n'a rien à montrer. */}
      <span className="apercu-q-largeur">
        <ChoixSegmente items={ITEMS_LARGEUR} valeur={largeur} onChange={changerLargeur} libelle="Largeur de l’aperçu" taille="sm" />
      </span>
      <ChoixSegmente items={ITEMS_VUE} valeur={vue} onChange={setVue} libelle="Ce que montre l’aperçu" taille="sm" />
    </span>
  );

  return createPortal(
    <div
      className={largeur === 'telephone' ? 'focus-q apercu-q-racine apercu-q-racine-telephone' : 'focus-q apercu-q-racine'}
      role="region"
      aria-label="Aperçu de l’édition"
    >
      <Bandeau onQuitter={onQuitter}>{commandes}</Bandeau>
      {impossible && (
        <p className="apercu-q-impossible" role="status">
          {MESSAGE_ECHEC_IMPOSSIBLE}
        </p>
      )}
      {largeur === 'telephone' ? (
        <div className="apercu-q-telephone">
          <p className="apercu-q-telephone-note">
            À la largeur d’un téléphone, la passation est la sienne : elle repart de l’introduction.
          </p>
          <iframe ref={cadre} className="apercu-q-cadre" title="Aperçu à la largeur d’un téléphone" src="/apercu-questionnaire" />
        </div>
      ) : (
        <Deroulement
          {...proprietes}
          vue={vue}
          demande={demande}
          commandes={commandes}
          onQuitter={onQuitter}
          onIssue={setIssueAffichee}
        />
      )}
    </div>,
    hote,
  );
}

/**
 * Le bandeau permanent : ce qu'on regarde, et comment en sortir. Au bureau, les
 * commandes sont dans l'en-tête de l'écran ; à l'étroit, et autour du cadre du
 * téléphone, elles viennent sous le bandeau.
 */
function Bandeau({ onQuitter, children }: { onQuitter?: () => void; children?: ReactNode }) {
  return (
    <div className="apercu-q-bandeau">
      <div className="apercu-q-bandeau-ligne">
        <Icone nom="eye" taille={18} couleur="#fff" />
        <span className="apercu-q-bandeau-titre">Aperçu, rien n’est enregistré</span>
        <span className="apercu-q-bandeau-detail">Vous voyez la passation telle qu’un salarié la verra.</span>
        {onQuitter && (
          <button type="button" className="apercu-q-quitter" onClick={onQuitter}>
            Quitter l’aperçu
          </button>
        )}
      </div>
      {children && <div className="apercu-q-bandeau-commandes">{children}</div>}
    </div>
  );
}

/**
 * La passation de l'aperçu : ses tentatives, l'écran courant, la question
 * courante. Rendue au bureau, et seule dans le cadre du téléphone.
 */
function Deroulement({
  contenu,
  numero,
  destinataires,
  lienQualite,
  vue,
  demande,
  commandes,
  onQuitter,
  onIssue,
}: ProprietesApercu & {
  vue: Vue;
  demande: DemandeIssue | null;
  commandes: ReactNode;
  /** `accueil` : quitter l'aperçu. Dans le cadre du téléphone, revenir à l'introduction. */
  onQuitter: (() => void) | null;
  onIssue?: (issue: Issue | null) => void;
}) {
  return (
    // Une issue demandée repart d'une passation neuve : remplie pour elle, terminée par la règle du serveur.
    <Passage
      key={demande?.jeton ?? 0}
      contenu={contenu}
      numero={numero}
      destinataires={destinataires}
      lienQualite={lienQualite}
      vue={vue}
      issue={demande?.issue ?? null}
      commandes={commandes}
      onQuitter={onQuitter}
      onIssue={onIssue}
    />
  );
}

/** Le départ d'une passation : vide, ou remplie et terminée pour l'issue demandée. */
function depart(contenu: ContenuEdition, issue: Issue | null) {
  const instant = Date.now();
  const remplies = issue === null ? null : issueDansLApercu(contenu, issue, instant);
  return { tentatives: remplies ?? [], ecran: (remplies ? 'resultat' : 'edition') as Ecran, maintenantMs: instant };
}

function Passage({
  contenu,
  numero,
  destinataires,
  lienQualite,
  vue,
  issue: issueDemandee,
  commandes,
  onQuitter,
  onIssue,
}: ProprietesApercu & {
  vue: Vue;
  issue: Issue | null;
  commandes: ReactNode;
  onQuitter: (() => void) | null;
  onIssue?: (issue: Issue | null) => void;
}) {
  const [initial] = useState(() => depart(contenu, issueDemandee));
  const [tentatives, setTentatives] = useState<TentativeApercu[]>(initial.tentatives);
  const [ecran, setEcran] = useState<Ecran>(initial.ecran);
  const [question, setQuestion] = useState<number | null>(null);
  const [maintenantMs, setMaintenantMs] = useState(initial.maintenantMs);

  const vuePassation = useMemo(
    () => vueDeLApercu(contenu, numero, tentatives, maintenantMs),
    [contenu, numero, tentatives, maintenantMs],
  );

  // L'issue de la dernière tentative terminée : la bascule la montre, qu'on l'ait demandée ou jouée.
  const derniere = tentatives.at(-1);
  const issue: Issue | null = derniere?.resultat ? (derniere.resultat.reussi ? 'reussite' : 'echec') : null;
  useEffect(() => onIssue?.(issue), [issue, onIssue]);

  const aller = useCallback(
    (vers: Destination) => {
      setMaintenantMs(Date.now());
      if (vers.ecran === 'accueil') {
        if (onQuitter) onQuitter();
        else setEcran('edition');
      } else {
        setEcran(vers.ecran);
        setQuestion(vers.ecran === 'passation' ? (vers.question ?? null) : null);
      }
      window.scrollTo(0, 0);
    },
    [onQuitter],
  );

  const canal: CanalApercu = useMemo(
    () => ({
      commencer: () => setTentatives((avant) => commencerDansLApercu(avant, Date.now())),
      repondre: (questionId, options) => setTentatives((avant) => repondreDansLApercu(avant, questionId, options)),
      terminer: () => {
        const fin = Date.now();
        setMaintenantMs(fin);
        setTentatives((avant) => terminerDansLApercu(contenu, avant, fin));
      },
      aller,
      question,
      commandes,
    }),
    [aller, commandes, contenu, question],
  );

  let corps: ReactNode;
  if (vue === 'mails') {
    corps = (
      <>
        <EnTeteFocus titre={contenu.titre} />
        <Mails contenu={contenu} destinataires={destinataires} lienQualite={lienQualite} maintenantMs={maintenantMs} />
      </>
    );
  } else {
    const tentative = vuePassation.tentative;
    const enCours = tentative?.statut === 'enCours' ? tentative : null;
    if (ecran === 'passation' && enCours) {
      corps = (
        <Passation
          key={enCours.numero}
          editionId="apercu"
          questions={vuePassation.questions}
          reponsesInitiales={enCours.reponses}
          positionDepart={premiereSansReponse(vuePassation.questions, enCours.reponses) ?? 0}
        />
      );
    } else if (ecran === 'recapitulatif' && enCours) {
      corps = (
        <Recapitulatif
          editionId="apercu"
          {...proprietesRecapitulatif(vuePassation.questions, enCours.reponses, vuePassation.edition)}
        />
      );
    } else if (ecran === 'resultat' && estTerminee(vuePassation)) {
      corps = (
        <>
          <EnTeteFocus titre={contenu.titre} />
          <ResultatTentative {...proprietesResultat(vuePassation, maintenantMs)} />
        </>
      );
    } else {
      corps = <EcranEdition vue={vuePassation} maintenantMs={maintenantMs} />;
    }
  }

  return <FournisseurApercu canal={canal}>{corps}</FournisseurApercu>;
}

/** Les trois mails, avec des valeurs d'exemple (B4Mails). */
function Mails({
  contenu,
  destinataires,
  lienQualite,
  maintenantMs,
}: Pick<ProprietesApercu, 'contenu' | 'destinataires' | 'lienQualite'> & { maintenantMs: number }) {
  const mails = useMemo(
    () => mailsDExemple(contenu, { maintenantMs, destinataires, lienQualite }),
    [contenu, destinataires, lienQualite, maintenantMs],
  );
  return (
    <div className="focus-q-corps apercu-q-mails">
      <h1 className="apercu-q-mails-titre">Les trois mails, avec des valeurs d’exemple</h1>
      <p className="apercu-q-mails-note">
        Le salarié de l’exemple n’existe pas ; le rapport d’état part aux destinataires réglés sur la page du
        questionnaire, avec des chiffres d’exemple tirés de l’effectif déclaré.
      </p>
      <div className="apercu-q-mails-liste">
        {mails.map((mail) => (
          <Carte key={mail.titre} rayon="var(--radius-xl)" rembourrage="22px 24px" elevation="petite">
            <h2 className="apercu-q-mail-titre">{mail.titre}</h2>
            <div className="apercu-q-mail">
              <span className="apercu-q-mail-a">À : {mail.a}</span>
              <span className="apercu-q-mail-objet">{mail.objet}</span>
              <span className="apercu-q-mail-corps">{mail.corps}</span>
            </div>
          </Carte>
        ))}
      </div>
    </div>
  );
}

/**
 * Le contenu du cadre du téléphone : il attend le message de l'aperçu qui le
 * porte (même origine, même fenêtre parente), puis déroule sa propre passation.
 */
export function CadreApercu() {
  const [message, setMessage] = useState<MessageCadre | null>(null);

  // À 375 px, une barre de défilement mangerait quinze pixels qu'un téléphone n'a pas (interface.md).
  useEffect(() => {
    document.documentElement.classList.add('apercu-q-page-cadre');
    return () => document.documentElement.classList.remove('apercu-q-page-cadre');
  }, []);

  useEffect(() => {
    const surMessage = (evenement: MessageEvent) => {
      if (evenement.origin !== window.location.origin || evenement.source !== window.parent) return;
      const donnee = evenement.data as Partial<MessageCadre> | null;
      if (donnee?.type === 'apercu-questionnaire' && donnee.proprietes) setMessage(donnee as MessageCadre);
    };
    window.addEventListener('message', surMessage);
    if (window.parent !== window) window.parent.postMessage(MESSAGE_CADRE_PRET, window.location.origin);
    return () => window.removeEventListener('message', surMessage);
  }, []);

  if (!message) {
    return (
      <div className="focus-q apercu-q-attente" role="status">
        Chargement de l’aperçu…
      </div>
    );
  }
  return (
    <div className="focus-q">
      <Deroulement {...message.proprietes} vue={message.vue} demande={message.demande} commandes={null} onQuitter={null} />
    </div>
  );
}
