'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { CaseACocher } from '@/composants/ds/CaseACocher';
import { ChoixSegmente } from '@/composants/ds/ChoixSegmente';
import { Icone } from '@/composants/ds/Icone';
import { Bouton, Meta } from '@/composants/ds/primitives';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { useRelance } from '@/composants/qualite/resultats/useRelance';
import {
  filtresSalaries,
  phraseAffiches,
  type EnvoiSalarieVue,
  type FiltreSalaries,
  type SalarieVue,
  type TentativeVue,
} from '@/lib/qualite/salaries';
import { jourParis, pluriel } from '@/lib/questionnaires/presentation';

export const MESSAGE_ENVOI_RESEAU =
  'Le mail n’a pas été relancé : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

export const MESSAGE_ECHANGE_RESEAU =
  'L’échange n’a pas été enregistré : le serveur n’a pas répondu. Vérifiez votre connexion, puis réessayez.';

const TIRET = '—';

/**
 * B6 · Les salariés : une ligne par salarié, triée par nom, dépliable en une
 * ligne par tentative (maquette 10, `StaffTable`, `StaffCards`). Un seul
 * document pour les trois largeurs : la feuille de styles en fait des cartes à
 * 375, un tableau réduit à 1 024, le tableau complet à 1 280.
 *
 * Trois règles, propres à cet écran :
 *
 * - **le filtre s'ouvre toujours sur « Tous »**. « Délai dépassé » existe,
 *   mais rien ne le choisit à l'ouverture : ni l'adresse, ni un réglage, ni un
 *   état gardé d'une visite à l'autre ;
 * - **un envoi en échec se dit sur l'envoi** — « Rappel », « En échec » —,
 *   sans rouge ni icône d'alerte à côté d'une personne. Les refus du serveur
 *   s'écrivent en texte neutre, eux aussi ;
 * - **la case Vanessa s'affiche dès qu'un échec figure dans l'historique**,
 *   réussite ultérieure comprise (`echange` non nul, décidé par le serveur).
 */
export function TableauSalaries({ editionId, salaries }: { editionId: string; salaries: readonly SalarieVue[] }) {
  const [filtre, setFiltre] = useState<FiltreSalaries>('tous');
  const [ouverts, setOuverts] = useState<ReadonlySet<string>>(() => new Set());
  const items = filtresSalaries(salaries);
  // Un état vidé par une relecture perd sa pastille : la liste revient à « Tous », jamais à vide.
  const actif = items.some((item) => item.valeur === filtre) ? filtre : 'tous';
  const affiches = actif === 'tous' ? salaries : salaries.filter((s) => s.etat === actif);
  const phrase = phraseAffiches(actif, affiches.length, salaries.length);

  function basculer(uid: string) {
    setOuverts((avant) => {
      const apres = new Set(avant);
      if (apres.has(uid)) apres.delete(uid);
      else apres.add(uid);
      return apres;
    });
  }

  return (
    <section className="salaries" aria-labelledby="salaries-titre">
      <div className="salaries-entete">
        <h2 id="salaries-titre" className="salaries-titre">
          Salariés
        </h2>
        <Meta className="salaries-aide">ceux qui ont commencé, triés par nom</Meta>
        <div className="salaries-filtre">
          <ChoixSegmente items={items} valeur={actif} onChange={setFiltre} libelle="Filtrer les salariés par état" />
        </div>
      </div>

      <div className="salaries-colonnes" aria-hidden="true">
        <span>Salarié</span>
        <span>Tentatives</span>
        <span>État</span>
        <span>Échéance</span>
        <span className="salaries-colonne-echange">Échange avec Vanessa</span>
        <span className="salaries-colonne-rappel">Rappel</span>
        <span />
      </div>

      <ul className="salaries-liste">
        {affiches.map((salarie) => (
          <LigneSalarie
            key={salarie.uid}
            editionId={editionId}
            salarie={salarie}
            ouvert={ouverts.has(salarie.uid)}
            basculer={() => basculer(salarie.uid)}
          />
        ))}
      </ul>

      {phrase && (
        <p className="salaries-affiches" role="status">
          {phrase}
        </p>
      )}
    </section>
  );
}

