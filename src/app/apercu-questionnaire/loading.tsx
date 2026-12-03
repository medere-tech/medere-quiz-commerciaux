/**
 * Le chargement du cadre de l'aperçu : une phrase, dans le fond du mode focus.
 * Sans cette frontière, le cadre resterait blanc le temps de l'aller-retour
 * serveur (CLAUDE.md).
 */
export default function ChargementCadreApercu() {
  return (
    <div className="focus-q apercu-q-attente" role="status">
      Chargement de l’aperçu…
    </div>
  );
}
