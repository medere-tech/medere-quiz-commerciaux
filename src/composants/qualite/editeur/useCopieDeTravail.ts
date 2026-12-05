'use client';

import { useEffect, useRef, useState } from 'react';

import { canonique } from '@/lib/questionnaires/canonique';
import type { ContenuEdition } from '@/lib/questionnaires/modele';

/** Le temps laissé après la dernière frappe avant d'écrire la copie. */
export const DELAI_APRES_FRAPPE_MS = 3_000;

/**
 * Le plafond : jamais deux écritures à moins de cinq secondes (décision du
 * 1er décembre 2026). Un onglet fermé brutalement perd au plus huit secondes
 * de frappe — trois d'attente, cinq de plafond —, et l'envoi au départ les
 * réduit encore. Une heure de rédaction continue en écrit au plus sept cent
 * vingt, de 15 à 17 ko compressés pour quinze à vingt questions.
 */
export const INTERVALLE_MINIMUM_MS = 5_000;

/**
 * La limite d'un envoi `keepalive` est de 64 ko par page : au-delà, le
 * navigateur le refuse **sans rien dire**. Une marge, pour les autres requêtes
 * en vol. Mesuré le 1er décembre 2026 : en clair, un questionnaire la dépasse
 * dès vingt-neuf questions et deux plans pleins ; compressé, vers cent.
 */
export const LIMITE_KEEPALIVE_OCTETS = 60_000;

/** Le type du corps compressé, que la route décompresse (`corpsJsonCompressible`). */
const TYPE_COMPRESSE = 'application/gzip';

export type EtatCopie =
  | { statut: 'inactive' }
  | { statut: 'aJour' }
  | { statut: 'enAttente' }
  | { statut: 'enEchec'; depuisMs: number }
  /** L'édition n'est plus un brouillon : plus rien ne s'écrit. */
  | { statut: 'arretee' };

