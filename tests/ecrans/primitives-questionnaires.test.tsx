// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Avis } from '@/composants/ds/Avis';
import { CaseACocher } from '@/composants/ds/CaseACocher';
import { ChoixSegmente } from '@/composants/ds/ChoixSegmente';
import { Dialogue } from '@/composants/ds/Dialogue';
import { EtatEnregistrement } from '@/composants/ds/EtatEnregistrement';
import { BarreSeuil } from '@/composants/questionnaires/BarreSeuil';
import { EtiquetteQuestionnaire } from '@/composants/questionnaires/EtiquetteQuestionnaire';
import { OptionQuestionnaire } from '@/composants/questionnaires/OptionQuestionnaire';
import { RenduPlan } from '@/composants/questionnaires/RenduPlan';
import { TuilesVraiFaux } from '@/composants/questionnaires/TuilesVraiFaux';

/**
 * Les primitives partagées par le salarié et l'espace qualité.
 *
 * **Ce que ces tests gardent, et ce qu'ils ne gardent pas.** Le rôle, le nom,
 * l'état annoncé, le clavier : ce qu'un lecteur d'écran et un clavier
 * reçoivent. Jamais la mise en page — un chevauchement ne se voit qu'au
 * navigateur (`.claude/rules/interface.md`), et ces primitives se recettent
 * dans leurs écrans.
 */

afterEach(cleanup);

describe('EtiquetteQuestionnaire', () => {
  it('écrit le libellé tel quel, sans le passer en capitales', () => {
    render(<EtiquetteQuestionnaire ton="sable">Délai dépassé</EtiquetteQuestionnaire>);
    const etiquette = screen.getByText('Délai dépassé');
    // La seule propriété de style vérifiée ici : c'est la raison d'être du composant.
    expect(etiquette.style.textTransform).not.toBe('uppercase');
  });
});

