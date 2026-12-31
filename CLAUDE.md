# CLAUDE.md

Application interne d'entraînement au catalogue de formations, pour les commerciaux de Médéré (organisme de formation médicale et dentaire, DPC).

Documentation de référence : `@README.md`

<!-- Volontairement court. La doc Claude Code recommande de rester sous 200 lignes : au-delà, l'adhésion baisse. Le détail va dans README.md et .claude/rules/. Dernière revue : 2026-09-01. -->

## Interlocuteurs

- **Déthié** — chef de projet, seul interlocuteur technique. Tutoiement, ton direct, pas de langue de bois.
- **Noémie** — responsable pédagogique, écrit les questions, anime la session du jeudi. Une des utilisatrices du back-office.
- **Harry** — dirigeant. Administrateur et membre de la qualité : il a le back-office et les questionnaires.
- **Justine** — qualité. Rédige les questionnaires et en rend compte, seule ; n'a pas le back-office pédagogique.
- **Les commerciaux** — ceux de l'annuaire Airtable des commerciaux actifs, dix au 25 novembre 2026. Utilisateurs de l'entraînement.

## Pile

Next.js (App Router, TypeScript) sur Vercel · Firestore · Firebase Authentication (Google, domaine restreint) · Cloud Functions pour le compteur et le classement des séances et le podium de régularité · Slack pour la relance du mardi · Airtable en lecture seule pour le référentiel des formations et des sujets, et l'annuaire des commerciaux.

## Commandes

```bash
npm run dev            # développement local
npm run build          # compile l'application Next
npm run typecheck      # types de l'application ET de functions/
npm run lint
npm test
firebase emulators:start   # tester les règles de sécurité
npm run regles:deploy      # publie firestore.rules, puis relit le jeu publié et le compare au fichier
```

## Règles absolues

**Airtable est en lecture seule.** La base est pilotée par des automatisations en production. Aucune écriture, jamais. Si un besoin semble en exiger une, arrête-toi et signale-le à Déthié.

**Aucun secret côté navigateur.** Le jeton Airtable et les clés de service ne sortent pas du serveur. Tout passe par une route serveur.

**Les données d'un commercial sont lisibles par lui-même et par les administrateurs, jamais par un autre commercial.** Un rôle se nomme par ce qu'il ouvre, et chacun n'a qu'une source :

- **`ADMIN_EMAILS`** (claim `admin`) ouvre le back-office, la banque, les séances et le suivi individuel des commerciaux. C'est la seule liste qui lit les données nominatives, et aucun autre mécanisme ne s'y ajoute.
- **`QUALITE_EMAILS`** (claim `qualite`) ouvre les questionnaires et leurs résultats, et rien d'autre : aucune donnée d'entraînement. L'espace `/qualite` (B1 à B7) existe depuis le lot questionnaires : `accesQualite()` ouvre chacune de ses pages et chaque `generateMetadata`.
- **L'annuaire Airtable des commerciaux actifs**, recopié dans `annuaire/commerciaux` (claim `commercial`), ouvre le parcours d'entraînement et décide qui est suivi dans les statistiques. Au 4 décembre 2026, le claim décide de l'atterrissage depuis `/` (`atterrissage`, `src/lib/navigation/espaces.ts`), mais le parcours ne le vérifie pas : un compte du domaine hors annuaire y entre toujours.

Au 25 novembre 2026 : `ADMIN_EMAILS` = Noémie, Harry, Déthié ; `QUALITE_EMAILS` = Justine, Harry, Déthié ; l'annuaire = les commerciaux actifs d'Airtable, dix ce jour-là.