function LigneSalarie({
  editionId,
  salarie,
  ouvert,
  basculer,
}: {
  editionId: string;
  salarie: SalarieVue;
  ouvert: boolean;
  basculer: () => void;
}) {
  const idDetail = useId();
  const n = salarie.tentatives.length;
  return (
    <li className={ouvert ? 'salaries-ligne salaries-ligne-ouverte' : 'salaries-ligne'}>
      <div className="salaries-resume">
        <span className="salaries-identite">
          <span className="salaries-nom">{salarie.nom}</span>
          <span className="salaries-adresse" title={salarie.email}>
            {salarie.email}
          </span>
        </span>
        <span className="salaries-comptes">{salarie.comptes}</span>
        <span className="salaries-etat">
          <EtiquetteQuestionnaire ton={salarie.ton} passeALaLigne>
            {salarie.libelleEtat}
          </EtiquetteQuestionnaire>
        </span>
        <span className={classeCellule('salaries-echeance', salarie.echeance)}>
          {salarie.echeance ? (
            <>
              <span className="salaries-echeance-prefixe">Échéance le </span>
              {salarie.echeance}
            </>
          ) : (
            <span className="salaries-vide" aria-hidden="true">
              {TIRET}
            </span>
          )}
        </span>
        <span className={classeCellule('salaries-echange', salarie.echange)}>
          {salarie.echange && (
            <CaseVanessa
              key={`${salarie.echange.faitLe ?? ''}|${salarie.echange.par ?? ''}`}
              editionId={editionId}
              uid={salarie.uid}
              nom={salarie.nom}
              initial={salarie.echange}
            />
          )}
        </span>
        <span className={classeCellule('salaries-rappel', salarie.rappel)}>
          {salarie.rappel && <EnvoiSalarie libelle="Rappel" envoi={salarie.rappel} nom={salarie.nom} />}
        </span>
        <button
          type="button"
          className="salaries-deplier"
          aria-expanded={ouvert}
          aria-controls={idDetail}
          onClick={basculer}
        >
          <span className="salaries-deplier-texte">{pluriel(n, 'tentative')}</span>
          <span className="visuellement-cache">
            {ouvert ? 'Masquer' : 'Voir'} les tentatives de {salarie.nom}
          </span>
          <Icone nom={ouvert ? 'up' : 'chevronDown'} taille={16} couleur="currentColor" />
        </button>
      </div>
      {ouvert && (
        <ol id={idDetail} className="salaries-tentatives" aria-label={`Tentatives de ${salarie.nom}`}>
          {salarie.tentatives.map((t) => (
            <Tentative key={t.numero} tentative={t} nom={salarie.nom} />
          ))}
        </ol>
      )}
    </li>
  );
}

/**
 * Une cellule sans contenu garde sa colonne au bureau ; sur le téléphone, où
 * la carte empile ses champs, elle ne prend aucune place.
 */
function classeCellule(base: string, valeur: unknown): string {
  return valeur === null ? `${base} salaries-cellule-vide` : base;
}

function Tentative({ tentative: t, nom }: { tentative: TentativeVue; nom: string }) {
  return (
    <li className="salaries-tentative">
      <span className="salaries-t-numero">Tentative {t.numero}</span>
      <span className="salaries-t-statut">{t.statut}</span>
      <Cellule className="salaries-t-fin" valeur={t.fin} />
      <Cellule className="salaries-t-score" valeur={t.score} />
      <Cellule className="salaries-t-plan" valeur={t.plan} />
      <span className="salaries-t-envois">
        {t.mail && <EnvoiSalarie libelle="Mail de fin" envoi={t.mail} nom={nom} />}
        {t.rappel && <EnvoiSalarie libelle="Rappel" envoi={t.rappel} nom={nom} />}
      </span>
    </li>
  );
}

/** Une valeur absente : un tiret au bureau, rien sur le téléphone, où les champs s'empilent. */
function Cellule({ className, valeur }: { className: string; valeur: string | null }) {
  return (
    <span className={className}>
      {valeur ?? (
        <span className="salaries-vide" aria-hidden="true">
          {TIRET}
        </span>
      )}
    </span>
  );
}

/**
 * L'état d'un envoi, posé sous son libellé. **Ni rouge ni icône d'alerte** :
 * un échec se lit au texte, et à « Relancer » quand il est définitif. Un envoi
 * sans objet porte son motif, tel que le serveur l'écrit.
 */