/** Le corps d'une écriture, compressé : en moyenne 2,8 fois plus petit qu'en clair. */
export async function compresser(texte: string): Promise<Uint8Array<ArrayBuffer>> {
  const flux = new Blob([texte]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

/**
 * La copie de travail d'un brouillon (`copies-de-travail.ts`), écrite par le
 * serveur tant que l'éditeur porte des modifications non enregistrées.
 *
 * - **`active`** : vrai tant que le contenu diffère de ce qui est enregistré
 *   et que la personne a fini de choisir entre sa copie et le brouillon. Un
 *   enregistrement réussi efface la copie côté serveur : redevenue inactive,
 *   elle oublie ce qu'elle avait envoyé, et la prochaine frappe la réécrit.
 * - **Chaque envoi est compressé.** Le corps du départ est préparé à chaque
 *   modification, pour partir sans attendre quand la page s'en va : une
 *   compression est asynchrone, et la page n'attend pas.
 * - **Au départ** — fermeture de l'onglet, navigation —, ce qui n'a pas encore
 *   été copié part en `keepalive`. **Trop long pour la limite, il ne partirait
 *   pas, sans que personne le sache** : `tropLong` le dit, et l'éditeur
 *   l'affiche tant que c'est vrai. Les écritures régulières, elles, n'ont pas
 *   cette limite et continuent.
 * - **Une requête en vol au plus** (CLAUDE.md, « Une requête ne s'arrête pas
 *   parce que son écran est parti ») ; elle est abandonnée au démontage.
 * - Un échec est dit à l'écran (`enEchec`) et retenté à la prochaine occasion,
 *   au retour du réseau compris.
 */
export function useCopieDeTravail({
  editionId,
  contenu,
  versionDeBase,
  active,
}: {
  editionId: string;
  contenu: ContenuEdition;
  versionDeBase: number;
  active: boolean;
}): { etat: EtatCopie; tropLong: boolean } {
  const [etat, setEtat] = useState<EtatCopie>({ statut: 'inactive' });
  const [tropLong, setTropLong] = useState(false);
  const courant = useRef({ contenu, versionDeBase, active });
  const dernierEnvoye = useRef<string | null>(null);
  const dernierEnvoiMs = useRef(0);
  const enVol = useRef<AbortController | null>(null);
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Le corps du départ, compressé d'avance, et le contenu qu'il porte. */
  const prepare = useRef<{ texte: string; octets: Uint8Array<ArrayBuffer> } | null>(null);
  const arretee = useRef(false);
  const vivant = useRef(true);
  const planifier = useRef<() => void>(() => {});

  const adresse = `/api/qualite/editions/${encodeURIComponent(editionId)}/copie-de-travail`;

  useEffect(() => {
    courant.current = { contenu, versionDeBase, active };
  });

  useEffect(() => {
    vivant.current = true;

    const envoyer = async () => {
      minuteur.current = null;
      const { contenu: aEnvoyer, versionDeBase: version, active: estActive } = courant.current;
      if (!estActive || arretee.current) return;
      const texte = canonique(aEnvoyer);
      if (texte === dernierEnvoye.current) {
        setEtat({ statut: 'aJour' });
        return;
      }
      const controleur = new AbortController();
      enVol.current = controleur;
      dernierEnvoiMs.current = Date.now();
      try {
        const corps = await compresser(JSON.stringify({ contenu: aEnvoyer, versionDeBase: version }));
        // La compression a pris un instant : si l'écran est parti entre-temps, la requête ne part pas.
        if (controleur.signal.aborted || !vivant.current) return;
        const reponse = await fetch(adresse, {
          method: 'PUT',
          headers: { 'Content-Type': TYPE_COMPRESSE },
          body: corps,
          signal: controleur.signal,
        });
        if (!vivant.current) return;
        if (reponse.ok) {
          dernierEnvoye.current = texte;
          setEtat({ statut: 'aJour' });
        } else if (reponse.status === 409) {
          // L'édition a été ouverte : l'enregistrement le dira, avec le message du serveur.
          arretee.current = true;
          setEtat({ statut: 'arretee' });
        } else {
          console.error(`Copie de travail refusée : ${reponse.status}.`);
          setEtat((avant) => (avant.statut === 'enEchec' ? avant : { statut: 'enEchec', depuisMs: Date.now() }));
        }
      } catch (erreur) {
        if (controleur.signal.aborted || !vivant.current) return;
        console.error('Copie de travail impossible', erreur);
        setEtat((avant) => (avant.statut === 'enEchec' ? avant : { statut: 'enEchec', depuisMs: Date.now() }));
      } finally {
        if (enVol.current === controleur) enVol.current = null;
      }
      if (vivant.current && courant.current.active && canonique(courant.current.contenu) !== dernierEnvoye.current) {
        planifier.current();
      }
    };

    planifier.current = () => {
      if (enVol.current || arretee.current) return;
      if (minuteur.current) clearTimeout(minuteur.current);
      const attente = Math.max(DELAI_APRES_FRAPPE_MS, dernierEnvoiMs.current + INTERVALLE_MINIMUM_MS - Date.now());
      minuteur.current = setTimeout(() => void envoyer(), attente);
    };

    /**
     * Au départ : ce qui n'a pas été copié part en `keepalive`. Le corps
     * préparé s'il porte bien le contenu courant ; sinon — une frappe dans
     * les millisecondes qui précèdent —, le corps en clair s'il tient sous la
     * limite, et à défaut le corps préparé, en retard de cette frappe.
     */
    const envoyerAuDepart = () => {
      const { contenu: aEnvoyer, versionDeBase: version, active: estActive } = courant.current;
      if (!estActive || arretee.current) return;
      const texte = canonique(aEnvoyer);
      if (texte === dernierEnvoye.current) return;
      const enClair = JSON.stringify({ contenu: aEnvoyer, versionDeBase: version });
      const tailleEnClair = new TextEncoder().encode(enClair).length;
      const pret = prepare.current;
      let corps: BodyInit;
      let type: string;
      if (pret && pret.texte === texte && pret.octets.length <= LIMITE_KEEPALIVE_OCTETS) {
        corps = pret.octets;
        type = TYPE_COMPRESSE;
      } else if (tailleEnClair <= LIMITE_KEEPALIVE_OCTETS) {
        corps = enClair;
        type = 'application/json';
      } else if (pret && pret.octets.length <= LIMITE_KEEPALIVE_OCTETS) {
        corps = pret.octets;
        type = TYPE_COMPRESSE;
      } else {
        // Trop long : l'écran le disait déjà (`tropLong`). Les écritures régulières ont tout copié jusqu'ici.
        return;
      }
      dernierEnvoye.current = texte;
      // La page s'en va : il n'y a plus d'écran où dire un échec.
      void fetch(adresse, {
        method: 'PUT',
        headers: { 'Content-Type': type },
        body: corps,
        keepalive: true,
      }).catch((erreur: unknown) => console.error('Copie de travail au départ impossible', erreur));
    };

    const surRetourDuReseau = () => planifier.current();
    window.addEventListener('pagehide', envoyerAuDepart);
    window.addEventListener('online', surRetourDuReseau);
    return () => {
      vivant.current = false;
      window.removeEventListener('pagehide', envoyerAuDepart);
      window.removeEventListener('online', surRetourDuReseau);
      if (minuteur.current) clearTimeout(minuteur.current);
      minuteur.current = null;
      enVol.current?.abort();
      enVol.current = null;
      // Une navigation dans l'application démonte l'éditeur sans `pagehide`.
      envoyerAuDepart();
    };
  }, [adresse]);

  // Chaque modification : le corps du départ se prépare, et la taille se juge.
  useEffect(() => {
    if (!active) return;
    let actuel = true;
    const texte = canonique(contenu);
    void compresser(JSON.stringify({ contenu, versionDeBase })).then(
      (octets) => {
        if (!actuel) return;
        prepare.current = { texte, octets };
        setTropLong(octets.length > LIMITE_KEEPALIVE_OCTETS);
      },
      (erreur: unknown) => console.error('Préparation de la copie impossible', erreur),
    );
    return () => {
      actuel = false;
    };
  }, [contenu, versionDeBase, active]);

  useEffect(() => {
    if (!active) {
      if (minuteur.current) clearTimeout(minuteur.current);
      minuteur.current = null;
      // Enregistré ou abandonné : la copie a été effacée côté serveur.
      dernierEnvoye.current = null;
      prepare.current = null;
      if (!arretee.current) setEtat({ statut: 'inactive' });
      return;
    }
    if (canonique(contenu) === dernierEnvoye.current) return;
    setEtat((avant) => (avant.statut === 'enEchec' ? avant : { statut: 'enAttente' }));
    planifier.current();
  }, [contenu, active]);

  return { etat, tropLong: active && tropLong };
}
