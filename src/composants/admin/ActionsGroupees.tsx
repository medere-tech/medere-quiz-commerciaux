'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Avis } from '@/composants/ds/Avis';
import { Dialogue } from '@/composants/ds/Dialogue';
import { Confirmation } from '@/composants/ds/etats';
import { Bouton, Meta } from '@/composants/ds/primitives';
import { appliquerAChacune, type QuestionChoisie } from '@/lib/questions/actions-groupees';
import { marquerStatut, supprimerQuestion } from '@/lib/questions/depot';
import type { StatutQuestion } from '@/lib/questions/modele';
import { seancesAVenirContenantUne, type Session } from '@/lib/session/depot';
import { titreDeSeance } from '@/lib/session/seance';

/**
 * La barre des actions groupées de la banque : combien de questions sont
 * choisies, ce qu'on peut en faire, et ce que la dernière action a donné.
 *
 * **Collante au bas de la page, et dernier enfant de celle-ci** : son bloc
 * conteneur est l'écran entier, elle ne peut donc pas en sortir, et elle ne
 * recouvre rien en fin de défilement. Une barre `fixed` aurait dû connaître la
 * largeur de la navigation, repliée ou non.
 *
 * L'écran garde la sélection ; cette barre la rend réduite aux échecs.
 */

type Action = StatutQuestion | 'suppression';

const EN_COURS: Record<Action, string> = {
  publiee: 'Publication',
  aRelire: 'Marquage à relire',
  brouillon: 'Passage en brouillon',
  suppression: 'Suppression',
};

const FAIT: Record<Action, [string, string]> = {
  publiee: ['question publiée', 'questions publiées'],
  aRelire: ['question marquée à relire', 'questions marquées à relire'],
  brouillon: ['question repassée en brouillon', 'questions repassées en brouillon'],
  suppression: ['question supprimée', 'questions supprimées'],
};

type Bilan = { action: Action; reussies: number; inchangees: number; echouees: QuestionChoisie[] };

const questions = (nombre: number) => `${nombre} question${nombre > 1 ? 's' : ''}`;

