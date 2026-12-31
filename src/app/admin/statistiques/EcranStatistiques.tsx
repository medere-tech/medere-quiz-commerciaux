'use client';

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Route } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useIntentionDeNavigation } from '@/lib/navigation/intention';

import {
  Bouton,
  Carte,
  EtiquetteStatut,
  Meta,
  Onglets,
  TitrePage,
  TitreSection,
} from '@/composants/ds/primitives';
import { EtatErreur, EtatVide, Squelettes } from '@/composants/ds/etats';
import { Icone } from '@/composants/ds/Icone';
import { FormeFormation, Jauge } from '@/composants/ds/parcours';
import { chargerFormations, identiteVisuelle, type Formation } from '@/lib/formations/depot';
import {
  chargerQuestionsServies,
  marquerStatut,
  type Question,
} from '@/lib/questions/depot';
import type { StatsQuestion } from '@/lib/statistiques/modele';
import {
  classer,
  parFormation,
  resumer,
  TENTATIVES_FIABLES,
  type LigneStat,
} from '@/lib/statistiques/analyse';
import { echecDeLecture, type EchecDeLecture } from '@/lib/firebase/erreurs';
import { entierBorne, useParametresUrl } from '@/lib/navigation/parametres-url';
import { usePagesEnMemoire } from '@/lib/navigation/pages-en-memoire';
import { PAR_PAGE } from '@/lib/pagination';
import { rechercheActive, rechercher } from '@/lib/texte';
import { Pagination } from '@/composants/admin/Pagination';
import { AucunResultat, ChampDeRecherche } from '@/composants/admin/Recherche';
import { FrontiereDeBloc } from '@/composants/admin/FrontiereDeBloc';
import { LIBELLES_TYPE } from '@/lib/questions/modele';
import { formationPrincipale } from '@/lib/formations/transverse';

/**
 * 09 · Statistiques.
 *
 * **À quoi sert cet écran.** À repérer les questions qui font trébucher
 * l'équipe. Une question massivement ratée signale le plus souvent un
 * argumentaire à clarifier, pas des commerciaux à former : le classement
 * pointe une fiche à reprendre, pas une personne à reprendre.
 *
 * **Le bloc « Maîtrise par commercial » de la maquette.** Écarté au lot 3 —
 * les règles fermaient les données individuelles à l'équipe pédagogique —, il
 * est réactivé par la décision du 30 septembre 2026 (README) : l'équipe
 * pédagogique lit la maîtrise de chaque commercial, par le serveur
 * (`src/lib/serveur/maitrise-equipe.ts`). Les taux de cet écran-ci viennent
 * de la même lecture : la somme des états des commerciaux, agrégée sans nom.
 *
 * Les onglets de période de la maquette ne sont pas construits non plus : un
 * état cumule toutes les tentatives d'une question depuis la mise en service,
 * sans découpage dans le temps. Proposer « 7 jours » afficherait le total en
 * le datant faux.
 */

const DEFAUTS = { vue: 'ratees', q: '', page: '1' };

/** Une ligne de l'onglet ouvert. `stat` manque à ce qui n'a jamais été tiré. */
type LigneListee = { question: Question; formation: Formation | null; stat?: LigneStat };

const SANS_LIGNE: LigneListee[] = [];

type Chargement =
  | { etat: 'chargement' }
  | { etat: 'erreur'; echec: EchecDeLecture }
  | {
      etat: 'pret';
      questions: Question[];
      formations: Formation[];
      stats: StatsQuestion[];
    };

/** Ce que le bloc « Maîtrise par commercial » affiche, et rien de plus. */
export type MaitriseCommercial = { uid: string; nom: string; pourcentage: number };

