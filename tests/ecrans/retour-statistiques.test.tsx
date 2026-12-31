// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { rendre } from './aide';
import { RetourStatistiques } from '@/composants/admin/RetourStatistiques';

afterEach(cleanup);
const adresse = () => screen.getByRole('link', { name: 'Statistiques' }).getAttribute('href');

it('rend l’onglet, la recherche et la page quittés', () => {
  rendre(<RetourStatistiques retour="vue=jamais&q=dpc&page=3" />);
  expect(adresse()).toBe('/admin/statistiques?vue=jamais&q=dpc&page=3');
});

it('sans rien à rendre, ouvre la vue par défaut', () => {
  rendre(<RetourStatistiques />);
  expect(adresse()).toBe('/admin/statistiques');
});
