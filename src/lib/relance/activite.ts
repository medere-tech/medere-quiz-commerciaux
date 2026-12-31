import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * « A joué depuis sept jours », pour la relance Slack du mardi.
 *
 * **Avoir joué, c'est avoir donné au moins une réponse**
 * (`users/{uid}/reponses`), juste ou fausse, quelle que soit son origine : une
 * séance du jeudi compte autant qu'une série. L'heure est celle du serveur
 * (`repondueLe == request.time` dans les règles), que le client ne choisit pas.
 *
 * Une lecture qui échoue lève : elle ne se lit jamais comme « n'a pas joué ».
 *
 * Partagé par la relance (`src/lib/serveur/relance-slack.ts`) et par
 * `scripts/controler-relance.ts` : le contrôle ne vaut que s'il applique la
 * règle même du cron. Ni `@/`, ni `server-only` : Node lance le script sans
 * résolveur d'alias.
 */

/** Sept jours glissants, à l'instant près : pas la semaine du calendrier. */
export const FENETRE_ACTIVITE_MS = 7 * 24 * 60 * 60 * 1000;

const cle = (email: string) => email.trim().toLowerCase();

/**
 * Les comptes de l'application, par adresse. Une seule requête pour toute
 * l'équipe, et une comparaison en minuscules, comme les statistiques
 * (`maitrise-equipe.ts`) : une requête par adresse manquerait un compte dont la
 * casse diffère, et le dirait « jamais connecté ».
 */
export async function lireComptes(base: Firestore): Promise<(email: string) => readonly string[]> {
  const { docs } = await base.collection('users').select('email').get();
  const comptes = new Map<string, string[]>();
  for (const document of docs) {
    const email: unknown = document.get('email');
    if (typeof email !== 'string') continue;
    comptes.set(cle(email), [...(comptes.get(cle(email)) ?? []), document.id]);
  }
  return (email) => comptes.get(cle(email)) ?? [];
}

/** Une réponse au moins dans la fenêtre, sur l'un de ces comptes. Aucun compte : jamais joué. */
export async function aJoueRecemment(base: Firestore, uids: readonly string[], maintenantMs: number): Promise<boolean> {
  const depuis = Timestamp.fromMillis(maintenantMs - FENETRE_ACTIVITE_MS);
  const lectures = await Promise.all(
    uids.map((uid) => base.collection('users').doc(uid).collection('reponses').where('repondueLe', '>=', depuis).limit(1).get()),
  );
  return lectures.some((lecture) => !lecture.empty);
}
