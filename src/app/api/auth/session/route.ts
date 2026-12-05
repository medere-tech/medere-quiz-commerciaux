import { FieldValue } from 'firebase-admin/firestore';
import { NextResponse } from 'next/server';

import { authAdmin, firestoreAdmin } from '@/lib/firebase/admin';
import { envServeur } from '@/lib/env/serveur';
import { calculerClaims, memesClaims } from '@/lib/auth/claims';
import { estDuDomaine } from '@/lib/auth/domaine';
import { estIdentifiantSansValeur } from '@/lib/auth/identifiant-invalide';
import {
  champsDIdentite,
  champsExigesParDefaut,
  documentUtilisateurNeuf,
} from '@/lib/auth/document-utilisateur';
import { DUREE_SESSION_MS, NOM_COOKIE_SESSION } from '@/lib/auth/session-serveur';
import { lireAnnuaire } from '@/lib/serveur/annuaire';

// Le SDK Admin exige l'exécution Node.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type CorpsAttendu = { idToken?: unknown };

/**
 * Ouvre la session à partir d'un jeton d'identité Google.
 *
 * C'est ici, côté serveur, qu'est vérifiée la restriction de domaine : le
 * paramètre `hd` de l'écran Google est un confort, pas une protection.
 */
export async function POST(requete: Request): Promise<NextResponse> {
  let corps: CorpsAttendu;
  try {
    corps = (await requete.json()) as CorpsAttendu;
  } catch {
    return NextResponse.json(
      { erreur: 'Requête illisible. Reconnectez-vous depuis la page de connexion.' },
      { status: 400 },
    );
  }

  const idToken = corps.idToken;
  if (typeof idToken !== 'string' || idToken.length === 0) {
    return NextResponse.json(
      { erreur: "Jeton d'identité manquant. Reconnectez-vous depuis la page de connexion." },
      { status: 400 },
    );
  }

  const auth = authAdmin();

  let jeton;
  try {
    jeton = await auth.verifyIdToken(idToken, true);
  } catch (probleme) {
    // Même distinction qu'à la lecture de session : un jeton sans valeur est
    // un 401 dont l'utilisateur peut faire quelque chose, une panne est un 503
    // dont il ne peut rien faire. Les confondre l'enverrait se reconnecter
    // indéfiniment devant un serveur cassé.
    if (estIdentifiantSansValeur(probleme)) {
      return NextResponse.json(
        { erreur: 'Votre connexion Google n\'a pas pu être vérifiée. Réessayez.' },
        { status: 401 },
      );
    }

    console.error("Vérification du jeton d'identité impossible", probleme);
    return NextResponse.json(
      {
        erreur:
          "La vérification de votre identité n'a pas abouti. Ce n'est pas votre " +
          'compte qui est en cause : signalez-le à l’équipe technique.',
      },
      { status: 503 },
    );
  }

  const email = typeof jeton.email === 'string' ? jeton.email.toLowerCase() : undefined;

  if (jeton.email_verified !== true || !estDuDomaine(email, envServeur.domaineAutorise)) {
    // Le compte existe désormais côté Firebase : on lui retire toute validité.
    // Les règles Firestore refusent de toute façon les adresses hors domaine.
    await auth.revokeRefreshTokens(jeton.uid);
    return NextResponse.json(
      {
        erreur:
          `Cette application est réservée aux adresses @${envServeur.domaineAutorise}. ` +
          `Connectez-vous avec votre adresse professionnelle Médéré.`,
      },
      { status: 403 },
    );
  }

  const adresse = email as string;

  // L'annuaire des commerciaux, lu dans le miroir Firestore — jamais dans
  // Airtable, dont une panne empêcherait alors tout le monde de se connecter.
  //
  // **Absent et illisible ne sont pas la même chose.** `null` veut dire
  // qu'aucune synchronisation n'a encore eu lieu : le claim `commercial` n'est
  // alors pas posé, et rien ne change pour personne. Une lecture qui échoue,
  // elle, est une panne : la traiter comme un annuaire absent retirerait le
  // claim `commercial` à quiconque se connecte pendant l'incident. Elle remonte
  // donc en 503, comme une vérification d'identité impossible.
  let annuaire;
  try {
    annuaire = await lireAnnuaire();
  } catch (panne) {
    console.error("Lecture de l'annuaire des commerciaux impossible", panne);
    return NextResponse.json(
      {
        erreur:
          "La connexion n'a pas abouti : l'annuaire des commerciaux est momentanément " +
          'illisible. Réessayez dans un instant ; si cela persiste, signalez-le à ' +
          'l’équipe technique.',
      },
      { status: 503 },
    );
  }

  const attendus = calculerClaims({
    email: adresse,
    admins: envServeur.adressesAdministrateurs,
    qualite: envServeur.adressesQualite,
    membres: annuaire === null ? null : annuaire.membres.map((membre) => membre.email),
  });

  // Les custom claims n'apparaissent dans le jeton qu'à son renouvellement. Si
  // le jeton présenté ne porte pas exactement les trois attendus, on les pose
  // et on demande au navigateur un jeton frais : sans cela, le cookie de
  // session serait scellé avec des droits périmés, pour quatorze jours.
  //
  // `setCustomUserClaims` remplace tous les claims d'un coup : on pose donc
  // toujours les trois ensemble, jamais un seul.
  if (!memesClaims(jeton, attendus)) {
    await auth.setCustomUserClaims(jeton.uid, attendus);
    return NextResponse.json(
      { rafraichirJeton: true, erreur: 'Vos droits ont changé, jeton à renouveler.' },
      { status: 409 },
    );
  }

  const documentUtilisateur = firestoreAdmin().collection('users').doc(jeton.uid);
  const existant = await documentUtilisateur.get();

  const identite = {
    email: adresse,
    nom: typeof jeton.name === 'string' ? jeton.name : adresse,
    photoURL: typeof jeton.picture === 'string' ? jeton.picture : '',
    admin: attendus.admin === true,
    commercial: attendus.commercial,
  };

  if (existant.exists) {
    // Un compte créé avant la correction n'a ni avatar ni nom de séance, et
    // les règles refusent alors toute mise à jour. On les pose s'ils manquent,
    // sans toucher à ceux que le commercial a déjà choisis.
    const exiges = champsExigesParDefaut(identite.nom);
    await documentUtilisateur.update({
      ...champsDIdentite(identite, FieldValue.serverTimestamp()),
      ...(existant.get('nomSession') === undefined ? { nomSession: exiges.nomSession } : {}),
      ...(existant.get('avatar') === undefined ? { avatar: exiges.avatar } : {}),
    });
  } else {
    await documentUtilisateur.set(documentUtilisateurNeuf(identite, FieldValue.serverTimestamp()));
  }

  const cookieSession = await auth.createSessionCookie(idToken, {
    expiresIn: DUREE_SESSION_MS,
  });

  const reponse = NextResponse.json({
    uid: jeton.uid,
    email: adresse,
    admin: identite.admin,
    qualite: attendus.qualite === true,
    commercial: attendus.commercial ?? null,
  });

  reponse.cookies.set({
    name: NOM_COOKIE_SESSION,
    value: cookieSession,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: DUREE_SESSION_MS / 1000,
  });

  return reponse;
}

/** Ferme la session et invalide les jetons de rafraîchissement. */
export async function DELETE(requete: Request): Promise<NextResponse> {
  const cookie = requete.headers
    .get('cookie')
    ?.split(';')
    .map((morceau) => morceau.trim())
    .find((morceau) => morceau.startsWith(`${NOM_COOKIE_SESSION}=`))
    ?.slice(NOM_COOKIE_SESSION.length + 1);

  if (cookie) {
    try {
      const jeton = await authAdmin().verifySessionCookie(cookie, false);
      await authAdmin().revokeRefreshTokens(jeton.sub);
    } catch {
      // Cookie déjà invalide : la déconnexion reste un succès.
    }
  }

  const reponse = NextResponse.json({ deconnecte: true });
  reponse.cookies.set({
    name: NOM_COOKIE_SESSION,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return reponse;
}
