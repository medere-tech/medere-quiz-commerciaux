import { Jauge } from '@/composants/ds/parcours';

/**
 * Le score sur sa jauge, avec le repère du seuil de réussite.
 *
 * **Une image, pas une information.** Le score et le seuil sont écrits en
 * toutes lettres à côté (« 9 sur 12 », « seuil de réussite : 90 % ») : la
 * barre est masquée aux technologies d'assistance, qui les liraient deux fois.
 *
 * Aucune couleur de victoire ou d'échec : la jauge est encre dans les deux cas.
 *
 * **Le libellé du repère ne sort pas de la barre.** La maquette le centre sous
 * le trait ; à 90 % sur une carte de téléphone, la moitié de « seuil 90 % »
 * dépasserait à droite. Près d'un bord, il s'aligne sur le trait du côté
 * intérieur.
 */
export function BarreSeuil({ pourcentage, seuil }: { pourcentage: number; seuil: number }) {
  const repere = Math.max(0, Math.min(100, seuil));
  const decalage = repere < 12 ? '-1px' : repere > 88 ? 'calc(-100% + 1px)' : '-50%';

  return (
    <div aria-hidden="true" style={{ position: 'relative', paddingBottom: 22 }}>
      <Jauge valeur={pourcentage} hauteur={6} />
      <span
        style={{
          position: 'absolute',
          left: `${repere}%`,
          top: -5,
          width: 2,
          height: 16,
          marginLeft: -1,
          borderRadius: 1,
          background: 'var(--neutral-100)',
        }}
      />
      <span
        style={{
          position: 'absolute',
          left: `${repere}%`,
          top: 16,
          transform: `translateX(${decalage})`,
          fontSize: 12,
          color: 'var(--neutral-70)',
          whiteSpace: 'nowrap',
        }}
      >
        seuil {repere} %
      </span>
    </div>
  );
}