export function EcranStatistiques({
  equipe,
  stats: statsEnCours,
}: {
  equipe: Promise<MaitriseCommercial[]>;
  /** Les taux par question, lus par le serveur avec la maîtrise. */
  stats: Promise<StatsQuestion[]>;
}) {
  const routeur = useRouter();
  const intention = useIntentionDeNavigation();
  const [chargement, setChargement] = useState<Chargement>({ etat: 'chargement' });
  const { valeurs, definir, chaine } = useParametresUrl(DEFAUTS);
  const champ = useRef<HTMLInputElement>(null);

  /*
   * Marquer une question à relire, sans quitter l'écran.
   *
   * **L'état local est mis à jour sans relire la banque.** L'écriture ne touche
   * qu'un champ, et recharger quatorze questions pour afficher une étiquette
   * coûterait plus que le geste lui-même. Si l'écriture échoue, l'étiquette ne
   * paraît pas — c'est le bon signal.
   */
  const marquer = useCallback(async (identifiant: string) => {
    try {
      await marquerStatut(identifiant, 'aRelire');
      setChargement((precedent) =>
        precedent.etat === 'pret'
          ? {
              ...precedent,
              questions: precedent.questions.map((question) =>
                question.id === identifiant ? { ...question, statut: 'aRelire' as const } : question,
              ),
            }
          : precedent,
      );
    } catch (panne: unknown) {
      const code = (panne as { code?: string })?.code;
      console.error(`Marquage à relire refusé${code ? ` (${code})` : ''}`, panne);
    }
  }, []);

  const vue = valeurs.vue;
  const recherche = valeurs.q;
  const enRecherche = rechercheActive(recherche);

  useEffect(() => {
    let vivant = true;

    void (async () => {
      try {
        // Le filtre part dans la requête : l'écran ne parle que des questions
        // publiées, il n'a aucune raison de télécharger les brouillons. Sans
        // tri : le classement se fait sur le taux d'échec, calculé ici. Les
        // taux arrivent du serveur ; la banque se lit pendant ce temps.
        const [publiees, formations, stats] = await Promise.all([
          chargerQuestionsServies(),
          chargerFormations(),
          statsEnCours,
        ]);
        if (vivant) {
          setChargement({
            etat: 'pret',
            questions: publiees,
            formations,
            stats,
          });
        }
      } catch (erreur) {
        if (vivant) setChargement({ etat: 'erreur', echec: echecDeLecture(erreur, 'les taux par question') });
      }
    })();

    return () => {
      vivant = false;
    };
  }, [statsEnCours]);

  const analyse = useMemo(() => {
    if (chargement.etat !== 'pret') return null;
    const { questions, formations, stats } = chargement;

    return {
      classement: classer(questions, stats, formations),
      fragilites: parFormation(questions, stats, formations),
      resume: resumer(questions, stats),
    };
  }, [chargement]);

  /** Les lignes de l'onglet ouvert, avant toute recherche. */
  const lignes = useMemo((): LigneListee[] => {
    if (!analyse || chargement.etat !== 'pret') return SANS_LIGNE;
    const { classement } = analyse;
    if (vue === 'jamais') {
      const parId = new Map(chargement.formations.map((formation) => [formation.id, formation]));
      return classement.jamaisTentees.map((question) => ({
        question,
        formation: parId.get(formationPrincipale(question.formationIds) ?? '') ?? null,
      }));
    }
    return (vue === 'tropPeu' ? classement.tropPeu : classement.fiables).map((stat) => ({
      question: stat.question,
      formation: stat.formation,
      stat,
    }));
  }, [analyse, chargement, vue]);

  /** La recherche porte sur tout l'onglet, pas sur la page affichée. */
  const trouvees = useMemo(() => {
    if (chargement.etat !== 'pret') return SANS_LIGNE;
    const noms = new Map(chargement.formations.map((formation) => [formation.id, formation.nom]));
    return rechercher(lignes, recherche, ({ question }) => [
      question.enonce,
      question.theme,
      ...question.formationIds.map((id) => noms.get(id) ?? ''),
    ]);
  }, [lignes, chargement, recherche]);

  const { page, visibles, region, tourner } = usePagesEnMemoire(
    trouvees,
    entierBorne(valeurs.page, 1, 1),
    (suivante) => definir({ page: String(suivante) }),
  );

  if (chargement.etat === 'chargement') {
    return (
      <div className="page-admin">
        <Squelettes lignes={6} />
      </div>
    );
  }

  if (chargement.etat === 'erreur') {
    return (
      <div className="page-admin">
        <EtatErreur titre="Statistiques indisponibles" texte={chargement.echec.texte} />
      </div>
    );
  }

  if (!analyse) return null;

  const { classement, fragilites, resume } = analyse;

  const total = lignes.length;

  /* Le détail reçoit l'adresse à rendre : l'onglet, la recherche et la page
     qu'on quitte. Même procédé que la banque et son éditeur. */
  const detail = (questionId: string) =>
    `/admin/statistiques/${questionId}${chaine ? `?retour=${encodeURIComponent(chaine)}` : ''}` as Route;

  return (
    <div className="page-admin">
      <TitrePage
        titre="Statistiques"
        sous={
          resume.reponses === 0
            ? 'Aucune réponse enregistrée pour l’instant. Les chiffres apparaîtront dès les premières séries.'
            : `${resume.reponses} réponse${resume.reponses > 1 ? 's' : ''} enregistrée${resume.reponses > 1 ? 's' : ''} depuis la mise en service, sur ${resume.questionsServies} question${resume.questionsServies > 1 ? 's' : ''} servie${resume.questionsServies > 1 ? 's' : ''} aux commerciaux. Les taux par question sont agrégés sans nom.`
        }
      />

      <div className="grille-chiffres">
        <Chiffre libelle="Réponses enregistrées" valeur={String(resume.reponses)} note="depuis la mise en service" />
        {/* Sans réponse, un taux n'est pas nul : il n'existe pas. « 0 % » dirait
            que tout est juste, avant que personne ait joué. */}
        <Chiffre
          libelle="Taux d’échec moyen"
          valeur={resume.reponses === 0 ? '—' : `${resume.tauxEchecMoyen} %`}
          note={resume.reponses === 0 ? 'aucune réponse pour l’instant' : 'toutes questions confondues'}
          alerte={resume.reponses > 0 && resume.tauxEchecMoyen > 50}
        />
        {/* « Servies » désigne ici ce qui sort aux commerciaux — publiées et à
            relire. Le second chiffre parle de tirage, pour que le même mot ne
            dise pas deux choses à deux lignes d'écart. */}
        <Chiffre
          libelle="Questions servies"
          valeur={String(resume.questionsServies)}
          note="dans le tirage des séries"
        />
        <Chiffre
          libelle="Jamais tirées"
          valeur={String(resume.jamaisTentees)}
          note="servies, encore jamais posées"
        />
      </div>

      {/*
       * La carte « Session du jeudi » de la maquette 09, en attente jusqu'ici.
       *
       * Le tri l'avait écartée au motif qu'« un bouton vers un écran absent
       * vaut moins que pas de bouton » : l'écran d'animation n'existait pas. Il
       * existe, et la carte trouve sa cible.
       *
       * Elle annonce ce que la séance contiendra, sans le promettre au-delà de
       * ce que le code fait : les questions les plus ratées, dans l'ordre où
       * l'écran d'animation les prendra.
       */}
      {classement.fiables.length > 0 && (
        <Carte
          rayon="var(--radius-lg)"
          rembourrage="20px 22px"
          elevation="carte"
          style={{ background: 'var(--surface-inverse)' }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icone nom="presentation" taille={16} couleur="rgba(255,255,255,0.7)" />
            <span style={{ fontSize: 'var(--body-sm-size)', color: 'rgba(255,255,255,0.7)' }}>
              Session du jeudi
            </span>
          </span>
          <p
            style={{
              margin: '10px 0 16px',
              fontSize: 'var(--body-sm-size)',
              lineHeight: 1.55,
              color: 'rgba(255,255,255,0.86)',
              textWrap: 'pretty',
            }}
          >
            Les questions les plus ratées composent la séance collective. Le code s’affiche en
            grand à l’ouverture.
          </p>
          <Bouton
            variante="secondaire"
            pleineLargeur
            href={'/animer' as Route}
            iconeGauche={<Icone nom="presentation" taille={15} />}
          >
            Préparer la session
          </Bouton>
        </Carte>
      )}

      {resume.questionsServies === 0 ? (
        <EtatVide
          icone="layers"
          titre="Aucune question publiée"
          texte="Les statistiques se remplissent à mesure que les commerciaux répondent. Publiez des questions pour ouvrir l’entraînement."
          actions={
            <Bouton href={'/admin/questions' as Route}>Ouvrir la banque</Bouton>
          }
        />
      ) : (
        <div className="grille-deux-colonnes" style={{ gridTemplateColumns: 'minmax(0, 1fr) 316px' }}>
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--space-3)',
                flexWrap: 'wrap',
              }}
            >
              <Onglets
                items={[
                  { valeur: 'ratees', libelle: 'Les plus ratées' },
                  { valeur: 'tropPeu', libelle: 'Trop peu de réponses' },
                  { valeur: 'jamais', libelle: 'Jamais servies' },
                ]}
                valeur={vue}
                onChange={(valeur) => definir({ vue: valeur, page: '1' })}
              />
              <ChampDeRecherche
                valeur={recherche}
                onChange={(valeur) => definir({ q: valeur, page: '1' })}
                libelle="Chercher une question"
                exemple="Énoncé, angle ou formation"
                champ={champ}
              />
              <span style={{ marginLeft: 'auto' }}>
                <Meta>
                  {enRecherche && `${trouvees.length} résultat${trouvees.length > 1 ? 's' : ''} sur `}
                  {total} question{total > 1 ? 's' : ''}
                </Meta>
              </span>
            </div>

            <p
              style={{
                margin: '14px 0 0',
                fontSize: 'var(--body-sm-size)',
                lineHeight: 1.55,
                color: 'var(--neutral-70)',
                maxWidth: 640,
                textWrap: 'pretty',
              }}
            >
              {vue === 'ratees'
                ? `Classées par taux d’échec, à partir de ${TENTATIVES_FIABLES} réponses.`
                : vue === 'tropPeu'
                  ? `Moins de ${TENTATIVES_FIABLES} réponses : un taux calculé ici ne voudrait rien dire.`
                  : 'Publiées, mais encore jamais tirées. Le tirage sert en priorité ce qui n’a jamais été vu.'}
            </p>

            <div
              ref={region}
              className="liste-paginee"
              role="region"
              aria-label={`Questions, page ${page}`}
              tabIndex={-1}
              style={{
                marginTop: 'var(--space-4)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {visibles.map(({ question, formation, stat }) => (
                <LigneQuestion
                  key={question.id}
                  question={question}
                  formation={formation}
                  ligne={stat}
                  avecTaux={vue === 'ratees'}
                  onOuvrir={() => routeur.push(detail(question.id))}
                  intention={intention(detail(question.id))}
                  onMarquer={vue === 'ratees' ? () => void marquer(question.id) : undefined}
                />
              ))}
            </div>

            <Pagination
              page={page}
              total={trouvees.length}
              parPage={PAR_PAGE}
              nom="questions"
              onPage={tourner}
            />

            {/* Une absence inexpliquée passe pour un oubli. On dit combien de
                questions sont écartées du classement, et pourquoi. */}
            {vue === 'ratees' && classement.tropPeu.length > 0 && (
              <p
                style={{
                  margin: 'var(--space-4) 0 0',
                  fontSize: 'var(--body-sm-size)',
                  lineHeight: 1.55,
                  color: 'var(--neutral-70)',
                  textWrap: 'pretty',
                }}
              >
                {classement.tropPeu.length > 1
                  ? `${classement.tropPeu.length} questions n’apparaissent pas`
                  : '1 question n’apparaît pas'}{' '}
                dans ce classement : moins de {TENTATIVES_FIABLES} réponses, un taux n’y
                voudrait rien dire.{' '}
                <button
                  type="button"
                  onClick={() => definir({ vue: 'tropPeu', q: '', page: '1' })}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    font: 'inherit',
                    color: 'var(--accent-primary)',
                    fontWeight: 'var(--weight-semibold)',
                    cursor: 'pointer',
                  }}
                >
                  Les voir
                </button>
              </p>
            )}

            {enRecherche && trouvees.length === 0 && (
              <div style={{ marginTop: 'var(--space-6)' }}>
                <AucunResultat
                  recherche={recherche}
                  champ={champ}
                  onEffacer={() => definir({ q: '', page: '1' })}
                />
              </div>
            )}

            {!enRecherche && total === 0 && (
              <EtatVide
                icone="check"
                titre={
                  vue === 'ratees'
                    ? 'Pas encore de question assez servie'
                    : vue === 'tropPeu'
                      ? 'Aucune question en attente de réponses'
                      : 'Toutes les questions ont été servies'
                }
                texte={
                  vue === 'ratees'
                    ? `Il faut ${TENTATIVES_FIABLES} réponses sur une même question pour que son taux d’échec veuille dire quelque chose.`
                    : 'Rien à signaler de ce côté.'
                }
              />
            )}

          </div>

          <div className="colonne-collante" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-5)' }}>
            <MaitriseParCommercial equipe={equipe} />

            <div>
              <TitreSection indice="taux d’échec cumulé">Par formation</TitreSection>
              <Carte
                rayon="var(--radius-lg)"
                rembourrage="18px 20px"
                elevation="petite"
                style={{
                  marginTop: 'var(--space-4)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                {fragilites.length === 0 ? (
                  <Meta>Aucune réponse enregistrée pour l’instant.</Meta>
                ) : (
                  fragilites.map((fragilite) => (
                    <span
                      key={fragilite.formation.id}
                      style={{ display: 'flex', alignItems: 'center', gap: 10 }}
                    >
                      <FormeFormation
                        fichier={identiteVisuelle(fragilite.formation).fichier}
                        taille={20}
                      />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span
                          style={{
                            display: 'block',
                            fontSize: 'var(--body-sm-size)',
                            color: 'var(--text-body)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={fragilite.formation.nom}
                        >
                          {fragilite.formation.nom}
                        </span>
                        <span style={{ display: 'block', marginTop: 5 }}>
                          <Jauge
                            valeur={fragilite.tauxEchec}
                            hauteur={5}
                            ton={
                              fragilite.tauxEchec > 50
                                ? 'var(--status-danger)'
                                : 'var(--neutral-100)'
                            }
                          />
                        </span>
                      </span>
                      <span
                        style={{
                          flex: 'none',
                          width: 38,
                          textAlign: 'right',
                          fontSize: 'var(--body-sm-size)',
                          fontWeight: 'var(--weight-semibold)',
                        }}
                      >
                        {fragilite.tauxEchec} %
                      </span>
                    </span>
                  ))
                )}
              </Carte>
            </div>

            <Carte rayon="var(--radius-lg)" rembourrage="18px 20px" elevation="petite">
              <span
                style={{
                  display: 'block',
                  fontSize: 'var(--body-sm-size)',
                  fontWeight: 'var(--weight-semibold)',
                  color: 'var(--text-heading)',
                }}
              >
                Comment lire cet écran
              </span>
              <p
                style={{
                  margin: '10px 0 0',
                  fontSize: 'var(--body-sm-size)',
                  lineHeight: 1.55,
                  color: 'var(--neutral-70)',
                  textWrap: 'pretty',
                }}
              >
                Un taux d’échec élevé désigne d’abord une question à reformuler ou un
                argumentaire à clarifier. Les taux par question sont agrégés sans nom : ils
                disent ce qui fait trébucher l’équipe. La maîtrise de chaque commercial se
                suit à part, pour l’accompagner.
              </p>
            </Carte>
          </div>
        </div>
      )}
    </div>
  );
}