export function ActionsGroupees({
  choisies,
  enCours,
  onEnCours,
  onTerminee,
  onVider,
}: {
  choisies: readonly QuestionChoisie[];
  enCours: boolean;
  onEnCours: (enCours: boolean) => void;
  /** L'action est finie : ce qui reste à sélectionner, et si la base a changé. */
  onTerminee: (restantes: QuestionChoisie[], modifie: boolean) => void;
  onVider: () => void;
}) {
  const [bilan, setBilan] = useState<Bilan>();
  const [avancee, setAvancee] = useState<{ action: Action; faites: number; total: number }>();
  const [confirmation, setConfirmation] = useState(false);
  /* Une référence, pas l'état : deux clics du même instant liraient tous deux
     un état encore à faux. */
  const partie = useRef(false);
  const abandon = useRef<AbortController | null>(null);

  // Quitter l'écran n'entame plus de nouvelle écriture.
  useEffect(() => () => abandon.current?.abort(), []);

  // Fermer l'onglet en pleine action la couperait au milieu : le navigateur demande.
  useEffect(() => {
    if (!enCours) return;
    const retenir = (evenement: BeforeUnloadEvent) => evenement.preventDefault();
    window.addEventListener('beforeunload', retenir);
    return () => window.removeEventListener('beforeunload', retenir);
  }, [enCours]);

  async function lancer(action: Action) {
    if (partie.current || choisies.length === 0) return;
    partie.current = true;
    const controle = new AbortController();
    abandon.current = controle;

    // Réécrire un statut déjà en place ne ferait que changer la date de modification.
    const aFaire = choisies.filter((question) => question.statut !== action);
    onEnCours(true);
    setBilan(undefined);
    setAvancee({ action, faites: 0, total: aFaire.length });

    try {
      const { reussies, echouees } = await appliquerAChacune(
        aFaire,
        (question) =>
          action === 'suppression' ? supprimerQuestion(question.id) : marquerStatut(question.id, action),
        {
          signal: controle.signal,
          surAvancee: (faites) => setAvancee({ action, faites, total: aFaire.length }),
        },
      );
      if (controle.signal.aborted) return;
      setBilan({
        action,
        reussies: reussies.length,
        inchangees: choisies.length - aFaire.length,
        echouees,
      });
      // Des suppressions refusées gardent le panneau ouvert, pour réessayer.
      if (echouees.length === 0) setConfirmation(false);
      onTerminee(echouees, reussies.length > 0);
    } finally {
      partie.current = false;
      setAvancee(undefined);
      onEnCours(false);
    }
  }

  const fermer = useCallback(() => setConfirmation(false), []);
  const nombre = choisies.length;

  if (nombre === 0 && !bilan) return null;

  return (
    <>
      <div className="actions-groupees" role="region" aria-label="Actions sur la sélection">
        {bilan && !confirmation && <BilanAction bilan={bilan} onFermer={() => setBilan(undefined)} />}

        {nombre > 0 && (
          <div className="actions-groupees-rangee">
            <span role="status" className="actions-groupees-nombre">
              {avancee
                ? `${EN_COURS[avancee.action]} : ${avancee.faites} sur ${avancee.total}`
                : `${questions(nombre)} sélectionnée${nombre > 1 ? 's' : ''}`}
            </span>
            <div className="actions-groupees-boutons">
              <Bouton disabled={enCours} onClick={() => void lancer('publiee')}>
                Publier
              </Bouton>
              <Bouton variante="secondaire" disabled={enCours} onClick={() => void lancer('aRelire')}>
                Marquer à relire
              </Bouton>
              <Bouton variante="secondaire" disabled={enCours} onClick={() => void lancer('brouillon')}>
                Repasser en brouillon
              </Bouton>
              <Bouton
                variante="secondaire"
                disabled={enCours}
                onClick={() => {
                  setBilan(undefined);
                  setConfirmation(true);
                }}
                style={STYLE_DANGER}
              >
                Supprimer
              </Bouton>
              <Bouton
                variante="fantome"
                disabled={enCours}
                onClick={() => {
                  setBilan(undefined);
                  onVider();
                }}
              >
                Tout désélectionner
              </Bouton>
            </div>
          </div>
        )}
      </div>

      {confirmation && nombre > 0 && (
        <ConfirmerSuppression
          choisies={choisies}
          enCours={enCours}
          faites={avancee?.faites ?? 0}
          bilan={bilan}
          onFermer={fermer}
          onConfirmer={() => void lancer('suppression')}
        />
      )}
    </>
  );
}

const STYLE_DANGER = {
  color: 'var(--status-danger-texte)',
  border: '1px solid rgba(194, 66, 66, 0.35)',
  background: 'rgba(194, 66, 66, 0.06)',
} as const;

function BilanAction({ bilan, onFermer }: { bilan: Bilan; onFermer?: () => void }) {
  const { action, reussies, inchangees, echouees } = bilan;
  const fait = `${reussies} ${FAIT[action][reussies > 1 ? 1 : 0]}.`;
  const deja =
    inchangees > 0 ? ` ${inchangees} ${inchangees > 1 ? 'l’étaient' : 'l’était'} déjà.` : '';
  const commande = onFermer && (
    <Bouton variante="secondaire" taille="sm" onClick={onFermer}>
      Fermer
    </Bouton>
  );

  if (echouees.length === 0) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
        <Confirmation>{`${fait}${deja}`}</Confirmation>
        {commande}
      </div>
    );
  }

  return (
    <Avis
      compact
      titre={`${echouees.length} ${echouees.length > 1 ? 'questions ont échoué et restent sélectionnées' : 'question a échoué et reste sélectionnée'}.`}
      action={commande}
    >
      {`${fait}${deja} En échec :`}
      <span className="actions-groupees-echecs" role="list" tabIndex={0} aria-label="Questions en échec">
        {echouees.map((question) => (
          <span key={question.id} role="listitem">
            {question.enonce}
          </span>
        ))}
      </span>
      Réessayez. Si l’échec se répète, ouvrez la question : elle est peut-être incomplète, ou déjà
      supprimée.
    </Avis>
  );
}