La lecture des administrateurs passe **par le serveur** (`src/lib/serveur/maitrise-equipe.ts`, SDK Admin, derrière `exigerAdmin`), jamais par une ouverture des règles : les règles Firestore continuent de fermer `users/{uid}` à tout autre client que son propriétaire, administrateurs compris, et c'est la base qui garantit qu'aucun commercial ne lit un autre commercial. Les taux par question se calculent à partir des états des commerciaux suivis, agrégés sans identifiant (`agregerEtats`) : l'affichage reste anonyme, c'est ce que la règle protège — pas le nom d'une collection. Et le podium de régularité ne publie que les trois meilleures séries : six noms au plus, et aucun tant que moins de trois séries sont vivantes.

**Les rôles sont des custom claims** — `admin`, `qualite`, `commercial` —, jamais un champ Firestore. Un champ `isAdmin` dans un document utilisateur est une faille, pas une autorisation ; le champ `role` de `users/{uid}` n'est qu'un affichage.

**Ne jamais demander de secret dans la conversation.** Ni jeton de session, ni
cookie d'authentification, ni clé privée, ni jeton d'API. Un cookie de session
Médéré vaut quatorze jours d'accès complet, rôle administrateur compris, et ce
qui est collé dans une transcription y reste. Si une vérification en a besoin,
**la voie est un compte jetable et un secret qui ne quitte pas la machine** —
fabriqué par un script, écrit dans un fichier hors du dépôt, jamais affiché,
supprimé après. Et si aucune voie de ce genre n'existe, **on le dit et on se
passe de la mesure** : une mesure manquante se rattrape, un secret partagé non.

**La base est en production depuis le 5 octobre 2026, et ses données sont
réelles.** Réponses, états, progression, séances, prix : rien ne s'efface pour
repartir propre. Il n'y a plus de table rase — le mode `--table-rase` de
`scripts/nettoyer-recette.ts` a été retiré le 25 novembre 2026 —, et les
périmètres qui restent à ce script effacent des données réelles : aucun ne se
lance en production sans décision de Déthié. **Un changement de modèle se fait
par migration, jamais par rupture** : un script à blanc par défaut, exécuté sur
la base *avant* la publication des règles qui l'exigent, sur le modèle de
`scripts/completer-sessions.ts` (README, section 4, « Un champ ajouté à
`hasAll` fige en silence… »). Aucun script n'écrit en production sans un
drapeau de confirmation explicite.

**Ni `localStorage` ni `sessionStorage`.**

## Conventions

- Interface, contenu et messages d'erreur en **français**, en vouvoyant l'utilisateur.
- Code, noms de variables, commentaires et messages de commit en français également, pour rester cohérent avec le métier (`bonnesReponses`, pas `correctAnswers`).
- Une branche par lot, une PR par lot. Jamais de commit direct sur `main`.
- Avant tout commit : `npm run build && npm run typecheck && npm run lint && npm test`. Les quatre, pas seulement le premier — le build de Next ne compile plus `functions/`, qui est un paquet npm à part, avec ses propres dépendances, et que seul `npm run typecheck` vérifie.
- Les règles de sécurité Firestore sont versionnées et testées avec l'émulateur. Jamais de mode test.
- **Chaque réglage a sa place, et une seule** (décision du 30 novembre 2026) :
  - une **décision métier** se règle dans l'interface : qui reçoit, qui est exclu, un effectif, un seuil, un délai, un texte de mail ;
  - un **contrôle d'accès ou un secret** reste une variable d'environnement : `ADMIN_EMAILS`, `QUALITE_EMAILS`, les clés, `CRON_SECRET` ;
  - un **attribut qui suit une personne** est un champ de sa ligne Airtable, lu par le miroir en lecture seule : le statut, l'identifiant Slack.

  Le test : si Justine veut changer ce réglage dans six mois sans appeler personne, où le fait-elle ? Si la réponse est « dans Vercel » ou « dans le code », le réglage est mal placé. Une variable d'environnement ne sert jamais à la fois l'accès et autre chose : `QUALITE_EMAILS` donne l'accès à la qualité, pas la liste d'envoi d'un mail ; elle peut seulement servir de valeur initiale à un réglage que l'interface modifie ensuite.

## Interface