function Chiffre({
  libelle,
  valeur,
  note,
  alerte = false,
}: {
  libelle: string;
  valeur: string;
  note: string;
  alerte?: boolean;
}) {
  return (
    <Carte rayon="var(--radius-lg)" rembourrage="18px 20px" elevation="petite">
      <Meta style={{ fontSize: 12 }}>{libelle}</Meta>
      <span
        style={{
          display: 'block',
          marginTop: 6,
          fontFamily: 'var(--font-display)',
          fontSize: 32,
          lineHeight: 1,
          color: alerte ? 'var(--status-danger-texte)' : 'var(--text-heading)',
        }}
      >
        {valeur}
      </span>
      <span
        style={{ display: 'block', marginTop: 8, fontSize: 12, color: 'var(--text-secondary)' }}
      >
        {note}
      </span>
    </Carte>
  );
}

function LigneQuestion({
  question,
  formation,
  ligne,
  avecTaux = false,
  onOuvrir,
  intention,
  onMarquer,
}: {
  question: Question;
  formation: Formation | null;
  ligne?: LigneStat;
  avecTaux?: boolean;
  onOuvrir: () => void;
  /** Gestes de survol et de contact qui préchargent l'éditeur avant le clic. */
  intention?: {
    onMouseEnter: () => void;
    onTouchStart: () => void;
    onFocus: () => void;
  };
  /**
   * Marquer la question à relire, sans quitter l'écran.
   *
   * **C'est ici que le signal existe, donc ici que la décision se prend.** Le
   * taux d'échec est ce qui dit qu'un énoncé ou un argumentaire demande du
   * travail ; obliger à ouvrir la question pour le noter perdrait le fil.
   */
  onMarquer?: () => void;
}) {
  return (
    <Carte
      rayon="var(--radius-lg)"
      rembourrage="14px 20px"
      elevation="petite"
      className="ligne-tableau ligne-cliquable"
      style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-5)' }}
    >
      {formation && (
        <span className="colonne-fixe" style={{ flex: 'none' }}>
          <FormeFormation fichier={identiteVisuelle(formation).fichier} taille={24} />
        </span>
      )}

      <span className="colonne-souple" style={{ flex: 1, minWidth: 0 }}>
        {/*
          * **Toute la ligne ouvre la question**, chevron compris : le bouton de
          * l'énoncé étend sa zone de clic à la carte entière (`.zone-etendue`).
          * Il reste le seul élément focalisable — une ligne, un arrêt au clavier —
          * et « Marquer à relire » passe au-dessus de la zone.
          */}
        <button
          type="button"
          className="zone-etendue"
          onClick={onOuvrir}
          {...intention}
          style={{
            display: 'block',
            width: '100%',
            textAlign: 'left',
            border: 'none',
            background: 'transparent',
            padding: 0,
            cursor: 'pointer',
            font: 'inherit',
            fontSize: 'var(--body-md-size)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--text-heading)',
            textWrap: 'pretty',
          }}
        >
          {question.enonce}
        </button>
        <span style={{ display: 'flex', gap: 'var(--space-4)', marginTop: 5, flexWrap: 'wrap' }}>
          <Meta style={{ fontSize: 12 }}>{LIBELLES_TYPE[question.type]}</Meta>
          <Meta style={{ fontSize: 12 }}>{formation?.nom ?? 'Formation retirée'}</Meta>
        </span>
      </span>

      {ligne && avecTaux && (
        <span className="colonne-fixe" style={{ flex: 'none', width: 110 }}>
          <Jauge
            valeur={ligne.tauxEchec}
            hauteur={5}
            ton={ligne.tauxEchec > 50 ? 'var(--status-danger)' : 'var(--status-warning)'}
          />
        </span>
      )}

      <span
        className="colonne-fixe"
        style={{
          flex: 'none',
          minWidth: 96,
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'flex-end',
          gap: 8,
        }}
      >
        {ligne && avecTaux && (
          <span
            style={{
              fontSize: 'var(--body-md-size)',
              fontWeight: 'var(--weight-semibold)',
              color:
                ligne.tauxEchec > 50 ? 'var(--status-danger-texte)' : 'var(--text-heading)',
            }}
          >
            {ligne.tauxEchec} %
          </span>
        )}
        <Meta style={{ fontSize: 12 }}>
          {ligne
            ? `${ligne.echecs}/${ligne.tentatives}`
            : 'jamais servie'}
        </Meta>
      </span>

      {onMarquer && (
        <span className="colonne-fixe au-dessus-de-la-zone" style={{ flex: 'none' }}>
          {question.statut === 'aRelire' ? (
            <EtiquetteStatut ton="attention">À relire</EtiquetteStatut>
          ) : (
            <Bouton taille="sm" variante="secondaire" onClick={onMarquer}>
              Marquer à relire
            </Bouton>
          )}
        </span>
      )}

      <span className="colonne-fixe" style={{ flex: 'none', display: 'flex' }}>
        <Icone nom="chevronRight" taille={16} couleur="var(--neutral-40)" />
      </span>
    </Carte>
  );
}

