'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';

import { Carte, Champ, ZoneDeTexte } from '@/composants/ds/primitives';
import { TitreDeSection } from '@/composants/qualite/editeur/TitreDeSection';
import {
  ancreDuChamp,
  ancreSection,
  descriptionDeLaVariable,
  insererVariable,
  PRESENTATION_MAILS,
  reperesDesFautes,
  type RepereDeFaute,
} from '@/lib/qualite/editeur';
import {
  CLES_MAIL,
  variablesDuMail,
  type ChampMail,
  type CleMail,
  type ContenuEdition,
} from '@/lib/questionnaires/modele';

type Mail = { objet: string; corps: string };
type ElementDeTexte = HTMLInputElement | HTMLTextAreaElement;

/**
 * B3 · Section 5, les trois modèles de mail (maquette 10, `MailsSection`).
 *
 * **Chaque mail montre ses variables, et seulement elles** : celles du mail de
 * fin, celles du rappel — les mêmes, plus `{echeance}` —, les onze du rapport
 * d'état. Une variable valable ailleurs n'est pas proposée ici, et la
 * validation la refuse avec le message qui dit pourquoi.
 *
 * **Une faute d'écriture est pointée dans le texte**, pas seulement nommée :
 * sous le champ, la ligne et l'extrait où elle se trouve, « Montrer dans le
 * texte » qui la sélectionne dans le champ, et, quand la faute ressemble à une
 * variable de ce mail, « Remplacer par {echeance} ». L'enregistrement est
 * refusé tant qu'il en reste (`problemesDEcritureDesMails`) : vingt-cinq
 * salariés ne reçoivent pas « avant le {echance} ».
 *
 * Les fautes se montrent quand le champ a été quitté, ou après une tentative
 * d'enregistrement, comme toute erreur de l'éditeur (décision du 1er décembre
 * 2026).
 */
export function SectionMails({
  contenu,
  erreurs,
  montrer,
  onChange,
}: {
  contenu: Pick<ContenuEdition, CleMail>;
  erreurs: (champ: string) => string[];
  /** Les problèmes de ce champ sont-ils montrés ? Les repères suivent la même règle. */
  montrer: (champ: string) => boolean;
  onChange: (cle: CleMail, mail: Mail) => void;
}) {
  return (
    <section id={ancreSection('mails')} tabIndex={-1} className="editeur-section" aria-labelledby="titre-mails">
      <TitreDeSection id="titre-mails" numero={5} indice="trois modèles, tous obligatoires">
        Mails
      </TitreDeSection>
      <div className="editeur-mails">
        {CLES_MAIL.map((cle) => (
          <BlocMail
            key={cle}
            cle={cle}
            mail={contenu[cle]}
            erreurs={erreurs}
            montrer={montrer}
            onChange={(mail) => onChange(cle, mail)}
          />
        ))}
      </div>
    </section>
  );
}