describe('OptionQuestionnaire', () => {
  it('pendant la passation, un bouton dont l’état pressé suit la sélection', () => {
    const choisir = vi.fn();
    const { rerender } = render(
      <OptionQuestionnaire marqueur="A" onClick={choisir}>
        Le référent harcèlement du CSE
      </OptionQuestionnaire>,
    );
    const option = screen.getByRole('button', { name: /Le référent harcèlement du CSE/ });
    expect(option.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(option);
    expect(choisir).toHaveBeenCalledTimes(1);

    rerender(
      <OptionQuestionnaire marqueur="A" etat="selectionnee" onClick={choisir}>
        Le référent harcèlement du CSE
      </OptionQuestionnaire>,
    );
    expect(screen.getByRole('button', { name: /Le référent harcèlement du CSE/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('dans la correction, elle se lit sans se cliquer, avec sa note', () => {
    render(
      <OptionQuestionnaire marqueur="C" etat="manquee" multiple note="Bonne réponse, non cochée">
        Le médecin du travail
      </OptionQuestionnaire>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Le médecin du travail')).toBeTruthy();
    expect(screen.getByText('Bonne réponse, non cochée')).toBeTruthy();
  });
});

describe('TuilesVraiFaux', () => {
  const OPTIONS = [
    { id: 'o1', libelle: "D'accord" },
    { id: 'o2', libelle: "Pas d'accord" },
  ];

  it('affiche les libellés de la question, quels qu’ils soient, et aucune touche', () => {
    render(<TuilesVraiFaux options={OPTIONS} valeur={null} onChoisir={() => {}} />);
    expect(screen.getByRole('button', { name: "D'accord" })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Pas d'accord" })).toBeTruthy();
    // La maquette posait « V » et « F » : retirés, une touche qui ne fait rien est pire qu'aucune.
    expect(screen.queryByText('V')).toBeNull();
    expect(screen.queryByText('F')).toBeNull();
    expect(screen.queryByText('Vrai')).toBeNull();
  });

  it('rend l’identifiant de l’option choisie, et dit laquelle est choisie', () => {
    const choisir = vi.fn();
    render(<TuilesVraiFaux options={OPTIONS} valeur="o2" onChoisir={choisir} />);
    expect(screen.getByRole('button', { name: "Pas d'accord" }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: "D'accord" }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: "D'accord" }));
    expect(choisir).toHaveBeenCalledWith('o1');
  });
});

describe('BarreSeuil', () => {
  it('est une image : masquée aux lecteurs d’écran, qui lisent le score écrit à côté', () => {
    const { container } = render(<BarreSeuil pourcentage={75} seuil={90} />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('seuil 90 %')).toBeTruthy();
  });
});

describe('RenduPlan', () => {
  it('dessine intertitres, paragraphes et listes, et rien d’autre', () => {
    render(
      <RenduPlan
        blocs={[
          { type: 'paragraphe', texte: 'Vous avez de bonnes bases.' },
          { type: 'intertitre', texte: 'Cette semaine' },
          { type: 'liste', elements: ['Relisez la charte.', 'Notez les référents.'] },
        ]}
      />,
    );
    expect(screen.getByText('Vous avez de bonnes bases.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Cette semaine' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((element) => element.textContent)).toEqual([
      'Relisez la charte.',
      'Notez les référents.',
    ]);
  });

  it('affiche une balise ou du gras tels qu’ils ont été tapés, sans les interpréter', () => {
    const { container } = render(
      <RenduPlan blocs={[{ type: 'paragraphe', texte: '<b>Important</b> et **gras**' }]} />,
    );
    expect(screen.getByText('<b>Important</b> et **gras**')).toBeTruthy();
    expect(container.querySelector('b')).toBeNull();
  });

  it('rend un plan en cours d’écriture sans dessiner ce qui est vide', () => {
    render(
      <RenduPlan
        blocs={[
          { type: 'intertitre', texte: '' },
          { type: 'liste', elements: ['', 'Signalez sans attendre.'] },
          { type: 'liste', elements: [''] },
        ]}
      />,
    );
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });
});

describe('EtatEnregistrement', () => {
  it('annonce son état, avec le libellé de l’écran quand il en donne un', () => {
    const { rerender } = render(<EtatEnregistrement etat="enregistre" libelle="Réponse enregistrée" />);
    expect(screen.getByRole('status').textContent).toContain('Réponse enregistrée');
    rerender(<EtatEnregistrement etat="modifie" />);
    expect(screen.getByRole('status').textContent).toContain('Modifications non enregistrées');
  });
});

describe('Avis', () => {
  it('un refus s’annonce comme une alerte, une précision comme un statut', () => {
    const { rerender } = render(
      <Avis ton="erreur" titre="Les destinataires du rapport d'état n'ont pas été modifiés.">
        La liste en place reste celle d’avant.
      </Avis>,
    );
    expect(screen.getByRole('alert').textContent).toContain("Les destinataires du rapport d'état n'ont pas été modifiés.");

    rerender(<Avis ton="neutre">Ce questionnaire est clos : il ne peut plus être commencé.</Avis>);
    expect(screen.getByRole('alert').textContent).toContain('Ce questionnaire est clos');

    rerender(<Avis ton="info">Une édition ouverte ou close ne se supprime pas.</Avis>);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('ne se supprime pas');
  });
});

describe('Dialogue', () => {
  function Ecran({ bloque = false, onFermer }: { bloque?: boolean; onFermer: () => void }) {
    return (
      <>
        <button type="button">Derrière</button>
        <Dialogue
          ouvert
          onFermer={onFermer}
          fermetureBloquee={bloque}
          titre="Terminer la tentative ?"
          sousTitre="Vos réponses ne pourront plus être modifiées."
          actions={
            <>
              <button type="button" onClick={onFermer}>
                Revenir au récapitulatif
              </button>
              <button type="button">Terminer</button>
            </>
          }
        />
      </>
    );
  }

  it('fermé, il n’existe pas', () => {
    render(<Dialogue ouvert={false} onFermer={() => {}} titre="Clore ?" actions={null} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ouvert, il se nomme par son titre, se décrit par son sous-titre, et prend le focus', () => {
    render(<Ecran onFermer={() => {}} />);
    const dialogue = screen.getByRole('dialog', { name: 'Terminer la tentative ?' });
    expect(dialogue.getAttribute('aria-modal')).toBe('true');
    const description = document.getElementById(dialogue.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe('Vos réponses ne pourront plus être modifiées.');
    expect(dialogue.contains(document.activeElement)).toBe(true);
    // Le fond devient inerte : on ne tabule plus derrière le dialogue.
    expect(screen.getByRole('button', { name: 'Derrière', hidden: true }).closest('[inert]')).not.toBeNull();
  });

  it('Échap et le voile le referment ; pas pendant que l’action court', () => {
    const fermer = vi.fn();
    const { rerender } = render(<Ecran bloque onFermer={fermer} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Fermer', hidden: true }));
    expect(fermer).not.toHaveBeenCalled();

    rerender(<Ecran onFermer={fermer} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(fermer).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fermer', hidden: true }));
    expect(fermer).toHaveBeenCalledTimes(2);
  });

  it('le voile se clique, mais ne se tabule pas', () => {
    render(<Ecran onFermer={() => {}} />);
    expect(screen.getByRole('button', { name: 'Fermer', hidden: true }).getAttribute('tabindex')).toBe('-1');
  });
});

describe('ChoixSegmente', () => {
  function Type() {
    const [type, setType] = useState<'vf' | 'choixUnique' | 'choixMultiple'>('choixUnique');
    return (
      <ChoixSegmente
        libelle="Type de la question"
        valeur={type}
        onChange={setType}
        items={[
          { valeur: 'vf', libelle: 'Vrai ou faux' },
          { valeur: 'choixUnique', libelle: 'Choix unique' },
          { valeur: 'choixMultiple', libelle: 'Choix multiple' },
        ]}
      />
    );
  }

  it('est un groupe de boutons radio nommé, une seule pastille dans la tabulation', () => {
    render(<Type />);
    expect(screen.getByRole('radiogroup', { name: 'Type de la question' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Choix unique' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Choix unique' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('radio', { name: 'Vrai ou faux' }).getAttribute('tabindex')).toBe('-1');
  });

  it('sans valeur active, la première pastille reste dans la tabulation, et elle seule', () => {
    // « Réussite / Sous le seuil » avant tout choix, dans l'aperçu (B4) : sinon le groupe est inatteignable au clavier.
    render(
      <ChoixSegmente
        libelle="Fin de la tentative à montrer"
        valeur={'aucune' as 'reussite' | 'echec'}
        onChange={() => {}}
        items={[
          { valeur: 'reussite', libelle: 'Réussite' },
          { valeur: 'echec', libelle: 'Sous le seuil' },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'Réussite' }).getAttribute('tabindex')).toBe('0');
    expect(screen.getByRole('radio', { name: 'Réussite' }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('radio', { name: 'Sous le seuil' }).getAttribute('tabindex')).toBe('-1');
  });

  it('les flèches déplacent la sélection et le focus, en boucle', () => {
    render(<Type />);
    const groupe = screen.getByRole('radiogroup');
    fireEvent.keyDown(groupe, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Choix multiple' }).getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Choix multiple' }));
    fireEvent.keyDown(groupe, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Vrai ou faux' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(groupe, { key: 'ArrowLeft' });
    expect(screen.getByRole('radio', { name: 'Choix multiple' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('CaseACocher', () => {
  it('une vraie case, nommée par son libellé, qui rend le nouvel état', () => {
    const changer = vi.fn();
    render(
      <CaseACocher coche={false} onChange={changer} detail="À cocher sur son information">
        Échange avec Vanessa fait
      </CaseACocher>,
    );
    const caseACocher = screen.getByRole('checkbox', { name: /Échange avec Vanessa fait/ });
    expect((caseACocher as HTMLInputElement).checked).toBe(false);
    fireEvent.click(caseACocher);
    expect(changer).toHaveBeenCalledWith(true);
    expect(screen.getByText('À cocher sur son information')).toBeTruthy();
  });

  it('sans libellé affiché, elle garde un nom', () => {
    render(<CaseACocher coche ton="accent" onChange={() => {}} libelleAccessible="Bonne réponse : Le médecin du travail" />);
    expect((screen.getByRole('checkbox', { name: 'Bonne réponse : Le médecin du travail' }) as HTMLInputElement).checked).toBe(true);
  });
});
