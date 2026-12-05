'use client';

import { useRef, useState } from 'react';

import { Champ } from '@/composants/ds/primitives';
import { TitreDeSection } from '@/composants/qualite/editeur/TitreDeSection';
import {
  ancreDuChamp,
  ancreSection,
  lireNombre,
  MESSAGE_DATE_INCOMPLETE,
  messageNombreIllisible,
  saisieDuNombre,
} from '@/lib/qualite/editeur';

/**
 * Une saisie qui ne peut pas entrer dans le contenu : l'éditeur la retient,
 * l'affiche sous son champ et refuse l'enregistrement tant qu'elle reste.
 * `null` : la saisie est lisible.
 */
export type SignalerSaisie = (champ: string, message: string | null) => void;

/**
 * Un nombre de l'éditeur. La saisie vit en texte, pour qu'un champ vidé reste
 * vide et qu'un `2,5` reste `2,5` ; le contenu reçoit le nombre lu, ou `null`
 * pour un champ vide, **jamais une valeur inventée**. Ce qui n'est pas un
 * nombre du tout est signalé, et le contenu garde `null`.
 */
function ChampNombre({
  champ,
  label,
  aide,
  suffixe,
  exemple,
  valeur,
  erreurs,
  onChange,
  signaler,
}: {
  champ: string;
  label: string;
  aide?: string;
  suffixe: string;
  exemple: string;
  valeur: number | null;
  erreurs: string[];
  onChange: (valeur: number | null) => void;
  signaler: SignalerSaisie;
}) {
  const [saisie, setSaisie] = useState(() => saisieDuNombre(valeur));
  return (
    <Champ
      id={ancreDuChamp(champ)}
      label={label}
      aide={aide}
      inputMode="decimal"
      style={{ maxWidth: 260 }}
      suffixe={<span className="editeur-suffixe">{suffixe}</span>}
      erreurs={erreurs}
      value={saisie}
      onChange={(texte) => {
        setSaisie(texte);
        const lu = lireNombre(texte);
        if ('illisible' in lu) {
          signaler(champ, messageNombreIllisible(texte, exemple));
          onChange(null);
        } else {
          signaler(champ, null);
          onChange(lu.valeur);
        }
      }}
    />
  );
}

/**
 * B3 · Section 6, l'effectif déclaré et la clôture prévue (maquette 10,
 * `SettingsSections`), près du rapport d'état qui s'en sert.
 *
 * La clôture prévue est un champ de date du navigateur : il ne rend qu'une
 * date complète `AAAA-MM-JJ`, ou rien. Une date à moitié tapée ne rend rien
 * non plus — le navigateur le dit par `validity.badInput` — : l'écran le
 * signale, plutôt que d'enregistrer « non fixée » à sa place.
 */
export function SectionEffectif({
  effectif,
  cloture,
  erreurs,
  onEffectif,
  onCloture,
  signaler,
}: {
  effectif: number | null;
  cloture: string | null;
  erreurs: (champ: string) => string[];
  onEffectif: (effectif: number | null) => void;
  onCloture: (cloture: string | null) => void;
  signaler: SignalerSaisie;
}) {
  const date = useRef<HTMLInputElement>(null);
  const [saisieDate, setSaisieDate] = useState(cloture ?? '');

  function verifierDate() {
    const incomplete = date.current?.validity.badInput ?? false;
    signaler('cloturePrevueLe', incomplete ? MESSAGE_DATE_INCOMPLETE : null);
  }

  return (
    <section id={ancreSection('effectif')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-effectif">
      <TitreDeSection id="titre-effectif" numero={6}>
        Effectif et clôture prévue
      </TitreDeSection>
      <div className="editeur-reglages">
        <ChampNombre
          champ="effectifConcerne"
          label="Effectif déclaré"
          aide="Le nombre de salariés concernés. Le rapport d’état en déduit ceux qui n’ont pas commencé. Il reste modifiable après l’ouverture."
          suffixe="salariés"
          exemple="25"
          valeur={effectif}
          erreurs={erreurs('effectifConcerne')}
          onChange={onEffectif}
          signaler={signaler}
        />
        {/* Le blur remonte du champ : c'est là qu'une date commencée et laissée incomplète se voit. */}
        <div onBlur={verifierDate}>
          <Champ
            ref={date}
            id={ancreDuChamp('cloturePrevueLe')}
            type="date"
            label="Clôture prévue"
            aide="Facultative, sans effet : la clôture reste votre geste. Vide, le rapport écrit « non fixée »."
            style={{ maxWidth: 260 }}
            erreurs={erreurs('cloturePrevueLe')}
            value={saisieDate}
            onChange={(texte) => {
              setSaisieDate(texte);
              onCloture(texte === '' ? null : texte);
              verifierDate();
            }}
          />
        </div>
      </div>
    </section>
  );
}

/**
 * B3 · Section 7, le délai de rattrapage et le rappel. **Figés à
 * l'ouverture** : la phrase le dit au-dessus des deux champs, toujours
 * visible, avant toute erreur. Les refus sont ceux de `problemesReglages`, tels
 * quels, chacun sur son champ ; rien n'est ajusté en silence.
 */
export function SectionRattrapage({
  delai,
  rappel,
  erreurs,
  onDelai,
  onRappel,
  signaler,
}: {
  delai: number | null;
  rappel: number | null;
  erreurs: (champ: string) => string[];
  onDelai: (delai: number | null) => void;
  onRappel: (rappel: number | null) => void;
  signaler: SignalerSaisie;
}) {
  return (
    <section id={ancreSection('rattrapage')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-rattrapage">
      <TitreDeSection id="titre-rattrapage" numero={7}>
        Rattrapage et rappel
      </TitreDeSection>
      <p className="editeur-section-texte editeur-fige" id="reglages-figes">
        Ces deux valeurs seront figées à l’ouverture : elles ne changeront plus pour cette édition.
      </p>
      <div className="editeur-reglages">
        <ChampNombre
          champ="delaiRattrapageJours"
          label="Délai de rattrapage"
          aide="Les jours laissés après un échec pour refaire le quiz."
          suffixe="jours"
          exemple="15"
          valeur={delai}
          erreurs={erreurs('delaiRattrapageJours')}
          onChange={onDelai}
          signaler={signaler}
        />
        <ChampNombre
          champ="rappelAvantEcheanceJours"
          label="Rappel, en jours avant l’échéance"
          aide="5 veut dire cinq jours avant l’échéance, quel que soit le délai."
          suffixe="jours"
          exemple="5"
          valeur={rappel}
          erreurs={erreurs('rappelAvantEcheanceJours')}
          onChange={onRappel}
          signaler={signaler}
        />
      </div>
    </section>
  );
}