/**
 * 09 · Bloc « Maîtrise par commercial ».
 *
 * Écarté au lot 3, réactivé par la décision du 30 septembre 2026 : l'équipe
 * pédagogique lit la maîtrise de chacun, calculée par le serveur
 * (`maitrise-equipe.ts`) avec les fonctions mêmes de l'accueil du commercial.
 * La maquette dessine le nom, une jauge et le pourcentage. Chaque ligne ouvre
 * le suivi du commercial (`commerciaux/[uid]`), dessiné ensuite
 * (`screens-person.jsx`) : c'est de là que la maquette du suivi revient, par
 * son lien « Statistiques ».
 *
 * La jauge prend la teinte d'avertissement sous 50 %, l'encre au-dessus —
 * celle de la maquette.
 *
 * La donnée arrive en promesse : le titre s'affiche tout de suite, la carte
 * dit qu'elle calcule, puis se remplit. La maquette ne dessine ni cet
 * intermédiaire ni l'échec ; ils reprennent les états du système de design.
 */
function MaitriseParCommercial({ equipe }: { equipe: Promise<MaitriseCommercial[]> }) {
  return (
    <div>
      <TitreSection>Maîtrise par commercial</TitreSection>
      <div style={{ marginTop: 'var(--space-4)' }}>
        <FrontiereDeBloc
          repli={
            <EtatErreur
              titre="Maîtrise indisponible"
              texte="La maîtrise par commercial n’a pas pu être calculée. Rechargez la page ; si l’échec persiste, signalez-le."
            />
          }
        >
          <Suspense
            fallback={
              <Carte rayon="var(--radius-lg)" rembourrage="18px 20px" elevation="petite">
                <span aria-busy="true">
                  <Meta>Calcul de la maîtrise en cours.</Meta>
                </span>
              </Carte>
            }
          >
            <ListeMaitrise equipe={equipe} />
          </Suspense>
        </FrontiereDeBloc>
      </div>
    </div>
  );
}