/**
 * La confirmation d'une suppression groupée. Les mêmes protections qu'à
 * l'unité (`SupprimerQuestion`) : les séances à venir concernées, une
 * vérification impossible qui se dit, et un panneau qui ne se referme ni
 * pendant l'écriture ni sur un échec.
 */
function ConfirmerSuppression({
  choisies,
  enCours,
  faites,
  bilan,
  onFermer,
  onConfirmer,
}: {
  choisies: readonly QuestionChoisie[];
  enCours: boolean;
  faites: number;
  bilan: Bilan | undefined;
  onFermer: () => void;
  onConfirmer: () => void;
}) {
  const [seances, setSeances] = useState<Session[] | null>(null);
  const [lectureEnEchec, setLectureEnEchec] = useState(false);
  const nombre = choisies.length;

  useEffect(() => {
    let vivant = true;
    seancesAVenirContenantUne(choisies.map((question) => question.id)).then(
      (trouvees) => {
        if (!vivant) return;
        setSeances(trouvees);
        setLectureEnEchec(false);
      },
      (cause) => {
        console.error('Séances à venir illisibles', cause);
        if (vivant) setLectureEnEchec(true);
      },
    );
    return () => {
      vivant = false;
    };
  }, [choisies]);

  return (
    <Dialogue
      ouvert
      onFermer={onFermer}
      fermetureBloquee={enCours}
      titre={`Supprimer ${questions(nombre)} ?`}
      sousTitre={`${nombre > 1 ? 'Elles sortent de la banque et ne seront plus tirées' : 'Elle sort de la banque et ne sera plus tirée'} dans aucune série. C’est définitif : il n’y a pas de corbeille.`}
      actions={
        <>
          <Bouton variante="secondaire" disabled={enCours} onClick={onFermer}>
            Annuler
          </Bouton>
          <Bouton variante="secondaire" disabled={enCours} onClick={onConfirmer} style={STYLE_DANGER}>
            {enCours ? `Suppression : ${faites} sur ${nombre}` : `Supprimer ${questions(nombre)}`}
          </Bouton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {seances !== null && seances.length > 0 && (
          <Avis ton="neutre" compact>
            {avertissement(seances)}
          </Avis>
        )}
        {lectureEnEchec && (
          <Meta style={{ display: 'block', fontSize: 13 }}>
            Impossible de vérifier si une séance préparée contient ces questions. Supprimez en
            connaissance de cause, ou réessayez.
          </Meta>
        )}
        {bilan && bilan.echouees.length > 0 && <BilanAction bilan={bilan} />}
      </div>
    </Dialogue>
  );
}

/** On nomme jusqu'à trois séances, on compte au-delà : même règle qu'à l'unité. */
function avertissement(seances: Session[]): string {
  const titres = seances.map((seance) => `« ${titreDeSeance(seance)} »`);
  if (titres.length === 1) {
    return `Au moins une de ces questions est dans une séance qui n’a pas encore été jouée, ${titres[0]}. La séance arrivera dessus et n’aura rien à afficher.`;
  }
  const lesquelles =
    titres.length <= 3 ? ` : ${titres.slice(0, -1).join(', ')} et ${titres.at(-1)}` : '';
  return `Des séances qui n’ont pas encore été jouées contiennent au moins une de ces questions, ${titres.length} au total${lesquelles}. Elles arriveront dessus et n’auront rien à afficher.`;
}