Le design est fourni par Claude Design. **Conforme-toi aux maquettes et à leurs tokens.** Ne substitue pas ta propre palette, ta propre typographie ou tes propres composants. Si un cas n'est pas couvert, signale-le plutôt que d'improviser.

Trois interdits fermes, valables partout :

- **Aucun emoji.** Un seul jeu d'icônes vectorielles, cohérent, tailles issues d'une échelle. Jamais un caractère typographique en guise d'icône.
- **Aucune bordure sur un seul côté.** Pas de filet vertical à gauche d'un bloc, pas de soulignement d'onglet actif, pas de trait sous chaque ligne de liste. On distingue par le fond, l'espacement ou une bordure complète.
- **Pas de surtitre en majuscules.** Aucun libellé en capitales posé au-dessus d'un titre ou en tête de section pour l'annoncer : le titre se suffit. Les badges de statut du système de design (`Etiquette`, `EtiquetteStatut`) sont hors de cette règle — leurs capitales sont voulues par les maquettes. Pas de flèche ajoutée au texte des boutons, pas de dégradé décoratif.

États vides, erreurs et chargements sont des écrans à part entière. Une erreur dit ce qui s'est passé et quoi faire, elle ne s'excuse pas.

**Une seule exception à `prefers-reduced-motion`, et elle est délibérée** : la
révélation du classement d'une séance
(`src/composants/session/RevelationClassement.tsx`) garde sa mise en scène,
parce que sur cet écran la mise en scène est la fonctionnalité. **Ne la
« corrigez » pas** : si elle doit tomber, c'est une décision de produit. Le
détail, et les règles d'écran, sont dans `.claude/rules/interface.md`.

## Ce qui est acquis en performance, et ne doit pas régresser

Le détail, mesures à l'appui, est dans `.claude/rules/performance.md`. Chaque
point s'est défait au moins une fois en une ligne :

- **Polices** : woff2 sous-ensemblé par `next/font/local` (`src/styles/polices.ts`), jamais un `.ttf` ni un `@font-face` écrit à la main ; une face nouvelle passe par `scripts/convertir-polices.py`.
- **Navigation** : tout ce qui navigue est un `<Link>` (`Bouton` accepte `href`) ; **toute section a son `loading.tsx`**. Un lien dont l'affichage est un acte — l'attestation, qui s'inscrit au journal — ne se précharge pas (`prechargement={false}`).
- **`firebase/firestore` n'est jamais importé dans `src/lib/firebase/client.ts`** : `baseDeDonnees()` vit dans `src/lib/firebase/firestore.ts`, et nulle part ailleurs.
- **Cache** : statiques `immutable`, HTML `no-store`. Ces deux règles ne se négocient pas l'une contre l'autre.
- **Ce qu'un écran ne peint pas, il ne le télécharge pas** : retirer du document, pas seulement de l'œil.
- **Une barre collante ne sort jamais de son conteneur** : face à la fenêtre, c'est `fixed`, avec une réserve calculée sur la hauteur réelle. Un collant se vérifie en défilant.
- **« Le nœud est là » n'est pas « la personne le voit »** : jsdom ne voit aucun chevauchement. Les détecteurs sont dans `.claude/rules/interface.md` et dans `scripts/recette/commun.mjs`.
- **Filtrer, trier, chercher passent par `history.replaceState`**, avec la valeur dans un état React (`useParametresUrl`) : `router.replace` relance le rendu serveur.
- **Toute boucle qui émet des requêtes prend un `AbortSignal`**, une vague en vol au plus. Ce qu'on mesure sur un écran ne dit rien de ce qu'il coûte au suivant.

### La règle de méthode

À chaque lot qui touche au front, **avant livraison**, mesurer sur les écrans
touchés le **poids transféré** au premier chargement et le **délai entre le
clic et le premier affichage** — sur un écran authentifié, avec des données
réalistes, en disant lequel, et aux trois largeurs (360, 375, 1280). Le harnais
est versionné : `npm run recette:*` (README, « Le harnais de recette »).
Comparer au lot précédent ; **une dégradation se dit avec le chiffre**, même
justifiée.

