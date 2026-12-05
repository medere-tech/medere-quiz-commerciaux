'use client';

import { useId, useMemo, useRef, useState } from 'react';

import { ChoixSegmente } from '@/composants/ds/ChoixSegmente';
import { Icone } from '@/composants/ds/Icone';
import { ZoneDeTexte } from '@/composants/ds/primitives';
import { RenduPlan } from '@/composants/questionnaires/RenduPlan';
import { Reperes } from '@/composants/qualite/editeur/Reperes';
import { TitreDeSection } from '@/composants/qualite/editeur/TitreDeSection';
import { ancreDuChamp, ancreSection, reperesDuPlan } from '@/lib/qualite/editeur';
import { blocsDuPlan, LONGUEUR_MAXIMUM_PLAN, NATURES_PLAN, type NaturePlan, type PlansAction } from '@/lib/questionnaires/plan';

const SYNTAXE =
  'Une ligne qui commence par « # » suivi d’une espace est un intertitre. Les lignes qui commencent par « - » ' +
  'suivi d’une espace forment une liste. Chaque autre ligne est un paragraphe. Une ligne vide sépare deux blocs.';

const PLANS: Record<NaturePlan, { libelle: string; aide: string }> = {
  reussite: {
    libelle: 'Plan de réussite',
    aide: 'Remis avec la correction quand la tentative atteint le seuil.',
  },
  consolidation: {
    libelle: 'Plan de consolidation',
    aide: 'Remis sous le seuil, avec les questions à retravailler.',
  },
};

type Vue = 'texte' | 'apercu';

/**
 * B3 · Section 4, les deux plans d'action (maquette 10, `PlansSection`).
 *
 * **L'aperçu est le rendu du salarié** : `blocsDuPlan`, la règle même du
 * serveur, puis `RenduPlan`, le composant même des écrans de fin (A5, A6).
 * Rien n'est réimplémenté ici. Les deux sont tolérants : un plan à moitié
 * tapé — un intertitre sans rien dessous, une liste ouverte, un `#` seul — se
 * dessine tel qu'il est, à chaque frappe ; ce qui manque, c'est la validation
 * qui le dit, sous le champ.
 *
 * Un seul aperçu par plan, que la largeur place (`systeme.css`) :
 *
 * - **1280** : le texte à gauche, l'aperçu à droite ;
 * - **1024** : une bascule « Texte / Aperçu » sous le champ, l'état actif
 *   marqué par le fond ;
 * - **375** : l'aperçu sous le champ, replié.
 *
 * **Une variable ou une accolade se refuse à l'enregistrement** (3 décembre
 * 2026), comme dans un mail : chacune est pointée dans le texte sous le champ,
 * une fois le champ quitté ou l'enregistrement tenté.
 */
export function SectionPlans({
  plans,
  erreurs,
  montrer,
  onChange,
}: {
  plans: PlansAction;
  erreurs: (champ: string) => string[];
  /** Les fautes de ce champ se pointent-elles déjà ? Quitté, ou enregistrement tenté. */
  montrer: (champ: string) => boolean;
  onChange: (plans: PlansAction) => void;
}) {
  return (
    <section id={ancreSection('plans')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-plans">
      <TitreDeSection id="titre-plans" numero={4}>
        Plans
      </TitreDeSection>
      <p className="editeur-section-texte">{SYNTAXE}</p>
      <div className="editeur-plans">
        {NATURES_PLAN.map((nature) => (
          <EditeurDePlan
            key={nature}
            nature={nature}
            texte={plans[nature]}
            erreurs={erreurs(`plansAction.${nature}`)}
            montrerFautes={montrer(`plansAction.${nature}`)}
            onChange={(texte) => onChange({ ...plans, [nature]: texte })}
          />
        ))}
      </div>
    </section>
  );
}

function EditeurDePlan({
  nature,
  texte,
  erreurs,
  montrerFautes,
  onChange,
}: {
  nature: NaturePlan;
  texte: string;
  erreurs: string[];
  montrerFautes: boolean;
  onChange: (texte: string) => void;
}) {
  const refChamp = useRef<HTMLTextAreaElement>(null);
  const reperes = useMemo(() => (montrerFautes ? reperesDuPlan(texte) : []), [montrerFautes, texte]);
  const [vue, setVue] = useState<Vue>('texte');
  const [deplie, setDeplie] = useState(false);
  const idApercu = useId();
  const blocs = useMemo(() => blocsDuPlan(texte), [texte]);
  const { libelle, aide } = PLANS[nature];
  const trop = texte.length > LONGUEUR_MAXIMUM_PLAN;
  const vide = blocs.every((bloc) => (bloc.type === 'liste' ? bloc.elements.every((e) => !e) : !bloc.texte));

  return (
    <div
      className="editeur-plan"
      data-vue={vue}
      data-deplie={deplie ? '' : undefined}
    >
      <div className="editeur-plan-champ">
        <ZoneDeTexte
          ref={refChamp}
          id={ancreDuChamp(`plansAction.${nature}`)}
          label={libelle}
          aside={
            <span className={trop ? 'editeur-compteur editeur-compteur-depasse' : 'editeur-compteur'}>
              {texte.length.toLocaleString('fr-FR')} / {LONGUEUR_MAXIMUM_PLAN.toLocaleString('fr-FR')}
            </span>
          }
          aide={aide}
          erreurs={erreurs}
          lignes={12}
          value={texte}
          onChange={onChange}
        />
        <Reperes
          reperes={reperes}
          etiquette={`Fautes dans le ${libelle.toLowerCase()}`}
          plusieursLignes={texte.includes('\n')}
          onMontrer={(repere) => {
            const champ = refChamp.current;
            if (!champ) return;
            champ.focus({ preventScroll: true });
            champ.setSelectionRange(repere.debut, repere.fin);
            champ.scrollIntoView?.({ block: 'center' });
          }}
        />
      </div>

      <div className="editeur-plan-bascule">
        <ChoixSegmente
          libelle={`Affichage du ${libelle.toLowerCase()}`}
          taille="sm"
          items={[
            { valeur: 'texte', libelle: 'Texte' },
            { valeur: 'apercu', libelle: 'Aperçu' },
          ]}
          valeur={vue}
          onChange={setVue}
        />
      </div>

      <button
        type="button"
        className="editeur-plan-deplier"
        aria-expanded={deplie}
        aria-controls={idApercu}
        onClick={() => setDeplie(!deplie)}
      >
        Aperçu du rendu
        <Icone nom={deplie ? 'up' : 'chevronDown'} taille={16} />
      </button>

      <div className="editeur-plan-apercu" id={idApercu}>
        <span className="editeur-plan-apercu-titre">Aperçu du rendu</span>
        <div className="editeur-plan-apercu-fond" aria-label={`Aperçu du ${libelle.toLowerCase()}`} role="group">
          {vide ? (
            <p className="editeur-plan-apercu-vide">L’aperçu se dessine ici, tel que le salarié le verra, dès que le plan a un texte.</p>
          ) : (
            <RenduPlan blocs={blocs} compact niveauIntertitre={4} />
          )}
        </div>
      </div>
    </div>
  );
}
