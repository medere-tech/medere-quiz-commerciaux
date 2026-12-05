import { describe, expect, it } from 'vitest';

import {
  CHAMPS_COMMERCIAL,
  OPTION_ACTIF,
  TABLE_COMMERCIAUX,
  convertirCommerciaux,
} from '@/lib/airtable/commerciaux';
import type { EnregistrementAirtable } from '@/lib/airtable/contrat';

const DOMAINE = 'medere.fr';
const LIBELLE_ACTIF = 'Actif';

function ligne(
  id: string,
  champs: { adresse?: unknown; nom?: unknown; statut?: unknown },
): EnregistrementAirtable {
  const fields: Record<string, unknown> = {};
  if (champs.adresse !== undefined) fields[CHAMPS_COMMERCIAL.adresse] = champs.adresse;
  if (champs.nom !== undefined) fields[CHAMPS_COMMERCIAL.nom] = champs.nom;
  if (champs.statut !== undefined) fields[CHAMPS_COMMERCIAL.statut] = champs.statut;
  return { id, fields };
}

describe('constantes du contrat', () => {
  it('reprennent les identifiants relevés dans le schéma', () => {
    expect(TABLE_COMMERCIAUX).toBe('tblaDpXcgiNZfcJiO');
    expect(CHAMPS_COMMERCIAL).toEqual({
      adresse: 'fldLeVuw8xOKAXXAa',
      nom: 'fldqL6GltlCdw16ur',
      statut: 'fldxi89ZfmHRj2CF4',
    });
    expect(OPTION_ACTIF).toBe('selL6zT24wBf7KSiK');
  });
});

describe('convertirCommerciaux', () => {
  it('retient un actif normal', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 'jordan@medere.fr', nom: 'Jordan Martin', statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([
      { airtableId: 'rec1', email: 'jordan@medere.fr', nom: 'Jordan Martin' },
    ]);
    expect(resultat.ecartees).toEqual([]);
  });

  it('ignore un inactif sans le signaler', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 'jordan@medere.fr', nom: 'Jordan', statut: 'Inactif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([]);
    expect(resultat.ecartees).toEqual([]);
  });

  it('ignore une ligne sans statut', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 'jordan@medere.fr', nom: 'Jordan' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat).toEqual({ membres: [], ecartees: [] });
  });

  it('écarte un actif sans adresse', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { nom: 'Jordan', statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([]);
    expect(resultat.ecartees).toEqual([{ airtableId: 'rec1', nom: 'Jordan', motif: 'sansAdresse' }]);
  });

  it('écarte une adresse hors du domaine', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 'x@gmail.com', nom: 'Xavier', statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.ecartees).toEqual([{ airtableId: 'rec1', nom: 'Xavier', motif: 'horsDomaine' }]);
  });

  it('écarte une adresse qui n\'en est pas une', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 'pas-une-adresse', nom: 'Paul', statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.ecartees).toEqual([
      { airtableId: 'rec1', nom: 'Paul', motif: 'adresseInvalide' },
    ]);
  });

  it('normalise l\'adresse : espaces et casse', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: '  Jordan@Medere.FR ', nom: ' Jordan ', statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([
      { airtableId: 'rec1', email: 'jordan@medere.fr', nom: 'Jordan' },
    ]);
  });

  it('garde le premier de deux actifs de même adresse et écarte le second', () => {
    const resultat = convertirCommerciaux(
      [
        ligne('rec1', { adresse: 'jordan@medere.fr', nom: 'Jordan A', statut: 'Actif' }),
        ligne('rec2', { adresse: 'JORDAN@medere.fr', nom: 'Jordan B', statut: 'Actif' }),
      ],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([
      { airtableId: 'rec1', email: 'jordan@medere.fr', nom: 'Jordan A' },
    ]);
    expect(resultat.ecartees).toEqual([{ airtableId: 'rec2', nom: 'Jordan B', motif: 'doublon' }]);
  });

  it('trie les membres par adresse', () => {
    const resultat = convertirCommerciaux(
      [
        ligne('rec1', { adresse: 'zoe@medere.fr', nom: 'Zoé', statut: 'Actif' }),
        ligne('rec2', { adresse: 'alice@medere.fr', nom: 'Alice', statut: 'Actif' }),
        ligne('rec3', { adresse: 'marc@medere.fr', nom: 'Marc', statut: 'Actif' }),
      ],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres.map((m) => m.email)).toEqual([
      'alice@medere.fr',
      'marc@medere.fr',
      'zoe@medere.fr',
    ]);
  });

  it('ne plante pas sur des types inattendus', () => {
    const resultat = convertirCommerciaux(
      [ligne('rec1', { adresse: 42, nom: ['x'], statut: 'Actif' })],
      LIBELLE_ACTIF,
      DOMAINE,
    );
    expect(resultat.membres).toEqual([]);
    expect(resultat.ecartees).toEqual([{ airtableId: 'rec1', nom: '', motif: 'sansAdresse' }]);
  });
});
