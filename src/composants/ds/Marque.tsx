/**
 * La marque de l'application, extraite de `Coquille` pour que l'importer ne tire
 * pas la coquille latérale — et le SDK Firebase qu'elle charge — dans un écran
 * qui n'en a pas besoin : l'espace des questionnaires.
 */

/**
 * La marque, et le nom du monde où l'on se trouve.
 *
 * Le libellé était « Entraînement » dans les deux coquilles, y compris dans le
 * back-office. Nommer le contexte est la moitié du travail d'une bascule : on
 * ne sait pas qu'on peut passer ailleurs si l'on ne sait pas où l'on est.
 */
/**
 * Le signe de la marque : deux barres.
 *
 * **Tracé, et non servi.** Le fichier fourni par le design est un PNG de
 * 328 × 420 — deux barres blanches aux extrémités pleinement arrondies, rien
 * d'autre. Un dessin de cette nature se décrit en deux rectangles, et le
 * décrire vaut mieux que le servir : `public/` retombe sous le
 * `Cache-Control: max-age=0, must-revalidate` de Vercel, soit **un
 * aller-retour par visite sur tous les écrans authentifiés**, pour une marque
 * affichée à trente pixels. C'est exactement le défaut corrigé sur les polices
 * au lot de performance, et il ne se reprend pas ici.
 *
 * **Les proportions viennent du fichier, mesurées au pixel** : barres de 129
 * unités de large sur 405 de haut, séparées de 62, extrémités arrondies au
 * rayon de la demi-largeur. La boîte fait donc 320 × 405, et la maquette la
 * pose à 55 % du côté du pavé.
 */
function MarqueMedere({ hauteur }: { hauteur: number }) {
  return (
    <svg
      width={Math.round((hauteur * 320) / 405)}
      height={hauteur}
      viewBox="0 0 320 405"
      fill="#fff"
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <rect x="0" y="0" width="129" height="405" rx="64.5" />
      <rect x="191" y="0" width="129" height="405" rx="64.5" />
    </svg>
  );
}

export function Marque({
  contexte,
  taille = 30,
  tailleLibelle = 'var(--body-sm-size)',
  fond = 'clair',
}: {
  contexte: string;
  /**
   * Côté du pavé, en pixels. Trente dans une barre latérale ; davantage sur
   * l'écran projeté de la salle d'attente, qui se lit à plusieurs mètres. Les
   * barres suivent proportionnellement.
   */
  taille?: number;
  tailleLibelle?: string;
  /**
   * Sur fond encre, le pavé plein disparaîtrait : il devient un carré translucide
   * et le libellé passe en blanc. C'est ce que fait la maquette de connexion.
   */
  fond?: 'clair' | 'encre';
}) {
  const surEncre = fond === 'encre';

  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: Math.round(taille / 3) }}>
      <span
        style={{
          width: taille,
          height: taille,
          flex: 'none',
          borderRadius: Math.round(taille * 0.27),
          background: surEncre ? 'rgba(255, 255, 255, 0.12)' : 'var(--brand-ink)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MarqueMedere hauteur={Math.round(taille * 0.55)} />
      </span>
      <span
        className="marque-libelle"
        style={{
          fontSize: tailleLibelle,
          fontWeight: 600,
          letterSpacing: '0.01em',
          color: surEncre ? 'rgba(255, 255, 255, 0.72)' : 'var(--text-heading)',
        }}
      >
        {contexte}
      </span>
    </span>
  );
}