function BlocMail({
  cle,
  mail,
  erreurs,
  montrer,
  onChange,
}: {
  cle: CleMail;
  mail: Mail;
  erreurs: (champ: string) => string[];
  montrer: (champ: string) => boolean;
  onChange: (mail: Mail) => void;
}) {
  const { titre, mention } = PRESENTATION_MAILS[cle];
  const refObjet = useRef<HTMLInputElement>(null);
  const refCorps = useRef<HTMLTextAreaElement>(null);
  const elementDe = (champ: ChampMail): ElementDeTexte | null =>
    champ === 'objet' ? refObjet.current : refCorps.current;
  // Le dernier champ de ce mail où se trouvait le curseur : une variable s'y insère. Le corps par défaut.
  const dernier = useRef<ChampMail>('corps');
  // La sélection à poser une fois le texte rendu : après une insertion, ou pour montrer une faute.
  const aPoser = useRef<{ champ: ChampMail; debut: number; fin: number } | null>(null);
  const idTitre = `titre-${cle}`;

  useLayoutEffect(() => {
    const pose = aPoser.current;
    if (!pose) return;
    aPoser.current = null;
    const element = elementDe(pose.champ);
    if (!element) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(pose.debut, pose.fin);
    element.scrollIntoView?.({ block: 'center' });
  });

  function poser(champ: ChampMail, debut: number, fin: number, texte?: string) {
    aPoser.current = { champ, debut, fin };
    // Sans texte nouveau, rien ne se rend : la sélection se pose tout de suite.
    if (texte === undefined || texte === mail[champ]) {
      const element = elementDe(champ);
      aPoser.current = null;
      element?.focus({ preventScroll: true });
      element?.setSelectionRange(debut, fin);
      element?.scrollIntoView?.({ block: 'center' });
      return;
    }
    onChange({ ...mail, [champ]: texte });
  }

  function inserer(nom: string) {
    const champ = dernier.current;
    const element = elementDe(champ);
    const texte = mail[champ];
    const debut = element?.selectionStart ?? texte.length;
    const fin = element?.selectionEnd ?? debut;
    const resultat = insererVariable(texte, debut, fin, nom);
    poser(champ, resultat.curseur, resultat.curseur, resultat.texte);
  }

  function remplacer(champ: ChampMail, repere: RepereDeFaute, nom: string) {
    const resultat = insererVariable(mail[champ], repere.debut, repere.fin, nom);
    poser(champ, resultat.curseur - nom.length - 2, resultat.curseur, resultat.texte);
  }

  return (
    <Carte rayon="var(--radius-xl)" rembourrage="var(--editeur-mail-rembourrage)" elevation="petite">
      <div
        role="group"
        aria-labelledby={idTitre}
        onFocus={(evenement) => {
          const cible: EventTarget = evenement.target;
          if (cible === refObjet.current) dernier.current = 'objet';
          else if (cible === refCorps.current) dernier.current = 'corps';
        }}
      >
        <h3 id={idTitre} className="editeur-mail-titre">
          {titre}
        </h3>
        <p className="editeur-mail-mention">{mention}</p>

        <div className="editeur-champ-espace">
          <Champ
            ref={refObjet}
            id={ancreDuChamp(`${cle}.objet`)}
            label="Objet"
            placeholder="Objet du mail"
            erreurs={erreurs(`${cle}.objet`)}
            value={mail.objet}
            onChange={(objet) => onChange({ ...mail, objet })}
          />
          {montrer(`${cle}.objet`) && (
            <Reperes
              cle={cle}
              champ="objet"
              texte={mail.objet}
              onMontrer={(repere) => poser('objet', repere.debut, repere.fin)}
              onRemplacer={(repere, nom) => remplacer('objet', repere, nom)}
            />
          )}
        </div>

        <div className="editeur-champ-espace">
          <ZoneDeTexte
            ref={refCorps}
            id={ancreDuChamp(`${cle}.corps`)}
            label="Corps"
            erreurs={erreurs(`${cle}.corps`)}
            lignes={cle === 'mailRapport' ? 13 : 6}
            value={mail.corps}
            onChange={(corps) => onChange({ ...mail, corps })}
          />
          {montrer(`${cle}.corps`) && (
            <Reperes
              cle={cle}
              champ="corps"
              texte={mail.corps}
              onMontrer={(repere) => poser('corps', repere.debut, repere.fin)}
              onRemplacer={(repere, nom) => remplacer('corps', repere, nom)}
            />
          )}
        </div>

        <div className="editeur-champ-espace">
          <span className="editeur-libelle" id={`variables-${cle}`}>
            Variables, insérables d’un clic
          </span>
          <ul className="editeur-variables" aria-labelledby={`variables-${cle}`}>
            {variablesDuMail(cle).map((nom) => (
              <li key={nom}>
                <button
                  type="button"
                  className="editeur-variable"
                  aria-label={`Insérer {${nom}}, ${descriptionDeLaVariable(nom)}`}
                  // Le champ garde sa sélection : le bouton ne prend pas le focus à la souris.
                  onMouseDown={(evenement) => evenement.preventDefault()}
                  onClick={() => inserer(nom)}
                >
                  <b>{`{${nom}}`}</b>
                  <span>{descriptionDeLaVariable(nom)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Carte>
  );
}

/**
 * Où sont les fautes d'un champ : une ligne par faute, l'extrait où elle se
 * trouve, la faute marquée par le fond — jamais par un soulignement.
 */
function Reperes({
  cle,
  champ,
  texte,
  onMontrer,
  onRemplacer,
}: {
  cle: CleMail;
  champ: ChampMail;
  texte: string;
  onMontrer: (repere: RepereDeFaute) => void;
  onRemplacer: (repere: RepereDeFaute, nom: string) => void;
}) {
  const reperes = useMemo(() => reperesDesFautes(cle, texte), [cle, texte]);
  if (reperes.length === 0) return null;
  const plusieursLignes = texte.includes('\n');
  return (
    <ul className="editeur-reperes" aria-label={champ === 'objet' ? 'Fautes dans l’objet' : 'Fautes dans le corps'}>
      {reperes.map((repere) => (
        <li key={repere.debut} className="editeur-repere">
          <span className="editeur-repere-extrait">
            {plusieursLignes && <span className="editeur-repere-ligne">Ligne {repere.ligne} :</span>}{' '}
            <span>
              {repere.avant}
              <mark className="editeur-repere-faute">{repere.faute}</mark>
              {repere.apres}
            </span>
          </span>
          <span className="editeur-repere-actions">
            <button type="button" className="editeur-lien" onClick={() => onMontrer(repere)}>
              Montrer dans le texte
            </button>
            {repere.suggestion && (
              <button
                type="button"
                className="editeur-lien"
                onClick={() => onRemplacer(repere, repere.suggestion ?? '')}
              >
                Remplacer par {`{${repere.suggestion}}`}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
