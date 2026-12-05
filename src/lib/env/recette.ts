import { ErreurConfiguration } from '@/lib/env/validation';

/**
 * `RECETTE_SANS_SMTP=1` : **le serveur compose chaque mail, puis le jette**,
 * sans ouvrir aucune connexion. C'est la garde du harnais de recette
 * (`scripts/recette/`), décidée le 4 décembre 2026 : un parcours joué par les
 * vraies routes termine une passation, et le serveur de recette lit
 * `.env.local`, donc les vrais identifiants SMTP. Sans elle, chaque passage
 * enverrait un vrai mail de fin.
 *
 * **Elle ne vaut que sur l'émulateur.** Posée sans `FIRESTORE_EMULATOR_HOST`,
 * elle fait refuser le démarrage : elle ne peut pas éteindre les mails de la
 * production par accident. Toute autre valeur que `1` est refusée de même —
 * un `true` ou un `0` ne doit pas dire autre chose que ce qu'on croit.
 *
 * Ce n'est pas un réglage (CLAUDE.md, « Conventions ») : rien de métier n'en
 * dépend, et Vercel ne doit jamais la porter.
 */
export function jugerRecetteSansSmtp(valeur: string | undefined, hoteEmulateur: string | undefined): boolean {
  if (valeur === undefined || valeur === '') return false;
  if (valeur !== '1') {
    throw new ErreurConfiguration(
      `RECETTE_SANS_SMTP vaut « ${valeur.slice(0, 20)} » : seule la valeur 1 est comprise. ` +
        `Retirez-la, ou posez-la à 1 sur un serveur de recette lancé contre l'émulateur.`,
    );
  }
  if (hoteEmulateur === undefined || hoteEmulateur.trim() === '') {
    throw new ErreurConfiguration(
      `RECETTE_SANS_SMTP est posée sans FIRESTORE_EMULATOR_HOST : ce serveur parlerait à la ` +
        `vraie base et n'enverrait plus aucun mail. Elle ne sert qu'au harnais de recette, sur ` +
        `l'émulateur. Retirez-la de cette configuration.`,
    );
  }
  return true;
}

/** Lue une fois, au démarrage (`instrumentation.ts` importe `env/serveur`, qui importe ce module). */
export const recetteSansSmtp = jugerRecetteSansSmtp(
  process.env.RECETTE_SANS_SMTP,
  process.env.FIRESTORE_EMULATOR_HOST,
);
