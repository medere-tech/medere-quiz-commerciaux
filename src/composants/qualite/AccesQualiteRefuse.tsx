import { Icone } from '@/composants/ds/Icone';
import { Bouton, Carte } from '@/composants/ds/primitives';

/**
 * L'espace qualité refusé à une session connectée sans le claim `qualite` —
 * Noémie, une salariée qui aurait reçu l'adresse.
 *
 * **Aucune maquette ne le dessine** : il reprend la carte centrée de l'écran
 * qui refuse le back-office (`ConnexionAdmin`, « sans-droits »), sans le SDK
 * Firebase — il n'y a rien à connecter. Il dit ce qui se passe, et quoi faire :
 * le seul chemin offert est celui des questionnaires de la personne, ouverts à
 * tout compte du domaine.
 *
 * Il ne nomme ni le claim ni la variable qui le pose : c'est un écran, pas un
 * diagnostic.
 */
export function AccesQualiteRefuse() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--space-6)',
      }}
    >
      <Carte rayon="var(--radius-xl)" rembourrage="clamp(26px, 5vw, 34px)" style={{ width: 460, maxWidth: '100%' }}>
        <span
          style={{
            width: 44,
            height: 44,
            borderRadius: 999,
            background: 'var(--surface-page)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icone nom="lock" taille={22} couleur="var(--neutral-70)" />
        </span>
        <h1
          style={{
            margin: '18px 0 0',
            fontFamily: 'var(--font-display)',
            fontWeight: 400,
            fontSize: 26,
            lineHeight: 1.18,
            color: 'var(--text-heading)',
            textWrap: 'pretty',
          }}
        >
          Cet espace ne vous est pas ouvert
        </h1>
        <p
          style={{
            margin: '10px 0 22px',
            fontSize: 'var(--body-md-size)',
            lineHeight: 1.55,
            color: 'var(--neutral-70)',
            textWrap: 'pretty',
          }}
        >
          L’espace qualité est réservé à l’équipe qualité. Si vous venez d’y être ajouté, déconnectez-vous puis
          reconnectez-vous : l’accès n’arrive dans votre session qu’à la connexion suivante.
        </p>
        <Bouton taille="lg" variante="secondaire" pleineLargeur href="/questionnaires">
          Voir mes questionnaires
        </Bouton>
      </Carte>
    </main>
  );
}
