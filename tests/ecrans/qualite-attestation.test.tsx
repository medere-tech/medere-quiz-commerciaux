// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { passation, resultats } from '../aide/resultats';
import { Attestation } from '@/composants/qualite/attestation/Attestation';
import { vueAttestation } from '@/lib/qualite/attestation';
import type { DonneesAttestation } from '@/lib/serveur/questionnaires';

/**
 * B7 · L'attestation à l'écran : ce qui existe dans le document. Ce que la
 * feuille imprimée montre — l'en-tête répété, « Page x sur y », les sauts de
 * page — ne se voit qu'à l'impression : il se recette en PDF, page par page.
 */

const GENERE = Date.UTC(2026, 11, 4, 14, 52);

function vue(remplacements: Partial<DonneesAttestation> = {}) {
  return vueAttestation({
    ...resultats(
      {
        passations: [
          passation('camille', 1, { nom: 'Camille Roux' }),
          passation('karim', 1, { nom: 'Karim Diallo', pourcentage: 67, reussi: false, planRemis: 'consolidation' }),
        ],
      },
      { titre: 'Respect "et" égalité </style>' },
    ),
    genereLeMs: GENERE,
    generePar: 'justine@medere.fr',
    notes: ['Chaque ligne est une tentative.'],
    ...remplacements,
  });
}

afterEach(cleanup);

describe('l’attestation', () => {
  it('commence par sa provenance, avant le titre', () => {
    const { container } = render(<Attestation vue={vue()} editionId="e2" />);
    const feuille = container.querySelector('main')!;
    expect(feuille.firstElementChild!.textContent).toMatch(/^Attestation nominative du questionnaire de conformité/);
    expect(feuille.firstElementChild!.textContent).toMatch(/Ne pas diffuser\.$/);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Respect "et" égalité </style>');
  });

  it('écrit l’en-tête répété et « Page x sur y » dans les zones de marge, sans pouvoir refermer le style', () => {
    const { container } = render(<Attestation vue={vue()} editionId="e2" />);
    const styles = [...container.querySelectorAll('style')];
    expect(styles).toHaveLength(1);
    const regle = styles[0]!.textContent!;
    expect(regle).toContain('@top-left { content: "Respect \\"et\\" égalité \\3C /style> · édition n° 2 · générée le 04/12/2026 · nominatif, confidentiel"; }');
    expect(regle).toContain('@bottom-right { content: "Page " counter(page) " sur " counter(pages); }');
    expect(regle).not.toContain('</style>');
  });

  it('une ligne par tentative, avec le nom du salarié, sous les en-têtes de la maquette', () => {
    render(<Attestation vue={vue()} editionId="e2" />);
    const tableau = screen.getByRole('table');
    expect(within(tableau).getAllByRole('columnheader').map((c) => c.textContent)).toEqual([
      'Salarié',
      'N°',
      'Statut',
      'Commencée',
      'Terminée',
      'Score',
      'Plan remis',
    ]);
    expect(within(tableau).getAllByRole('rowheader').map((c) => c.firstChild!.textContent)).toEqual([
      'Camille Roux',
      'Karim Diallo',
    ]);
  });

  it('aucune adresse de salarié dans le document', () => {
    const { container } = render(<Attestation vue={vue()} editionId="e2" />);
    expect(container.textContent).not.toContain('camille@medere.fr');
    expect(container.textContent!.match(/[\w.-]+@[\w-]+(?:\.[\w-]+)+/g)).toEqual(['justine@medere.fr']);
  });

  it('le retour vers les résultats de l’édition, et « Imprimer »', () => {
    render(<Attestation vue={vue()} editionId="e2" />);
    expect(screen.getByRole('link', { name: /Résultats de l’édition n° 2/ }).getAttribute('href')).toBe(
      '/qualite/editions/e2',
    );
    expect(screen.getByRole('button', { name: 'Imprimer' })).toBeTruthy();
  });

  it('les états vides : aucune tentative, aucun rapport', () => {
    render(<Attestation vue={vue({ passations: [] })} editionId="e2" />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('Aucune tentative n’a été commencée.')).toBeTruthy();
    expect(screen.getByText('Aucun rapport d’état n’a encore été établi pour cette édition.')).toBeTruthy();
  });
});
