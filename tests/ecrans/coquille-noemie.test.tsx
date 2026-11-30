// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fausseApplication, fausseAuth, fauxRouteur } from '../aide/faux';
import { basculesDe, NAVIGATION_COMMERCIAL, type Droits } from '@/lib/navigation/espaces';
import { AVATAR_PAR_DEFAUT } from '@/lib/session/avatar';

/**
 * **La coquille de Noémie ne change pas.**
 *
 * La coquille est passée d'une bascule à une liste de bascules, pour Harry et
 * Déthié qui ont plusieurs espaces. Noémie n'a que le claim administrateur :
 * elle ne doit voir aucune différence, sur deux écrans qu'elle ouvre tous les
 * jours depuis octobre — le back-office, et le parcours qu'elle y relit.
 *
 * **Les deux instantanés ont été pris avant le changement**, sur la coquille
 * d'alors et sa prop `bascule`, par une première version de ce test exécutée
 * avec `-u`. Ils ne se régénèrent pas : s'ils tombent, c'est que l'écran de
 * Noémie a changé, et c'est une décision à prendre, pas un instantané à
 * mettre à jour. Le rendu est celui de la vraie coquille, avec les vraies
 * listes calculées par `basculesDe` depuis ses seuls droits.
 */

let adresse = '/';

vi.mock(import('next/navigation'), () => ({
  useRouter: () => fauxRouteur(),
  usePathname: () => adresse,
}));

vi.mock(import('@/lib/firebase/client'), () => ({
  authentification: () => fausseAuth({ uid: 'moi', displayName: 'Noémie Laurent' }),
  applicationFirebase: () => fausseApplication(),
}));

vi.mock(import('@/lib/auth/connexion-client'), () => ({
  seDeconnecter: async () => {},
}));

vi.mock(import('@/lib/session/avatar-client'), () => ({
  useMonAvatar: () => AVATAR_PAR_DEFAUT,
}));

/* Des compteurs connus : l'instantané les contient, ils doivent y rester. */
vi.mock(import('@/lib/navigation/compteurs'), () => ({
  useNombreDeQuestionsServies: () => 214,
  useNombreDeRatees: () => 12,
}));

const { Coquille } = await import('@/composants/ds/Coquille');
const { CoquilleAdmin } = await import('@/composants/admin/CoquilleAdmin');

/** Les droits de Noémie : administratrice, ni qualité, ni commerciale. */
const NOEMIE: Droits = { admin: true, qualite: false, commercial: false };

afterEach(cleanup);

describe('La coquille de Noémie, avec le seul claim administrateur', () => {
  it('le back-office a exactement le même contenu qu’avant la liste de bascules', async () => {
    adresse = '/admin/questions';
    const { container } = render(
      <CoquilleAdmin nom="Noémie Laurent" bascules={basculesDe(NOEMIE, 'backOffice')} barreReduite="auto">
        <p>contenu</p>
      </CoquilleAdmin>,
    );
    await expect(container.innerHTML).toMatchFileSnapshot('./__instantanes__/coquille-noemie-back-office.html');
  });

  it('le parcours a exactement le même contenu qu’avant la liste de bascules', async () => {
    adresse = '/';
    const { container } = render(
      <Coquille
        nom="Noémie Laurent"
        role="Responsable pédagogique"
        contexte="Quiz Médéré"
        entrees={NAVIGATION_COMMERCIAL}
        bascules={basculesDe(NOEMIE, 'entrainement')}
        barreReduite="auto"
      >
        <p>contenu</p>
      </Coquille>,
    );
    await expect(container.innerHTML).toMatchFileSnapshot('./__instantanes__/coquille-noemie-parcours.html');
  });

  it('ses listes sont la bascule d’avant, et elle seule', () => {
    expect(basculesDe(NOEMIE, 'backOffice').map((bascule) => bascule.libelle)).toEqual(['Voir le parcours']);
    expect(basculesDe(NOEMIE, 'entrainement').map((bascule) => bascule.libelle)).toEqual([
      'Revenir au back-office',
    ]);
  });
});