function EnvoiSalarie({ libelle, envoi, nom }: { libelle: string; envoi: EnvoiSalarieVue; nom: string }) {
  const { relancer, enCours, refus } = useRelance(envoi.envoiId, MESSAGE_ENVOI_RESEAU);
  const icone = envoi.ton === 'fait' ? 'check' : envoi.ton === 'attente' ? 'refresh' : null;
  return (
    <span className="salaries-envoi">
      <span className="salaries-envoi-libelle">{libelle}</span>
      <span className="salaries-envoi-etat">
        {icone && <Icone nom={icone} taille={14} epaisseur={icone === 'check' ? 2 : undefined} couleur="currentColor" />}
        <span>{envoi.texte}</span>
        {envoi.relancer && (
          <Bouton
            taille="sm"
            variante="secondaire"
            onClick={() => void relancer()}
            disabled={enCours}
            aria-label={`${enCours ? 'Relance' : 'Relancer'} : ${libelle.toLowerCase()} de ${nom}`}
          >
            {enCours ? 'Relance…' : 'Relancer'}
          </Bouton>
        )}
      </span>
      {envoi.motif && <span className="salaries-envoi-motif">{envoi.motif}</span>}
      {refus && (
        <span className="salaries-refus" role="alert">
          {refus}
        </span>
      )}
    </span>
  );
}

type Echange = { faitLe: string | null; par: string | null };

/**
 * « Échange avec Vanessa fait » : cochée sur son information, puisqu'elle n'a
 * pas accès à l'espace qualité. La case suit le geste pendant l'enregistrement,
 * puis montre ce que le serveur a en place — la coche d'une collègue, s'il y en
 * a une. En cas d'erreur, elle revient à son état d'avant, avec un message.
 */
function CaseVanessa({ editionId, uid, nom, initial }: { editionId: string; uid: string; nom: string; initial: Echange }) {
  const [etat, setEtat] = useState<Echange>(initial);
  const [visee, setVisee] = useState<boolean | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const abandon = useRef<AbortController | null>(null);

  useEffect(() => () => abandon.current?.abort(), []);

  async function enregistrer(fait: boolean) {
    if (visee !== null) return;
    setVisee(fait);
    setErreur(null);
    const controleur = new AbortController();
    abandon.current = controleur;
    try {
      const reponse = await fetch(
        `/api/qualite/editions/${encodeURIComponent(editionId)}/suivis/${encodeURIComponent(uid)}/echange`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fait }),
          signal: controleur.signal,
        },
      );
      const corps = (await reponse.json().catch(() => ({}))) as {
        erreur?: unknown;
        echangeFaitLe?: unknown;
        echangePar?: unknown;
      };
      if (reponse.ok) {
        setEtat({
          faitLe: typeof corps.echangeFaitLe === 'number' ? jourParis(corps.echangeFaitLe, Date.now()) : null,
          par: typeof corps.echangePar === 'string' ? corps.echangePar : null,
        });
      } else {
        setErreur(typeof corps.erreur === 'string' ? corps.erreur : MESSAGE_ECHANGE_RESEAU);
      }
    } catch (probleme) {
      if (controleur.signal.aborted) return;
      console.error('Échange avec Vanessa non enregistré', probleme);
      setErreur(MESSAGE_ECHANGE_RESEAU);
    }
    setVisee(null);
  }

  const coche = visee ?? etat.par !== null;
  const detail =
    visee !== null
      ? 'Enregistrement…'
      : etat.par !== null
        ? `Fait${etat.faitLe ? ` le ${etat.faitLe}` : ''}, par ${etat.par}`
        : 'À cocher sur l’information de Vanessa';

  return (
    <span className="salaries-vanessa">
      <CaseACocher
        coche={coche}
        onChange={(fait) => void enregistrer(fait)}
        disabled={visee !== null}
        libelleAccessible={`Échange avec Vanessa fait, pour ${nom}`}
        detail={detail}
      >
        Échange avec Vanessa fait
      </CaseACocher>
      {erreur && (
        <span className="salaries-refus" role="alert">
          {erreur}
        </span>
      )}
    </span>
  );
}