function ListeMaitrise({ equipe: promesse }: { equipe: Promise<MaitriseCommercial[]> }) {
  const equipe = use(promesse);
  return (
    <Carte
      rayon="var(--radius-lg)"
      rembourrage="18px 20px"
      elevation="petite"
      style={{ display: 'flex', flexDirection: 'column', gap: 13 }}
    >
      {equipe.length === 0 ? (
        <Meta>Aucun commercial ne s’est encore connecté.</Meta>
      ) : (
        equipe.map((commercial) => (
          <Link
            key={commercial.uid}
            href={`/admin/statistiques/commerciaux/${commercial.uid}` as Route}
            className="ligne-maitrise"
          >
            <span
              title={commercial.nom}
              style={{
                width: 116,
                flex: 'none',
                fontSize: 'var(--body-sm-size)',
                color: 'var(--text-body)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {commercial.nom}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <Jauge
                valeur={commercial.pourcentage}
                hauteur={5}
                ton={commercial.pourcentage < 50 ? 'var(--status-warning)' : 'var(--neutral-100)'}
              />
            </span>
            <span
              style={{
                flex: 'none',
                width: 40,
                textAlign: 'right',
                fontSize: 'var(--body-sm-size)',
                fontWeight: 'var(--weight-semibold)',
                whiteSpace: 'nowrap',
              }}
            >
              {commercial.pourcentage} %
            </span>
          </Link>
        ))
      )}
    </Carte>
  );
}