Ce qu'il faut savoir des instruments, détaillé dans
`.claude/rules/mesure-et-tests.md` :

- **Un chiffre cohérent avec lui-même n'est pas un chiffre juste.**
- **Un faux imite le comportement réel, pas le souhaitable.** `vi.mock` prend `import('…')`, pas une chaîne ; les conversions de type vivent toutes dans `tests/aide/faux.ts`, comptées.
- **Une fixture qui imite un document du serveur est construite par le code du serveur** (`documentUtilisateurNeuf`), et le premier jour se joue de bout en bout (`tests/depot/compte-neuf.test.ts`).
- **Un test doit pouvoir tomber** : le casser avant de le croire. Vaut aussi pour un détecteur qui rend zéro partout.

## Pièges connus

Le détail et l'histoire de chacun sont dans `.claude/rules/pieges.md`.

- **Custom claims non rafraîchis** : jusqu'à une heure ; `getIdToken(true)` ou reconnexion.
- **Quota Firestore partagé au niveau du projet**, et **Blaze sans plafond** : l'alerte budgétaire est un prérequis.
- **Session hybride** : la question est poussée sur chaque appareil par un écouteur, jamais par la projection.
- **QCM à réponses multiples** : juste seulement si l'ensemble correspond exactement.
- **Changer la source d'un chiffre change ce que ses écrivains peuvent fausser** : un document qu'un client écrit avec un autre se vérifie avec lui (`getAfter`), et toute valeur client lue par un autre se lie, dans les règles, à ce dont elle découle.
- **Un `catch` qui rend une valeur normale efface la panne** : il n'absorbe que les causes qu'il sait nommer.
- **L'émulateur horodate parfois une écriture à la valeur de la précédente** : on attend l'horloge, on ne relâche jamais la règle.
- **Jamais deux suites Vitest en même temps** : `tests/aide/verrou-suite.ts` le tient ; après un plantage, chercher l'orphelin (`node … vitest`, `java … cloud-firestore-emulator`) avant de relancer. Arrêter aussi l'émulateur de recette avant `npm test`.
- **Ce qui passe en local ne prouve pas ce qui passe au déploiement** : relire le jeu de règles publié, reproduire les conditions (`node --no-experimental-require-module`).
- **Un message d'erreur peut être un préfixe fixe** ; **une sonde se pose là où le code s'exécute encore** (`register` de `src/instrumentation.ts`) ; **`engines.node` vaut `22.x`**.

## Méthode de travail


Livrer **un lot à la fois**, sur sa propre branche, et s'arrêter à chaque palier pour validation par Déthié. Ne pas anticiper sur le lot suivant.

Avant de coder une intégration externe, vérifier la documentation officielle plutôt que se fier à une habitude. Les API changent.

Si une instruction d'ici contredit une demande en conversation, signaler la contradiction au lieu de choisir seul.

Ne jamais exécuter git commit, git push ou git merge. Les commits sont faits par Déthié. Prépare les fichiers, décris ce qui a changé, arrête-toi là.

### Le navigateur de Déthié n'est pas un plan de travail

Trois recettes ont emporté son onglet pendant qu'il s'en servait :
`navigate` sans `tabId` réutilise le premier onglet du groupe. Sans exception :

1. `tabs_create_mcp` d'abord, à chaque reprise. Garder l'identifiant.
2. **Passer ce `tabId` explicitement à chaque appel**, `navigate` compris.
3. Ne jamais agir sur un identifiant qu'on n'a pas créé dans ce tour.
4. Fermer ses onglets à la fin, et seulement les siens.

Le mieux reste de ne pas y toucher : la recette passe par le Chromium sans tête
du harnais (`scripts/recette/`), avec un profil jetable. Le profil Chrome dédié
et la raison pour laquelle les captures échouent : `.claude/rules/navigateur.md`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
