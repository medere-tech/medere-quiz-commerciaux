# Application d'entraînement commerciaux — Médéré

Documentation technique de référence. Le point d'entrée est `SYNTHESE.md`. Les instructions chargées automatiquement par Claude Code sont dans `CLAUDE.md`.

---

## 1. Vue d'ensemble

Une dizaine de commerciaux vendent les formations DPC de Médéré à des médecins généralistes, chirurgiens-dentistes et infirmiers. Pour vendre, ils doivent connaître le catalogue et savoir quelle formation enchaîner après quelle autre.

L'application les entraîne par le quiz. Deux modes qui partagent la même banque de questions et la même mémoire :

**Entraînement individuel.** Séries de dix questions tirées aléatoirement, correction immédiate avec explication, étoiles en fin de série, espace de reprise des questions ratées.

**Session collective du jeudi.** Noémie anime, les commerciaux répondent depuis leur appareil, elle révèle la bonne réponse et la répartition. Les réponses données en session alimentent la progression individuelle : une séance ne repart pas de zéro. C'est ce qui distingue l'outil d'un quiz projeté.

### Ce que l'outil doit produire côté métier

L'objectif formulé par Noémie porte sur **les liens entre formations**, pas seulement sur le catalogue pris formation par formation. Cela se construit dans le modèle de données : une question doit pouvoir être rattachée à plusieurs formations, et le type « mise en situation » existe pour tester la capacité à rebondir d'une formation vers une autre. Sans cela, on obtient une banque cloisonnée qui rate la cible.

---

## 2. Architecture

```
Navigateur (Next.js, App Router)
   │
   ├── Firebase Auth (Google, domaine restreint)
   ├── Firestore SDK client ──── règles de sécurité ──── Firestore
   │      (écriture de ses propres réponses, états et crédits de série ;
   │       écouteurs temps réel de la séance ; podium ; back-office)
   │
   └── Serveur Next.js (SDK Admin, hors règles)
          ├── rendu des pages     (référentiel, données privées de la session,
          │                        suivi d'équipe derrière exigerAdmin)
          ├── /api/airtable/sync  (jeton Airtable serveur, lecture seule)
          ├── /api/auth/session   (cookie de session, pose des trois claims)
          ├── /api/import/modele  (modèle d'import, administrateurs)
          └── /api/journal-client (pannes du navigateur vers les journaux)

Cloud Functions : compteur et classement des séances, podium de régularité
Taux d'échec : calculés à la lecture, côté serveur, sur les états des commerciaux
```

Les écritures passent par le client, sous les règles de sécurité. Les lectures du parcours et du suivi d'équipe passent par le rendu serveur, avec le SDK Admin (décisions du 21 et du 30 septembre 2026, section 8). Les routes serveur ne servent qu'à ce qui exige un secret ou une vérification de rôle.

### Navigation interne : pourquoi un clic doit être instantané

Les dix-neuf pages sont dynamiques (relevé du 25 novembre 2026) : chacune lit le cookie de session, donc chacune est rendue à la demande. Sans précaution, cela veut dire qu'**un clic paie un aller-retour serveur complet** — mesuré à 500 ms de médiane sur la production, pour 1,4 ko de charge utile. Ce n'est pas du transfert, c'est de la latence pure, et elle est là à chaque changement d'écran.

Trois mécanismes s'ajoutent pour l'effacer. Ils ne se remplacent pas.

**1. Une frontière `loading.tsx` par section** — `(parcours)`, `(parcours)/recompenses`, `(parcours)/sujet/[id]`, `serie`, `admin`, `admin/statistiques/[questionId]`, `admin/statistiques/commerciaux/[uid]` et `animer` au 25 novembre 2026. C'est elle qui donne au clic une réponse immédiate : la coquille et les squelettes s'affichent pendant que le contenu arrive en flux. Mesuré sur une route dynamique équivalente, aller-retour serveur de 400 ms :

| | sans `loading.tsx` | avec |
|---|---|---|
| Première chose affichée après le clic | rien pendant **425 ms** | squelette à **23 ms** |
| Contenu complet | 425 ms | 439 ms |

**2. `<Link>` plutôt que `router.push`.** Un bouton qui ne fait que naviguer est un lien déguisé : `router.push` ne précharge rien, `<Link>` précharge dès que l'élément entre dans le champ. La primitive `Bouton` accepte donc un `href` et rend un `<a>` — même dessin, mêmes états. Là où la navigation ne peut pas être un lien (une ligne de tableau qu'on ouvre, une redirection après enregistrement), `useIntentionDeNavigation` précharge au survol, au premier contact tactile ou à l'arrivée au clavier ; `usePrechargementCertain` précharge dès l'affichage les sorties qu'on sait d'avance — de la série on revient à l'accueil, de l'éditeur à la banque.

**3. `experimental.staleTimes.dynamic`.** Depuis Next 15, la valeur par défaut est zéro : revenir sur un écran déjà vu le recalculait intégralement. À trente secondes, mesuré sur la même route :

| Retour sur un écran déjà vu | avant | après |
|---|---|---|
| Requêtes réseau | 1 aller-retour | **aucune** |
| Contenu affiché | ~430 ms | **12 ms** |

**Ce cache porte aussi la progression.** Depuis le 21 septembre 2026, elle est lue par le serveur et part avec la page (`src/lib/serveur/donnees-privees.ts`) ; quand le serveur a semé, `useDonneesParcours` ne relit rien. Un retour sur un écran déjà vu dans les trente secondes réutilise donc la page de la première visite, avancement compris. Ce cas n'a pas été mesuré.

---

## 3. Modèle de données

```
formations/{formationId}          // identifiant du document = airtableId
  airtableId : string              // « rec... », clé de rapprochement Airtable
  numeroActionDpc : string         // identifiant métier, champ primaire Airtable
  nom : string
  cibles : string[]                // sélection multiple, jamais une chaîne
  format : string                  // peut être vide
  modalite : string                // peut être vide
  blocsCertification : string[]    // options réelles : « Bloc 1 » à « Bloc 4 »
                                   // (« 1 » à « 4 » au relevé du 1er septembre
                                   // 2026, « Bloc 1 » à « Bloc 4 » à celui du
                                   // 5 octobre).
                                   // Stocké tel quel, aucune logique applicative
                                   // ne s'y appuie. Voir l'avertissement sur
                                   // libelleBloc ci-dessous
  dureeTotale : string             // peut être vide
  urlWebflow : string              // peut être vide
  sujetId : string | null          // « rec... » du sujet ; obligatoire, null sans sujet
  actif : boolean
  syncLe : timestamp

sujets/{sujetId}                   // miroir de la table Sujets d'Airtable
  airtableId : string
  nom : string
  actif : boolean                  // faux quand le sujet a disparu d'Airtable
  syncLe : timestamp

presentations/{sujetId}            // saisie au back-office, à part du miroir :
                                   // la synchronisation réécrit `sujets/` chaque jour
  url : string                     // Google Slides ou Drive, en https
  presenteeLe : timestamp          // date de la présentation à l'équipe
  presentePar : string             // le nom du jeton de l'auteur, vérifié par les règles
  majLe : timestamp

questions/{questionId}
  type : 'vf' | 'qcm' | 'scenario'
  contexte : string | null        // mises en situation uniquement
  enonce : string
  options : map<string, string>   // { identifiant: libellé }
  ordreOptions : string[]          // les mêmes identifiants, dans l'ordre d'affichage
  bonnesReponses : string[]
  explication : string             // obligatoire, non vide — le pourquoi
  argumentaire : string            // facultatif — ce qu'on en dit au téléphone
  explicationAuteur : string       // recopié par qui écrit ; users/{uid} est fermé
  explicationMajLe : timestamp     // bouge seulement si l'un des deux textes bouge
  formationIds : string[]          // au moins un
  theme : string
  difficulte : 1 | 2 | 3
  statut : 'brouillon' | 'aRelire' | 'publiee'   // les deux derniers sortent
  sourceFiche : string?            // facultatif : fiche d'argumentaire d'origine
  sourceVersion : string?          // facultatif : version de cette fiche
  enonceNormalise : string         // normaliserEnonce(enonce), écrit à chaque
                                   // enregistrement : détection des doublons
  creeeLe, modifieeLe : timestamp
  creeePar : string

users/{uid}
  email, nom, photoURL : string
  role : 'admin' | 'commercial' | 'salarie'   // affichage seulement, jamais autorisation
  etoiles, seriesTerminees : number
  nomSession : string              // nom affiché en séance, ≤ 32 caractères
  avatar : string                  // une teinte de la palette, liste fermée
  presence : 'salle' | 'visio'?    // facultatif : dernier lieu déclaré en séance
  assiduite : { dernierJour: 'AAAA-MM-JJ', serie, record, semaine[≤7] }
  recompenses : { <palier> : 'AAAA-MM-JJ' }   // ensemble fermé, ≤ 24 entrées
  serieCloseSur : string?          // la réponse qui a clos la dernière série créditée
  creditLe : timestamp?            // heure du serveur au dernier crédit
  creeLe, vuLe : timestamp

users/{uid}/prix/{sessionId}       // écrit par classerSessionTerminee seule

users/{uid}/reponses/{reponseId}   // source de vérité, une par tentative
  questionId : string
  correcte : boolean
  optionsChoisies : string[]
  origine : 'entrainement' | 'session'
  repondueLe : timestamp

users/{uid}/etats/{questionId}     // résumé, une par question rencontrée
  reussies, tentatives : number
  derniereRatee : boolean
  derniereReponse : string         // la réponse du même lot, vérifiée par les règles
  majLe : timestamp                // heure du serveur

sessions/{sessionId}
  code : string                    // court, lisible à voix haute
  titre, description, animateurNom : string
  questionIds : string[]
  indexCourant : number
  revelee, demarree, verrouillee : boolean
  statut : 'attente' | 'encours' | 'pause' | 'terminee' | 'abandonnee'
  animateurUid : string
  effectifAttendu, presentsFinal, repondants : number
  repartition : list               // ≤ 40 entrées
  dureeQuestionSecondes : number   // 0 à 600, 0 = sans chronomètre
  questionOuverteLe : timestamp
  creeeLe : timestamp
  ouverteLe, termineeLe : timestamp | null

sessions/{sessionId}/reponses/{uid_questionId}
  uid, questionId : string
  optionsChoisies : string[]
  correcte : boolean
  repondueLe : timestamp           // heure du serveur
sessions/{sessionId}/participants/{uid}   // nom, rejointLe, avatar, presence
sessions/{sessionId}/appels/{uid}         // nom, avatar, demandeLe
sessions/{sessionId}/bilan/*              // Cloud Function seule, lu par l'animatrice
sessions/{sessionId}/classement/*         // Cloud Function seule, lu par les présents

classements/{classement}           // podium de régularité, Cloud Function seule
  personnel/{uid}                  // rang de chacun, lu par lui seul
synchronisations/formations        // compte rendu de la dernière synchronisation
annuaire/commerciaux               // miroir de la table Commerciaux, serveur seul
relancesSlack/{mardi}_{slack}      // réservation d'une relance Slack et son issue, serveur seul
```

Le modèle `formations` est fixé par `docs/airtable-formations.md`, qui fait foi : il est relevé du schéma réel de la base. L'identifiant du document Firestore est l'identifiant d'enregistrement Airtable, ce qui rend la synchronisation idempotente — relancée deux fois, elle produit le même état.

**`blocsCertification` a changé de forme sans rien casser, et c'est par chance.** Les options Airtable sont passées de `1`…`4` à `Bloc 1`…`Bloc 4` (relevé du 5 octobre 2026). Le seul endroit qui met ces valeurs en forme, `libelleBloc` (`src/lib/import/modele.ts`), n'ajoute « Bloc » qu'à un nombre nu : il avait été écrit pour des nombres, et il se trouve laisser passer tel quel ce qui n'en est pas un. Personne ne l'a conçu pour les deux formes ; depuis le 5 octobre 2026, un test garde les deux (`tests/import/modele.test.ts`, « écrit « Bloc 1 » quand le référentiel donne… »). Si quelqu'un le simplifie un jour en préfixe inconditionnel, les libellés deviendront « Bloc Bloc 1 » — dans les propositions de réponse générées par l'import, donc sous les yeux des commerciaux.

**Pourquoi un résumé par question en plus des réponses.** Le tirage et la
maîtrise ne s'intéressent qu'à trois chiffres par question : combien de
réussites, la dernière tentative est-elle un échec, la question a-t-elle été
vue. Les recalculer imposait de relire tout l'historique — dix réponses par
jour sur deux ans font cinq mille documents rapatriés à chaque ouverture du
parcours, pour un résultat qui tient en une ligne par question.
`users/{uid}/etats` porte ces trois chiffres, écrits dans le même lot que la
réponse : ou les deux, ou aucun. Le volume est borné par la banque, plus par
l'activité.

Mesuré sur la base réelle, avec 158 réponses sur 14 questions : 270 ms pour
lire les réponses, 119 ms pour lire les états. Sur l'émulateur, à la
volumétrie de deux ans (5 000 réponses, 300 questions) : 712 ms contre 33 ms.

Les réponses restent la source de vérité : c'est d'elles que
`npm run etats:reprise` reconstruit les états si l'un d'eux dérive.

### Une source pour les taux

**Les taux d'échec par question se calculent à partir des états des
commerciaux, agrégés sans identifiant.** Le serveur additionne `tentatives`
et `reussies` sur les comptes suivis (`agregerEtats`, dans
`src/lib/statistiques/modele.ts`), et n'en rend que des totaux par question.
La liste des statistiques, l'écran d'une question et la composition d'une
séance lisent ce même chiffre, sur la même population que la maîtrise et que
la répartition des réponses. L'affichage reste anonyme : c'est ce qui compte
dans la règle.

**Pourquoi plus de `questionStats`.** Jusqu'au 1er octobre 2026, une Cloud
Function incrémentait un agrégat à chaque réponse. Ce compteur ne faisait que
monter : un compte supprimé, un commercial passé administrateur, une réponse
effacée par un nettoyage y restaient comptés. Ce jour-là, l'écran d'une
question annonçait « aucune réponse enregistrée » dans sa répartition et
« 64 % — 14 réponses » dans son taux. Reproduit sur la base : les 14 agrégats
existants comptaient des réponses qui n'y étaient plus.

Recompter les réponses à chaque ouverture aurait été juste, mais pas tenable :
leur nombre grossit sans fin — de l'ordre de 22 000 au bout d'un an, soit
autant de lectures facturées à chaque ouverture de l'écran, pour un quota
gratuit de 50 000 par jour. Les états, eux, plafonnent au nombre de
commerciaux par le nombre de questions vues, ils concordent avec les réponses
(vérifié question par question sur la base, 36 sur 36), et l'écran des
statistiques les lisait déjà pour la maîtrise : **les taux ne coûtent aucune
lecture de plus.** Mesuré sur la base réelle : 549 réponses lues en 70 à
95 ms, 36 états en 32 à 43 ms.

**Ce qui en découle :**

- **Un compte supprimé emporte sa contribution**, puisque ses états partent
  avec lui. Un compte qui sort de l'annuaire des commerciaux sort des taux dès
  que le miroir `annuaire/commerciaux` est resynchronisé.
- **Seuls les comptes de l'annuaire comptent.** Noémie parcourt le quiz pour
  relire ses explications en situation ; ses réponses, justes par
  construction, feraient baisser le taux des questions qu'elle inspecte. Depuis
  le 25 novembre 2026, elle en est écartée tant qu'elle ne figure pas dans
  l'annuaire Airtable des commerciaux actifs — la même liste qui définit qui
  est suivi. `ADMIN_EMAILS` n'y joue plus aucun rôle : un administrateur
  présent dans l'annuaire est suivi comme les autres.
- **La table rase du 5 octobre 2026 a remis les taux à zéro** avant la mise en
  service, en effaçant les comptes de recette et leurs états : aucun commercial
  n'a hérité d'un taux calculé sur des essais. Le mode `--table-rase` a été
  retiré le 25 novembre 2026.

### Ce qu'un client écrit, et ce qui le garantit

**Une source unique n'a de valeur que si elle est fiable.** En faisant des
états la source des taux, le 1er octobre 2026, on a rendu visible une faille
qui ne l'était pas : un état mensonger, qui ne faussait que l'affichage de son
auteur, faussait désormais les taux de l'équipe et la maîtrise que Noémie lit
pour accompagner quelqu'un. Une source falsifiable est pire que deux sources
divergentes : on ne voit plus l'écart.

Toutes les écritures client ont donc été relues avec une seule question : **un
document que le commercial écrit est-il lié, par les règles, à ce dont il est
censé découler ?** Voici ce que la relecture a trouvé, et ce qui le tient
désormais. Chaque correction a ses tests de règles, sur l'émulateur, et le
premier jour d'un compte neuf (`tests/depot/compte-neuf.test.ts`) les exerce
par le vrai code.

| Écriture | Ce qu'on pouvait falsifier | Ce qui le tient |
|---|---|---|
| **État d'une question** | Des réussites sans répondre, qui faussaient les taux et la maîtrise lue par les administrateurs. | L'état nomme sa réponse (`derniereReponse`). Elle doit naître dans le même lot, porter sur la même question, et ses compteurs suivent son verdict, recalculé par les règles (`getAfter`). Deux lectures de règle par réponse. |
| **Réponse individuelle** | Des réponses sans état, en nombre illimité : la répartition d'une question divergeait de son taux. | La réponse n'est acceptée que si l'état du même lot la nomme. Une réponse par état et par lot. |
| **Vote en séance** | Une réponse juste à **n'importe quelle** question de la banque, pendant n'importe quel vote, comptée au classement — le Diamant à qui le voulait. Un non-présent pouvait aussi voter. | La question doit être celle de `indexCourant`, et l'auteur présent. En défense, `classerSessionTerminee` ne compte que les questions de la séance. |
| **Horodatages** (`repondueLe`, `majLe`, `vuLe`, `rejointLe`, `demandeLe`) | Un instant passé au choix : gagner toutes les égalités d'un classement, se dater une « dernière activité ». | `== request.time` : l'application n'écrit jamais que l'heure du serveur. |
| **Étoiles, séries terminées, récompenses** | N'importe quelle écriture du document — changer son nom de séance — les emportait au passage ; une boucle depuis la console fabriquait des séries terminées, que les administrateurs lisent. | Elles ne bougent que dans le crédit d'une série, qui nomme une réponse (`serieCloseSur`) donnée depuis le crédit précédent (`creditLe`). Une lecture de règle par série. |
| **Assiduité** | Une première écriture à cinq cents jours, puis un jour de plus par écriture, en quelques secondes — sur le podium de régularité, lisible par tout le domaine. | Le jour est celui du serveur (date de Paris à UTC+1 ou +2), la série ne bouge pas le même jour, n'avance que d'un cran et seulement si moins de quatre jours séparent les deux dates, la première vaut un, la semaine ne gagne que le jour du jour. |

**Ce qui reste, dit franchement :**

- **Un crédit suffit d'une réponse.** Les règles ne comptent pas qu'une série
  avait dix questions : le pire est une série terminée par réponse réellement
  donnée, jamais sans jouer. Le rattrapage d'une seule question, légitime, a
  la même forme. Le seul moyen d'aller plus loin serait de sortir le crédit
  vers une route serveur qui recompte les réponses.
- **Le calendrier ouvré n'est pas dans les règles.** Un lundi puis un jeudi —
  deux jours ouvrés manqués, trois jours d'écart — passerait pour une série
  continue : un cran gagné, sur un jour réellement joué.
- **Un verdict juste reste à portée** de qui lit la question : les bonnes
  réponses sont lisibles par le domaine, parce que le parcours corrige dans le
  navigateur. Les règles garantissent la cohérence du verdict, pas le mérite.
- **Le nom de séance est libre** : prendre le prénom d'un collègue reste
  possible. C'est un choix de produit, pas une règle.
- **Le crédit repose sur une garantie que la documentation Firestore ne
  formule pas.** La règle exige `repondueLe > creditLe`, au sens strict : la
  réponse qui clôt une série doit être postérieure au crédit précédent. C'est
  juste tant qu'une écriture validée **après** une autre reçoit un horodatage
  **strictement** supérieur. La documentation de Spanner le garantit
  (« TrueTime and external consistency » : si T2 est validée après le retour
  de T1, l'horodatage de T2 est supérieur). Celle de Firestore ne le dit pas
  en ces termes, et nous ne l'avons pas mesuré en production : on suppose que
  Firestore hérite de Spanner, sans l'avoir vérifié. Si la supposition est
  fausse, le cas reste hors de portée d'un geste humain — il faudrait
  répondre à la question suivante moins de dix millisecondes après le crédit.
  Et ce n'est pas qu'une hypothèse d'école : **l'émulateur, lui, viole cette
  garantie**. Mesuré le 5 octobre 2026, il donne parfois à une écriture
  l'horodatage de la validation précédente, antérieur de 4 à 9 ms à son
  propre envoi. C'est ce qui faisait tomber au hasard `compte-neuf.test.ts`
  (CLAUDE.md, « Pièges connus »). Ne pas passer la règle à `>=` pour
  l'arranger : une réponse et son propre crédit pourraient alors partager un
  horodatage, et la règle laisserait recréditer une réponse déjà créditée,
  ce qu'elle est là pour refuser.

**Node 22, déclaré et vérifié.** `engines.node` vaut `22.x` à la racine comme
dans `functions/`. Ce n'est pas une préférence : `firebase-admin` déclare
`>=22`, et sa dépendance `jwks-rsa` `^20.19.0 || ^22.12.0 || >= 23.0.0` — les
versions exactes où Node accepte de charger un module ES par `require()`.
`jwks-rsa` charge `jose`, qui est en modules ES purs et n'expose aucune
condition `require` dans ses `exports`.

Vercel lit `engines.node` pour choisir l'exécutant, et ce champ l'emporte sur
le réglage du projet. Il annonçait `>=20.9.0`, ce qui était faux : `.npmrc`
porte désormais `engine-strict=true` pour qu'un écart de ce genre tombe à
l'installation. **Cette correction répare une déclaration, elle n'a pas réparé
le 500 décrit ci-dessous.**

### Le 500 en production : cause et correction

Toutes les pages ont répondu 500 sur `ERR_REQUIRE_ESM`, au fond de la chaîne
`firebase-admin` → `jwks-rsa` → `jose`, alors que le build passait, que la
version déployée était bien Node 22, et que le serveur local fonctionnait.

**Le mécanisme, établi.** Depuis Next 16.2, `next build` crée un lien
symbolique par paquet externalisé :

```
.next/node_modules/firebase-admin-a14c8a5423a75469  →  node_modules/firebase-admin
```

C'est ce nom haché qui apparaît dans l'erreur. Le runtime Turbopack le charge
par `await import(...)`, Node le résout jusqu'au vrai paquet, et le `require()`
qui échoue est celui de `jwks-rsa/src/utils.js` ligne 1, qui charge `jose` —
en modules ES purs depuis la version 6, sans condition `require` dans ses
`exports`. Voir [vercel/next.js#91654](https://github.com/vercel/next.js/issues/91654).

**La cause, mesurée en production.** Une sonde placée dans `register` de
`instrumentation.ts` — le seul point atteint avant tout chargement de module —
a donné :

```
[SONDE] node=v22.23.2 require_module=false cwd=/var/task
[SONDE] import haché  : ECHEC ERR_REQUIRE_ESM
[SONDE] import direct : ECHEC ERR_REQUIRE_ESM
```

`process.features.require_module` vaut **`false`** sur Node 22.23.2, alors que
la fonctionnalité est stabilisée depuis 22.12 : l'exécutant Vercel la désactive
au lancement. Les deux imports échouent, donc ni Turbopack ni le lien
symbolique ne sont en cause — c'est l'environnement d'exécution.

C'est cohérent avec AWS Lambda, sur quoi reposent les fonctions Vercel : « Lambda
disables these features to ensure runtime stability ». Sur Lambda nu, un
`NODE_OPTIONS=--experimental-require-module` lève la désactivation ; sur Vercel,
un membre de l'équipe l'a proposé et cela n'a pas fonctionné, le drapeau
`--no-experimental-require-module` étant présent dans `process.execArgv`, qui
l'emporte sur `NODE_OPTIONS`.

**La correction : `firebase-admin` en 13.x.** C'est la dernière ligne dont la
chaîne ne dépend pas de `require(esm)` :

| Version | `jwks-rsa` | `jose` chargée |
|---|---|---|
| firebase-admin **14** | 4.x | v6, modules ES purs, aucune condition `require` |
| firebase-admin **13** | 3.x | v4, `dist/node/cjs/index.js` |

Ce n'est pas un `override` qui force une version contre la déclaration d'un
paquet : c'est une combinaison publiée et cohérente. Vérifié localement sous la
condition exacte de production :

```bash
node --no-experimental-require-module -e "import('firebase-admin/auth')"
```

Réenclencher la fonctionnalité aurait été plus élégant si c'était possible.
Ce ne l'est pas sur Vercel, et ce ne serait pas propre pour autant : AWS
désactive ces fonctionnalités « to ensure runtime stability », et les fonctions
qui les réactivent « aren't eligible for the Lambda Service Level Agreement ».
Dépendre d'un drapeau expérimental en production n'est pas une correction.

**Une seule version de `firebase-admin` dans le dépôt : 13.10.0, racine et
`functions/`.** Elles ont divergé un temps — `functions/` était restée en
14.3.0, au motif que le runtime Firebase n'a ni Turbopack ni la désactivation
de Vercel, et que rien ne justifiait de la rétrograder. **Ce raisonnement était
faux, et le premier déploiement de la fonction l'a montré.**

Le jour où `functions/src/index.ts` a eu besoin de lire un custom claim, il a
importé `firebase-admin/auth` — le seul point d'entrée qui tire
`jwks-rsa` → `jose`. En 14.3.0, `jwks-rsa@4.1.0` exige `jose@6`, qui est du
module ES pur ; en 13.10.0, `jwks-rsa@3.2.2` exige `jose@4`, qui est en
CommonJS. Le déploiement échouait alors sur :

```
Error: User code failed to load. Cannot determine backend specification.
Timeout after 10000.
```

**Les deux moitiés du message viennent d'une seule cause**, reproduite en
relançant la découverte des déclencheurs sous `--no-experimental-require-module` :
le runtime annonce `Serving at port`, le chargement du module lève
`ERR_REQUIRE_ESM` sur `jose` depuis `jwks-rsa/src/utils.js`, le serveur ne
répond donc jamais à `/__/functions.yaml`, et la CLI conclut au bout de dix
secondes. Après alignement sur 13.10.0, la même découverte répond en **716 ms
avec le drapeau, 646 à 850 ms sans**.

**Ce qu'il faut en retenir.** « Ce runtime-là n'a pas le problème » n'est pas
une garantie : le déploiement et l'exécution sont deux exécutants distincts,
et la découverte des déclencheurs tourne sur la machine du développeur. Tant
que la chaîne `jose` exige `require(esm)`, aucun des deux paquets n'y touche.
À remonter le jour où elle cessera de l'exiger — les deux ensemble.

**Reproduire la panne en local**, sur une machine à jour — c'est le seul moyen
de ne pas corriger à l'aveugle. Avec `firebase-admin` 14 la commande échouait,
avec la 13 elle passe :

```bash
npm run build                       # avec output: 'standalone' temporairement
cd .next/standalone
node --no-experimental-require-module   -e "import('firebase-admin-a14c8a5423a75469/auth')"
```

Le drapeau retire la fonctionnalité dont la machine de développement profite
sans le savoir. Sans lui, la commande réussit ; avec lui, elle reproduit
l'erreur de production mot pour mot.

**`functions/` est un paquet à part, et le reste.** Il a ses propres
dépendances, son propre `tsconfig.json`, et se déploie sur Firebase — jamais
sur Vercel, qui n'installe que les dépendances de la racine. Il est donc exclu
de la compilation de l'application : sans cette exclusion, le compilateur de
Next inspectait `functions/src` sans trouver `firebase-functions`, et le
déploiement Vercel échouait sur des imports irrésolus.

**Exclu ne veut pas dire non vérifié.** `npm run typecheck` enchaîne les deux
compilateurs — celui de l'application, puis celui de `functions/` :

```bash
npm run typecheck   # tsc --noEmit && npm --prefix functions run typecheck
```

`npm run build` ne couvre donc plus `functions/`, par construction. **Le
contrôle avant commit est `npm run build && npm run typecheck && npm run lint && npm test`**, et le deuxième
échoue clairement si les dépendances de `functions/` ne sont pas installées —
un `npm install --prefix functions` suffit.

**Déployer les fonctions, et préparer la mise en service.** Trois gestes, dans
cet ordre.

1. `npm run fonctions:deploy` — les fonctions se déploient depuis
   `functions/`, en `europe-west1`. **Pas `firebase deploy --only functions`
   directement** : le script desserre le délai de découverte, voir ci-dessous.
   **Au premier déploiement après le 1er octobre 2026**, la CLI signale que
   `agregerReponseEntrainement` existe en production mais plus dans le code,
   et demande s'il faut la supprimer : répondre oui (ou passer
   `npm run fonctions:deploy -- --force`). Tant qu'elle tourne, elle continue
   d'écrire dans `questionStats`, que plus rien ne lit.
2. **Nettoyage des données de recette** — fait en table rase le 5 octobre
   2026, avant l'ouverture aux commerciaux. Le mode `--table-rase` a été retiré
   le 25 novembre 2026, et `--progression` est en lecture seule depuis le 26 :
   ce geste ne se refait pas (voir « Le nettoyage des données de recette »).
3. **Rotation de la clé du compte de service**, en même temps que le nettoyage
   et avant l'ouverture aux commerciaux. Console Google Cloud → IAM et
   administration → Comptes de service → le compte de l'application → Clés :
   créer une clé JSON neuve, mettre à jour `FIREBASE_ADMIN_PRIVATE_KEY` dans
   `.env.local` **et** dans les variables Vercel, vérifier que l'application
   répond, puis supprimer l'ancienne clé. Dans cet ordre : supprimer d'abord
   couperait la production.

   **Pourquoi ce geste est dans cette liste.** Le 15 septembre 2026, la clé
   privée du compte de service s'est retrouvée **en clair dans la transcription
   locale d'une session Claude Code**, sous
   `~/.claude/projects/<projet>/<session>.jsonl`. Elle n'a été ni committée, ni
   publiée, ni envoyée à un tiers — mais elle a quitté le dossier des clés pour
   un dossier que personne ne surveille, et qui n'a jamais été pensé comme un
   coffre. Une clé de service se remplace en cinq minutes ; la question « qui a
   lu ce fichier » n'a pas de réponse facile.

   **La règle pratique qui va avec, et elle vaut pour tous les secrets.**
   *Ne pas laisser une ligne sélectionnée dans un fichier de secrets pendant
   qu'une session tourne.* L'intégration éditeur transmet **la sélection
   courante** avec chaque message — sans qu'on copie quoi que ce soit, et sans
   qu'on le demande. Un fichier simplement **ouvert** ne transmet que son
   chemin ; un fichier dont une ligne est **sélectionnée** transmet le contenu
   de cette ligne. La nuance ne se voit pas à l'écran, et c'est précisément ce
   qui la rend dangereuse. Fermer l'onglet, ou au minimum déplacer le curseur
   hors de la ligne, avant de lancer une session.

**Le délai de découverte, et un message qui ment.** Avant de déployer, la CLI
démarre un runtime local, charge le module compilé et lui demande la liste des
déclencheurs. Passé **dix secondes** — le défaut — elle abandonne sur :

```
Error: User code failed to load. Cannot determine backend specification.
Timeout after 10000.
```

**Ce message ne dit pas ce qu'il a l'air de dire.** Dans
`firebase-tools/lib/deploy/functions/runtimes/discovery/index.js`, « User code
failed to load » est un préfixe fixe, écrit aussi bien quand le module échoue
que quand il répond trop tard. Les deux cas se distinguent à un détail :
**quand le chargement échoue vraiment, la CLI ajoute la sortie d'erreur du
runtime** ; quand elle expire, il n'y a que « Timeout after ».

Ce piège a coûté deux diagnostics. La première fois, le message était juste —
`firebase-admin` 14 tirait `jose` en module ES, le runtime levait
`ERR_REQUIRE_ESM` et ne répondait jamais. La seconde, le même message
apparaissait alors que **le module chargeait en 386 à 776 ms et que la
découverte complète répondait en 877 à 1863 ms** : c'était la machine et le
lien, pas le code. `FUNCTIONS_DISCOVERY_TIMEOUT=60` a suffi à faire passer le
déploiement, ce qui l'a prouvé.

`npm run fonctions:deploy` fixe ce délai à deux minutes. **Il ne masque rien** :
une vraie panne de chargement produit une sortie d'erreur, pas une attente.
Avant de conclure à un problème de code sur ce message, relancer la découverte
seule et lire son journal — c'est la seule source qui distingue les deux causes.

**Pourquoi les réponses sont sous le document utilisateur.** C'est ce qui rend l'isolation des scores applicable par les règles de sécurité, et pas seulement par un filtre d'affichage : aucun client ne lit les données d'un autre, administrateurs compris. Les taux par question se calculent côté serveur, sur les états des commerciaux, et n'en sortent qu'en totaux sans identifiant — voir « Une source pour les taux », section 3. Le détail nominatif existe à côté — maîtrise par commercial, suivi d'un commercial, liste « Par commercial » de l'écran d'une question —, réservé à `ADMIN_EMAILS`.

**Le nominatif a été ouvert aux administrateurs (`ADMIN_EMAILS`) le 30 septembre 2026**, par décision managériale explicite de Noémie et Harry — voir la section 8, « Décision du 30 septembre 2026 ». Il passe par le serveur, pas par les règles : ce qui est dit ci-dessus reste vrai pour tout client.

**Pourquoi une question peut déclarer sa source.** Les fiches d'argumentaire évoluent. Une formation change de durée, un tarif d'indemnisation bouge, une contre-indication est reformulée — et la question rédigée d'après la version précédente devient fausse. Sans trace de la provenance, cette bascule est silencieuse : rien ne signale qu'une question est périmée, et surtout rien ne permet de retrouver *lesquelles* relire quand une fiche est mise à jour. Renseignés, `sourceFiche` et `sourceVersion` répondent à cette question d'une requête.

**Les deux champs sont facultatifs, et doivent le rester.** Les exiger reviendrait à supposer que toute fiche porte un numéro de version. C'est vrai de la trame d'aujourd'hui, ce n'est pas une propriété du produit : le jour où la trame change, l'application refuserait des questions valides pour une raison qui ne la regarde pas. Absents ou vides, ils passent ; renseignés, ils sont bornés comme les autres champs.

**Principe général : rien dans l'application ne dépend de la structure des fiches d'argumentaire.** Ni leur format, ni leur numérotation, ni la présence d'une version, ni le vocabulaire de leurs rubriques. Les fiches sont un outil de travail de Noémie, elles changeront sans nous prévenir et c'est leur droit. L'application en accepte une trace quand elle existe, elle n'en tire aucune règle. Toute fonctionnalité qui exigerait qu'une fiche soit faite d'une certaine manière est à signaler avant d'être codée.

**Pourquoi les options sont une map et non une liste.** Les règles de sécurité ne savent pas parcourir une liste. Avec `options : [{ id, texte }]`, vérifier que chaque bonne réponse désigne une option existante obligeait à énumérer les positions une à une, donc à plafonner arbitrairement le nombre d'options. La map expose ses clés d'un bloc : `bonnesReponses.toSet().hasOnly(options.keys().toSet())` valide l'ensemble sans limite de taille. L'ordre d'affichage, que la map ne conserve pas, passe dans `ordreOptions`, dont les règles vérifient qu'il décrit exactement les mêmes identifiants.

### Index

`firestore.indexes.json` est versionné et déployé avec `firebase deploy --only firestore:indexes`. Il couvre les requêtes que le code émet :

| Collection | Champs | Sert à |
|---|---|---|
| `questions` | `statut` / `type` / `formationIds`, seuls ou combinés, puis `modifieeLe` décroissant | les filtres de la banque, du plus récent au plus ancien (lot 3) |
| `questions` | les mêmes sept combinaisons, puis `modifieeLe` croissant | les mêmes filtres, du plus ancien au plus récent (lot 3) |
| `questions` | les mêmes sept combinaisons, puis `enonce` croissant | les mêmes filtres, par énoncé (lot 3) |
| `formations` | `actif` + `nom` | la liste du back-office, au catalogue ou hors catalogue |

Vingt-et-un index pour la banque : sept combinaisons de filtres, trois tris.

### Ce que ces index coûtent

Le filtrage serveur se paie, et la décision doit porter son prix pour qu'on
puisse la réévaluer.

**À l'écriture.** Chaque question écrite met à jour les 21 index composites de
`questions`, plus ses index à champ unique. Firestore facture ces mises à jour
dans l'écriture du document : une écriture reste une écriture, quel que soit
le nombre d'index — ce n'est pas le compteur d'opérations qui enfle, c'est la
latence de l'écriture et le stockage. À notre rythme — des imports en lot
quelques fois par mois, quelques corrections par semaine — c'est invisible.

**Au stockage.** Une entrée d'index pèse la taille des valeurs indexées plus
celle du chemin du document. Pour 300 questions × 22 index, avec des valeurs
courtes (`statut`, `type`, un identifiant Airtable, une date) et un énoncé
borné à 500 caractères par les règles, l'ordre de grandeur est de quelques
mégaoctets — à comparer au gigaoctet du quota gratuit. Là encore, invisible.

**Quand le réévaluer.** Deux signaux : une banque qui dépasse quelques
milliers de questions, ou un filtre supplémentaire dans la banque — chaque
nouveau filtre double le nombre de combinaisons, donc le nombre d'index. À ce
moment-là, la question à poser n'est pas « faut-il moins d'index » mais
« faut-il encore proposer ces filtres croisés ».

Ce coût est le contrepoids d'un gain mesuré : sans filtrage serveur, chaque
ouverture de la banque téléchargeait la collection entière.

**Un index composite ne se parcourt pas dans les deux sens.** Firestore
inverse l'ordre complet, pas un champ isolé : `(statut ASC, modifieeLe DESC)`
ne sert pas un tri `(statut ASC, modifieeLe ASC)`. Chaque direction de tri
demande son propre index. Seule la direction d'un champ filtré par égalité est
libre, puisqu'elle ne contraint pas le résultat.

**Le fichier décrit exactement ce que le code émet, dans les deux sens.** Un
index déclaré que personne n'interroge se paie à chaque écriture sans jamais
servir une lecture ; une requête non déclarée tombe en production. Un index
n'y entre qu'avec la requête qui le justifie.

Les dérogations (`fieldOverrides`) désactivent l'indexation automatique de `options`, `ordreOptions`, `bonnesReponses`, `optionsChoisies`, `explication` et `contexte`. **`enonce` n'en fait plus partie** : la banque le trie côté serveur, l'index à champ unique est donc nécessaire. Les règles bornent sa longueur, l'entrée d'index reste courte. Aucune requête ne les filtre — la recherche sur l'énoncé se fait dans le navigateur, sur une banque de quelques centaines de questions. Pour `options`, la raison est plus forte : chaque clé de map crée sinon son propre chemin indexé, et une banque de questions aux identifiants d'options variés ferait enfler l'index sans qu'aucune lecture n'en profite.

Les index à champ unique restent automatiques : `questions.statut`, `questions.modifieeLe`, `questions.enonce`, `formations.nom` et les autres tris simples n'ont rien à déclarer ici.

### Les pages numérotées

Les listes tournent leurs pages par vingt (`PAR_PAGE`, `src/lib/pagination.ts`),
sauf « Avancement par formation », sur l'accueil, qui les tourne par dix,
avec le même composant (`Pagination`). Deux façons de les remplir :

- **lues page par page sur Firestore** : la banque et les formations, hors
  recherche (`src/lib/firebase/page-numerotee.ts`) ;
- **découpées en mémoire** : statistiques, questions d'un commercial, « À
  revoir », composition de séance et avancement par formation. L'écran a déjà toute sa liste, tourner la
  page ne lit rien (`src/lib/navigation/pages-en-memoire.ts`).

Le détail d'une question ouvert depuis les statistiques reçoit dans son adresse
(`?retour=`) l'onglet, la recherche et la page à retrouver, comme l'éditeur de
la banque.

**Page par page.** Firestore ne sait pas aller à la page 5 : il part d'un document connu. L'écran
retient donc le rang des documents qu'il a lus et part du plus proche, dans un
sens ou dans l'autre (`src/lib/questions/plan-de-page.ts`). Une page voisine, la
première et la dernière coûtent vingt lectures au plus ; une page du milieu ouverte par son
adresse, la moitié de la liste filtrée au pire. **Une exception** : triée par
énoncé avec un filtre, la liste ne se lit qu'en avant, faute d'index dans
l'autre sens, et sa dernière page relit tout le filtre. L'index n'a pas été
ajouté : sept de plus pour un cas rare. **Même exception pour les formations
filtrées** (« Au catalogue », « Hors catalogue ») : seul `(actif, nom croissant)`
est indexé. « Toutes » se lit dans les deux sens.

**Les actions groupées écrivent une question à la fois, huit de front**
(`src/lib/questions/actions-groupees.ts`). Un lot Firestore passe pourtant les
règles, mesuré sur l'émulateur jusqu'à 300 mises à jour ; mais une seule
question refusée le fait échouer en entier, sans dire laquelle.

### Ce qui reste au navigateur, et pourquoi

**Une seule comparaison pour toutes les recherches** : `rechercher`
(`src/lib/texte.ts`), sans accent, casse ni forme d'apostrophe. Chaque écran dit
les champs qu'il cherche, aucun n'écrit sa propre comparaison. La recherche porte
sur toute la liste filtrée, jamais sur la seule page affichée, et les comptes des
onglets et des titres continuent de décrire l'ensemble.

**La recherche plein texte.** Firestore ne sait pas chercher dans un texte :
ni sous-chaîne, ni insensibilité aux accents, ni recherche simultanée sur
l'énoncé, le thème et le nom de la formation. C'est une limite du produit, pas
un choix d'implémentation. La recherche s'applique donc à l'ensemble que les
filtres serveur ont déjà réduit : taper un terme rapatrie cet ensemble, page
par page, sous un plafond de mille questions — au-delà, l'écran le dit et
invite à resserrer un filtre. Une vraie recherche exigerait un service
d'indexation externe, décision à prendre pour elle-même.

**Le tirage des séries lit toutes les questions servies.** La pondération
attribue un poids à *chaque* question publiée ou à relire avant d'en tirer dix
sans remise : il faut la liste entière, et aucun filtre ne la réduit sans
changer l'algorithme. Depuis le 9 septembre 2026, cette liste est lue **par le
serveur**, avec le SDK Admin, pendant le rendu de la page
(`src/lib/serveur/referentiel.ts`) : `select()` y borne les champs
transportés, pas le nombre de documents facturés. Le tirage lui-même se fait
dans le navigateur, sur ce que la page a reçu.

**Il n'y a plus de cache de cinq minutes.** `chargerQuestionsPubliees`
(`src/lib/serie/depot.ts`), qui le portait, n'a plus d'appelant. Chaque rendu
des écrans du parcours — accueil, série, « À revoir », récompenses — et des
écrans de séance du back-office relit la banque servie entière ; seul le cache
du routeur (`staleTimes`, trente secondes) évite un nouveau rendu sur un retour
rapide. **Le coût en lectures n'a pas été remesuré depuis ce changement** :
l'ancien calcul — 180 000 lectures par mois à 300 questions, 40 % du quota à
mille — supposait une lecture de banque par série et ne vaut plus. Le seuil à
surveiller reste la taille de la banque.

**La détection des doublons à l'import** interroge la banque par lots de
trente formes normalisées (`where('enonceNormalise', 'in', …)`, la limite de
Firestore), au lieu de la télécharger en entier. Firestore ne compare que des
chaînes exactes : chaque question porte donc `enonceNormalise`, sa forme sans
casse, sans accents ni ponctuation (`normaliserEnonce`, `src/lib/texte.ts`),
écrite à chaque enregistrement. Deux énoncés qui ne diffèrent que par là sont
signalés comme doublons de la banque. Les questions antérieures au champ se
reprennent par `npm run enonces:normaliser`. La détection à l'intérieur du
tableau collé reste normalisée elle aussi.

**Vérification obligatoire avant tout déploiement.** L'émulateur n'exige aucun index : une requête qui en manque y passe sans broncher, et n'échoue qu'en production, sur un `FAILED_PRECONDITION`, à la première requête d'un commercial. La parade est un test d'intégration contre une vraie base :

```bash
npm run index:verifier -- --projet=<id> --deployer
```

Le script déploie les index, exécute chaque requête que l'application émettra, patiente pendant leur construction — elle est asynchrone et peut durer plusieurs minutes — puis sort en erreur en listant les requêtes sans index, avec l'adresse de création fournie par Firestore. Il refuse de démarrer si `FIRESTORE_EMULATOR_HOST` est défini : une vérification passée à l'émulateur ne prouverait rien.

La liste des requêtes vit dans `scripts/verifier-index.ts`. **Elle doit rester le miroir exact de celles du code** : toute requête ajoutée à l'application s'y déclare dans le même geste, sinon le script certifie une couverture qu'il n'a pas vérifiée.

Une réserve : sur une collection encore vide, rien ne garantit que Firestore aille jusqu'à réclamer l'index plutôt que de renvoyer un résultat vide. La vérification n'a donc de valeur qu'exécutée contre une base qui contient des questions et des réponses — ce qui est le cas de la base de production.

### Sauvegardes et restauration

Deux mécanismes complémentaires, activés en console. Ils ne se remplacent pas : l'un couvre l'accident qu'on voit tout de suite, l'autre celui qu'on découvre trois semaines plus tard.

**Récupération à un instant donné (PITR).** Une fois activée, Firestore conserve sept jours de versions. On relit la base à n'importe quelle microseconde de la dernière heure, et à la minute près au-delà, dans la limite de ces sept jours. C'est la parade à l'accident de manipulation : un import qui écrase deux cents questions, une suppression en masse un jeudi soir. Au-delà de sept jours, elle ne couvre plus rien.

**Sauvegardes planifiées quotidiennes.** Un instantané par jour, avec une durée de conservation réglable jusqu'à quatorze semaines. C'est la parade à ce qui se découvre tard : une question modifiée par erreur le mois dernier, une corruption progressive, un projet supprimé. La granularité est le jour, pas la minute — d'où l'intérêt de garder les deux.

**Une restauration crée une nouvelle base.** Ni PITR ni sauvegarde planifiée n'écrase la base existante : les deux écrivent dans une base neuve, avec un identifiant neuf. Trois conséquences, à connaître avant d'en avoir besoin :

- **Le quota gratuit Firestore ne couvre qu'une seule base par projet.** La base restaurée sort de ce quota et se facture dès sa création. Le temps d'un dépannage, ce n'est rien ; oubliée allumée, c'est une ligne sur la facture tous les mois.
- **Restaurer ne rétablit pas le service.** Il faut ensuite faire pointer l'application sur la nouvelle base, ou y recopier ce qui manque avant de la supprimer. Ce choix se prépare à froid, pas pendant l'incident.
- **Les deux mécanismes se facturent** : le stockage des sauvegardes, et la restauration selon la taille de la sauvegarde. Ils exigent le plan Blaze — le nôtre — dont l'alerte budgétaire doit couvrir ce surcoût.

À activer une fois, en console : PITR sur la base, une planification quotidienne avec quatorze semaines de conservation, et une relecture de l'alerte budgétaire.

---

## 4. Règles de sécurité

À écrire explicitement et à tester avec l'émulateur. Jamais de mode test, même temporairement.

- `formations`, `questions` — lecture par tout utilisateur authentifié du domaine ; écriture réservée au custom claim administrateur.
- `users/{uid}` et `users/{uid}/reponses` — lecture et écriture par le propriétaire uniquement. **Aucune exception administrateur.**
- `questionStats` — retirée le 1er octobre 2026 : plus aucune règle, donc fermée à tout client. Les taux se calculent côté serveur sur les états.
- `sessions` — lecture par tout utilisateur authentifié ; écriture réservée à l'animateur. Chaque participant n'écrit que sa propre réponse.
- Restriction de domaine vérifiée côté serveur, pas seulement dans l'interface.

Les trois custom claims — `admin`, `qualite`, `commercial` — sont posés ensemble par la route de connexion (`src/app/api/auth/session/route.ts`), à chaque création de session, à partir de `ADMIN_EMAILS`, de `QUALITE_EMAILS` et du miroir `annuaire/commerciaux`. Rappel du piège : la valeur n'apparaît dans les règles qu'au rafraîchissement du jeton. La route le sait : quand les claims ont changé, elle les pose et demande au navigateur un jeton frais (409, `rafraichirJeton`) avant de sceller le cookie.

### Contrôle de forme

Les règles ne se contentent pas de dire qui écrit, elles disent quoi. C'est la seule validation qui tienne face à un client modifié ou à un import mal formé : celle du navigateur se contourne, celle du serveur ne couvre que les chemins qui passent par lui.

- **Jeu de champs exact.** Chaque document est comparé à la liste des champs de son modèle : ni champ libre ajouté, ni champ manquant.
- **Questions.** Explication et énoncé non vides, type parmi `vf`/`qcm`/`scenario`, `formationIds` non vide et sans doublon, difficulté dans 1-3, statut parmi `brouillon`/`aRelire`/`publiee`. Le contexte est obligatoire pour une mise en situation et interdit ailleurs. `bonnesReponses` désigne des options existantes, `ordreOptions` décrit exactement les clés de la map. L'auteur ne peut être que celui qui écrit, et `creeePar` comme `creeeLe` ne sont plus modifiables ensuite. `sourceFiche` et `sourceVersion` sont facultatifs : absents ou vides, ils passent ; renseignés, ils doivent être des chaînes bornées.
- **Réponses, individuelles et en session.** Le verdict n'est pas déclaratif : les règles relisent la question par `get()` et recalculent `correcte` en comparant les ensembles. Une réponse partielle à un QCM multiple est fausse, et une réponse exacte déclarée fausse est refusée aussi — elle fausserait les taux d'échec autant que l'inverse. La question doit exister et être servie — publiée ou à relire —, et aucune option choisie ne peut sortir de la map des options.
- **Progression.** `etoiles` ne peut que monter, de 0 à 3 par écriture ; `seriesTerminees` d'exactement 1, et seulement dans le crédit d'une série, qui nomme sa réponse. Ce que le client peut toucher d'autre sur son document est fermé ailleurs : voir le tableau « Ce qu'un client écrit, et ce qui le garantit », section 3.
- **États par question.** `majLe` est la date de dernière vue — écrite à chaque réponse, égale à l'heure du serveur, et c'est elle que « À revoir » affiche. Aucune collection par jour n'existe : la date vit sur le document de la question, qui existe déjà.
- **Assiduité.** `record` ne redescend jamais ; `serie` repart à 1 ou avance d'un seul cran, et ne dépasse pas `record` ; `semaine` compte de une à sept entrées. **C'est cette dernière borne qui empêche le champ de grossir** — elle vit dans les règles, pas seulement dans le code qui écrit.
- **Récompenses.** Rien ne s'y retire, rien ne s'y réécrit : une récompense obtenue est un fait du passé, et c'est la garantie qui justifie de la stocker plutôt que de la dériver. Plafond de 24 entrées. Les identifiants ne sont pas figés dans les règles, pour qu'un palier ajouté ne demande pas un déploiement de règles.
- **Sessions.** Code, liste de questions sans doublon, index courant compris dans cette liste, statut parmi `attente`/`encours`/`pause`/`terminee`/`abandonnee`, et `verrouillee` — la porte de la salle.
- **La porte de la salle.** `verrouillee` ne s'interpose qu'à la **création** d'un marqueur de présence : verrouiller ferme la porte aux nouveaux venus, et à rien d'autre. Le vote continue, les présents restent présents, leur nom reste modifiable, une reconnexion passe — un onglet rechargé n'est pas une arrivée. C'est aussi pour cela que `rejoindre` ne réécrit jamais `rejointLe` sur un marqueur existant : les règles le refusent, et un refus ici ressemblerait à une panne.
- **Horodatages.** Ce que le commercial écrit — `repondueLe`, `majLe`, `vuLe`, `creditLe`, `rejointLe`, `demandeLe` — doit valoir l'heure du serveur (`request.time`). Le reste ne peut pas être daté dans le futur, à une exception : `presentations.presenteeLe`, qui tolère un jour d'avance.
- **Formations.** Mêmes contrôles, mais ils ne couvrent que l'écriture manuelle : la synchronisation Airtable passe par le SDK Admin, hors règles, et doit donc les rejouer dans son propre code (voir section 6).

**Un champ ajouté à `hasAll` fige en silence tout ce qui ne le porte pas — sa migration passe donc AVANT le déploiement des règles, jamais après.**

`hasOnly` et `hasAll` se lisent sur l'état d'après fusion. Un document qui ne
porte pas le nouveau champ ne se met donc plus à jour **du tout** : pas
seulement pour ce champ, pour rien. L'écriture est refusée, le client reçoit un
`permission-denied`, et à l'écran cela ressemble exactement à une panne.

**Constaté au lot 15.** `verrouillee` est entré dans `champsSession()`, et les
quinze séances composées avant lui ont cessé d'être pilotables — ni lancer, ni
mettre en pause, ni arrêter. L'audit a montré que ce n'était pas le premier
champ dans ce cas : douze de ces séances manquaient déjà de champs rendus
obligatoires au lot 11, et étaient figées depuis, sans que personne l'ait vu.

**L'ordre à tenir :**

1. écrire le script de migration et le faire tourner à blanc ;
2. l'exécuter sur la base, *avant* toute publication de règles ;
3. déployer les règles ;
4. vérifier avec `npm run regles:verifier` que le jeu publié est bien celui du
   dépôt.

Un champ ajouté sans migration est une panne différée : elle ne se déclenche
qu'au premier utilisateur qui touche un vieux document, et le message ne dit
pas ce qui manque. `scripts/completer-sessions.ts` est le modèle — essai à
blanc par défaut, une seule valeur écrite, et **il nomme ce qu'il ne sait pas
réparer**, ce qui est précisément ce qui a révélé les douze autres.

**Ce que les règles ne savent pas vérifier.** Elles ne parcourent ni les valeurs d'une map, ni les éléments d'une liste. Conséquence directe : **rien ne garantit côté règles que chaque libellé d'option est une chaîne non vide et de longueur raisonnable.** Une question dont une option porte un libellé vide, un nombre, ou un texte de dix mille caractères passera les règles. Ce contrôle appartient à la validation serveur de l'import (lot 4) et à l'éditeur (lot 3), qui doivent refuser la ligne et la signaler. La même limite vaut pour la longueur individuelle des identifiants à l'intérieur des listes : les règles n'en bornent que le cumul.

### Plafonds de longueur

Sans plafond, une seule écriture peut approcher le document maximal d'un mégaoctet, faire enfler les index et alourdir chaque lecture. Les valeurs sont dimensionnées sur l'usage réel, pas sur la limite technique.

| Champ | Plafond | Pourquoi |
|---|---:|---|
| `questions.enonce` | 500 | une question doit rester lisible sans défilement sur 375 px |
| `questions.explication` | 1000 | quelques phrases de correction, pas un cours |
| `questions.contexte` | 1000 | une mise en situation tient en un paragraphe |
| `questions.theme` | 60 | c'est un libellé de filtre |
| `questions.sourceFiche` (facultatif) | 200 | un titre de fiche d'argumentaire |
| `questions.sourceVersion` (facultatif) | 40 | un numéro de version ou une date |
| `questions.creeePar`, `sessions.animateurUid`, `reponses.uid`, `reponses.questionId` | 128 | longueur maximale d'un identifiant Firebase Authentication ; un identifiant Firestore généré en fait 20 |
| `formations.airtableId` | 64 | un identifiant d'enregistrement Airtable en fait 17 |
| `formations.numeroActionDpc` | 60 | un numéro d'action DPC en fait onze |
| `formations.nom` | 200 | un intitulé de formation DPC |
| `formations.format`, `formations.modalite`, `formations.dureeTotale` | 60 | libellés courts, issus de sélections Airtable |
| `formations.urlWebflow` | 500 | une URL de fiche publique |
| `formations.cibles` (cumul) | 500 | sept publics possibles au référentiel |
| `formations.blocsCertification` (cumul) | 200 | quatre options au référentiel — `Bloc 1` à `Bloc 4` |
| `sujets.nom` | 200 | un intitulé de sujet, plus court qu'un intitulé de fiche |
| `presentations.url` | 500 | une adresse de partage Google, comme une URL de fiche |
| `presentations.presentePar` | 200 | un nom complet |
| `sessions.code` | 12 | il est lu à voix haute puis saisi à la main |
| `questions.formationIds` (cumul) | 1000 | une question se rattache à quelques formations, pas à cinquante |
| `questions.bonnesReponses` (cumul) | 1000 | sous-ensemble des options, borné par elles |
| `questions.options` (cumul des clés) | 2000 | laisse la place à une centaine d'options |
| `questions.ordreOptions` (cumul) | 2000 | même ensemble que les clés d'options |
| `reponses.optionsChoisies` (cumul) | 1000 | borné par les options de la question |
| `sessions.questionIds` (cumul) | 4000 | environ deux cents questions dans une même session |

Les plafonds « cumul » portent sur la concaténation de la liste, faute de pouvoir mesurer chaque élément. C'est le volume total qui pèse sur le document et sur les index, donc c'est lui qu'on borne.

Le document `users/{uid}` n'a pas de plafond global : ce que le client peut y écrire est borné champ par champ — `nomSession` à 32 caractères sans caractère de contrôle, `avatar` et `presence` dans des listes fermées, `serieCloseSur` à 160 caractères, `recompenses` à 24 entrées, `assiduite.semaine` à sept. Ses autres chaînes — `email`, `nom`, `photoURL`, `role` — sont écrites par le serveur, hors règles.

### App Check

App Check atteste que la requête vient de notre application, et non d'un script qui rejouerait la clé d'API Firebase depuis ailleurs. Il ne remplace ni l'authentification ni les règles : il filtre en amont, sur l'origine de l'appel.

L'intégration côté client est en place (`src/lib/firebase/app-check.ts`, démarrée avec l'application Firebase). La clé de site est une variable exigée au démarrage : **il n'existe pas de mode dégradé** où l'application tournerait sans attestation.

L'application stricte, elle, est un réglage de console. **Elle a été constatée active le 21 septembre 2026** : sans attestation, Firestore répond `permission-denied` (section 8, « Décision du 21 septembre 2026 »). L'ordre ci-dessous reste celui à respecter sur un projet neuf, sous peine de couper l'accès à tout le monde d'un coup.

Mise en service, dans cet ordre :

1. Console Google Cloud, reCAPTCHA Enterprise : créer une **clé de site de type site web**, pour le domaine de production et pour `localhost`. Elle est publique, elle apparaît dans le code de la page.
2. Renseigner `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY` dans `.env.local` et dans les variables d'environnement Vercel.
3. Console Firebase, App Check : enregistrer l'application web avec cette clé reCAPTCHA Enterprise.
4. **Développement local et tests.** Le domaine local n'est pas attesté par reCAPTCHA. Lancer l'application en développement : le SDK affiche dans la console du navigateur un jeton de débogage, à enregistrer dans Firebase, App Check, onglet des jetons de débogage. Pour figer ce jeton entre plusieurs machines ou dans une intégration continue, le placer dans `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN`. Le mécanisme est inactif en production. Les tests d'émulateur ne sont pas concernés : l'émulateur Firestore ne vérifie pas App Check.
5. Laisser tourner quelques jours et **vérifier dans les métriques App Check que les requêtes légitimes remontent comme vérifiées**, y compris depuis les téléphones des commerciaux.
6. Seulement alors : activer l'application stricte pour Firestore, dans la console Firebase.

Une clé absente ou vide fait échouer le démarrage comme n'importe quelle autre variable manquante, avec le même message nominatif. Le seul réglage facultatif est `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN`, qui ne concerne que le développement local.

---

## 5. Algorithmes

### Tirage des séries

Dix questions, uniquement parmi les publiées, tirage pondéré sans remise :

| Situation | Poids |
|---|---|
| Jamais vue | 3 |
| Dernière tentative ratée | 6 |
| Réussie une fois | 1,2 |
| Réussie deux fois ou plus | 0,4 |

Si moins de dix questions publiées sont disponibles, la série est plus courte plutôt que de répéter une question.

Le mode « revoir mes questions ratées » ne tire que parmi les questions dont la dernière tentative est un échec, dans un ordre aléatoire.

### Étoiles

Attribuées en fin de série complète : trois à partir de 90 % de réussite, deux à partir de 70 %, une à partir de 50 %, aucune en dessous. Total cumulé sur le document utilisateur. Une série abandonnée ne rapporte rien, mais les réponses déjà données sont conservées.

**Le taux se mesure sur dix questions, pas sur la longueur du tirage.** Un rattrapage ne tire que les questions ratées : quand il n'en reste qu'une, la série en compte une, et un pourcentage sur une question ne vaut que 0 ou 100. Une seule bonne réponse paierait alors trois étoiles, autant que dix. Un rattrapage de huit, parfait, vaut donc 80 % et deux étoiles, et l'écran de fin annonce le dénominateur quand le tirage est court.

**Une question retravaillée depuis « À revoir » ne crédite rien** — ni étoile, ni série terminée, ni jour d'assiduité, ni récompense. Sa réponse, elle, compte : l'état avance, la question sort de la liste si elle est juste, et la statistique agrégée la reçoit.

### Assiduité : la semaine, la série de jours, le record

Trois nombres et sept clés de jour, dans un champ `assiduite` du document
utilisateur. **Pas de collection par jour** : un document par utilisateur et par
jour ferait mille documents par commercial sur trois ans, et surtout une requête
de sept documents à chaque ouverture de l'accueil pour afficher sept pastilles.
Le champ est de taille constante — la semaine est purgée à l'écriture et bornée
à sept entrées par les règles.

**La série compte en jours ouvrés.** Vendredi puis lundi, elle tient ; vendredi
puis mardi, elle repart. La maquette neutralise samedi et dimanche — « rien à
rattraper un dimanche » — et on ne peut pas à la fois ne rien demander le
week-end et le compter comme une absence. Une première version comparait au jour
calendaire précédent : le record plafonnait à cinq pour qui travaille du lundi au
vendredi, ce qui rendait la récompense « dix jours d'affilée » inatteignable.

**La série affichée est dérivée, pas lue.** Personne n'écrit le jour où l'on ne
joue pas : le nombre en base vaut « la série *au* dernier jour actif », et
l'écran la ramène à zéro dès que ce jour n'est ni aujourd'hui ni hier. Stocker
un zéro qui ne s'écrit jamais aurait demandé une tâche planifiée pour une
pastille. La semaine suit la même règle, filtrée à la lecture comme à
l'écriture.

**Le jour se calcule à Paris**, jamais en UTC ni dans le fuseau de l'appareil :
sinon la frontière du jour bouge d'un commercial à l'autre et « hier » cesse
d'être la même chose pour tout le monde.

**C'est l'horloge du serveur qui décide du jour**, depuis le 1er octobre 2026.
Les règles exigent que `dernierJour` soit la date de Paris à l'heure du
serveur — elles acceptent UTC+1 et UTC+2, faute de connaître les fuseaux :
avancer sa montre ne fabrique plus de série. L'assiduité fait le podium de
régularité, lisible par tout le domaine : c'est ce qui a justifié de la
fermer. Les règles tiennent aussi la forme : le record ne redescend jamais,
la série ne bouge pas deux fois le même jour, et un jour nouveau la fait
repartir à un ou avancer d'un seul cran — seulement si moins de quatre jours
séparent les deux dates. Limite assumée : elles ne parcourent pas un
calendrier, et un lundi puis un jeudi passe pour une série continue.

### Les trois statuts d'une question

`brouillon`, `aRelire`, `publiee`. **« À relire » se place à côté de
« publiée », pas entre le brouillon et elle** : il dit « cette question demande
du travail », pas « elle ne sort plus ». Les deux derniers sortent aux
commerciaux — `STATUTS_SERVIS`.

Trois raisons, et la première suffirait :

1. **Le signal qui met une question à relire est un taux d'échec**, donc des
   réponses. La retirer figerait la statistique au moment du marquage, et l'on
   perdrait le seul moyen de savoir si la réécriture a servi.
2. **Une question mal formulée reste une question vraie.** Sa bonne réponse ne
   devient pas fausse parce que l'énoncé est confus ; la retirer punirait le
   commercial du retard de Noémie.
3. **Il existe déjà un état pour « ne sort plus » : le brouillon.** Un
   troisième statut qui ne sortirait pas serait un second brouillon.

Le corollaire est écrit dans l'éditeur : une question *fausse* se remet en
brouillon, et elle sort immédiatement.

**Ce que le troisième statut a changé ailleurs**, et qui ne se voyait pas :
les règles recalculent le verdict depuis la question et **refusaient toute
réponse à une question non publiée**. Sans les y autoriser, une question à
relire aurait continué de sortir et chaque réponse aurait été rejetée. Les
lectures qui servent le parcours — tirage navigateur, référentiel serveur,
composition d'une séance, compteur de navigation, statistiques — filtrent
désormais sur les statuts servis, jamais sur `publiee` seul.

**Le marquage est manuel, et le signal automatique.** L'écran des statistiques
classe par taux d'échec et pose sur chaque ligne un bouton « Marquer à relire » :
la décision se prend là où le signal existe. Il n'est **pas** écrit par une
fonction automatique — un taux d'échec est un cumul depuis la mise en service,
sans fenêtre glissante : une question qui aurait franchi le seuil une fois
resterait marquée pour toujours, et se remarquerait toute seule après chaque
réécriture.

### L'explication, l'argumentaire et leur signature

Deux textes, et ce ne sont pas deux façons de dire la même chose. **L'explication
dit pourquoi la réponse est juste ; l'argumentaire dit quoi en faire au
téléphone.** C'est l'objectif métier de l'outil : le commercial ne vient pas
seulement vérifier qu'il avait raison, il vient chercher la phrase qu'il redira
à l'appel suivant.

**L'argumentaire est facultatif, et la raison n'est pas la transition.** Une
question de fait — « les assistants dentaires ont-ils un RPPS » — n'a pas
d'angle de vente ; en exiger un produirait du remplissage, et le remplissage
apprend au commercial à sauter la carte. Quand il est vide, la carte ne s'affiche
pas : ni cadre creux, ni texte d'attente. L'éditeur le signale comme une
suggestion — pastille creuse, pas alerte rouge — et non comme un blocage.

**La signature est recopiée par celle qui écrit** : `explicationAuteur` est
inscrit sur la question au moment de l'enregistrement. `users/{uid}` est fermé
sans exception administrateur, une question n'a donc pas le droit d'y chercher un
nom. C'est le motif déjà retenu pour l'animatrice d'une séance et pour les
marqueurs de présence.

**`explicationMajLe` n'est pas `modifieeLe`, et c'est tout l'intérêt.**
`modifieeLe` suit chaque enregistrement — c'est ce qui classe la banque par
récence. Mais l'écran du commercial annonce « mise à jour le… » *à côté de
l'explication* : si une correction de virgule faisait avancer cette date-là, elle
n'apprendrait plus rien. Elle n'est donc écrite que lorsque le texte diffère
réellement — comparaison insensible aux espaces de bord et aux espaces répétés —
et **les règles le vérifient** : une écriture qui ferait avancer la date sans
toucher au texte est refusée.

### Validation

Pour les QCM à réponses multiples, l'ensemble sélectionné doit correspondre exactement à l'ensemble attendu. Une réponse partielle est fausse, et l'interface montre ce qui avait été trouvé et ce qui manquait. L'explication s'affiche systématiquement, y compris en cas de bonne réponse.

---

## 6. Intégration Airtable

**Périmètre : le référentiel des formations et des sujets, et l'annuaire des commerciaux actifs. Lecture seule.**

Le jeton doit être créé avec les seuls scopes `data.records:read` et `schema.bases:read`, restreint à la seule base Médéré (`app3GnMOzJn7VHMji`), qui porte les tables Formations, Sujets et Commerciaux. Ainsi configuré, il n'a pas la capacité d'écrire — la protection est structurelle, pas comportementale.

Deux points à connaître : les jetons Airtable n'expirent pas, et le nom du jeton apparaît dans l'historique de révision des enregistrements. Le nommer explicitement, par exemple « quiz-commerciaux — lecture seule ».

`docs/airtable-formations.md` fait foi sur le modèle et sur les identifiants. Il est relevé du schéma de la base, pas déduit.

### Lecture par identifiants

Tous les appels passent `returnFieldsByFieldId=true` et lisent les champs par leur identifiant `fld...`. Un nom de champ se renomme d'un clic dans Airtable ; l'identifiant est immuable. Les identifiants sont rassemblés dans `src/lib/airtable/contrat.ts`, et un test vérifie qu'un enregistrement indexé par noms de champs ne produit rien d'exploitable — la lecture par nom ne peut pas réapparaître par mégarde.

### Lecture seule, vérifiée

Le module d'accès n'expose aucune fonction d'écriture, et la méthode HTTP `GET` y est écrite en dur plutôt que passée en paramètre. Trois tests lisent le code source de `src/lib/airtable/` et échouent si un verbe d'écriture, une méthode autre que `GET` ou une fonction au nom évocateur y apparaissent. Ce n'est pas une preuve — on contourne toujours un test de ce genre — mais l'infraction devient visible en revue au lieu d'être silencieuse.

### Validation de forme dans le code

La synchronisation écrit avec le SDK Admin, qui n'est pas soumis aux règles de sécurité. Les contraintes de forme des `formations` sont donc réécrites dans `src/lib/airtable/conversion.ts`, avec les mêmes plafonds que les règles — les valeurs sont rassemblées dans une constante `PLAFONDS` qui doit être tenue à l'identique des deux côtés.

Une formation invalide est **rejetée, comptée et détaillée** dans le compte rendu, jamais écrite en silence, et jamais au prix des autres : un enregistrement en défaut n'empêche pas les suivants d'être synchronisés. Un test croisé écrit dans l'émulateur une formation acceptée par la conversion et vérifie que les règles l'acceptent aussi : les deux validations disent la même chose, et le jour où elles divergeront, il échouera.

### Statut et désactivation

La sélection « Statut de la formation » n'offre que deux valeurs, relevées au schéma : « Active » et « Suspendue ». **Une formation est active si, et seulement si, son statut vaut « Active ».** Tout le reste — « Suspendue », case vide, valeur inconnue — donne `actif: false`.

C'est une liste blanche, et c'est délibéré : proposer aux commerciaux une formation dont personne n'a dit qu'elle était proposable coûte plus cher qu'en masquer une par excès de prudence. Une formation masquée se remarque et se corrige ; une formation vendue à tort, non.

Les cas anormaux sont comptés séparément dans le compte rendu, parce qu'ils appellent des gestes différents. `statutsInconnus` liste les valeurs qu'on ne sait pas lire — une option ajoutée dans Airtable après notre relevé, à arbitrer ici. `statutsAbsents` liste les identifiants des formations dont la case est vide — un oubli de saisie, à corriger là-bas. Aucun des deux ne change le comportement, qui est le même dans tous les cas : la formation est inactive. Ils existent pour que la cause se voie, puisque désormais une case oubliée suffit à retirer une formation du catalogue. C'est du diagnostic, pas de l'affichage.

### Normalisation de l'adresse Webflow

Une adresse saisie sans protocole — `www.medere.fr/formation/...` — n'est pas un lien : le navigateur la traite comme un chemin relatif. La synchronisation préfixe `https://` quand le protocole manque ; une adresse vide reste vide, une adresse qui porte déjà un protocole n'est pas touchée.

La correction est faite une fois, sur ce qu'on stocke, plutôt que répétée dans chaque écran qui affiche un lien — où l'un d'eux finirait par l'oublier. **Airtable n'est pas modifié** : on normalise ce que l'on stocke, pas la source.

Le plafond de 500 caractères porte sur l'adresse telle qu'elle sera écrite, protocole compris : c'est cette valeur-là que les règles vérifieront.

En revanche, `dureeTotale` est stockée brute — `"7"`, `"11"`. L'unité est une décision d'affichage, elle n'a rien à faire dans les données.

Création des nouvelles, mise à jour des existantes par `airtableId`, passage à `actif: false` pour celles qui ont disparu de la réponse. **Jamais de suppression**, pour ne pas casser les questions rattachées. L'écriture est complète et non fusionnée : le document reflète exactement Airtable, sans champ résiduel d'une version précédente du modèle.

### La formation transverse : « DPC et réglementation »

Certaines questions ne relèvent d'aucune formation du catalogue — l'obligation triennale, le forfait ANDPC, le RPPS — et servent pourtant à tous les commerciaux. Plutôt que de rendre `formationIds` facultatif, ce qui aurait obligé seize modules à décider quoi faire d'une question sans formation, elles se rattachent à un document réservé : `formations/transverse-dpc`, marqué `transverse: true`.

- **Il ne vient pas d'Airtable**, qui reste en lecture seule. `npm run formations:transverse -- --faire` le crée, et le réécrit à l'identique autant de fois qu'on le lance. C'est aussi le geste à refaire si la base est un jour vidée : contrairement au reste de `formations`, il ne se reconstruit pas par synchronisation.
- **La synchronisation ne le désactive pas.** Sans exemption, il aurait « disparu d'Airtable » à chaque passage. `formationsADesactiver` et `formationsDuMiroir` l'écartent de la désactivation et du garde-fou. Vérifié sur la base réelle : avec l'ancien code, une synchronisation le désactivait ; avec le nouveau, elle n'y touche pas.
- **Un écran qui ne montre qu'une formation prend la première formation vendue**, et la transverse seulement quand elle est seule : `formationPrincipale`. C'est une règle, pas une convention d'ordre dans `formationIds` — un ordre à maintenir à l'enregistrement se casserait à la première modification faite sans le savoir.
- **Récompenses.** Elle compte pour « Toutes les formations au-dessus de 80 % », qui mesure une couverture : ne pas maîtriser les règles du DPC est un trou réel. Elle ne compte pas pour « Une formation entièrement maîtrisée », qui récompense de savoir vendre quelque chose.
- **Sa forme est provisoire.** Les sept formes du jeu sont toutes portées par au moins une formation active ; la transverse prend `forme-5-FECA45` — la forme 5, qu'une seule formation active porte, déclinée en jaune. À trancher par le design.
- Les règles Firestore décrivent le modèle d'une formation synchronisée et ne connaissent pas le champ `transverse`. Elles ne gênent rien — le document est écrit par le SDK Admin, et aucun écran n'écrit dans `formations` —, mais une retouche manuelle de ce document depuis un client serait refusée.

### Déclenchement

| Appelant | Méthode | Authentification |
|---|---|---|
| Tâche planifiée Vercel, une fois par jour à 8 h UTC | `GET /api/airtable/sync` | `Authorization: Bearer <CRON_SECRET>` |
| Bouton du back-office, à la demande | `POST /api/airtable/sync` | session administrateur, custom claim vérifié côté serveur |

La planification est déclarée dans `vercel.json`. Vercel pose lui-même l'en-tête d'autorisation dès que `CRON_SECRET` existe côté projet ; sans en-tête valide, la route répond 401. Cette route écrit dans Firestore : elle n'est jamais accessible anonymement.

**Ce que fait la tâche de 8 h.** Depuis le 26 novembre 2026, le `GET` enchaîne, dans cet ordre : la synchronisation des formations, celle de l'annuaire des commerciaux, la planification des rappels de questionnaires dus (`planifierRappels`), celle des rapports d'état à la qualité (`planifierRapports`, qui ne fait rien hors du lundi de Paris), la relance Slack des commerciaux qui n'ont pas joué (`envoyerRelances`, qui ne fait rien hors du mardi de Paris, ni hors de la production), puis la reprise de la file des mails (`reprendreEnvois`), de sorte qu'un rappel ou un rapport planifié part dans la même exécution. C'est **toujours un seul cron**. La réponse porte `rappels`, `rapports`, `relance` et `envois`, chacun avec son rapport ou son `erreur` : une panne de l'un n'arrête pas les autres (`src/app/api/airtable/sync/route.ts`). Le `POST` du bouton du back-office ne fait que les deux synchronisations : il ne planifie rien, ne relance personne, et sa réponse ne porte ni `rappels`, ni `rapports`, ni `relance`, ni `envois`.

**Pourquoi une seule fois par jour.** Le plan Vercel de l'équipe est Hobby, qui limite les tâches planifiées à une exécution quotidienne : une expression plus fréquente est refusée au déploiement, pas à l'exécution. Le `0 */6 * * *` d'origine faisait donc échouer le déploiement entier.

**Pourquoi 8 h UTC.** Le cron est passé de `0 4 * * *` à `0 8 * * *` le 26 novembre 2026 (conception, §13.7). Trois raisons. Un rappel à 4 h arrivait sous la pile de la nuit. La synchronisation n'a besoin que d'un passage par jour : l'heure ne la contraint plus. Et il n'y a toujours qu'un cron : les rappels, les rapports d'état et la reprise de la file des mails montent sur le même. Hobby n'assure pas l'heure exacte : la précision est horaire, une tâche déclarée à 8 h part quelque part entre 8 h 00 et 8 h 59 UTC. Paris étant à UTC+1 l'hiver et UTC+2 l'été, cela donne **9 h à 10 h l'hiver et 10 h à 11 h l'été**. Ce que le choix coûte : l'argument de 4 h, une synchronisation passée avant l'arrivée de l'équipe, ne tient plus. Elle part maintenant en pleine matinée, pendant que Noémie peut avoir le back-office ouvert ; le bouton manuel, lui, passait déjà en journée.

**`vercel.json` ne peut pas dire pourquoi il porte cet horaire.** JSON n'a pas de commentaire, et Vercel refuse au déploiement toute clé qu'il ne connaît pas : ni `"//"`, ni champ de note. Le fichier ne porte donc que `crons`, et chaque cron que `path` et `schedule`. L'explication vit ailleurs : dans le commentaire de la route (`src/app/api/airtable/sync/route.ts`), et dans `tests/configuration/vercel.test.ts`, qui exige trois choses : un seul cron, `{ path: '/api/airtable/sync', schedule: '0 8 * * *' }` ; aucune clé de premier niveau autre que `crons` ; aucune clé de cron autre que `path` et `schedule`. Ses messages d'échec disent l'heure de Paris et le refus de Vercel : changer l'horaire, c'est d'abord changer ce test, et lire ce paragraphe.

**Ce qu'un passage en Pro rendrait possible.** Le plan Pro autorise une exécution par minute et une précision à la minute. Revenir à `0 */6 * * *` y serait immédiat, et n'aurait de sens que si le référentiel se mettait à bouger plusieurs fois par jour — ce qui n'est pas le cas aujourd'hui. La décision se prendra sur ce constat, pas par principe.

**Le déclenchement manuel n'est pas concerné.** Le bouton de l'écran Formations appelle la route en `POST` avec la session administrateur : il ne passe pas par la planification, et reste disponible autant de fois qu'il le faut. C'est le recours quand une formation vient d'être corrigée dans Airtable et qu'on ne veut pas attendre le lendemain.

Le déclenchement manuel est refusé si une synchronisation a eu lieu il y a moins de cinq minutes, sauf demande explicite. Le référentiel ne change pas si vite, et un bouton se martèle. Aucune page n'appelle l'API Airtable : les écrans lisent `formations` et `sujets` dans Firestore, la connexion lit `annuaire/commerciaux`, et la synchronisation est le seul chemin vers Airtable.

### Compte rendu

Chaque exécution écrit `synchronisations/formations` : date, durée, nombre lu, créées, mises à jour, désactivées, rejetées avec leurs raisons, statuts inconnus rencontrés et identifiants des formations sans statut. Le document est lisible par l'administrateur, écrit par personne d'autre que le serveur. L'écran Formations le relit à chaque ouverture et en affiche les formations écartées, tant qu'elles ne sont pas corrigées dans Airtable ; la date de la dernière synchronisation, elle, n'est pas affichée. C'est là qu'on regarde quand une formation manque au catalogue.

---

## 7. Écrans

### Le système de design dans le code

Le design vient du projet Claude Design `6ed08356-56e4-4a06-ab31-037cb1ea59a1` ; `docs/design-imports.md` donne la correspondance page → lot et le tri écran par écran. **Un écran de maquette n'est pas une décision de produit** : on implémente ce qui est tranché dans le code, le reste attend.

Les jetons sont copiés à l'identique dans `src/styles/systeme.css` — couleurs, typographie, échelles, rayons, élévation, mouvement. On ne les ajuste pas ici : une valeur qui ne convient pas se corrige dans Claude Design puis se réimporte, sans quoi la maquette et le code divergent sans qu'on s'en aperçoive.

### Passer du back-office au parcours, et retour

Noémie écrit les explications qui s'affichent après chaque réponse. Sans les voir en situation, elle travaille à l'aveugle : l'application permet donc de traverser dans les deux sens. Le retour vers le back-office n'apparaît que pour un administrateur.

**Écart assumé avec les maquettes.** Aucune ne couvre ce passage. La forme retenue suit ce que font les outils qui séparent un mode auteur d'un mode lecteur — le passage se pose à côté de l'identité du produit, jamais dans la liste des sections, parce qu'une section est un endroit du même espace quand celle-ci change d'espace. Deux gestes, dans `src/composants/ds/Coquille.tsx` :

- **La marque nomme le contexte** — « Back-office » ou « Entraînement ». Elle affichait « Entraînement » partout, back-office compris. On ne sait pas qu'on peut passer ailleurs si l'on ne sait pas où l'on est.
- **Le passage est un contrôle bordé**, sous la marque, au-dessus des sections. Icône `eye` et « Voir le parcours » dans un sens, `pencil` et « Revenir au back-office » dans l'autre.

La première version lui donnait le fond `--surface-chip` : à l'écran, c'est exactement le traitement d'une entrée **active**, et le passage se lisait comme la section en cours. D'où la bordure complète sur fond transparent — jamais un filet d'un seul côté. Tout est bâti sur les jetons et la géométrie des entrées existantes ; **à faire tomber dans le système si le design repasse.**

Une conséquence à connaître : la bascule est un `<Link>`, donc chaque écran du back-office précharge le parcours et réciproquement — une requête de 1,4 ko par écran, pour un administrateur seulement. C'est ce qui rend la traversée instantanée.

**Une seule divergence assumée, et elle est de plomberie.** Les deux jetons de famille typographique ne portent plus le nom des polices mais les variables produites par `next/font` :

```css
--font-display: var(--police-display, Georgia, serif);
--font-sans: var(--police-sans, -apple-system, 'Segoe UI', sans-serif);
```

Ce sont les mêmes deux polices, Aileron et DM Serif Text, avec les mêmes graisses. Ce qui change est la façon de les charger — nom de fichier haché, préchargement, métriques de repli ajustées —, pas le dessin. La seconde valeur du `var()` est la pile de repli si les classes du layout racine manquaient. Aucune couleur, aucune échelle, aucun rayon ne s'écarte de l'import.

Les primitives sont dans `src/composants/ds/` : bouton, carte, champ, zone de texte, sélecteur, onglets, étiquettes, jeu d'icônes, états vides / chargement / erreur. Rembourrages, rayons et états sont ceux du bundle du système, pas des approximations. Les sept formes de la marque sont dans `public/formes/`, déjà teintées : le repère d'une formation est sa forme, jamais une puce colorée.

### Le registre des questionnaires

Les questionnaires (maquettes 9 et 10) ont un registre à eux : **aucune gamification, la justesse en teal, jamais de vert de victoire ni de rouge d'échec** — le rouge reste aux pannes techniques. Ce registre ne touche pas le quiz commercial : `OptionReponse`, `EtiquetteStatut`, `Onglets` et `Coquille` ne changent pas de rendu.

**Primitives partagées par le salarié et l'espace qualité** (tâche 2) :

- dans `src/composants/questionnaires/` : `EtiquetteQuestionnaire` (des tons, jamais des états), `OptionQuestionnaire` (passation et correction), `TuilesVraiFaux` (les libellés de la question, quels qu'ils soient), `BarreSeuil`, `RenduPlan` ;
- dans `src/composants/ds/`, parce qu'elles ne sont pas propres aux questionnaires : `Dialogue` (le premier dialogue générique du dépôt), `ChoixSegmente` (un groupe de boutons radio, à ne pas confondre avec `Onglets`), `CaseACocher`, `Avis` (trois tons : erreur, neutre, info), `EtatEnregistrement`.

**La correspondance d'un état à son ton vit dans chaque espace**, jamais dans l'étiquette : « Réussi » est teal côté salarié et discret côté qualité, « Rattrapage attendu » sable côté salarié et neutre côté qualité (décision du 30 novembre 2026).

**Les deux couleurs des questionnaires attendent une décision.** Les maquettes emploient deux valeurs que le système ne publie pas : `#005A75`, le texte posé sur le teal pâle, et `#D6A41E` à 50 %, la bordure d'une question sans réponse au récapitulatif. Elles vivent **dans `src/composants/questionnaires/jetons.ts` et nulle part ailleurs**, en jetons nommés, jamais en valeur brute dans un composant. La question est posée à Claude Design avec la partie qualité : entrer au système, ou être remplacées. Le jour de la réponse, un seul fichier change.

**Hors périmètre, noté pour plus tard : les raccourcis clavier.** La maquette 9 posait « V » et « F » sous les tuiles d'un vrai ou faux. Ils sont retirés, comportement compris : un salarié passe ce questionnaire une fois par an, il n'apprendra pas un raccourci, et une touche affichée qui ne fait rien est pire qu'aucune. Si des raccourcis ont une valeur quelque part, c'est dans le quiz commercial, qui se joue chaque semaine.

### Les deux polices : d'où elles viennent, comment on les prépare

Aileron et DM Serif Text sont fournies par le système de design **en `.ttf`**, qui est un format d'installation système, pas un format de livraison web. Le dépôt garde les deux états, et ils ne se confondent pas :

| Dossier | Contenu | Servi ? |
|---|---|---|
| `polices-source/` | les six `.ttf` livrés par le design | non, jamais |
| `src/polices/` | les six `.woff2` sous-ensemblés, produits par le script | oui, via `next/font` |

**Refaire la conversion** — le jour où le design livre une face de plus, ou corrige un dessin :

```bash
py -m pip install fonttools brotli     # une seule fois
py scripts/convertir-polices.py
```

Le script sous-ensemble chaque face au latin de base, au latin-1 et à ce que la typographie française ajoute en propre (`œ`, `Œ`, `Ÿ`, guillemets courbes, tirets, points de suspension, euro), puis empaquette en woff2. Mesuré sur les six faces : **675 ko de `.ttf` deviennent 117 ko de `.woff2`, soit 83 % de moins.** Aileron seule passe de 149 ko à 18 ko — la police embarquait des alphabets grec et cyrillique dont l'application n'affiche pas un caractère.

Trois étapes, pas une : déposer le `.ttf` dans `polices-source/`, l'ajouter à `FACES` dans le script, le déclarer dans `src/styles/polices.ts`. Les `.woff2` produits sont versionnés — Vercel ne fait pas tourner Python, il sert ce que le dépôt contient.

**Le chargement passe par `next/font/local`** (`src/styles/polices.ts`), pas par des `@font-face` écrits à la main. Ce n'est pas un détail de style : `public/` est servi par Vercel avec `Cache-Control: public, max-age=0, must-revalidate`, quand `/_next/static` reçoit `immutable` pour un an. Tant que les polices étaient dans `public/`, un commercial qui revenait trois fois par semaine repayait 177 ko à chaque visite. `next/font` émet les fichiers sous un nom haché — donc cachables définitivement —, injecte le préchargement dans le `<head>`, pose `font-display: swap` et aligne les métriques de la police de repli sur la police finale, ce qui supprime le saut au moment du swap.

### Côté commercial

`/` accueil — maîtrise globale, étoiles, avancement par formation, deux actions. Une carte d'avancement rattachée à un sujet mène à la page de ce sujet. La section a sa recherche (nom et public), ses filtres (avancement et public) et ses pages de dix, tous dans l'URL ; le lien vers un sujet les emporte dans `?retour=`, et « Accueil » les rend. « Pas commencée », « en cours » et « maîtrisée » se comptent sur les questions (`stadeDe`, `src/lib/serie/maitrise.ts`), jamais sur le pourcentage arrondi.
`/sujet/[id]` — la page d'un sujet (maquette 8) : maîtrise sur les questions de ses fiches, série restreinte au sujet (`/serie?sujet=`), présentation d'équipe, fiches du catalogue. Voir « La page d'un sujet » ci-dessous.
`/serie` — série en cours, une question à la fois, correction ; `?mode=rattrapage` pour les ratées, `?sujet=` pour la série d'un sujet, `?question=` pour retravailler une question.
`/a-revoir` — questions à retravailler, vingt par page, avec une recherche sur l'énoncé et la formation, visible aussi sur téléphone.
`/recompenses` — récompenses et podium de régularité (écran 04b).
`/session` — vue participant de la séance du jeudi (écran 10a).
`/rejoindre` — l'adresse dictée à la salle, qui renvoie sur `/session`.

### La page d'un sujet

Un sujet regroupe les fiches d'un même thème — formats, modalités et publics différents. **L'avancement de l'accueil reste par formation**, c'est ce que les états mesurent ; seule la page de destination regroupe. Le modèle, la synchronisation et les faits qui ont fixé la page sont dans `docs/airtable-formations.md`.

- **Ce qu'elle montre.** La maîtrise sur l'ensemble, sans doublon, des questions servies rattachées aux fiches du sujet (`maitriseDuSujet`, `src/lib/sujets/sujet.ts`) ; la série du sujet ; la présentation d'équipe ; les fiches du catalogue. L'en-tête porte l'union des publics et la forme de la première fiche par ordre d'identifiant — arbitraire, mais déterministe.
- **Ce qui s'écarte de la maquette, validé par Déthié le 5 octobre 2026.** La maquette dessine une carte par format ; le catalogue range souvent plusieurs fiches sous un même format. La carte garde le dessin et porte en plus le titre, la modalité, le public et la durée, et le numéro d'action DPC quand il est le seul discriminant. « Hybride », que la maquette ne dessine pas, prend l'icône `layers` du jeu existant.
- **La série d'un sujet** est le tirage habituel, restreint aux questions du sujet (`/serie?sujet=`). Un sujet de six questions donne une série de six : elle vaut ce qu'elle pèse sur dix et compte un jour d'assiduité, exactement comme le rattrapage.
- **Un sujet sans question n'a pas d'écran.** L'accueil écarte les formations sans question, donc ne mène qu'à des sujets qui en ont. Arrivé par une adresse directe, on voit la page sans bouton de série ni maîtrise.
- **Rendue au serveur, sans script propre.** Le sujet, ses fiches, ses seules questions (par `array-contains-any`, pas le référentiel entier) et la présentation partent avec le HTML. La présentation est fermée au navigateur par les règles : seul le back-office la lit en direct.
- **Les lignes de l'accueil sont des liens sans préchargement à l'affichage.** Une vingtaine de lignes dans le champ feraient une vingtaine de requêtes à chaque ouverture de l'écran le plus visité ; on précharge au premier signe d'intention (`useIntentionDeNavigation`).
- **La saisie du lien, au back-office, n'est pas dans la maquette 11.** Elle est construite avec les primitives du système — champ, bouton, méta —, au pied de la carte de chaque fiche, et dit que le lien vaut pour toutes les fiches du sujet. L'auteur n'est pas saisi : c'est le nom du jeton, et les règles le vérifient.

**Mesuré le 5 octobre 2026**, sur le build de production local (`next start`), session administrateur, avec douze questions de recette créées puis supprimées. Le serveur local lit Firestore à distance : les valeurs absolues ne se comparent pas à la production, les écarts entre écrans si.

| Écran | Poids local au premier chargement, document compris | Requêtes locales |
|---|---:|---:|
| Accueil | 543 ko | 42 |
| Page d'un sujet | 515 ko | 38 |
| Série d'un sujet | 509 ko | 25 |
| Série ordinaire | 509 ko | 25 |

La série d'un sujet pèse exactement la série ordinaire. Chaque écran charge en plus des ressources tierces (App Check, Firebase) qui déclarent environ 348 ko. La comparaison au lot précédent par manifeste de route n'a pas été faite : elle demande de construire `main` à part.

**Du clic sur une ligne de l'accueil au titre du sujet**, médianes de trois mesures, page hydratée, chaque essai dans un document neuf :

| Geste | Clic → réaction | Clic → titre |
|---|---:|---:|
| Souris, survol 150 ms avant le clic | 15 ms | 475 ms |
| Souris, survol 400 ms avant | 13 ms | 375 ms |
| Doigt, contact 100 ms avant | 14 ms | 386 ms |
| Aucun signe d'intention | 25 ms | 365 ms |

Le clic n'est jamais figé une fois la page hydratée. **Le préchargement par intention coûte une requête d'arborescence partagée (213 octets) et une par sujet (environ 1,26 ko)** : survoler trois lignes de trois sujets, puis revenir sur la première, fait quatre requêtes et 4,0 ko ; le retour ne coûte rien. Rien ne part à l'affichage de l'accueil.

**Un piège de mesure, à ne pas refaire.** Un premier chiffre de 449 ms de clic figé venait d'un clic scripté **avant l'hydratation**, dans un onglet en arrière-plan où Chrome la retarde : la ligne n'était encore que du HTML, et le clic une navigation complète. Mesuré dans un cadre visible, l'accueil hydrate ses lignes entre 0,6 et 1,1 s après le chargement. Et un `mouseover` synthétique ne déclenche pas l'`onMouseEnter` de React : la mesure du survol appelle le gestionnaire que React a posé, comme le fait un vrai survol.

### Candidat : l'erreur d'hydratation de la série (React #418)

Relevée le 5 octobre 2026 pendant la recette de la page d'un sujet, **non corrigée** : elle précède ce lot et touche la série ordinaire comme celle d'un sujet. `Serie` tire sa graine au hasard dans un état initial (`useState(graineNeuve)`) : une fois au rendu serveur, une fois au navigateur. Les deux tirages diffèrent, le texte de la première question aussi, et React signale l'écart — le journal des pannes du navigateur l'a reçu deux fois (`[globale] … Minified React error #418`).

Elle était invisible tant que la base ne servait aucune question : les deux rendus affichaient le même état vide. Elle reviendra dès la première question publiée. Piste, à éprouver : semer la graine côté serveur et la passer au composant, ou ne tirer qu'après le montage.

### Le back-office (`ADMIN_EMAILS`)

`/admin` — renvoie sur la banque.
`/admin/questions` — banque filtrable par formation, type et statut, avec recherche sur l'énoncé, vingt questions par page. Les cases cochées ouvrent les actions groupées : publier, marquer à relire, repasser en brouillon, supprimer.
`/admin/questions/[id]` — éditeur adapté aux trois types. Le champ contexte n'apparaît que pour les mises en situation. L'explication est obligatoire : la validation refuse un enregistrement sans elle.
`/admin/import` — **la fonction la plus importante du back-office.** Les questions sont produites en lot avec une IA, elles ne seront jamais saisies une par une. Collage de tableur ou CSV, prévisualisation ligne par ligne avec erreurs localisées, correction dans la prévisualisation, import. **Tout arrive publié**, donc visible des commerciaux aussitôt, et l'écran le dit avant le clic (décision du 31 décembre 2026 ; auparavant, tout arrivait en brouillon). La relecture se fait dans la prévisualisation. Une question ajoutée à la main est publiée par défaut elle aussi ; une copie faite par « Dupliquer » reste en brouillon. Un import partiellement invalide importe les lignes correctes et détaille les autres, il n'échoue pas en bloc.
`/admin/formations` — le catalogue synchronisé, la maîtrise d'équipe par formation, le bouton « Synchroniser » et l'annuaire des commerciaux. Vingt formations par page, recherche par nom, numéro d'action ou public.
`/admin/statistiques` — questions classées par taux d'échec, calculé sur les états des commerciaux suivis et rendu en totaux sans nom, et le bloc « Maîtrise par commercial ». Vingt questions par page, recherche dans l'onglet ouvert sur l'énoncé, l'angle et la formation.
`/admin/statistiques/commerciaux/[uid]` — le suivi d'un commercial, formation par formation et question par question, vingt par page, avec une recherche sur l'énoncé et la formation.
`/admin/statistiques/[questionId]` — une question et ses résultats : répartition anonyme des réponses, liste « Par commercial ».
Ces trois derniers écrans sont les seuls nominatifs, réservés à `ADMIN_EMAILS` (décision du 30 septembre 2026).
`/admin/session` — séances prêtes et passées ; `/admin/session/composer` — composer une séance, vingt questions par page (« Tout prendre » retient la formation entière sous les filtres en cours, toutes pages confondues) ; `/admin/session/[id]` — le détail d'une séance passée.
`/animer` — l'écran projeté de l'animatrice, hors de la coquille du back-office.

Les routes `/admin` et `/animer` sont protégées côté serveur par le custom claim `admin`, pas par une redirection côté client.

### Session du jeudi

`/animer` — vue animatrice, projetée. `/session` — vue participant, sur son propre appareil.

**Contrainte hybride.** Une partie des participants est en visioconférence et voit l'écran partagé avec plusieurs secondes de retard. La question est poussée sur l'appareil de chacun par un écouteur Firestore temps réel. Ne jamais dépendre de la projection. **Le chronomètre suit la même règle** : la session porte `questionOuverteLe`, un instant, et non une durée démarrée à l'arrivée — sinon un retardataire aurait plus de temps que les autres. Il cadence, il ne ferme pas : ce qui ferme le vote est la révélation, vérifiée côté serveur.

**L'écran d'animation vit hors de la coquille du back-office.** Il est projeté sur un mur : une barre latérale y prendrait 232 pixels pour afficher des liens que personne ne cliquera. Les tailles y viennent de la distance de lecture — question jusqu'à 56 px, options jusqu'à 26 px — et non de l'échelle typographique. La scène est un composant qui ne reçoit que ses données (`SceneProjetee`) : un écran qu'on ne peut vérifier qu'en séance réelle est un écran qu'on ne vérifie jamais.

**Trois situations traitées explicitement, parce qu'elles arrivent.**

| | Ce qui se passe |
|---|---|
| Un participant arrive au milieu | L'écouteur lui donne l'état courant, sans rattrapage. Si la réponse est déjà révélée, il voit la correction et **ne peut pas voter** — les règles le refusent. |
| L'animatrice ferme son onglet | Rien. Tout l'état vit dans Firestore ; elle retrouve sa séance en rouvrant, à la question près. C'est ce qui interdit de garder le compteur de réponses dans son navigateur. |
| Un participant perd la connexion | `onSnapshot` reconnecte seul. `fromCache` sert à l'annoncer plutôt qu'à afficher une question périmée en silence. Une réponse partie hors ligne est rejouée — et refusée si la révélation a eu lieu entretemps, ce que l'écran dit. |

**Deux séances vivantes en même temps restent possibles : les règles ne l'empêchent pas, seul le lancement les refuse** (voir plus bas). Une séance reste `encours` ou `pause` tant que personne ne la termine : une séance oubliée en pause la semaine d'avant est toujours vivante le jeudi suivant. Il n'existe ni expiration, ni limite à une séance ouverte par animatrice, ni ménage automatique.

Trois lectures en dépendaient et prenaient **la première trouvée** — c'est-à-dire, chez Firestore, la première par identifiant de document, ce qui n'a aucun rapport avec ce que Noémie veut animer :

| | Ce qu'elle choisissait | Ce qu'elle choisit |
|---|---|---|
| `maSessionEnCours` — `/animer` | la première par identifiant | **la plus récemment lancée** |
| `seanceOuverte` — bandeau d'accueil et annonce de l'écran d'accès | la première par identifiant | **la plus récemment lancée** |
| `chercherSessionParCode` — entrée par le code | la première par identifiant | **la plus récemment lancée**, à code égal |

Toutes trois passent désormais par `laPlusRecemmentLancee`, qui trie sur `ouverteLe`. **Cette date est posée au lancement et nulle part ailleurs** : reprendre après une pause ne la touche pas, et c'est voulu — une séance reprise n'est pas une séance neuve. `prochaineSeance`, qui ne regarde que des séances en attente, trie sur `creeeLe` : une séance préparée n'a pas encore de date de lancement.

**La coexistence est désormais refusée au lancement.** Décision prise : on refuse, on nomme la séance qui bloque, et on met les deux issues à portée — plutôt que de clore la précédente automatiquement, ce qui emporterait son classement sans que personne ne l'ait demandé. Le refus vaut sur les deux chemins d'ouverture, « Lancer » depuis la liste et « Préparer et lancer » depuis le compositeur, et il est **vérifié au moment du clic** : une composition dure dix minutes, et la séance d'à côté peut s'ouvrir entretemps.

**Ce n'est pas une garantie, c'est un garde-fou, et la distinction compte.** Les règles ne peuvent pas interdire deux séances vivantes : il faudrait qu'une règle interroge une collection, ce que Firestore ne permet pas. Un client modifié passerait outre, et une écriture du SDK Admin aussi. Ce qui est tenu, c'est le geste ordinaire — et le tri ci-dessus reste la réponse au cas où deux séances coexistent malgré tout.

**Et l'on clôt une séance depuis la liste.** Arrêter obligeait à ouvrir l'écran d'animation, c'est-à-dire à projeter la séance qu'on voulait fermer. Chaque séance vivante porte maintenant son panneau `ArreterSeance` — le même composant, avec ses deux issues et leurs conséquences écrites — dans la liste des séances collectives. C'est là que Noémie constate le problème, c'est là qu'elle le règle.

**Le compteur de réponses est tenu par une Cloud Function.** Un participant ne peut pas compter lui-même — il ne lit pas les réponses des autres, et c'est voulu. Le faire écrire par l'animatrice l'aurait lié à son onglet. Le déclencheur `compterReponseSession` incrémente `repondants` sur la séance, et rien d'autre. La réponse entre dans la progression et dans les taux d'échec par son double sous `users/{uid}/reponses` et l'état qui l'accompagne, pas par ici.

### Classement de séance et prix

**Le tableau meurt avec la séance, le trophée reste.**

- **Le classement** est nominatif, il vit sous `sessions/{id}/classement/final`, et **seuls ceux qui étaient là le lisent** : les règles exigent un marqueur de présence, créable uniquement pendant la séance. On ne s'inscrit pas après coup pour lire le tableau.
- **Le prix** vit sous `users/{uid}/prix/{sessionId}`, privé à son porteur, et s'affiche sur l'accueil à côté des étoiles. Les étoiles disent l'assiduité, les prix disent les jeudis.

**Aux points, et rien d'autre.** Premier, Diamant ; deuxième, Or ; troisième, Argent ; sans condition de score — dans une finale de cent mètres, le premier prend l'or même s'il court en seize secondes. À égalité, la vitesse départage : on somme les instants de réponse. Le quatrième et les suivants n'ont pas de distinction, et **personne ne le sait** — mais chacun retrouve son rang dans son historique.

**Aucun client n'écrit ces documents**, pas même leur propriétaire : `allow write: if false`. Seule la Cloud Function `classerSessionTerminee` écrit, à partir des réponses. Un prix qu'on peut s'attribuer ne vaut rien. Rien du classement n'entre dans les statistiques : elles disent quelles questions font trébucher l'équipe, jamais qui a gagné.

**Le nom d'affichage** se choisit au moment de rejoindre, pas dans un écran de réglages — personne n'ouvrirait un réglage avant le jeudi. Il est prérempli avec le choix de la fois précédente, borné à 32 caractères parce qu'il s'affiche sur un mur, et c'est **le participant lui-même qui le publie** : sans cela l'animatrice ne pourrait pas nommer les votes, `users/{uid}` lui étant fermé sans exception.

---

## 8. Lots de développement

Un lot, une branche, une PR, une validation. On ne passe pas au suivant sans que le précédent tourne.

### Ce qui est en production, livraison par livraison

Vercel déploie `main` en production (`docs/mise-en-service.md`, prérequis).
Cette liste est l'historique de `main`, relevé le 25 novembre 2026 par
`git log --first-parent main` : une ligne par fusion, ou par commit posé
directement sur `main`, avec ce que git en dit. La mise en service auprès des
commerciaux date du 5 octobre 2026.

| Date | Livraison | Ce qu'elle a mis dans `main` |
|---|---|---|
| 2026-09-01 | commits directs `1935a43`, `294246f` | Documentation du projet et règles Claude Code ; `.gitignore`, `.env.example`, `.gitattributes` |
| 2026-09-02 | PR #1 · `lot-1-fondations` | Fondations : authentification et règles de sécurité, App Check, index, sauvegardes |
| 2026-09-02 | PR #2 · `lot-2-airtable` | Synchronisation Airtable en lecture seule ; champs source facultatifs, principe d'indépendance aux fiches |
| 2026-09-03 | PR #3 · `lot-2-airtable` | Statut des formations en liste blanche : seule « Active » rend une formation active |
| 2026-09-03 | fusion sans PR de `lot-2-airtable` (`153d86b`) | Table des matières des imports de design, tri par lot |
| 2026-09-07 | PR #4 · `lot-3-back-office` | Modèle et validation des questions ; système de design, banque de questions, éditeur, formations ; messages de connexion et de lecture, vérification des règles publiées, détail des écarts de synchronisation |
| 2026-09-08 | PR #5 · `lot-4-import` | Import en masse, prévisualisation et correction sur place, import xlsx, pagination et tri ; coquille repliable, affichage à 375 px, avertissements de doublons et de difficulté |
| 2026-09-08 | PR #6 · `lot-5-parcours` | Parcours commercial : série, correction, questions à revoir |
| 2026-09-09 | PR #7 · `lot-6-statistiques` | Agrégation anonyme et écran des statistiques ; filtres et pagination côté serveur, 22 index ; référentiel rendu au serveur ; synchronisation quotidienne à 4 h UTC (8 h UTC depuis le 26 novembre 2026, section 6) ; `functions/` exclu du build Next, typecheck séparé |
| 2026-09-09 | commits directs `968b62e`, `c7c345f`, `bd348fc`, `610fa89` | Node 22 et `engine-strict`, sondes au démarrage, `firebase-admin` 13 : la correction du 500 de production |
| 2026-09-09 | PR #8 · `performance-chargement` | Polices woff2, Firestore différé, préconnexion, navigation préchargée |
| 2026-09-10 | commit direct `8ce98a7` | Acquis de performance, règle de méthode |
| 2026-09-10 | PR #9 · `bascule-de-contexte` | Bascule entre parcours et back-office, administrateurs exclus de l'agrégat, entrées inertes retirées |
| 2026-09-10 | PR #10 · `fonction-jose-cjs` | `functions/` aligné sur `firebase-admin` 13.10.0 |
| 2026-09-10 | commit direct `ce2950d` | Séquence de mise en service de l'agrégation |
| 2026-09-15 | PR #11 · `lot-7-session` | Séance collective, classement et prix ; écran projeté, arrêt de séance, composition, avatars, historique, bilan anonyme ; chronomètre verrouillé par les règles ; script de déploiement des fonctions |
| 2026-09-16 | PR #12 · `lot-8-finition` | Intégration continue, tests des fonctions, script de nettoyage, écrans d'erreur ; étiquette du nombre de réponses, titres en `h2` |
| 2026-09-22 | PR #13 · `lots-9-13-seances-et-performance` | Lots 9 à 13 : séances collectives, accueil enrichi, performance ; périmètre `--orphelins` du nettoyage, contrôle de cohérence des prix |
| 2026-09-22 au 25 | commits directs `031d328` à `a6e2de8` (sept) | Tiroir de navigation corrigé, marque « Quiz Médéré » ; textes reformulés, suppression de question ; question indisponible en séance ; bandeau hors ligne, périmètre `--references` ; appel à la porte, verrou pendant la séance ; refus d'une seconde séance, clôture depuis la liste ; écran des récompenses, podium de régularité |
| 2026-10-01 | PR #14 · `lot-suivi-individuel` | Suivi individuel par commercial, écran d'une question ; formation transverse ; modèle d'import téléchargeable, colonnes Angle et argumentaire ; refus des valeurs à deux lectures à l'import |
| 2026-10-01 | PR #15 · `lot-taux-depuis-etats` | Taux d'échec calculés sur les états, failles d'écriture fermées, séquence de mise en service |
| 2026-10-01 | PR #16 · `lot-textes-base-vide` | Textes des états vides et du premier jour |
| 2026-10-05 | PR #17 · `doc-sujets-airtable` | Documentation Airtable des sujets, identifiants, options de bloc ; test de la forme « Bloc 1 » |
| 2026-10-05 | PR #18 · `test-horodatage-emulateur` | Attente avant la seconde réponse, piège de l'émulateur documenté ; journal des pannes : crédit refusé distingué, fenêtre glissante par origine |
| 2026-10-05 | PR #19 · `page-sujet` | Page d'un sujet, synchronisation des sujets, lien de présentation |
| 2026-10-05 | PR #20 · `page-sujet-mobile` | Page d'un sujet conforme à la maquette aux trois largeurs |
| 2026-10-05 | PR #21 · `table-rase-sujets` | La table rase garde la collection `sujets` |
| 2026-10-05 | PR #22 · `table-rase-presentations` | README : ce que la table rase emporte des présentations |

Rien n'est entré dans `main` entre le 5 octobre et le 25 novembre 2026. La
phase 1 du lot questionnaires — trois claims, annuaire des commerciaux (voir
« Décision du 25 novembre 2026 ») — n'y est pas encore.

### La vérification en intégration continue

`.github/workflows/verification.yml` rejoue `lint`, `typecheck`, `build`, le
build de `functions/` et les deux jeux de tests sur chaque poussée, dans un
environnement neuf : dépendances installées par `npm ci` depuis les fichiers de
verrouillage, racine **et** `functions/`.

**Deux points étaient laissés à trancher. Les voici tranchés.**

**Quels secrets exposer : aucun.** Le build échoue sans les variables
d'environnement — il valide la configuration en collectant les données de page
— mais il ne s'en sert que pour la valider : aucune requête ne part vers
Firebase, Airtable ou reCAPTCHA pendant `next build`. Vérifié en retirant
`.env.local` et en ne fournissant que des valeurs factices : le build passe ; en
en retirant une, il échoue en nommant la variable. Le workflow porte donc des
valeurs visiblement fausses, écrites en clair. Un secret exposé à un workflow
est lisible par toute action tierce qu'on y ajouterait un jour, et une
vérification qui ne peut rien exfiltrer est une vérification qu'on laisse
tourner sur chaque branche sans y penser.

Effet de bord utile : **le build devient un test du contrat d'environnement.**
Ajouter une variable exigée sans l'ajouter au workflow, à `.env.example` et à
Vercel rend la vérification rouge tout de suite, au lieu du premier chargement
en production.

**La vérification des règles publiées : dehors, et dans son propre workflow.**
Elle compare une branche à la production. Or une branche de lot qui modifie
`firestore.rules` en diffère légitimement — le déploiement vient après la
fusion. L'y mettre rendrait la vérification rouge pour une bonne raison, et une
vérification rouge pour une bonne raison finit par ne plus être lue. Elle exige
en outre un vrai secret, ce qui ferait perdre la propriété ci-dessus.

`.github/workflows/regles-publiees.yml` la fait donc tourner seule, sur `main`,
tous les jours à 06:00 UTC, plus à la demande. Trois secrets de dépôt à créer :
`FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`,
`FIREBASE_ADMIN_PRIVATE_KEY` — un compte de service en lecture seule, rôle
« Lecteur des règles Firebase ». Elle ne remplace pas `npm run regles:deploy`,
qui vérifie déjà après déploiement ; elle rattrape ce que ce geste ne voit pas :
un déploiement oublié, et une modification faite à la main dans la console.

### Les tests de bout en bout des Cloud Functions

`tests/fonctions/declencheurs.test.ts` — neuf tests, deux des trois
déclencheurs exercés comme en production (`classerSessionTerminee`,
`compterReponseSession`) : on écrit dans Firestore et on attend ce qui doit en
sortir. Le troisième, `publierPodiumRegularite`, n'y est pas : son calcul est
testé à part (`tests/session/podium.test.ts`), son déclenchement non. Les émulateurs Firestore, Auth et Functions tournent ensemble, le
module compilé de `functions/` est chargé, les vrais déclencheurs sont
enregistrés.

Ce qui manquait n'était pas le calcul — `classer`, `bilanDesReponses`,
`doitCompter` avaient leurs tests — mais **le déclenchement** et
**l'écriture**. Le bilan, en particulier, n'avait jamais tourné une seule fois,
ni en local ni en production.

**Coût mesuré : deux minutes**, dont treize secondes de démarrage à froid sur le
premier déclenchement. Trop pour `npm test`, qu'on relance vingt fois par heure.
D'où trois commandes :

```bash
npm test             # règles et dépôts, émulateur Firestore seul — 45 s
npm run test:fonctions   # deux déclencheurs sur trois, trois émulateurs — 2 min
npm run test:tout        # les deux, ce que fait l'intégration continue
```

Deux pièges rencontrés en les écrivant, tous deux consignés dans le code :

- **La découverte des fonctions expire au réglage par défaut.** Dix secondes ne
  suffisent pas ici, et le message est le préfixe fixe déjà connu — « User code
  failed to load. Cannot determine backend specification. »
  `scripts/tester-fonctions.mjs` desserre le délai, comme `fonctions:deploy`.
- **Une sonde qui ne se déclenche pas doit échouer, pas se taire.** La première
  version rendait « rien ne s'est déclenché » alors que le module n'avait pas
  chargé du tout : le même symptôme pour deux causes opposées. L'attente lève
  désormais, avec un message qui renvoie au journal de l'émulateur. Vérifié en
  cassant volontairement l'écriture du bilan : le jeu de tests devient rouge et
  dit lequel.

### Le nettoyage des données de recette

`npm run recette:nettoyer` (`scripts/nettoyer-recette.ts`) a servi une fois
pour de bon : **la table rase du 5 octobre 2026**, la dernière avant la mise en
service. Elle a vidé toutes les collections sauf les miroirs d'Airtable et
gardé les seuls comptes administrateur. **Le mode `--table-rase` a été retiré
le 25 novembre 2026** : la base porte depuis le 5 octobre les données réelles
des commerciaux, et un mode qui efface tout n'a plus sa place.

Essai à blanc par défaut : il liste ce qui partirait, groupé et reconnaissable
— adresses, codes de séance avec leur statut, énoncés —, et ne touche à rien.
Deux barrières pour exécuter un périmètre qui s'exécute encore :
`--confirmer=EFFACER`, puis la saisie du nom du projet à la main, après avoir lu
la liste. Firestore n'a pas de corbeille.

Périmètres séparés : `--progression`, `--seances`, `--synchros`,
`--orphelins`, `--references`, et `--questions=toutes` ou
`--questions=<id>,<id>`. **Seuls les périmètres nommés sont actifs.** Il n'y a
plus de « tous par défaut » : sans aucun périmètre nommé, ou avec un argument
inconnu, le script refuse, affiche la liste des périmètres et n'ouvre pas la
base. `--questions=…` est un périmètre à part entière : seul, il n'active que
les questions, et `--confirmer=EFFACER` n'en choisit aucun. Il n'y a plus de
périmètre `--statistiques` : les taux se calculent sur les états.

**Trois périmètres sont en lecture seule depuis le 26 novembre 2026 :
`--progression`, `--seances` et `--questions=…`.** Ils ne font plus que l'essai à
blanc : on voit ce qu'ils effaceraient, et le code qui l'effaçait est retiré.
Joindre `--confirmer=EFFACER` à l'un d'eux **refuse toute la commande**, avant
d'ouvrir la base : rien n'est lu, rien n'est touché, code de sortie 1, et
aucun autre périmètre de la même commande ne s'exécute. **`--orphelins`,
`--references` et `--synchros` gardent leur mode d'exécution.** Le script ne
supprime donc plus aucune question, ne remet plus aucun compte à zéro et
n'efface plus aucune séance.

Ceux qui s'exécutent encore effacent ou modifient des données réelles : aucun ne
se lance en production sans décision de Déthié.

Ne sont pas touchés : `formations`, `sujets` et `annuaire`, les miroirs
d'Airtable, qui se reconstruisent par synchronisation — sauf la formation
transverse, qui se recrée par `npm run formations:transverse` —, et les comptes
Firebase Authentication avec leurs custom claims : les supprimer ferait perdre
le rôle administrateur, qui ne se réattribue pas tout seul.

**L'essai à blanc de `--progression` compte aussi l'assiduité, les récompenses et
le podium** (`classements/`). Ils étaient oubliés à l'origine : un commercial
serait arrivé avec la série de jours, les badges et le podium de la recette. Le
script ne les remet plus à zéro, depuis que ce périmètre est en lecture seule.

**`--orphelins`** efface les documents `users/` dont le compte Authentication
a disparu. **`--references` ne supprime aucune séance, il la recoud** : il
retire d'une séance les identifiants de questions effacées et recale
`indexCourant`. Il nomme, sans y toucher, les séances déjà jouées et celles
qui se retrouveraient sans question.

### Le préchargement après une déconnexion : le diagnostic était faux

Ce candidat annonçait que les requêtes de préchargement arrivant après une
déconnexion faisaient lever une `ErreurAcces` écrite dans les journaux Vercel.
**Reproduit sur le build de production, ce n'est pas ce qui se passe.** Une
requête de préchargement sans cookie reçoit un 307 et **n'écrit rien** : Next la
traite sans passer par `onRequestError`.

Ce qui écrivait, en revanche, et que personne n'avait vu : **chaque visite
anonyme de l'accueil et de la série**, préchargement ou non. `chargerReferentiel`
portait le commentaire « les dispositions rendent alors l'écran de connexion, et
cette lecture n'a pas lieu ». Elle a lieu : Next évalue la disposition et la page
du même segment en parallèle. La disposition décidait bien de rendre l'écran de
connexion, mais la page avait déjà démarré et pris l'`ErreurAcces` en pleine
figure — avec sa pile, sur l'écran le plus visité de l'outil, le premier qu'un
commercial voit.

Correction : les pages appellent `chargerReferentielSiConnecte`, qui rend `null`
quand personne n'est connecté. Le garde de `chargerReferentiel` reste et lève
toujours — il protège l'autre cas, celui d'une page qui servirait le catalogue à
un visiteur anonyme. S'il se déclenche désormais, c'est un vrai défaut.

Mesuré sur les huit écrans, sans cookie, avant et après : **quatre lignes
d'erreur pour six requêtes, puis zéro pour huit.**

### Les écrans de limite, qui n'existaient pas

Le dépôt ne portait ni `error.tsx`, ni `global-error.tsx`, ni `not-found.tsx`.
Une panne dans une page rendait donc l'écran par défaut de Next — en production,
« Application error: a server-side exception has occurred », en anglais, sans
marque et sans issue. `EtatErreur` existait dans le système de design et aucune
frontière ne s'en servait.

Quatre écrans ajoutés, tous vérifiés au navigateur à 375 pixels :

- `src/app/error.tsx` — la frontière racine. Elle attrape aussi les
  **dispositions** de `(parcours)`, `admin`, `serie` et `animer`, qu'une
  frontière de segment ne rattrape pas : c'est le chemin de
  `ErreurVerificationIdentite`, la panne qui a coûté deux déploiements.
- `src/app/(parcours)/error.tsx` et `src/app/admin/error.tsx` — la coquille
  reste à l'écran, et l'on passe à un autre écran par la navigation. Le texte
  diffère : côté commercial on rassure sur les réponses enregistrées, côté
  back-office sur la saisie en cours, qui elle n'a pas été envoyée.
- `src/app/global-error.tsx` — la dernière frontière, sans dépendance à
  `systeme.css` ni aux polices, puisqu'elle remplace `<html>`.
- `src/app/not-found.tsx` — un état vide, pas une erreur : rien n'est cassé.

**Le digest est affiché.** En production, Next n'envoie ni le message ni la pile
au navigateur, seulement cet identifiant — le même que celui des journaux
serveur. C'est la seule chose qu'un commercial puisse lire à voix haute pour
qu'on retrouve sa panne.

Piège de version rencontré : dans cette version de Next, la frontière reçoit
`error` et **`retry`** — pas `reset`. Traduire les noms dans la signature
revenait à recevoir `undefined` des deux côtés, et l'écran par défaut
s'affichait quand même. Vérifié à l'écran avant et après.

**La régression de poids, annoncée.** Une frontière d'erreur est un composant
client, et celle de la racine enveloppe toutes les routes : ce qu'elle importe
entre dans le fragment initial de **chaque** écran. La première version
s'appuyait sur `EtatErreur` et `Bouton` du système : mesuré, **+16,6 ko
transférés partout**, écran de connexion compris. Les écrans de limite ont donc
été rendus autonomes — mêmes jetons, mêmes formes, mais aucune dépendance vers
`primitives` ni `etats` — ce qui a rendu 6,5 ko.

Solde assumé : **300,7 → 310,8 ko transférés, 181,8 → 191,9 ko de JS, soit
+10,1 ko sur chaque écran** (build de production servi en local, gzip, même
appareil de mesure qu'au lot 7). CLS 0. C'est le prix d'un écran de panne en
français, sur la marque, avec une référence traçable, et d'un vrai 404. Le
signaler fait partie du marché : une régression annoncée est un arbitrage.

### L'échelle des largeurs

Cinq seuils de requête de média, dont deux à soixante pixels l'un de l'autre
pour la même intention, et le seuil de la coquille écrit dans trois blocs
séparés. Ramenés à quatre — 1200, 1040, 900, 760 —, chacun nommé et expliqué une
fois en tête de `src/styles/systeme.css`, les blocs fusionnés. Une requête de
média n'accepte pas `var()` : les nombres restent répétés, mais on sait
désormais ce que chacun veut dire.

### Les pannes du navigateur remontent enfin

`onRequestError` couvrait le serveur. Une panne dans un composant client —
l'éditeur, l'écran de séance, la révélation du classement — n'écrivait que dans
la console du commercial. C'est la moitié qui tourne le jeudi, sur dix
téléphones, et les trois défauts trouvés en séance réelle au lot 7 vivaient
tous de ce côté-là.

**Pourquoi pas Sentry.** Mesuré sur le paquet CDN de la version 10.74 : le
bundle navigateur minimal pèse **29,8 ko gzip**, trois fois la régression
consentie pour les écrans de panne eux-mêmes, sur chaque écran. Et il collecte
par défaut ce qu'on ne veut surtout pas remonter — le texte des éléments
cliqués, les valeurs de formulaire, les corps de requête. Le désarmer champ par
champ est une politique à écrire puis à maintenir à chaque montée de version.
Pour dix utilisateurs, une seule application et un journal serveur déjà collecté
par Vercel, le rapport n'y est pas.

**Ce qui a été construit à la place**, pour **1,0 ko mesuré** :

- `src/lib/journal/redaction.ts` — l'expurgation, pure et testée : adresses,
  chemins `users/{uid}`, jetons. Elle tourne deux fois, dans le navigateur puis
  sur le serveur, parce qu'un client ne se croit pas sur parole.
- `src/lib/journal/client.ts` — l'envoi, avec déduplication, plafond de cinq
  signalements par chargement et `sendBeacon` pour survivre à la navigation.
- `src/composants/journal/SondeErreurs.tsx` — `error` et `unhandledrejection`,
  montés par la disposition racine. C'est la moitié qu'aucune frontière React
  n'attrape : gestionnaires, effets, promesses rejetées.
- `src/app/api/journal-client/route.ts` — la route. Session exigée, réponse
  `204` uniforme, écriture sur la sortie d'erreur que Vercel collecte déjà.

**Cinq champs partent, et rien d'autre** : origine, message borné à 300
caractères, six lignes de pile, le chemin de l'écran **sans sa chaîne de
requête**, et le digest. Aucune valeur de formulaire, aucun contenu de
document, aucun corps de requête, aucune capture.

**Aucun identifiant d'utilisateur n'est journalisé** : le rôle suffit.

Vérifié de bout en bout dans un vrai navigateur : une promesse rejetée portant
`users/uid-jordan-4f7b2c/reponses/q-vf_1789 pour jordan@medere.fr` part en
`users/[uid]/reponses/q-vf_1789 pour [adresse]`, dans le message **comme dans la
pile** ; la même panne envoyée deux fois n'en produit qu'un signalement ; une
exception dans un `setTimeout` est bien capturée ; un envoi sans session
n'écrit rien.

### La session ne se redemande plus chaque semaine

`DUREE_SESSION_MS` passe de cinq à **quatorze jours** — le maximum qu'accepte
Firebase — et le cookie se **renouvelle en glissant**, à mi-vie.

Un cookie de session Firebase ne se prolonge pas côté serveur : il se
refabrique à partir d'un jeton d'identité frais, que seul le navigateur peut
produire. Le serveur constate donc (`renouvellementConseille`, calculé sur
l'`exp` du jeton) et le navigateur agit, dans `GardeNavigateur`. Le drapeau
voyage avec la page que les dispositions rendent déjà : **le cas courant ne
coûte aucune requête supplémentaire**, et le renouvellement lui-même n'arrive
qu'une visite sur deux pour qui vient une fois par semaine.

Effet de bord utile : le renouvellement repasse par le chemin d'ouverture de
session, donc il repose le custom claim. Un rôle qui change prend effet à la
visite suivante, sans reconnexion — le piège des « custom claims non
rafraîchis » perd son mordant.

### Les secrets du workflow `regles-publiees.yml`

À créer une fois, dans *Settings → Secrets and variables → Actions → New
repository secret* du dépôt `medere-tech/medere-quiz-commerciaux` :

| Nom | Valeur |
| --- | --- |
| `FIREBASE_ADMIN_PROJECT_ID` | l'identifiant du projet Firebase |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | `client_email` du compte de service |
| `FIREBASE_ADMIN_PRIVATE_KEY` | `private_key`, **collée telle quelle**, retours à la ligne compris |

Le compte de service n'a besoin que de lire : rôle **Lecteur des règles
Firebase** (`roles/firebaserules.viewer`), et rien d'autre. Lui donner
l'écriture ferait de ce workflow un chemin de déploiement, ce qu'il n'est pas.

Un compte dédié vaut mieux que celui de l'application : il se révoque sans
couper la production. *Console Google Cloud → IAM et administration → Comptes de
service → Créer*, puis *Clés → Ajouter une clé → JSON*.

Vérification après création : *Actions → Règles publiées → Run workflow*. Le
journal doit finir sur « Les règles déployées sont exactement celles du dépôt. »

---

### Le référentiel n'est plus servi en entier

**Deux versions, et le choix se fait par écran.** `chargerReferentiel` rend
désormais des questions de **liste** — tout sauf `options`, `ordreOptions`,
`bonnesReponses`, `explication`, `contexte` et les champs de source. Un
`select()` borne aussi ce que Firestore transporte jusqu'au serveur.
`chargerReferentielComplet` rend le contenu, et un seul écran l'appelle : la
série, qui pose les questions.

**Les deux écrans de séance ne reçoivent plus rien.** Ils recevaient la banque
publiée entière pour n'y chercher qu'une question à la fois, en secours de
l'écouteur temps réel — qui fait autorité de toute façon et répond en quelques
dizaines de millisecondes. Le secours coûtait plus qu'il ne servait. Il a fallu
en revanche distinguer trois états là où il y en avait deux : tant que
l'écouteur n'a pas parlé, on attend ; quand il rend `null`, la question n'est
plus publiée. Afficher « question indisponible » pendant l'attente aurait été un
mensonge, sur l'écran de dix téléphones un jeudi.

**Ce que ça donne, mesuré sur un écran AUTHENTIFIÉ** — build de production servi
localement, émulateurs Firestore et Auth, vrai cookie de session, document HTML
encodé :

| banque publiée | accueil et à revoir | série | séance |
| --- | --- | --- | --- |
| 150 questions | **16,5 ko** | 34,9 ko | **5,3 ko** |
| 500 questions | 34,1 ko | 94,2 ko | 3,8 ko |

Avant, les quatre écrans se comportaient comme la colonne « série ». La séance
est désormais **constante** : elle ne dépend plus de la taille de la banque.

**Pourquoi la série garde le contenu complet, pour l'instant.** Le tirage est
pondéré par la maîtrise, qui est privée et lue par le navigateur : le serveur ne
sait pas quelles dix questions il devra servir. L'alternative — tirer, puis
aller chercher le contenu des dix — échange quelques dizaines de kilo-octets
contre **un aller-retour supplémentaire avant la première question**. À 150
questions, l'économie vaut environ 25 ms de transfert en 4G contre 200 à 400 ms
d'aller-retour : le compte n'y est pas. Il y sera vers 600 à 800 questions.
**C'est le seuil à surveiller**, et c'est le seul endroit du parcours où la
taille de la banque compte encore.

### Ce que pèse vraiment un écran, et ce que je mesurais jusqu'ici

**Les chiffres annoncés aux lots 7 et 8 — « 310,8 ko » — ne mesuraient pas ce
qu'ils prétendaient.** Deux erreurs cumulées :

1. Ils portaient sur l'**écran de connexion**, faute de cookie. Un commercial ne
   le voit qu'une fois tous les quatorze jours.
2. L'outil de mesure ne recomposait que les fragments statiques de
   l'application trouvés sur le disque. **Les ressources tierces et le document
   HTML n'y entraient pas.**

Mesure refaite, même appareil, cookie de session valable, banque de 150
questions, première visite, cache vide :

| | connexion | accueil authentifié |
| --- | --- | --- |
| tiers Google (reCAPTCHA, App Check) | 390,9 ko | 390,9 ko |
| scripts de l'application | 198,0 ko | 372,8 ko |
| polices | 118,3 ko | 118,3 ko |
| document | 4,6 ko | 16,5 ko |
| **total transféré** | **715,1 ko** | **903,9 ko** |

Les écarts annoncés lot après lot restent justes — ils étaient mesurés de façon
cohérente entre eux. **La valeur absolue, elle, était fausse d'un facteur trois.**

**À partir de maintenant, toute mesure de poids se fait sur un écran
authentifié, avec une banque réaliste, et dit lequel.**

**Et une troisième erreur, trouvée au lot 18, de la même famille.** Le harnais
pose le cookie du serveur ; il ne signe pas le SDK du navigateur. Tout ce qu'un
écran ne peint qu'**après une lecture Firestore faite par le navigateur** n'a
donc jamais été demandé pendant la mesure — et jamais compté. Les médaillons de
l'accueil étaient dans ce cas : leurs pictos SVG, que chaque commercial
connecté télécharge, manquaient à tous les relevés jusqu'au lot 17 inclus.
L'erreur n'est apparue que lorsque les lectures privées sont passées au serveur
(décision du 21 septembre) : les médaillons sont désormais dans le HTML, et le
harnais les voit. **L'accueil du lot 17 ne pesait pas 906,2 ko mais environ
928 ko** — 21,7 ko de pictos et de forme en plus.

**Trois instruments, trois erreurs, et toutes dans le sens rassurant** : un
écran plus léger que le vrai, des ressources tierces absentes, des images
jamais demandées. Aucune ne se signalait, parce que chacune se reproduisait à
l'identique d'un lot à l'autre. Ce harnais reste aveugle à une chose, et il faut
le savoir en lisant chaque tableau qui suit : **ce que le navigateur peint après
ses propres lectures n'y entre toujours pas** — aujourd'hui, le podium de
l'écran des récompenses.

### Comment on mesure un écran authentifié sans partager de secret

**Le harnais ne demande plus le cookie de session, et ne le demandera plus.**
Un cookie de session Médéré vaut quatorze jours d'accès complet, rôle
administrateur compris : il n'a rien à faire dans une transcription, un
journal, ou une variable d'environnement qu'on relit. La règle est dans
`CLAUDE.md`.

La voie retenue, au lot 10, tient en trois pièces :

1. **Un compte jetable.** Un script crée `mesure-jetable@medere.fr` par le SDK
   Admin, sans mot de passe, avec ou sans le custom claim administrateur selon
   l'écran à mesurer.
2. **Un cookie qui ne quitte pas la machine.** Custom token → jeton d'identité
   par Identity Toolkit → `createSessionCookie`, durée cinq minutes — le
   minimum accepté. Il est écrit dans un fichier hors du dépôt, en 0600, et
   **rien ne l'imprime** : le script ne sort que l'adresse du compte et le
   chemin du fichier. `mesure-cdp.mjs` lit `FICHIER_COOKIE`, plus
   `COOKIE_SESSION`.
3. **Un ménage explicite.** `--supprimer` efface le compte et le fichier.
   `npm run recette:nettoyer` ne touche pas aux comptes Firebase
   Authentication — c'est délibéré, y toucher ferait perdre le rôle
   administrateur —, donc ce ménage-là se fait à la main, et se vérifie.

**Le harnais a disparu, puis a été remonté le 4 décembre 2026, versionné dans
`scripts/recette/`.** Constaté le 1er décembre 2026 : ni `mesure-cdp.mjs` ni le
script du compte jetable n'étaient dans le dépôt — ils vivaient dans un dossier
temporaire de session, effacé depuis. Les tâches 3 et 4 des questionnaires ont
été recettées sans lui. Le harnais remonté n'est pas l'ancien : il tourne sur
les émulateurs, pas sur la production, et ses chiffres ouvrent une série neuve
(« Le harnais de recette », juste après).

Un détail qui coûte dix minutes si on ne le sait pas : la clé publique du
navigateur est **restreinte par référent**, ce qui est la bonne configuration.
L'appel serveur à Identity Toolkit doit donc porter un `Referer` de
l'application, comme le navigateur le ferait. Ce n'est pas un contournement :
cette clé est déjà publique dans le HTML de chaque page.

### Le harnais de recette — `scripts/recette/`

Remonté le 4 décembre 2026, à la tâche 16 des questionnaires. Les commandes,
dans cet ordre :

```
npm run recette:emulateurs      # Firestore et Auth, sous l'identifiant de .env.local
npm run build
npm run recette:serveur         # next start sur 3100, branché sur les émulateurs, sans SMTP
npm run recette:parcours        # les deux parcours du lot, de bout en bout
npm run recette:mesures         # chaque écran du lot, aux trois largeurs
npm run recette:poids           # le JS et le CSS de chaque route, lus dans son manifeste
npm run recette:fenetre         # une fenêtre pour naviguer soi-même (ci-dessous)
npm run recette:parcours -- --ranger
```

**`recette:fenetre`** ouvre une fenêtre Chromium **avec interface**, profil
jetable, déjà connectée au serveur de recette : la qualité par défaut, un
salarié avec `--salarie`, une page précise avec `--chemin=/…`. Le cookie du
compte de l'émulateur y est posé par le protocole DevTools ; il n'est ni affiché
ni valable en production, et il vaut une heure — au-delà, relancer la commande.
**On ne se connecte pas par Google dans cette fenêtre, ni dans son propre
Chrome** : ce bouton passe par le vrai projet Firebase, que l'émulateur ignore.
Le profil reste dans `%TEMP%` (`medere-recette-fenetre-*`), à effacer après
fermeture. C'est par elle que Déthié a parcouru les textes de Justine le
4 décembre 2026 (`docs/mise-en-service.md`, section 12, qui décrit aussi
`scripts/remplir-questionnaires.mjs`).

**Ce qu'il garantit, par construction et pas par discipline :**

- **Il ne parle qu'aux émulateurs.** `commun.mjs` pose lui-même
  `FIRESTORE_EMULATOR_HOST` et `FIREBASE_AUTH_EMULATOR_HOST`, en écrasant toute
  autre valeur : le SDK Admin du harnais ne peut pas atteindre la vraie base.
  Le serveur de recette pose les mêmes adresses.
- **Il n'envoie aucun mail.** Le serveur tourne avec `RECETTE_SANS_SMTP=1` : chaque
  mail est composé par Nodemailer, puis jeté, sans connexion
  (`src/lib/env/recette.ts`, `src/lib/mail/smtp.ts`). La variable posée **sans**
  émulateur fait refuser le démarrage : elle ne peut pas couper le mail d'un
  serveur branché sur la vraie base. Vercel ne doit jamais la porter.
- **Aucun secret ne sort.** Les comptes sont jetables, créés dans l'émulateur
  Auth avec les claims voulus, sans mot de passe. Le cookie de session est écrit
  dans `%TEMP%\medere-recette`, en 0600, et rien ne l'imprime. Un cookie de
  l'émulateur n'est de toute façon pas signé : il n'ouvre rien en production.
- **Il ne pilote aucun onglet de Déthié.** Le navigateur est le Chromium sans
  interface de Playwright, avec un profil jetable effacé à la fermeture — un passage interrompu le
  laisse dans `%TEMP%` (`medere-recette-profil-*`), à effacer à la main.
- **`--ranger`** efface les questionnaires créés par le compte de recette, leurs
  éditions, envois et entrées de journal, les comptes jetables et les cookies.

**Le parcours** joue, au clic dans le navigateur pour le salarié et par les
routes pour la qualité : création, contenu, ouverture ; le lien partagé,
« Commencer », cinq réponses fausses, « Terminer », le plan de consolidation ;
le mail de fin composé ; l'échange avec Vanessa coché **à l'écran** de B6 ;
« Refaire le quiz », une réussite ; la clôture et son rapport ; puis B6 →
l'attestation, en vérifiant qu'**une seule** entrée « export attestation »
s'inscrit au journal. Chaque étape vérifie ce qu'elle doit produire, et
s'arrête à la première qui manque.

**`--envoi-reel=<adresse>`** joue un passage court où le mail de fin part pour
de bon : le serveur doit avoir été lancé par `recette:serveur -- --envoi-reel`.
Rien n'est clos — aucun rapport d'état ne part —, et les destinataires du
rapport sont ramenés à cette seule adresse. Fait une fois, le 4 décembre 2026,
vers dethie@medere.fr, à sa demande.

**Un clic scripté attend React.** Un clic posé avant l'hydratation tombe sur du
HTML inerte : la case de l'échange se cochait à l'œil, et rien ne partait
(constaté le 4 décembre 2026). `cliquer` et `cliquerSur` attendent que React ait
branché ses gestionnaires sur l'élément avant de cliquer — c'est le piège du
lot 10, qui avait déjà faussé une mesure de clic.

**Les détecteurs ont été vus tomber.** Sur B6 à 375 px, un frère remonté de
moitié sur le précédent donne `div.qualite-q-entete × div.resultats-taux` ; un
bloc de 900 px donne un débordement de 545 px. Leurs zéros veulent donc dire
quelque chose.

**Ce qu'il ne mesure pas, et ce qui rend ses chiffres incomparables à ceux des
lots 8 à 18.** L'ancien harnais mesurait la production, réseau bridé (Pixel 7,
9 Mbps, 85 ms), App Check compris. Celui-ci mesure `localhost`, sans bridage, sur
les émulateurs, où App Check et reCAPTCHA ne chargent rien : **1 ko de tiers
contre 390,9 ko en production**. Ses poids et ses délais ouvrent une série
neuve ; ils comparent des écrans entre eux et des lots entre eux à partir de
celui-ci, pas avec la série passée. La seconde visite n'est toujours pas
mesurée.

### Tâche 16 des questionnaires — ce que mesurent les écrans du lot

Le 4 décembre 2026, build de production, émulateurs, comptes jetables, données
jouées par `recette:parcours` puis complétées par `recette:mesures` (un
brouillon, une édition ouverte, une tentative en cours). Cache désactivé,
document, CSS, polices et JS comptés au réseau.

| Écran | Prêt (360 · 375 · 1280) | Transféré |
|---|---|---|
| B1, liste des questionnaires | 352 · 232 · 363 ms | 351 ko |
| B2, un questionnaire | 475 · 293 · 208 ms | 360 à 397 ko |
| B3, l'éditeur d'un brouillon | 253 · 334 · 665 ms | 398 à 401 ko |
| B6, une édition close | 254 · 195 · 273 ms | 397 à 400 ko |
| B6, une édition ouverte | 289 · 412 · 279 ms | 398 à 402 ko |
| B7, l'attestation | 169 · 251 · 232 ms | 348 à 355 ko |
| Accueil des questionnaires | 410 · 149 · 200 ms | 348 à 358 ko |
| Introduction, avant de commencer | 211 · 427 · 215 ms | 354 à 358 ko |
| Une édition réussie | 442 · 364 · 432 ms | 361 à 366 ko |
| Le résultat | 413 · 323 · 461 ms | 360 à 365 ko |
| Une passation en cours | 497 · 476 · 363 ms | 355 ko |
| Le récapitulatif | 443 · 281 · 278 ms | 355 à 360 ko |

**Aux trois largeurs, sur les douze écrans : aucun débordement horizontal, aucun
chevauchement de frères, aucun élément hors de la fenêtre**, et la feuille de
l'attestation remplie par chacun de ses blocs.

Le clic, du geste au premier affichage de l'écran suivant, puis à son contenu
(trois tours, 1280 px) :

| Clic | Premier affichage | Contenu |
|---|---|---|
| B1 → B2 | 26 à 49 ms | 87 à 376 ms |
| B6 → B7, sans préchargement | 21 à 33 ms | 338 à 348 ms |
| Accueil → une édition | 13 à 34 ms | 29 à 334 ms |

**Une régression, voulue et chiffrée.** Le lien de B6 vers l'attestation ne se
précharge plus : un préchargement rendait la page entière, et l'attestation
**s'inscrivait au journal d'audit à chaque ouverture de B6**, sans que personne
l'ait demandée (trouvé le 4 décembre 2026 parce que le journal comptait six
entrées de trop ; noté dès la phase 2 dans le suivi du lot, et manqué à la
tâche 15). Le prix : le premier affichage passe de 13–21 ms à 27–36 ms, le
contenu de 329–337 ms à 344–359 ms. Son `loading.tsx` répond toujours au clic.

**Par route**, `npm run recette:poids` (brotli, lu dans le manifeste) : le CSS
vaut 15,5 ko partout ; le JS, 59,6 ko pour l'attestation, 61,5 à 68 ko pour les
écrans du salarié, 63,3 à 69,2 ko pour B1 et B2, 100,3 ko pour la page d'une
édition (B3 à B6, qui porte l'éditeur), et 215,1 ko pour l'accueil commercial,
que ce lot ne touche pas.

### Après la tâche 16 — trace des échecs et archivage, mesurés le 4 décembre 2026

Même harnais. Trois écrans de plus : la section des archivés dépliée (B1), un
questionnaire archivé (B2), et B6 avec un mail en échec, ligne dépliée — l'échec
posé sur l'émulateur par `recette:mesures`, le serveur de recette ne faisant
échouer aucun envoi.

**Aux trois largeurs, sur les quinze écrans : aucun débordement, aucun
chevauchement, rien hors de la fenêtre.**

| Écran | Prêt (360 · 375 · 1280) | Transféré |
|---|---|---|
| B1, section des archivés dépliée | 242 · 310 · 284 ms | 352 ko |
| B2, un questionnaire archivé | 343 · 195 · 210 ms | 367 à 368 ko |
| B6, un mail en échec, ligne dépliée | 514 · 365 · 473 ms | 396 à 404 ko |

Les douze écrans de la tâche 16 restent dans leurs fourchettes, de même que
les clics : B1 → B2, 38 à 61 ms puis 355 à 394 ms ; B6 → B7, 27 à 51 ms puis
331 à 364 ms. Un second passage, sur une machine à 1,2 Go de mémoire libre, a
doublé tous les délais, écrans non touchés compris : il ne mesure que la
machine, et n'est pas retenu.

**Par route, deux hausses, chiffrées** : B2 passe de 69,2 à **70,0 ko** de JS
(le bouton, le dialogue et le bandeau d'archivage), B3 à B6 de 100,3 à
**101,8 ko** (le motif d'un échec dit en clair). Une troisième a été attrapée
avant livraison : le composant d'archivage importait `refusVers` depuis
`lib/qualite/questionnaire.ts`, qui tire le rendu des mails et des dates — B2
montait à **77,0 ko**. `refusVers` vit désormais dans `lib/qualite/liste.ts`,
déjà chargé par B2.

### Lot 10 — ce que pèsent les écrans authentifiés

Même harnais qu'au lot 8, mêmes conditions (Pixel 7 émulé, 9 Mbps, 85 ms,
processeur bridé ×4, cache vide), build de production servi en local, session
valable.

| | lot 8 · accueil | lot 10 · accueil | lot 10 · `/session` | lot 10 · `/animer` |
| --- | --- | --- | --- | --- |
| tiers Google | 390,9 ko | 388,5 ko | 388,5 ko | 391,4 ko |
| scripts de l'application | 372,8 ko | **374,1 ko** | 377,0 ko | 373,4 ko |
| polices | 118,3 ko | 118,3 ko | 118,3 ko | 118,3 ko |
| styles | — | 4,5 ko | 4,5 ko | 4,5 ko |
| document | 16,5 ko | 7,3 ko | 5,4 ko | 3,8 ko |
| **total transféré** | **903,9 ko** | **897,0 ko** | **896,0 ko** | **891,7 ko** |

**La seule ligne qui se compare vraiment est celle des scripts, et elle se
dégrade de 1,3 ko sur l'accueil.** C'est le prix d'un écran neuf, d'une route
de plus, de trois champs de modèle et d'un pictogramme — et on le dit, parce
qu'une régression annoncée est un arbitrage et une régression tue se découvre
six lots plus tard.

**Deux lignes ne se comparent pas, et il faut le savoir avant de s'en
réjouir :**

- **Le document passe de 16,5 à 7,3 ko, et ce n'est pas une optimisation.** Le
  référentiel des questions publiées voyage dans le HTML ; le lot 8 mesurait
  sur une banque de 150 questions, la base de recette n'en publie que 14. À
  banque égale, cette ligne serait celle du lot 8. **Ne pas lire ce chiffre
  comme un gain.**
- **Les tiers Google varient de ±3 ko d'une mesure à l'autre** sans que rien
  n'ait changé de notre côté : c'est reCAPTCHA Enterprise, et ce n'est pas
  notre variable.

### Lot 11 — la composition, et le solde sur un écran comparable

Même harnais, mêmes conditions, build de production, compte jetable.

| | lot 10 · accueil | **lot 11 · accueil** | lot 11 · séances | lot 11 · composer |
| --- | --- | --- | --- | --- |
| tiers Google | 388,5 ko | 390,9 ko | 390,9 ko | 390,9 ko |
| scripts de l'application | 374,1 ko | **374,2 ko** | 379,6 ko | 380,4 ko |
| polices | 118,3 ko | 118,3 ko | 118,3 ko | 118,3 ko |
| styles | 4,5 ko | 5,9 ko | 5,9 ko | 5,9 ko |
| document | 7,3 ko | 7,3 ko | 7,5 ko | 7,5 ko |
| **total transféré** | **897,0 ko** | **900,4 ko** | **909,0 ko** | **910,5 ko** |

**Sur l'écran comparable — l'accueil authentifié — les scripts passent de 374,1
à 374,2 ko : le lot ne coûte rien au parcours commercial.** C'est le chiffre qui
compte, parce que c'est le même écran d'un lot à l'autre. Trois routes, une
banque filtrable, un panneau de composition et un module de bilan sont entrés
dans le back-office sans toucher ce que porte un téléphone de commercial : ces
écrans sont sur d'autres routes, et leur code ne voyage pas jusqu'ici.

Les deux écrans neufs pèsent 379,6 et 380,4 ko de scripts. Ils n'ont pas
d'antécédent à comparer — ils n'existaient pas sous cette forme — et ils ne sont
vus que par Noémie, sur un ordinateur.

**Les styles montent de 4,5 à 5,9 ko**, soit +1,4 ko sur tous les écrans :
c'est `systeme.css`, qui porte désormais l'échelle `AIR` et les trois
dispositions de la page 7. Annoncé parce que c'est une dégradation, même petite,
et qu'elle touche le parcours commercial.

**Ce que la mesure de `/animer` ne dit pas.** Le navigateur de mesure porte la
session côté serveur, pas côté navigateur : `GardeNavigateur` y remplace donc
le contenu par l'avis d'expiration. Le chiffre est celui des ressources de la
route — toutes chargées avant l'hydratation, salle d'attente comprise —, pas
celui de l'écran en train de rendre. Pour le rendu lui-même, la recette s'est
faite dans le navigateur authentifié de Déthié.

**Deux postes dominent, et aucun n'est ce que ce projet a optimisé jusqu'ici :**
les 390,9 ko de reCAPTCHA Enterprise, imposés par App Check et non négociables
sans revenir sur cette décision ; et les 118,3 ko de polices, six faces
préchargées. Tous deux sont `immutable` ou mis en cache par le tiers : ils se
paient à la première visite, pas le jeudi suivant. **Toujours à faire au
25 novembre 2026 : mesurer la seconde visite, qui est le vrai régime d'usage.**

### Fin du tour de maquette — ce que pèsent les écrans, et ce qu'ils coûtent au clic

Même harnais qu'aux lots 8, 10 et 11, mêmes conditions : Pixel 7 émulé, 9 Mbps,
85 ms de latence, processeur bridé ×4, cache vide, **build de production servi
en local**, compte jetable et cookie de cinq minutes lu dans un fichier — jamais
imprimé, compte et fichier supprimés après.

| | lot 11 · accueil | **fin de tour · accueil** | à revoir | formations |
| --- | --- | --- | --- | --- |
| tiers Google | 390,9 ko | 389,2 ko | 389,2 ko | 389,2 ko |
| scripts de l'application | 374,2 ko | **379,5 ko** | 375,2 ko | 378,9 ko |
| polices | 118,3 ko | 118,3 ko | 118,3 ko | 118,3 ko |
| styles | 5,9 ko | **7,4 ko** | 7,4 ko | 7,4 ko |
| document | 7,3 ko | 7,4 ko | 7,4 ko | 5,5 ko |
| préchargements et favicon | — | 4,4 ko | 4,3 ko | 7,4 ko |
| **total transféré** | **900,4 ko** | **906,2 ko** | **901,9 ko** | **906,7 ko** |

**Sur l'écran comparable — l'accueil authentifié — les scripts passent de 374,2
à 379,5 ko : +5,3 ko, et c'est une dégradation qu'on annonce.** Le tour a
ajouté à cet écran l'objectif du jour et sa semaine, les neuf récompenses, le
podium des prix à trois marches, et le module de révision. Une régression
annoncée est un arbitrage ; une régression tue se découvre six lots plus tard.

**Les styles montent de 5,9 à 7,4 ko, soit +1,5 ko sur tous les écrans.** C'est
`systeme.css` : l'échelle des quatre densités de la salle d'attente, le verrou,
le sélecteur de tri, la colonne « Vu … », le bandeau des brouillons. Même
raison de le dire.

**La ligne « préchargements et favicon » n'est pas un coût nouveau, c'est une
ligne nouvelle.** Les tableaux précédents n'en avaient pas, et leurs cinq lignes
ne totalisaient pas leur propre total — il manquait 3,8 ko à l'accueil du lot 11,
qui sont exactement ces charges RSC de préchargement des liens voisins. Elles
étaient dans le total, pas dans le tableau. **Un chiffre qu'on ne sait pas
rattacher à une ligne ne vaut rien** : celle-ci existe maintenant.

**Ce qui ne se compare pas.** Les tiers Google varient de ±3 ko d'une mesure à
l'autre sans que rien ne change chez nous — c'est reCAPTCHA Enterprise. Et le
document reste à 7,4 ko sur une banque de seize questions : à banque réaliste il
grossirait, comme au lot 8. Ne pas lire ce chiffre comme stable.

### Le délai entre le clic et le premier affichage

Navigation réelle, accueil → « À revoir », mêmes conditions, quatre mesures :

| | mesures | médiane |
| --- | --- | --- |
| clic → première image | 61, 64, 72, 93 ms | **~68 ms** |

C'est la frontière de chargement qui fait ce travail : sans `loading.tsx`, le
clic resterait figé le temps de l'aller-retour serveur — mesuré à 425 ms au lot
qui les a posées. La règle tient.

### Ce que ce harnais ne sait pas mesurer, et qu'il faut savoir

**Le délai jusqu'au contenu n'est pas atteignable ainsi, et il ne l'a jamais
été.** Le harnais pose le cookie de session du serveur ; il ne signe pas le SDK
Firebase du navigateur. Les écrans du parcours détectent alors qu'aucun
utilisateur n'est connecté côté client et affichent « Votre session a expiré
dans ce navigateur » — par conception. Le squelette de chargement ne cède donc
jamais la place aux données.

Conséquence sur ce qui précède : **les poids restent justes et comparables** —
le JavaScript est téléchargé quel que soit l'état du SDK — et le délai de
première image aussi. Mais **aucun lot n'a mesuré le clic-jusqu'au-contenu sur
ces écrans**, ni celui-ci. Le dire plutôt que de laisser croire que « 68 ms »
désigne l'écran rempli.

Ce qu'il fallait pour l'obtenir : injecter l'état d'authentification du SDK
dans l'IndexedDB du profil de mesure, avant le premier script de la page —
fabriquer une session navigateur complète. **C'est fait** : voir la section
suivante, « Le délai entre le clic et la donnée ».

### Le délai entre le clic et la donnée — la mesure qui manquait

**Aucun lot ne l'avait faite, et c'est la seule qui dise si l'outil est
utilisable.** Les précédentes pesaient les écrans et chronométraient la
première image — le squelette de `loading.tsx`, 68 ms. Un commercial ne juge
pas le poids d'une page : il juge ce qu'il attend entre son clic et la donnée.

#### Ce qu'il a fallu construire

Le cookie de session authentifie le **serveur** : il suffit à rendre le HTML,
donc à peser le JavaScript. Les données, elles, sont lues par le SDK Firebase
**dans le navigateur**. Sans session côté client, l'écran affiche « Votre
session a expiré dans ce navigateur » et le squelette ne cède jamais la place.

`session-mesure.temp.mjs` fabrique donc une session complète : jeton sur mesure
signé par le SDK Admin, échangé contre une vraie paire de jetons par Identity
Toolkit, déposée dans l'IndexedDB du profil de mesure sous la clé que le SDK
ira chercher — `firebase:authUser:<clé>:medere-quiz`. **Rien n'est falsifié** :
c'est exactement ce que produit une connexion. Même discipline que le cookie —
compte jetable, fichier en 0600, rien d'imprimé, ménage vérifié.

**Deux obstacles, tous deux mesurés plutôt que devinés :**

- **App Check refusait tout.** reCAPTCHA Enterprise ne sait pas attester un
  `localhost` : Firestore répondait 403 et l'écran restait à « Chargement en
  cours ». Le navigateur de mesure pose donc `FIREBASE_APPCHECK_DEBUG_TOKEN` —
  le drapeau que le SDK relit lui-même. **Aucune ligne du produit n'est
  modifiée pour la mesure.**
- **Le port comptait.** Sur 3210, l'échange App Check renvoyait 403 ; sur 3000,
  il passe. La clé d'API publique est restreinte par référent, et seul
  `localhost:3000` y figure. Le build de production est donc servi sur 3000.

Conditions : Pixel 7 émulé, 9 Mbps, 85 ms, processeur bridé ×4, cache vide,
build de production, banque de 16 questions dont 14 servies.

#### Parcours commercial — trois échantillons, médiane

| Geste | mesures | médiane |
|---|---|---|
| **accueil, chargement direct, cache vide** | 8 134 / 8 569 / 9 310 | **8 569 ms** |
| **accueil → série, première question** | 1 672 / 3 225 / 2 603 | **2 603 ms** |
| question → correction | 697 / 735 / 1 597 | **735 ms** |
| correction → question suivante | 29 / 31 / 25 | **29 ms** |
| question → correction (2e) | 237 / 207 / 470 | **237 ms** |
| correction → question suivante (2e) | 35 / 24 / 42 | **35 ms** |

**Une fois la série ouverte, l'outil est instantané** : 25 à 40 ms pour passer
à la question suivante, moins de 300 ms pour une correction après la première.
Le coût est **à l'entrée**.

#### Pourquoi l'accueil met huit secondes

Journal du protocole, relevé sur un chargement froid (11 356 ms sur cet
échantillon) — les entrées `performance` du navigateur ignorent les requêtes
tierces faute de `Timing-Allow-Origin`, piège déjà payé une fois sur le poids :

| | départ | fin |
|---|---|---|
| scripts de l'application | 1 911 ms | 3 218 ms |
| reCAPTCHA | 3 105 ms | 5 881 ms |
| App Check | 3 228 ms | 3 229 ms |
| **Firestore** | **8 012 ms** | 10 540 ms |

La page est peinte à 796 ms (FCP), le DOM prêt à 634 ms, les scripts chargés à
3,2 s. **Et la première requête Firestore ne part qu'à 8 secondes.** Entre les
deux : reCAPTCHA, qui coûte à lui seul près de trois secondes sur un téléphone
bridé, et derrière lequel toutes les lectures attendent — App Check garde
chaque requête tant qu'il n'a pas son jeton.

**Ce n'est pas un problème de poids.** C'est une chaîne sérielle : scripts,
puis attestation, puis données. Et la mesure est **optimiste** : elle utilise le
jeton de débogage ; en production, reCAPTCHA doit en plus s'exécuter.

#### Parcours d'administration — un échantillon, valeur indicative

| Geste | délai | requêtes Firestore |
|---|---|---|
| **banque, chargement direct, cache vide** | **8 156 ms** | 14 |
| éditeur → retour à la banque | **1 462 ms** | 9 |
| banque → import en masse | **1 370 ms** | 2 |
| import → statistiques | **1 314 ms** | 4 |
| statistiques → formations | **1 050 ms** | 56 |
| **formations → séances** | **24 978 ms** | 3 |
| séances → banque | **1 327 ms** | 10 |
| séances → composition | **3 051 ms** | 4 |

#### Les vingt-cinq secondes, et leur cause

**Contrôle, mesuré :** le même écran de séances atteint **sans passer par les
formations** met **1 824 ms**. Après les formations, **24 978 ms**. Treize fois
plus.

La cause est dans le lot 17 : l'écran des formations lance **une agrégation par
formation visible**, soixante sur la première page (vingt depuis le
31 décembre 2026), par vagues de vingt-quatre.
**Quitter l'écran n'annulait rien** — les requêtes déjà émises continuaient, et
l'écran suivant attendait derrière elles. L'effet gardait bien un drapeau
`vivant` pour ne pas écrire dans un composant démonté, mais un drapeau n'annule
pas une requête HTTP. **Corrigé** : la boucle prend un `AbortSignal`, que
l'effet abandonne dans son ménage (`AbortController`,
`src/app/admin/formations/EcranFormations.tsx`), et une seule vague est en vol
à la fois.

C'est exactement le genre de défaut que cette mesure devait trouver : invisible
à la lecture, invisible aux tests, et vécu comme un écran gelé.

#### Ce qui n'est pas mesuré, et pourquoi

- **Le parcours de séance** — rejoindre, voter, révélation, question suivante.
  L'écran d'accès est atteint et annonce la séance ouverte, mais le harnais ne
  pilote pas encore la saisie du code de façon fiable, et la révélation comme
  le passage à la question suivante sont poussés par l'animatrice : les
  mesurer demande deux navigateurs synchronisés. **Dû.**
- **banque → éditeur d'une question.** L'écran s'ouvre — « Modifier une
  question », l'étiquette de statut et les formations rattachées sont à
  l'écran — mais aucun témoin choisi n'était à la fois stable et issu des
  données. **Dû.**

### Décision du 21 septembre 2026 — les lectures privées passent au serveur

**C'est une décision explicite, prise avec ses deux chiffres, et non quelque
chose qui est arrivé.**

Au **lot 8**, le même déplacement avait été refusé. La raison était juste : la
confidentialité des scores était garantie par la base, le SDK Admin contourne
toutes les règles, et l'estimation du gain était de **300 ms**. On n'échange pas
une garantie de base contre un tiers de seconde.

Le **21 septembre 2026**, la mesure qui manquait depuis le début du projet a été
faite — écran authentifié, vraie session de navigateur, build de production,
Pixel 7 émulé, 9 Mbps, processeur bridé ×4, cache vide. Le délai entre le clic
et la donnée à l'écran, sur l'accueil, est de **8,6 secondes** de médiane. Le
chronogramme le décompose : scripts jusqu'à 3,2 s, attestation reCAPTCHA
jusqu'à 5,9 s, **première requête Firestore à 8,0 s** — chaque lecture attend le
jeton App Check, et l'application stricte est active (vérifié : sans
attestation, Firestore répond `permission-denied`).

**300 ms se refusent. 8,6 secondes se rediscutent** : un outil que personne
n'ouvre entre deux appels ne protège rien.

#### Ce qui change

`src/lib/serveur/donnees-privees.ts` lit `users/{uid}` et `users/{uid}/etats`
avec le SDK Admin, pendant le rendu du HTML. Ces lectures ne passent plus par
les règles Firestore.

#### Ce qui ne change pas, et qui compte le plus

**Les écritures restent au navigateur, sous les règles.** `etoiles` ne peut que
monter, de 0 à 3 par écriture ; un verdict est recalculé par la base ; une
réponse est signée par son auteur ; `users/{uid}` reste fermé en lecture à tout
le monde, administrateur compris, pour le SDK client. C'est là qu'un score se
forge, et rien de cela ne bouge.

#### Ce qui borne la perte, et qui s'exécute

La garantie n'est plus donnée par la base : elle est donnée par un fichier. Ce
qui rend cela tenable n'est pas une promesse de relecture, ce sont trois
propriétés vérifiées à chaque exécution par
`tests/serveur/donnees-privees.test.ts` :

1. **`server-only`** — le module ne peut pas être empaqueté pour le navigateur.
2. **Aucune fonction exportée ne prend d'argument.** Pas d'uid, pas
   d'identifiant. L'uid vient d'`exigerSession()`, qui vérifie le cookie : on
   ne peut pas *nommer* quelqu'un d'autre, faute d'endroit où le dire.
3. **Aucun chemin hors de `users/{uid}`**, et `users` n'est jamais interrogée
   en collection — seulement réduite à un document par l'uid de la session.

Si ces tests deviennent gênants un jour, c'est le signe qu'on rouvre la
question. Elle se retranche alors, elle ne se contourne pas.

#### Ce que la mesure a montré ensuite, et qui est le vrai sujet

**Le déplacement seul ne suffit pas, et il faut le dire.** Une fois les données
rendues au serveur, la page servie ne les porte toujours pas : `fetch` de la
page, 30 947 octets, **aucune trace du contenu**. La cause est ailleurs et elle
est nette — `GardeNavigateur` retient les enfants tant que `onAuthStateChanged`
n'a pas répondu. Tant que cette garde attend le SDK du navigateur, aucun écran
authentifié ne peut peindre ses données avant elle, quelle que soit leur
provenance.

| | avant | après |
|---|---|---|
| accueil, clic → donnée, médiane | 6 610 ms | **4 658 ms** |

Deux secondes gagnées, et le reste tient à la garde. La suite était donc une
décision de produit : **la coquille peut-elle rendre ses enfants sur la foi du
cookie déjà vérifié**, et ne corriger que si le SDK répond « personne » ?
**Prise depuis** : `GardeNavigateur` reçoit `surLaFoiDuCookie` sur le parcours
et la série. Le
serveur sait qui est là ; le SDK n'est nécessaire qu'aux écritures, qui
viennent plus tard. L'écran « Votre session a expiré dans ce navigateur » reste
nécessaire — il deviendrait une correction, au lieu d'être une attente.

Cela ne se fait pas en marge d'une optimisation : les écrans non semés — « À
revoir », la série — lisent encore `currentUser` et retomberaient sur leur état
« anonyme » si on les rendait trop tôt. Ces écrans ont été semés à leur tour,
puis la garde levée.

### Décision du 30 septembre 2026 — le suivi individuel, ouvert à `ADMIN_EMAILS`

**C'est la décision managériale explicite que ce README réservait depuis le
lot 3.** Noémie et Harry demandent à suivre chaque commercial pour
l'accompagner : sa maîtrise, formation par formation, et le détail question par
question — savoir sur quoi quelqu'un bute, pas seulement dans quelle formation.
La demande prime sur l'argument de l'outil d'évaluation (section 10), qui reste
écrit et qui reste vrai.

#### Ce qui s'ouvre, et à qui

**Le suivi individuel s'ouvre à `ADMIN_EMAILS`** (claim `admin`), et à aucun
autre mécanisme : tout administrateur voit tout. Au 25 novembre 2026 :
Noémie, Harry, Déthié. `QUALITE_EMAILS` n'y donne aucun accès. Le
bloc « Maîtrise par commercial » de l'écran 09, l'écran 06b et le chiffre
« maîtrise équipe » des cartes de formation (écran 11), écartés au lot 3, sont
réactivés.

#### Par le serveur, pas par les règles

`src/lib/serveur/maitrise-equipe.ts` lit avec le SDK Admin. **Aucune règle
Firestore n'a changé, et aucun test d'isolation n'est tombé** : `users/{uid}`
reste fermé à tout client autre que son propriétaire, administrateurs compris.
C'est donc toujours **la base** qui garantit qu'aucun commercial ne lit un autre
commercial. Ouvrir les règles aurait fait tomber trois tests (quatre avec une
requête de groupe), et donné à tout administrateur l'historique brut depuis
n'importe quel navigateur — plus que ce que l'écran montre.

Ce que le fichier garantit, vérifié à chaque exécution par
`tests/serveur/maitrise-equipe.test.ts` :

1. **`server-only`** — il ne part jamais au navigateur.
2. **Chaque fonction exportée commence par `await exigerAdmin()`.** Sans le
   rôle, elle lève et rien n'est lu — vérifié dans le texte, et sur
   l'émulateur, où l'on compte les accès à la base : zéro.
3. **`reponses` n'est lu que pour être compté.** La maîtrise vient des états par
   question — la même donnée que lit le parcours du commercial. Seule la
   répartition des réponses d'une question (écran 12) lit les options cochées,
   et n'en rend qu'un total par proposition : aucune réponse ne sort avec le
   nom de son auteur, ni son heure.
4. **Seules les routes `src/app/admin/` l'importent.**

**La même maîtrise que celle du commercial** : mêmes fonctions de calcul, mêmes
questions servies. Ce que Noémie lit est ce que le commercial voit sur son
accueil. La maîtrise d'équipe d'une formation est la moyenne des maîtrises
individuelles, **commerciaux qui n'ont pas encore joué comptés à zéro** — une
équipe dont la moitié n'a jamais ouvert une formation ne la maîtrise pas à 90 %.

#### Ce qui ne change pas

- **Aucun commercial ne voit les scores d'un autre.** C'est la base qui le
  tient, pas ce fichier.
- **Les taux par question restent anonymes**, et l'écran des statistiques
  continue de dire ce qui fait trébucher l'équipe sans nom. Depuis le
  1er octobre 2026, ils se calculent sur les états plutôt que dans
  `questionStats` — voir « Une source pour les taux », section 3.
- **Le podium de régularité reste ce qu'il est** : les trois meilleures séries
  — six noms au plus, aucun tant que moins de trois séries sont vivantes —, la
  régularité et non la maîtrise, le rang de chacun réservé à lui seul.

#### Un défaut trouvé en préparant la table rase

**Un compte neuf ne pouvait enregistrer aucune série.** Les règles exigent, à
chaque mise à jour de `users/{uid}`, un avatar de la palette et un nom de
séance valide ; la connexion ne posait ni l'un ni l'autre, et seule l'entrée
dans une séance collective les écrivait. Reproduit sur l'émulateur :
`PERMISSION_DENIED`, « Property avatar is undefined ». Rejoué de bout en bout sur l'émulateur
(`tests/depot/compte-neuf.test.ts`), avec l'ancienne forme du compte : **trois des
sept écritures du premier jour tombaient** — les deux crédits de série et le nom
de séance mémorisé. Les réponses, elles, passaient : un commercial neuf voyait
sa maîtrise avancer, mais aucune série, aucune étoile, aucune récompense ne
s'enregistrait. Rejoindre une séance posait les deux champs et « réparait » le
compte, ce qui explique qu'aucun compte de recette ne l'ait montré. Les tests ne le voyaient pas : leur
fixture `utilisateur()` posait les deux champs que la connexion oubliait — un
faux qui répondait ce qui rendait le code juste.

Le document d'un compte neuf est désormais construit par
`src/lib/auth/document-utilisateur.ts`, qu'emploient la connexion et le test de
régression — la table rase l'employait aussi, jusqu'à son retrait le
25 novembre 2026. La connexion pose aussi les deux champs sur un compte
existant qui ne les a pas, sans toucher à ceux déjà choisis.

#### Les délais, et ce qui reste non tranché

La maîtrise se lit par le serveur à chaque ouverture : la page s'affiche tout
de suite, et seuls le bloc « Maîtrise par commercial » et le chiffre
« maîtrise équipe » l'attendent, sous `Suspense`. Mesuré le 1er octobre 2026
sur un build de production, onglet au premier plan, trois tours partant de
Statistiques après rechargement :

| Écran | Tour 1 | Tour 2 | Tour 3 |
|---|---|---|---|
| Statistiques, chargement complet à froid | 1127 ms | 1177 ms | 2485 ms |
| Suivi d'un commercial | 1661 ms | 1576 ms | 354 ms |
| Écran 06b, une question | 2114 ms | 626 ms | 336 ms |
| Formations, chiffre « maîtrise équipe » affiché | 1024 ms | 896 ms | 1238 ms |

**Non tranché : l'écart entre ces délais et ce que coûtent les lectures.**
Firestore, une fois la connexion ouverte, répond en 300 à 800 ms, et le flux
serveur part à 12 ms : ni la base ni le streaming n'expliquent seuls les
pointes à 2 s et plus, ni pourquoi le troisième tour descend à 350 ms. La piste
la plus probable — la connexion du SDK Admin et ses caches qui chauffent d'un
tour à l'autre — n'a pas été démontrée. Ce n'est pas bloquant tant que l'écran
s'affiche tout de suite ; à reprendre si les délais grandissent avec dix
commerciaux et une banque complète.

### Décision du 25 novembre 2026 — trois périmètres et la population des commerciaux

**Les statistiques d'équipe ne portent plus sur « tout compte connecté qui n'est
pas administrateur ».** Elles portent sur les comptes dont l'adresse figure dans
l'annuaire Airtable des commerciaux actifs. La liste de Noémie ne dépend plus de
qui s'est connecté un jour, ni de qui a été oublié dans `ADMIN_EMAILS`.

#### Les trois périmètres, nommés par ce qu'ils ouvrent

| Ce qu'il ouvre | D'où il vient | Qui, au 25 novembre 2026 |
|---|---|---|
| Le back-office, la banque, les séances, le suivi individuel des commerciaux | `ADMIN_EMAILS`, claim `admin` | Noémie, Harry, Déthié |
| Les questionnaires et leurs résultats | `QUALITE_EMAILS`, claim `qualite` | Justine, Harry, Déthié |
| Le parcours d'entraînement, et la population suivie | annuaire Airtable `annuaire/commerciaux`, claim `commercial` | les commerciaux actifs de la table Commerciaux, dix ce jour-là |

Au 4 décembre 2026, la porte de la qualité est entière : l'espace `/qualite`
(B1 à B7) existe, et `accesQualite()` ouvre chacune de ses pages et chaque
`generateMetadata`. Celle des commerciaux reste posée à moitié : le claim
`commercial` décide de l'atterrissage depuis `/` (`atterrissage`,
`src/lib/navigation/espaces.ts`), mais le parcours ne le vérifie pas — un
compte du domaine hors annuaire y entre toujours. La population des
statistiques, elle, suit l'annuaire.

Les trois claims sont posés ensemble par la route de connexion, à partir des
deux listes d'environnement et du miroir `annuaire/commerciaux`. Un cookie
antérieur au déploiement n'a pas le claim `commercial` : il est refait à la
connexion suivante, sans perdre le parcours.

#### Pourquoi par le serveur

L'annuaire est lu dans son miroir Firestore, par le SDK Admin
(`src/lib/serveur/annuaire.ts`), jamais dans Airtable au moment de la requête :
une panne d'Airtable ne doit empêcher personne de se connecter, et le jeton
Airtable ne sort pas du serveur. Pour la même raison que le 30 septembre, aucune
règle Firestore n'a bougé : `users/{uid}` reste fermé à tout client autre que son
propriétaire, et la population est décidée par `lesCommerciaux()`
(`src/lib/serveur/maitrise-equipe.ts`), derrière `exigerAdmin`.

Deux états de l'annuaire ne se confondent pas avec « personne » :

- **Jamais synchronisé** : `ErreurAnnuaireAbsent`. Son message (« Lancez la
  synchronisation depuis l'écran Formations ») ne sort que dans le journal
  serveur : les erreurs des Server Components sont masquées en production, et
  aucun écran ne lit `message`. Les écrans affichent leur échec générique :
  « Maîtrise indisponible » et « Statistiques indisponibles » sur
  `/admin/statistiques`, « Maîtrise d'équipe indisponible » sur
  `/admin/formations`, et la page d'erreur de l'administration (« La panne vient
  du serveur ») sur le suivi d'un commercial et sur l'écran d'une question.
  **La composition de séance est indisponible** : ses taux sont chargés dans le
  même `Promise.all` que la banque, qui tombe tout entière (« Banque
  indisponible ») jusqu'au clic sur « Synchroniser ». D'où le « aussitôt » de la
  bascule, et le conseil de ne pas déployer juste avant une séance du jeudi. Un
  message d'erreur explicite reste à prévoir avec les maquettes. Une équipe vide
  ferait passer l'absence de données pour un chiffre. À la connexion, l'annuaire
  absent ne pose simplement pas le claim `commercial`.
- **Présent mais illisible** (`membres` absent ou qui n'est pas un tableau, un
  membre sans adresse) : `ErreurAnnuaireIllisible`. La connexion répond 503 et
  journalise, plutôt que de retirer le claim `commercial` à tout le monde. La
  synchronisation, elle, refuse d'écrire zéro membre : un Airtable muet laisse le
  miroir intact.

#### Ce qui change dans les chiffres de Noémie

Sortent les comptes connectés absents de l'annuaire : salariés non commerciaux,
commerciaux passés inactifs, comptes de test, et un commercial dont l'adresse
Airtable est fausse. Un administrateur présent dans l'annuaire, lui, **est
suivi** : la définition ne regarde plus `ADMIN_EMAILS`. Un sortant qui n'avait
jamais joué comptait à zéro dans la maîtrise d'équipe ; sa sortie fait monter la
moyenne. Les taux d'échec par question, l'écran d'une question et la composition
d'une séance suivent, puisque tout part de la même liste.

#### Ce qui ne change pas

- Les règles Firestore, et l'isolation entre commerciaux.
- Le parcours des commerciaux, et le podium (voir la limite plus bas).
- `scripts/bascule-commerciaux.ts` et `src/lib/statistiques/bascule.ts`
  décrivent toujours **l'ancienne** population : ils servent à fabriquer la
  colonne « avant » de la comparaison.

#### La bascule, dans l'ordre

1. Lancer `npm run commerciaux:bascule`, en lecture seule, sur la machine de
   Déthié avec son `.env.local`.
2. Si le script répond « BLOQUÉE » (un compte qui a déjà joué n'est pas dans
   l'annuaire : il perdrait son parcours), corriger Airtable, puis relancer.
3. Prévenir Noémie, à partir des sections 1, 4 et 5 du rapport : qui sort, la
   maîtrise d'équipe avant et après, les dix taux qui bougent le plus.
4. Déployer — après avoir vérifié que `QUALITE_EMAILS` existe sur Vercel (et
   dans `.env.local` pour `npm run build` et `npm run dev` en local) : sans elle, le build et toutes les pages
   échouent (voir `docs/mise-en-service.md`). **Vérifier aussi que le projet Vercel
   expose les variables système** (réglage par défaut), sinon chaque rapport
   d'état échoue : son lien vient de `VERCEL_PROJECT_PRODUCTION_URL`. Éviter la veille ou le jour d'une
   séance du jeudi.
5. Cliquer « Synchroniser » au back-office **aussitôt**. Jusque-là, les
   statistiques et la composition de séance sont en échec (annuaire absent) et
   les cookies restent sans claim `commercial`.
6. Vérifier le compte rendu de la synchronisation.

#### Les questionnaires : ce que la phase 2 a posé

Relevé le 26 novembre 2026, chaque point lu dans le code.

- **Le mail est le même pour tous.** Les plans d'action n'y figurent pas : ils
  se remettent à l'écran, à la fin de la passation (§13.11). Le mécanisme de
  variables reste (`{prenom}`, `{nom}`, `{questionnaire}`, `{score}`, `{seuil}`,
  `{date}`).
- **Les accolades se contrôlent à l'ouverture de l'édition.** Une variable
  inconnue est refusée, et une accolade isolée aussi (`Bonjour {prenom,`,
  `{{prenom}}`) : sans cela elle partirait telle quelle au salarié. Le rendu
  lève s'il en trouve une (`accoladeIsolee`, `src/lib/questionnaires/modele.ts`).
- **L'export CSV a une colonne « Horodatage Firestore »**, après « Mail » :
  l'heure de dernière écriture posée par Firestore, témoin indépendant de
  « Terminé le », que prend l'horloge du serveur applicatif. Depuis le 26
  novembre, d'autres colonnes la suivent (voir plus bas).
- **L'export a une empreinte.** La route de l'export CSV rend un en-tête
  `X-Empreinte-Fichier`, le SHA-256 du fichier rendu, et le journal d'audit
  inscrit la même valeur dans `details.empreinteFichier`. Un fichier rouvert puis
  réenregistré par un tableur n'a plus la même : le journal dit lequel est sorti
  d'ici.
- **Le courrier part par le SMTP de Gmail**, depuis le 30 novembre 2026
  (`src/lib/mail/smtp.ts`, Nodemailer) : `smtp.gmail.com`, port 587, STARTTLS
  exigé, authentifié par `MAIL_EXPEDITEUR` et le mot de passe d'application de
  cette boîte, `MAIL_MOT_DE_PASSE_APPLICATION` (seize lettres minuscules, sans
  espaces, validées au démarrage sans jamais citer la valeur). Il remplace l'API
  Gmail et son compte de service, dont la délégation au domaine exigeait un
  super-administrateur Workspace. Seul le transport a changé : file, bail, trois
  tentatives, « Relancer », modèles et destinataires sont les mêmes. Une erreur
  SMTP devient une `ErreurEnvoi` qui porte le code et la réponse du serveur
  (`codeSmtp`), le mot de passe et l'adresse expéditrice retirés ; une erreur
  que le module ne sait pas nommer remonte en panne, masquée de même. Le
  champ `idMessage` d'un envoi reçoit le `Message-ID` (il s'appelait `idGmail`
  avant le 30 novembre 2026, sans aucun document en base). Le serveur juge
  chaque destinataire à part : un rapport d'état dont une adresse est refusée
  (`550 5.1.1`, boîte supprimée) part aux autres et reste `envoye` — le refaire
  renverrait le mail aux acceptés —, mais le refus se voit : `destinatairesServis`
  ne porte que les acceptées, `destinatairesRefuses` les refusées avec leur code
  SMTP (jamais le texte du serveur), et les résultats de l'édition les montrent
  (`RapportEdition.destinatairesRefuses`). Tous refusés : un échec compté.
  Procédure : `docs/mise-en-service.md`.
- **Deux compteurs d'envois, pas un.** `envoisEnEchec` ne compte que les échecs
  définitifs (trois tentatives, `TENTATIVES_AUTOMATIQUES`) : ce sont ceux qui
  appellent « Relancer ». `envoisEnAttenteDeReprise` compte les échecs que la
  tâche planifiée reprendra d'elle-même.
- **Chaque « Relancer » accepté s'inscrit dans `journalAudit`** (depuis le
  4 décembre 2026) : `{ action: 'relance', envoiId, par, le }`, qui, quand, quel
  envoi, rien de plus, dans la transaction qui réserve l'envoi. Une relance
  refusée — mail déjà parti, bail tenu ailleurs, rappel sans objet — n'a rien
  fait partir et ne s'inscrit pas. C'était la seule action de l'espace qualité
  sans trace.
- **Les statuts d'un envoi vivent à un seul endroit**,
  `src/lib/questionnaires/envoi.ts` : la liste des statuts (dont `caduc`, pour un
  rappel qui n'est plus dû), les types d'envoi (`fin`, `rappel`, `rapport`), le nombre de
  tentatives automatiques et `echecDefinitif`. La passation, la file, l'éditeur
  et l'export CSV lisent le même module.
- **Trois exemptions d'index** dans `firestore.indexes.json` :
  `passations.reponses`, `passations.correction` et `envois.corps`, de la forme
  `{ collectionGroup, fieldPath, indexes: [] }`. Un test les garde
  (`tests/configuration/exemptions-index.test.ts`).

#### Les questionnaires : tentatives, rattrapage, échange avec Vanessa, rappel

Décidé le 26 novembre 2026 (conception, §13) à partir du contenu de Justine :
« 13 ou moins : refaites le quiz dans les 15 jours et échangez avec Vanessa. »
Construit côté serveur, chaque point relu dans le code ; **aucun écran n'existe
encore** (phase 3, après les maquettes). Le rappel (§13.5), proposé par Claude, a
été **validé par Déthié** au second retour du même jour (§13.7), avec le cron
unique, l'état `rattrapageClos` et l'absence de journal pour un geste sans effet
sur la case de Vanessa.

- **Tentatives.** Une passation est une tentative numérotée,
  `editions/{editionId}/passations/{uid}_{numero}`. Une nouvelle ne se crée
  qu'après un échec, sur une édition ouverte ; une réussite clôt le parcours du
  salarié (`commencer` répond alors 409). Chaque tentative a son mail de fin,
  `envois/{editionId}_{uid}_{numero}`. Après un échec, l'écran reçoit le score,
  l'énoncé des questions ratées et le plan de consolidation, **jamais** la
  correction ; après une réussite, la correction complète et le plan de réussite
  (`resultatAffiche`, `src/lib/serveur/passations.ts`).
- **Deux plans d'action** (§13.11), `plansAction.reussite` et
  `plansAction.consolidation`, exigés à l'ouverture et figés dans l'empreinte.
  Texte brut structuré : `# ` intertitre, `- ` élément de liste, toute autre
  ligne un paragraphe, une ligne vide sépare. Le serveur le découpe en blocs
  (`blocsDuPlan`, `src/lib/questionnaires/plan.ts`) ; aucun HTML n'est
  interprété. L'ouverture refuse un plan vide, une accolade, un élément ou un
  intertitre vide, un intertitre sans contenu sous lui, plus de 6 000
  caractères. La tentative enregistre `planRemis: 'reussite' | 'consolidation'`,
  colonne « Plan remis » de l'export.
- **Le seuil se compare exactement** : `reussi` vaut
  `bonnes × 100 ≥ seuil × total` (`corriger`, `modele.ts`). Le pourcentage
  stocké et affiché est **tronqué**, `floor(bonnes × 100 / total)` : avec un
  seuil entier, il ne contredit jamais la réussite (26 sur 29 : 89 %, échec ;
  l'arrondi affichait 90 % et réussissait). Les taux et le pourcentage de
  terminés du rapport d'état restent arrondis : ce sont des proportions de
  salariés, qui ne décident de rien.
- **Rattrapage.** L'échéance est la fin du dernier échec plus le délai de
  l'édition, `delaiRattrapageJours`, **en jours du calendrier de Paris, à la même
  heure** (`src/lib/questionnaires/rattrapage.ts`) : un changement d'heure ne la
  déplace pas. Le délai et le rappel (`rappelAvantEcheanceJours`, en jours avant
  l'échéance) sont **deux réglages du contenu** : proposés à 15 et 5 au brouillon
  neuf, validés à l'ouverture (un délai entier d'au moins 1, un rappel entier
  d'au moins 1, strictement inférieur au délai, sans ajustement), puis figés
  avec le contenu, dans l'empreinte. Une édition ouverte sans eux est une panne
  nommée (`ErreurReglagesRattrapage`, `reglagesDe`), jamais un retour à 15 et 5. Sept états : `aFaire`, `enCours`,
  `reussi`, `rattrapageAttendu`, `delaiDepasse`, `rattrapageClos` (un échec sur
  une édition close, ou une tentative interrompue par la clôture après un échec :
  plus d'échéance, plus de tentative possible) et `interrompu` (une tentative
  interrompue par la clôture, sans échec avant elle). L'échéance
  n'est pas imposée : on peut refaire le quiz après, tant que l'édition est
  ouverte. Les résultats d'une édition portent **deux taux** (réussite au premier
  passage, réussite finale, sur les salariés qui ont terminé au moins une
  tentative), des compteurs qui distinguent salariés et tentatives, et
  `cloture`, l'avertissement avant de clore (voir plus bas, « clôture »).
  `passationsTerminees` est devenu `salariesAyantTermine` dans la liste des
  questionnaires.
- **Échange avec Vanessa.** Une case par salarié et par édition, cochée par
  l'équipe qualité sur l'information de Vanessa, qui n'a pas accès à l'espace
  qualité :
  `editions/{editionId}/suivis/{uid}`, `{ echangeFaitLe, echangePar }`
  (`marquerEchange`, `POST /api/qualite/editions/{editionId}/suivis/{uid}/echange`,
  200 avec l'état en place). Cocher et décocher s'inscrivent dans `journalAudit`
  (action `echange`) ; un geste sans effet n'écrit ni ne journalise. La case
  n'est offerte qu'à un salarié qui a au moins une tentative échouée.
- **Rappel.** Un second texte de l'édition, `mailRappel`, exigé à l'ouverture et
  compris dans l'empreinte ; il accepte les variables du mail de fin plus
  `{echeance}`, que le mail de fin refuse. Il est dû `rappelAvantEcheanceJours`
  jours avant l'échéance, en jours du calendrier de Paris (avec 15 et 5, le matin
  de J+10 ; avec 30 et 5, de J+25 ; jamais le jour même), à un salarié encore en
  `rattrapageAttendu` — jamais après l'échéance. Il passe par la file des mails :
  `envois/{editionId}_{uid}_{numero}_rappel`, `type: 'rappel'`, trois tentatives
  automatiques puis « Relancer ». **Il se revérifie au moment de partir** : un
  rappel qui n'est plus dû (le salarié a réussi ou recommencé, l'édition est
  close, l'échéance est passée) passe à l'état terminal `caduc`, avec
  `motifCaduc` et `caducLe`, sans mail ; « Relancer » le refuse (409) et le CSV
  l'écrit « Sans objet, plus dû ».
- **La tâche planifiée de 8 h UTC** fait maintenant quatre choses, dans cet
  ordre : les synchronisations (formations, annuaire), la planification des
  rappels dus (`planifierRappels`), celle des rapports d'état à la qualité
  (`planifierRapports`, chaque lundi ; voir plus bas), puis la reprise de la file
  des mails (`reprendreEnvois`) : un rappel ou un rapport planifié part dans la
  même exécution. **Toujours un seul cron** (`vercel.json`), à 9 h à Paris l'hiver
  et 10 h l'été (section 6).
- **L'export CSV compte une ligne par tentative** et vingt colonnes. Après
  « Horodatage Firestore » viennent l'état du salarié, ses trois comptes en clair
  (« Échecs », « Réussites », « Tentatives non terminées »), l'échéance, « Échange
  fait le », « Échange par » — répétés sur chacune des lignes du salarié —, puis
  « Rappel », celui de la tentative de la ligne, et, en dernière colonne,
  « Interrompue le », qui n'est remplie que sur une tentative interrompue par la
  clôture.
- **Les comptes de tentatives se disent en clair** (décidé le 28 novembre 2026,
  conception §13.8). Le résumé par salarié (`ResumeSalarie`) porte `echecs`,
  `reussites` et `nonTerminees` (en cours, ou interrompue par la clôture), et
  son total `tentatives` est retiré : aucun écran n'existe, et un total ne dit
  pas ce que disent les trois comptes. L'export en fait trois colonnes, des
  nombres nus répétés sur chaque ligne du salarié, sans « (s) ».
  `decrireTentatives` (`src/lib/questionnaires/comptes.ts`, pur) les met en
  une phrase : « 1 échec, 1 tentative non terminée », « 2 échecs », « 1 réussite
  après 1 échec », « aucune tentative » ; un compte nul est omis. **La raison** :
  un compte global se lit « il a raté deux fois », alors que le salarié a raté
  une fois et abandonné une fois, et ces deux situations n'appellent pas la même
  action. Trois textes du serveur écrits au hasard sont corrigés au passage :
  la synchronisation de l'annuaire (`src/lib/airtable/annuaire.ts`), celle des
  sujets (`src/lib/airtable/synchronisation.ts`, « 1 est enregistré », « n sont
  enregistrés ») et la validation de l'environnement
  (`src/lib/env/validation.ts`, « Renseignez-la » ou « Renseignez-les »).

#### Les questionnaires : clôture, rapport d'état à la qualité

Décidé le 26 novembre 2026, au second retour (conception, §13.7), pour la
clôture ; le rapport d'état est décidé le 28 novembre (§13.8). Construit côté
serveur ; chaque point est relu dans le code. L'effectif modifiable et le
rapport final récupérable sont décidés le 30 novembre (§13.9) et construits de
même. **Aucun écran n'existe encore.**

- **La clôture ferme chaque tentative en cours**, dans la même transaction que
  le changement de statut de l'édition (`cloreEdition`,
  `src/lib/serveur/questionnaires.ts`). Chacune passe à `statut: 'interrompue'`,
  avec `motifInterruption: 'cloture'` et `interrompueLe` ; ni score, ni
  correction, ni mail, et les réponses déjà données restent telles quelles. Dans
  six mois, un abandon se distingue ainsi d'une main coupée par la clôture.
  L'entrée du journal d'audit compte les tentatives fermées
  (`details.tentativesInterrompues`). **La clôture n'est jamais bloquée** : un
  salarié qui laisse une tentative ouverte bloquerait l'audit pour toujours.
- **Une tentative interrompue est terminale**, comme une tentative terminée.
  `repondre` et `terminer` la refusent (`ErreurEtat`, « Votre tentative a été
  interrompue par la clôture du questionnaire… »), `commencer` répond « clos », et
  `lirePassation` la rend avec `interrompueLeMs` et **sans ses réponses**, qui
  restent en base et ne sortent dans aucun export. Un `terminer` concurrent de la
  clôture se rejoue après elle, ou elle après lui : une tentative n'est jamais à
  la fois terminée et interrompue. Aucun rappel n'est dû après une interruption,
  et un rappel déjà planifié passe en `caduc` (« L'édition est close. »).
- **Un septième état, `interrompu`.** Sur l'édition close, un salarié dont la
  tentative la plus récente a été interrompue est `rattrapageClos` s'il avait
  échoué avant, `interrompu` sinon. Libellé du CSV : « Interrompu par la
  clôture ».
- **Aucune limite de 500 écritures à contourner.** Firestore ne borne plus le
  nombre d'écritures d'une transaction : la limite est la taille de la requête,
  10 Mio (quotas relus le 26 novembre 2026, commentaire de `cloreEdition`). Une
  clôture écrit n + 2 documents, n étant au plus le nombre de salariés ; une
  centaine de comptes en reste très loin. Aucun découpage n'est construit.
- **L'avertissement de clôture** (`ResultatsEdition.cloture`) a la forme
  `{ rattrapageAttendu, dontEnCours, enCoursSansEchec, derniereEcheance }` :
  « 3 salariés en rattrapage attendu, dont 1 en cours de passation », et, à
  part, le nombre de tentatives en cours sans échec antérieur, que la clôture
  fermera aussi.
  - `rattrapageAttendu` compte les salariés qui ont un échec, aucune réussite, et
    soit une échéance pas encore passée, soit une tentative en cours depuis
    l'échec **quelle que soit alors l'échéance** : l'échéance n'est pas imposée.
    En `parEtat`, ces derniers restent `enCours` ; seul l'avertissement les
    compte dans le rattrapage.
  - `dontEnCours` compte ceux d'entre eux dont la tentative la plus récente est en
    cours ; `enCoursSansEchec` compte les tentatives en cours sans échec avant
    elles.
  - **Invariant, sur une édition ouverte** : `dontEnCours + enCoursSansEchec`
    vaut `compteurs.tentativesEnCours`. Chaque tentative que la clôture fermera
    est annoncée une fois et une seule.
  - `derniereEcheance`, **en millisecondes et sans suffixe `Ms`** (le nom suit la
    lettre du brief), est la plus tardive des échéances **à venir** ; `null`
    s'il n'y en a aucune. Sur une édition close, tout vaut 0 et `null`.
  - Au passage, `compteurs.tentativesEnCours` compte les lignes `enCours`, et
    `compteurs.tentativesInterrompues` est nouveau. `rattrapagesAttendus` et
    `derniereEcheanceMs` n'existent plus : aucun écran ne les lisait.
- **L'export et l'attestation** donnent une ligne à la tentative interrompue : le
  statut « Interrompue par la clôture », aucun score, résultat, plan, mail ni
  rappel, et l'état du salarié répété comme sur ses autres lignes. La colonne
  « Interrompue le », la dernière, donne l'instant de la clôture (heure de Paris).
  L'« Horodatage Firestore » est celui de la dernière réponse : la clôture ne
  touche pas à `majLe` (commentaire de `LignePassation.majLeMs`,
  `src/lib/questionnaires/csv.ts`). La note jointe à l'export dit qu'une
  tentative interrompue n'a ni score ni mail, et que ses réponses restent en
  base. Une tentative interrompue sans `motifInterruption: 'cloture'` ou sans
  `interrompueLe` est une panne, pas une ligne.
- **Le récapitulatif nominatif décidé le 26 novembre est supprimé** (28
  novembre 2026, §13.8). Le mail faisait circuler une information RH sensible :
  il nommait les salariés en échec à un questionnaire sur les violences sexistes
  et le handicap, dans des boîtes où elle s'archive et se transfère. L'auditeur
  demande la couverture et le traitement, pas la liste ; les noms restent dans
  l'espace qualité. Avec lui disparaissent `mailRecapitulatif`, `{liste}` et
  `{nombre}`, `planifierRecapitulatifs`, les marqueurs `signalements`, le type
  d'envoi `recapitulatif` et `recapitulatifs` (compte rendu du cron et résultats).
- **Le rapport d'état le remplace, et ne nomme personne.** Un mail par édition
  ouverte, **chaque lundi** (date de Paris) au passage du cron de 8 h UTC, puis
  un dernier **à la clôture**, adressé aux destinataires que porte le
  questionnaire (`destinatairesRapport`, réglés dans l'espace qualité). Il donne le titre, la
  date d'ouverture, la clôture prévue, le nombre de salariés concernés, ceux qui
  ont terminé et leur pourcentage, ceux qui étaient au-dessus du seuil au premier
  passage, ceux en rattrapage et, parmi eux, ceux dont le délai est dépassé
  (rattrapage abandonné compris), ceux qui n'ont pas commencé, et un lien vers
  l'écran qualité de l'édition. Un test cherche, dans l'objet et le corps entiers
  du rapport du lundi comme de celui de la clôture, chaque nom, adresse et uid
  d'un jeu de cinq salariés, et dans la liste `rapports` des résultats : il ne
  trouve rien, et le détecteur a son propre test positif.
- **Le modèle, `mailRapport`**, est le troisième texte de l'édition, exigé à
  l'ouverture. Il accepte onze variables, toutes des chiffres, des dates ou un
  lien : `{questionnaire}`, `{ouverteLe}`, `{cloturePrevue}`, `{concernes}`,
  `{termines}`, `{pourcentageTermines}`, `{reussisPremierPassage}`,
  `{enRattrapage}`, `{delaiDepasse}`, `{pasCommence}` et `{lien}`. `{prenom}`,
  `{nom}`, `{score}`, `{seuil}` et `{echeance}` sont refusées à l'ouverture, avec
  un message qui dit pourquoi, et de nouveau au rendu. Les chiffres sont des
  nombres nus ; `{pourcentageTermines}` s'écrit comme `{score}` (« 33 % »).
- **Le modèle par défaut**, `MODELE_RAPPORT_PAR_DEFAUT`, est un texte d'exemple
  posé dans un brouillon neuf : des lignes « libellé : n », dont « Salariés
  concernés (effectif déclaré par la qualité) : {concernes} », et en dernière
  ligne « Ce mail ne nomme aucun salarié ». Il passe la validation ; le brouillon
  neuf ne s'ouvre pourtant pas sans effectif. **Le texte est à valider par
  Déthié.**
- **L'effectif concerné et la clôture prévue** sont deux champs de l'édition.
  `effectifConcerne`, un entier d'au moins 1, est **exigé à l'ouverture** :
  l'outil n'a aucune liste du personnel, donc c'est la qualité qui déclare
  combien de salariés sont concernés, et le rapport dit que l'effectif est
  déclaré. Il n'est **pas dans l'empreinte** et reste modifiable tant que
  l'édition est ouverte (voir « L'effectif se modifie, et se journalise »).
  `cloturePrevueLe`, une date `AAAA-MM-JJ`, est dans l'empreinte comme le
  modèle ; elle est facultative ; mal formée, elle donne un 400 à
  l'enregistrement ; absente, le rapport écrit « non fixée ».
- **Les chiffres** (`src/lib/questionnaires/rapport.ts`, pur) réemploient les
  fonctions des résultats : les taux viennent de `tauxDesSalaries`, les états
  d'`etatSalarie` et d'`echeanceRattrapage`. `pasCommence` vaut `max(0, effectif −
  salariés ayant au moins une tentative)`. **`pourcentageTermines` n'est pas
  borné** : un « 120 % » est le seul signe d'un effectif déclaré trop bas, alors
  que `pasCommence` est borné. Ce chiffre se corrige en modifiant l'effectif,
  sans rouvrir l'édition.
- **Le rapport du lundi.** `planifierRapports` ne fait rien hors du lundi de
  Paris. Il lit les tentatives par projection, sans nom ni adresse, puis une
  transaction relit **le seul document de l'édition** : close, rien ; envoi du
  jour déjà là, `dejaLa` ; sinon `create()` de
  `envois/{editionId}_rapport_{AAAA-MM-JJ}`. `cloreEdition` écrit ce document :
  les deux se sérialisent. Compte rendu : `{ planifies, dejaLa, erreurs }`. Une
  édition illisible est journalisée et comptée en erreur, les autres passent.
- **Le rapport de clôture.** `cloreEdition` lit désormais **toutes** les
  tentatives dans sa transaction, avant toute écriture, calcule le rapport à
  `Date.now()`, pris une fois, sur ces lectures et `create()` l'envoi
  `envois/{editionId}_rapport_cloture` dans la même transaction que les
  interruptions, l'édition et le journal. La route `clore` le confie à `after()` ;
  la reprise le prend après le bail de cinq minutes. **S'il ne peut pas être
  établi** (`RapportIllisible`), la clôture se fait quand même et l'édition
  porte `rapportClotureEnEchec: { motif, le }`, écrit dans la même transaction :
  une phrase fixe, sans donnée nominative, qui dit ce qui manque et quoi faire.
  Les résultats l'exposent en `rapportClotureEnEchec: { motif, leMs } | null`.
  Ce rapport peut ensuite être produit après coup (« Le rapport final se
  récupère »).
- **`closeLe` vient de l'horloge du serveur applicatif.** `cloreEdition` prend
  `clotureMs = Date.now()` une fois par passage de la transaction, et
  `Timestamp.fromMillis(clotureMs)` en fait l'instant que portent le calcul du
  rapport, `closeLe`, `interrompueLe`, le `le` du marqueur et le `le` du journal
  `cloture` ; `FieldValue.serverTimestamp()` n'y figure plus. C'est le principe de
  `termineLe`, pris à `Timestamp.now()` par `terminer`. C'est ce qui garantit
  qu'un rapport final refait donne les chiffres de la clôture : avec l'horodatage
  du commit, une échéance tombée entre le calcul et le commit les aurait changés.
- **L'effectif se modifie, et se journalise** (30 novembre, §13.9). Un
  recrutement en cours de campagne change l'effectif : il n'est plus figé à
  l'ouverture. Un seul champ, `effectifConcerne`, sur le document de l'édition ;
  `empreinteDe` le met de côté avant de sérialiser, `ouvrirEdition` le recopie à
  côté du statut, et seul `modifierEffectif(editionId, effectif)` le change
  ensuite. Il exige le rôle qualité, une édition **ouverte** (409 sur un
  brouillon, ou sur une édition close dont l'effectif est figé) et un entier d'au
  moins 1 (422 ; 400 si ce n'est pas un nombre). Une valeur égale à celle en
  place n'écrit rien. Sinon l'édition et une entrée de `journalAudit` s'écrivent
  dans la même transaction : `action: 'effectif'`, `par`, `le`, `empreinte` et
  `details: { ancien, nouveau }`. La route est `POST
  /api/qualite/editions/{editionId}/effectif`, corps `{ effectif }`, 200 avec
  `{ effectifConcerne }` ; le 403 passe avant le 400. Le rapport du lundi se
  calcule dans sa transaction, sur l'édition relue : il porte l'effectif de
  l'instant. La valeur figée du test d'empreinte est recalculée.
- **Le changement d'effectif se dit dans le rapport** (§13.9). Après le corps du
  modèle, sans variable à placer, une ligne par changement depuis le rapport
  précédent de l'édition : « Effectif porté de 24 à 26 le 8 décembre. » Date de
  Paris sans l'année, « 1er » compris, ordre chronologique, aucun nom (`par`
  n'en sort pas). Fenêtre : après le dernier rapport de l'édition (exclu), ou
  depuis l'ouverture, sans borne haute — tout ce que la transaction a lu, même
  un changement validé pendant le passage du cron. Chaque envoi de rapport porte
  `instantMs`, départ de la fenêtre suivante : `max(instant des chiffres,
  dernier le lu)`, `closeLe` pour la clôture et le rapport final refait, qui
  donnent donc la même ligne. Le journal et les rapports se lisent dans la
  transaction qui lit l'effectif.
- **L'effectif d'ouverture et de clôture vit dans le journal.** L'empreinte ne
  l'atteste plus : l'entrée `ouverture` porte `details: { numero,
  effectifConcerne }` et l'entrée `cloture` `{ numero, tentativesInterrompues,
  effectifConcerne }`. `ResultatsEdition.effectif` vaut `{ courant, ouverture,
  historique, incoherent }` : `historique` se lit dans le journal (deux égalités,
  `editionId` et `action`, sans index composite), trié par date ; `ouverture`, dans
  l'entrée d'ouverture, ou `null`. `incoherent` vaut `true` quand la chaîne ne se
  tient pas — pas d'ouverture lisible, un `ancien` qui n'est pas la valeur
  précédente, ou une valeur courante qui n'est pas la dernière : l'effectif a
  été écrit hors de l'outil. C'est un signal, symétrique d'`empreinteVerifiee`,
  jamais une panne.
- **Le rapport final se récupère** (30 novembre, §13.9). Une édition close dont
  l'envoi `envois/{editionId}_rapport_cloture` manque se répare par
  `produireRapportFinal(editionId)`, derrière `exigerQualite`, route `POST
  /api/qualite/editions/{editionId}/rapport-final` (204, l'envoi part par
  `after()`). Une transaction lit l'édition, ses tentatives et l'envoi avant toute
  écriture, puis calcule par `envoiDuRapportDeCloture` — la fonction que partagent
  la clôture et le rapport final — à l'instant `closeLe`, avec l'effectif figé et
  les tentatives interrompues relues comme en cours. Elle `create()` l'envoi,
  supprime `rapportClotureEnEchec` et journalise `action: 'rapportFinal'`
  (`details: { envoiId }`). Elle refuse en 409 une édition non close et un
  rapport déjà présent ; si les données sont toujours illisibles, rien n'est
  écrit, le marqueur reste, la cause va à `console.error` et le refus dit « Le
  rapport final ne peut toujours pas être établi », avec le motif fixe. `closeLe`
  absent est une panne, pas un refus. Les résultats portent `rapportFinal : {
  envoiId, existe, statut, envoyeLeMs, definitif, aProduire }`, où `aProduire`
  vaut `statut === 'close' && !existe`. Quatre causes donnent un 409 : après
  tout 409, l'écran relit les résultats au lieu de lire le message.
- **Les envois** du rapport, `type: 'rapport'`, portent `moment`
  (`hebdomadaire` ou `cloture`), `jour`, `chiffres` (sept nombres, figés), `objet`
  et `corps`, puis les champs de la file. Ni nom, ni adresse, ni uid, et pas de
  champ `destinataire`.
- **Les destinataires se relisent à chaque départ.** La liste du questionnaire de
  l'édition (`destinatairesRapport`) est lue au moment de la réservation —
  premier envoi, reprise, « Relancer » —, dans la transaction qui réserve, et non
  figée dans le document : une adresse retirée de la liste ne reçoit plus rien,
  parce que les destinataires se jugent à l'instant de l'envoi. Un envoi parti
  écrit `destinatairesServis`, les adresses que le serveur a acceptées, et
  `destinatairesRefuses`, celles qu'il a refusées avec leur code. Une liste
  relue vide, ou qui porte une adresse mal formée ou hors du domaine, donne un
  `echec` compté, sans connexion SMTP, et rien ne part, pas même aux autres
  adresses : « Le questionnaire n'a aucun destinataire pour son rapport d'état.
  Corrigez la liste dans l'espace qualité, puis relancez-le. », ou « La liste des
  destinataires du rapport d'état contient une adresse mal formée ou hors du
  domaine : il n'est pas parti. Corrigez la liste dans l'espace qualité, puis
  relancez-le. » C'est une défense en profondeur : l'enregistrement les refuse
  déjà. Le bail, les trois tentatives
  automatiques et « Relancer » sont ceux des autres envois, et le rapport ne se
  revérifie pas au départ. Un envoi accepte une liste : `MessageAEnvoyer.a` est une
  adresse ou une liste, rendue dans un seul en-tête `To: a, b, c` ; chaque adresse
  passe `estAdresseSimple`, qui refuse la virgule, l'espace et la fin de ligne
  (`src/lib/mail/smtp.ts`).
- **Les destinataires sont un réglage du questionnaire** (§13.9), pas une
  variable d'environnement : une décision métier se règle dans l'interface ; un
  contrôle d'accès ou un secret reste une variable ; un attribut qui suit une
  personne est un champ de sa ligne Airtable. `creerQuestionnaire` initialise
  `destinatairesRapport` avec `QUALITE_EMAILS`, normalisée et validée comme une
  modification : une adresse refusée fait échouer la création (409, « Corrigez
  QUALITE_EMAILS… »). Un questionnaire sans le champ se lit comme
  `QUALITE_EMAILS` ; un champ illisible se lit `null` : la liste le signale sans
  tomber, l'envoi échoue (compté, sans Google, « La liste des destinataires du
  rapport d'état est illisible… »), et une modification le répare. La qualité la change par
  `POST /api/qualite/questionnaires/{questionnaireId}/destinataires`, corps
  `{ adresses }`, derrière `exigerQualite()` (403 avant tout 400). **Fail-closed** :
  une seule adresse vide, mal formée ou hors du domaine, ou une liste vide, et
  rien n'est écrit (422, l'adresse nommée : « seules les adresses du domaine
  medere.fr sont acceptées »). Une adresse à caractère de contrôle ou invisible
  (`harry\u200b@medere.fr`) est refusée, à l'enregistrement comme à l'envoi.
  Normalisée (espaces, casse, doublons), la même liste — comparée comme un
  ensemble, dans les deux sens — n'écrit rien ; sinon une écriture et une entrée `journalAudit`
  `destinatairesRapport` (qui, quand, `ancien`, `nouveau`). `listerQuestionnaires`
  expose la liste et son historique, lu par une seule requête sur l'action.
- **Les destinataires ne sont pas l'accès.** Le claim `qualite` ne lit que
  `QUALITE_EMAILS` (`calculerClaims`, à la connexion), jamais
  `destinatairesRapport`. Retirer quelqu'un des destinataires ne lui retire pas
  l'accès ; l'y ajouter ne le lui donne pas.
- **Le lien et `VERCEL_PROJECT_PRODUCTION_URL`.** Le lien vaut
  `{adresse}/qualite/editions/{editionId}` (`src/lib/serveur/rapports.ts`).
  La documentation Vercel (« System environment variables », relue le 28
  novembre 2026) dit de cette variable qu'elle est disponible à la construction
  **et à l'exécution**, qu'elle donne le plus court des domaines personnalisés de
  production, sinon le `vercel.app`, qu'elle est posée même sur une
  prévisualisation, et qu'elle ne porte pas le protocole : le code ajoute
  `https://`. **Elle est obligatoire en production** (`NODE_ENV ===
  'production'`) : sans elle, le rapport échoue (`RapportIllisible`), et il
  n'y a **jamais** de lien local dans un mail. Le garde porte sur `NODE_ENV` et
  non sur `VERCEL`, qui est elle aussi une variable système et disparaît avec le
  même réglage. Hors production, le repli est `http://localhost:3000`. Aucune
  variable `URL_APPLICATION` n'est ajoutée.
- **Le cron enchaîne** formations, annuaire, `planifierRappels`,
  `planifierRapports`, puis la reprise. Une panne des rapports est journalisée
  (« Planification des rapports d'état interrompue ») et dite sans détail dans la
  réponse ; la reprise passe quand même.
- **Ce que la qualité voit.** `resultatsEdition`, donc l'attestation, porte
  `rapports` : une entrée par rapport, les hebdomadaires par jour puis celui de
  la clôture, toujours le dernier, `{ envoiId, moment, jour, statut, envoyeLeMs,
  definitif }`, sans aucune donnée nominative ; `rapportClotureEnEchec` ; `effectif`
  et `rapportFinal`. Rien
  n'en figure dans le CSV, ni côté salarié.

#### Limites connues

- **Le podium ignore le claim `commercial`.** Il lit tout `users/`, et les règles
  Firestore ne connaissent pas ce claim. Un non-commercial qui écrirait à la main
  dans son propre `users/{uid}` pourrait se donner une régularité et entrer au
  podium. C'est de la triche sur ses propres données : notée, non traitée,
  décision de Déthié du 25 novembre 2026. Tant que le parcours ne lit pas le
  claim `commercial`, un non-commercial joue par l'interface comme tout le
  monde, et peut donc entrer au podium par une régularité réelle.
- **Un doublon de mail reste possible dans le pire cas.** `/api/airtable/sync`
  porte `maxDuration = 60`. Dans le pire cas — deux synchronisations, la planification des
  rappels et des rapports d'état, 12 s de relance Slack le mardi, 30 s de reprise, puis une vague de 40 s partie juste avant la borne —,
  Vercel coupe la fonction : les envois en vol restent `enCours`, le bail de cinq minutes
  expire, et la reprise du lendemain les renvoie, en comptant une tentative.
  Déthié l'accepte : c'est noté, pas corrigé.
- **Une variable système absente en production fait échouer chaque rapport.**
  C'est voulu : aucun mail ne part avec un lien local. À la clôture, l'échec se
  voit dans les résultats (`rapportClotureEnEchec`). Pour le rapport du lundi, il
  n'apparaît que dans le compte rendu du cron et dans les journaux. Une validation
  au démarrage, dans `src/lib/env/serveur.ts`, le dirait plus tôt ; elle n'est
  pas ajoutée.
- **Le marqueur `rapportClotureEnEchec` se lève par `produireRapportFinal`,
  pas tout seul.** Rien ne recrée le rapport de clôture sans ce geste, et il
  n'y a pas de « Relancer » tant qu'aucun envoi n'existe. Tant que la cause (une
  tentative illisible, la variable système absente) n'est pas réparée, l'action
  échoue en 409 et le marqueur reste.
- **Une tentative illisible rend tout le rapport illisible**, plutôt qu'un
  rapport faux. À la clôture, la clôture passe alors sans rapport, et le marqueur
  le dit ; le rapport du lundi, lui, compte l'édition en erreur.
- **Le rapport de clôture se calcule à `Date.now()`, dans la transaction.** Si
  elle se rejoue, les chiffres se recalculent sur la nouvelle lecture, ce qui est
  voulu : chaque passage prend son propre instant, et celui qui est validé écrit
  le sien dans `closeLe`. Dans la course entre la clôture et « Terminer », le rapport voit
  `termines` à 1 ou à 0 selon l'ordre de passage.
- **La transaction de clôture lit toutes les tentatives de l'édition.** Le SDK
  Admin verrouille ce qu'une transaction lit : un `terminer` qui tombe pendant la
  clôture attend sa fin, quelques dizaines de millisecondes.
- **Aucune exemption d'index** n'est ajoutée pour `envois.chiffres`, une map de
  sept nombres.
- **Le test « même transaction » injecte une panne**
  (`vi.spyOn(Transaction.prototype, 'create')`, dans
  `tests/serveur/questionnaires.test.ts`). Le faux ne décide que de l'échec d'un
  appel : ce qui est vérifié, c'est que la vraie transaction de l'émulateur ne
  commet rien. Aucun moyen de faire échouer une écriture entre deux autres sans
  injection n'a été trouvé.

### Décision du 4 décembre 2026 — les mails restent en texte brut

**Les trois mails des questionnaires — fin, rappel, rapport d'état — partent en
`text/plain`, et y restent.** Ce n'est pas un report : la question est tranchée,
et ne se rouvre pas sans un fait nouveau.

Elle s'est posée sur le mail de fin de Justine, dont les listes avaient perdu
leurs puces au collage et qu'elle avait peut-être souligné. Le texte brut ne
connaît ni soulignement ni gras ; les listes, elles, s'y écrivent avec des
numéros et des tirets, et c'est ainsi que le mail est saisi.

Passer en HTML, avec sa version texte, coûtait un lot d'une journée et demie à
deux : un format d'écriture à étendre (gras, listes numérotées) avec son
analyseur et ses refus, un rendu double où chaque variable s'échappe côté HTML,
un gabarit que les maquettes ne dessinent pas et qu'Outlook déforme, un aperçu
fidèle dans l'éditeur, des tests et un vrai envoi vers deux messageries. **Le
gain se limitait au rendu de quelques listes**, que les puces en texte brut
couvrent déjà. Décidé par Déthié, sur cette analyse.

### Lot 18 — l'écran des récompenses, et l'accueil corrigé

Mêmes conditions que les mesures précédentes : build de production servi sur
le port 3000, Pixel 7 émulé, 9 Mbps, 85 ms, processeur bridé ×4, cache vide,
compte jetable et cookie de cinq minutes lu dans un fichier — compte et fichier
supprimés après. Banque de production du 25 septembre 2026.

#### Poids transféré

| | lot 17 · accueil | **lot 18 · accueil** | lot 18 · récompenses |
| --- | --- | --- | --- |
| tiers Google | 389,2 ko | 392,7 ko | 392,7 ko |
| scripts de l'application | 379,5 ko | **380,4 ko** | 374,5 ko |
| polices | 118,3 ko | 118,3 ko | 118,3 ko |
| styles | 7,4 ko | **7,9 ko** | 7,9 ko |
| document | 7,4 ko | **11,4 ko** | 10,7 ko |
| pictos et formes | *non compté* | 21,7 ko | 29,7 ko |
| préchargements et favicon | 4,4 ko | **9,0 ko** | 7,0 ko |
| **total transféré** | **906,2 ko** | **941,3 ko** | **940,9 ko** |

**+35,1 ko sur l'accueil, et ce lot n'en porte qu'environ trois.** Ligne à
ligne :

- **pictos et formes, 21,7 ko** : pas un coût nouveau, une erreur de mesure
  corrigée — voir « Ce que pèse vraiment un écran ». Rapporté au vrai chiffre
  du lot 17 (≈ 928 ko), l'écart tombe à **+13,4 ko**.
- **préchargements, +4,6 ko** : le lien « Récompenses » (2,2 ko, ce lot) et
  celui de la série (2,4 ko, lots précédents).
- **document, +4,0 ko** : les données rendues au serveur depuis le
  21 septembre.
- **scripts +0,9 ko, styles +0,5 ko** : ce lot pour les styles de l'écran 04b ;
  les scripts ne se séparent pas des lots intermédiaires sans remesurer `main`.
- **tiers Google, +3,5 ko** : reCAPTCHA Enterprise, qui varie de ±3 ko d'une
  mesure à l'autre sans que rien ne change chez nous.

#### Le délai entre le clic et l'affichage

Accueil → entrée de la barre latérale, sept échantillons par route, en
alternance, profil neuf à chaque fois :

| accueil → | squelette peint | écran peint (étendue) |
| --- | --- | --- |
| Récompenses | **175 ms** | **2 545 ms** (1 331 – 3 882) |
| À revoir, en référence | 167 ms | 1 672 ms (1 016 – 2 888) |

**Le squelette tient** : la frontière `loading.tsx` de la nouvelle section
répond comme celle de « À revoir ».

**L'écran des récompenses est plus lent d'environ 0,9 s en médiane, et ce
n'est pas tranché.** Ce qui a été écarté, mesuré : le rendu serveur (≈ 450 ms
contre ≈ 420 ms à chaud) et le fragment de la route (8,2 ko contre 9,2 ko
gzip). L'écart est dans l'arrivée de la réponse au navigateur, très dispersée
sur les deux routes — les deux séries se recouvrent. Hypothèse plausible, non
démontrée : le fil principal bridé est occupé par l'accueil, qui dans ce
harnais reste sur « session expirée » avec un SDK qui réessaie.

**Et un écart de référence qui n'est pas tranché non plus.** Au lot 17,
accueil → « À revoir » peignait son squelette en ~68 ms ; ce lot mesure
167 ms sur le même trajet. Le script n'est pas le même — celui-ci clique
l'entrée de la barre latérale, celui du lot 17 cliquait autrement —, et
l'écart peut tenir à l'instrument autant qu'au produit. Le poursuivre coûterait
plus qu'il ne rapporte ; il est noté pour ne pas être redécouvert.

### Les premiers tests d'écran

`tests/ecrans/session-participant.test.tsx` — dix-neuf tests à leur écriture,
le 16 septembre 2026, sur `SessionParticipant`, l'écran des dix téléphones. Vitest, déjà là,
`@testing-library/react` et `happy-dom` en plus ; pas d'émulateur, quelques
secondes d'exécution.

**Ils répondent à la troisième question**, celle qu'aucun test ne posait : les
règles disent ce qu'on a le droit d'écrire, le dépôt ce qu'on écrit, ceux-ci ce
qui s'affiche. Cet écran croise cinq statuts de séance avec cinq états de vote ;
six combinaisons au plus avaient jamais été vues à la main.

**Règle de rédaction : par rôle et par texte visible, jamais par classe ni par
structure.** Une seule entorse a été nécessaire et elle est instructive :
chercher le nom « Jordan » par chaîne exacte échoue, parce qu'il partage son
nœud de texte avec « · vous ». Le motif `/Jordan/` interroge ce que la personne
lit ; la chaîne exacte interrogeait la composition de la phrase.

**Deux constats de l'écriture même de ces tests :**

- La révélation du classement dure plusieurs secondes — c'est l'exception
  assumée à `prefers-reduced-motion`. Le test **attend la mise en scène** au
  lieu de la désarmer : désarmer reviendrait à vérifier un écran que personne ne
  verra.
- Un test écrit depuis la règle du QCM multiple a échoué, et il avait raison de
  le faire. Voir ci-dessous.

### La consigne du QCM multiple

Une ligne au-dessus des options, sur les **trois** écrans qui posent une
question — la série, la séance côté participant, l'écran projeté :

> Plusieurs réponses attendues — une réponse incomplète est comptée fausse.

Le groupe d'options porte `role="group"`, un nom et un `aria-describedby` qui
désigne cette consigne : elle est annoncée une fois à l'entrée du groupe, pas
répétée à chaque option. Composants `ConsigneReponses` et `GroupeDeReponses`.

**Ajout hors maquette, documenté dans `docs/design-imports.md`.** La seule
distinction prévue était la forme du marqueur — carré au lieu de rond. Elle ne
suffit pas : la règle est la moins devinable de l'outil, le public la découvre
un jeudi sur son téléphone, et pour un lecteur d'écran la forme d'un marqueur
`aria-hidden` n'existe pas.

**Trouvé par un test d'écran** écrit depuis le modèle et non depuis l'écran : il
a échoué en ayant raison.

**L'étiquette de type suit.** Elle affichait « Choix multiples » pour **tout**
QCM, y compris ceux qui n'ont qu'une bonne réponse : l'écran pouvait donc dire
« CHOIX MULTIPLES » trois lignes au-dessus de « Une seule réponse. »
L'étiquette créait l'ambiguïté que la consigne venait de lever. Sur les trois
écrans qui posent une question, elle dit désormais le nombre de réponses
attendues — « Une réponse », « Plusieurs réponses », « Vrai ou faux »
inchangé. Les listes et l'éditeur gardent `LIBELLES_TYPE` : c'est là qu'un nom
de format a sa place, et une question de liste ne porte pas ses bonnes
réponses de toute façon.

**Les titres des états vides et des erreurs sont devenus des titres.**
`EtatVide` et `EtatErreur` rendaient leur intitulé dans un `<span>` : un
lecteur d'écran qui navigue de titre en titre ne s'y arrêtait jamais, sur les
écrans mêmes où l'on cherche à comprendre ce qui se passe. Passés en `<h2>`,
sans aucun changement d'affichage — vérifié à la capture.

### Les tests d'écran, suite

| Fichier | Écran | Tests au 16 septembre 2026 | au 25 novembre 2026 |
| --- | --- | --- | --- |
| `session-participant.test.tsx` | 10a · séance, côté commercial | 22 | 27 |
| `serie.test.tsx` | 02–04 · la série et la correction | 14 | 23 |
| `scene-projetee.test.tsx` | 10b · l'écran projeté | 5 | 13 |

Le dossier `tests/ecrans/` compte vingt fichiers au 25 novembre 2026.

La série et la correction couvrent ce qui se paie en points : l'ensemble
sélectionné part entier, une réponse partielle est comptée fausse **et montre
ce qui manquait**, l'explication s'affiche, une panne d'écriture n'empêche pas
d'avancer mais se dit, le clavier fait le même travail que la souris, et
quitter une série engagée demande confirmation en annonçant ce que ça coûte.

**Sur la fragilité, verdict après trois écrans :** aucun test n'a eu besoin de
connaître une classe, une balise ou une hiérarchie. Trois ajustements ont été
nécessaires, tous instructifs plutôt que gênants :

- chercher un nom par chaîne exacte échoue quand il partage son nœud de texte
  avec autre chose (« Jordan · vous ») — le motif interroge ce qu'on lit, la
  chaîne exacte interrogeait la composition de la phrase ;
- attendre la correction par son texte est ambigu quand deux éléments le
  portent ; attendre le **bouton** qui n'apparaît qu'à ce moment-là ne l'est
  pas ;
- une assertion écrite de mémoire sur le libellé de confirmation était fausse :
  l'écran dit « Série abandonnée : aucune étoile », ce qui est mieux.

La révélation du classement dure plusieurs secondes — l'exception assumée à
`prefers-reduced-motion`. Le test **attend la mise en scène** au lieu de la
désarmer : désarmer reviendrait à vérifier un écran que personne ne verra.

### Candidats relevés le 16 septembre 2026

**Mesurer la seconde visite.** Toutes les mesures de ce projet portent sur une
première visite, cache vide. Ce n'est pas le régime d'usage : un commercial
revient chaque jeudi, et les fragments statiques comme les polices sont
`immutable`. Le chiffre qui compte — ce que coûte l'ouverture de l'outil entre
deux appels, la deuxième fois — n'a jamais été relevé sur un écran authentifié.

**Et si la performance doit être reprise, c'est là qu'il faudra regarder :**

| poste | poids | remarque |
| --- | --- | --- |
| tiers Google (reCAPTCHA, App Check) | **390,9 ko** | imposé par App Check ; le remettre en cause est une décision de sécurité, pas d'optimisation |
| polices | **118,3 ko** | six faces préchargées, déjà sous-ensemblées en woff2 |

**Ces deux postes pèsent plus que tout ce que les lots 7, 8 et 9 ont
optimisé réuni.** Les scripts de l'application, eux, sont à 372,8 ko sur un
écran authentifié. Tant qu'on n'a pas mesuré la seconde visite, on ne sait pas
lequel des trois mérite le travail.

**Un test de minutage instable sous charge.** `tests/questions/comptages.test.ts`,
« arrête d’émettre dès que l’écran est quitté », est tombé une fois le
29 septembre 2026, pendant que le serveur de développement, l'émulateur et un
build tournaient ensemble. Il est passé cinq fois sur cinq seul, puis dans la
suite complète. Candidat, pas encore corrigé : un test qui dépend de la charge
de la machine finira par tomber en intégration continue et par être relancé
sans qu'on regarde pourquoi.

---

### Ce qui part au lot suivant — la liste entière, au 4 décembre 2026

Relevée dans ce README, dans `CLAUDE.md`, dans la conception, dans le suivi du
lot (`.superpowers/sdd/2026-11-25-questionnaires/`) et dans le code, chaque point
vérifié dans le code le jour même. Le code ne porte aucun marqueur « à faire » :
tout ce qui est reporté est écrit ici ou dans les sections citées. Rangée de la
plus urgente à la moins urgente.

**Urgent, ou qui le deviendra à la mise en service**

1. **Un échec d'envoi ne laisse aucune trace hors de la base — fermé le
   5 décembre 2026.** Chaque échec écrit une ligne au journal du serveur
   (`journaliserEchec`, `src/lib/serveur/envois.ts`), motif technique entier :
   `console.warn` tant qu'une reprise viendra, `console.error` au troisième.
   Et l'échec est rangé dans une nature (`envois/{id}.natureErreur`,
   `NATURES_ECHEC`) que B6 dit en clair : ce qui ne va pas, et qui prévenir
   (`phraseEchec`, `src/lib/questionnaires/envoi.ts`). Un échec antérieur au
   champ dit que son motif n'a pas été enregistré.
2. **Les motifs SMTP en langage de machine.** Ils ne s'affichent plus — B6
   montre la nature, le texte reste au journal —, mais restent écrits pour
   une machine dans `derniereErreur`, que seule la console Firebase lit. Noté seulement dans
   `.superpowers/sdd/2026-11-25-questionnaires/tentatives-M-report.md`
   (« Inventaire des textes qui remontent à l'écran qualité »), jusqu'à cette
   liste. Six textes de `src/lib/mail/smtp.ts` (l. 162 à 210) portent un code
   SMTP, une réponse brute du serveur, un identifiant Nodemailer, un nom de
   variable ou une adresse nominative. Restent ouverts trois points de ce
   rapport : la formulation de « Aucun destinataire » (un texte de `smtp.ts`,
   avec les autres), et la consigne du motif d'adresse absente, juste pour la
   clôture mais fausse pour un rapport hebdomadaire — sans effet visible : un
   rapport hebdomadaire non établi ne s'affiche nulle part, il se journalise.
   Le préfixe redondant du refus de `produireRapportFinal` est fermé le
   5 décembre 2026 (`MESSAGE_SANS_ADRESSE_RAPPORT_FINAL`). *Coût* : réécrire ces textes avec deux registres — une phrase
   pour Justine, le détail pour le journal —, aligner les tests. *Urgence* : liée
   au point 1 ; aucune tant que les motifs ne s'affichent pas.
3. **La composition de séance n'a pas de message d'erreur à elle** quand
   l'annuaire manque : elle tombe avec la banque (« Banque indisponible »).
   Noté dans « La bascule, dans l'ordre », plus haut (« Un message d'erreur
   explicite reste à prévoir avec les maquettes »). *Coût* : un écran d'erreur,
   à dessiner. *Urgence* : seulement entre le déploiement et le clic sur
   « Synchroniser » samedi — la séquence les enchaîne. Plus aucune ensuite.

**À faire, sans échéance**

4. **L'écran de réglage de la relance Slack.** La relance elle-même est
   construite (« La relance hebdomadaire de l'entraînement », ci-dessous) ; ses
   textes et son jour sont dans le code, par dérogation datée du 30 décembre
   2026. *Coût* : un document de réglages, un écran d'administration, des
   maquettes d'abord. *Urgence* : le lot suivant.
5. **Le document de réglages qualité : le jour du rapport, le nom de Vanessa,
   le seuil et le modèle du rapport.** « Lot suivant — le document de réglages
   qualité », ci-dessous, et `audit-constantes.md`. Vérifié : `LUNDI`,
   que lit `planifierRapports` (`src/lib/serveur/envois.ts`), `SEUIL_PAR_DEFAUT = 90` et
   `MODELE_RAPPORT_PAR_DEFAUT` (`src/lib/questionnaires/modele.ts`). **Le nom
   de Vanessa est écrit en plus d'endroits que la section ne le dit** : pas
   seulement un message du serveur, mais l'en-tête de colonne, la case et son
   détail dans B6 (`TableauSalaries.tsx`), l'en-tête de l'export CSV
   (`csv.ts`), cinq messages de `questionnaires.ts`, la route de l'échange et
   `salaries.ts`. *Coût* : un document Firestore, un écran de l'espace qualité,
   et ces lectures ; aucune migration. *Urgence* : le jour où l'interlocutrice
   change — et ce jour-là, un CSV exporté porte un en-tête qui ne se corrige
   plus.
6. **L'erreur d'hydratation de la série (React #418).** « Candidat : l'erreur
   d'hydratation de la série », plus haut. Toujours là :
   `useState(graineNeuve)` (`src/composants/parcours/Serie.tsx:138`) tire au
   hasard une fois au serveur, une fois au navigateur. *Coût* : petit, semer la
   graine au serveur ou tirer après le montage. *Urgence* : moyenne — elle est
   en production depuis la première question publiée, et remplit le journal des
   pannes du navigateur à chaque série, sans rien montrer à l'écran.
7. **Les adresses `https://` cliquables dans un plan d'action.** « Lot suivant
   — les liens d'un plan d'action », ci-dessous. `RenduPlan.tsx` ne produit
   aucun `href`. *Coût* : petit, mais trois choix de mise en page vont d'abord
   à Claude Design. *Urgence* : aucune ; une adresse s'affiche aujourd'hui en
   texte.
8. **Les deux couleurs hors jetons.** « Les deux couleurs des questionnaires
   attendent une décision », section 7. `#005A75` et `#D6A41E` à 50 %, dans
   `src/composants/questionnaires/jetons.ts` seulement. *Coût* : un fichier, le
   jour où Claude Design répond. *Urgence* : aucune.
9. **Les raccourcis clavier du quiz commercial.** « Hors périmètre, noté pour
   plus tard », section 7 : retirés des questionnaires, à envisager dans le
   quiz, qui se joue chaque semaine. *Coût* : des maquettes d'abord, puis la
   gestion des touches et leur annonce. *Urgence* : aucune.
10. **Le parcours ne vérifie pas le claim `commercial`.** `CLAUDE.md`,
    « Règles absolues », et « Décision du 25 novembre 2026 — trois périmètres et
    la population des commerciaux », plus haut : le claim décide de
    l'atterrissage, mais un compte du domaine hors annuaire entre dans
    l'entraînement. *Coût* : une garde dans la mise en page du parcours, et une
    décision de produit sur l'écran de refus. *Urgence* : aucune, le domaine
    reste restreint.

**À mesurer, ou à trancher par d'autres**

11. **La seconde visite n'a jamais été mesurée**, et le harnais remonté ne
    mesure ni App Check ni reCAPTCHA (« Candidats relevés le 16 septembre
    2026 » ; « Le harnais de recette »). *Coût* : un passage du harnais sur le
    domaine réel, ce qui demande une voie sans secret qui n'existe pas encore
    pour la production.
12. **Le parcours de séance et l'éditeur d'une question ne sont pas mesurés**
    (« Ce qui n'est pas mesuré, et pourquoi » : « Dû »). *Coût* : deux
    navigateurs synchronisés pour la séance.
13. **Les délais de l'administration ne sont pas expliqués** (« Les délais, et
    ce qui reste non tranché »). À reprendre s'ils grandissent.
14. **Un test de minutage instable sous charge**,
    `tests/questions/comptages.test.ts`, « arrête d'émettre dès que l'écran est
    quitté » (« Candidats relevés le 16 septembre 2026 »).
15. **La forme de la formation transverse est provisoire** (`forme-5-FECA45`,
    « La formation transverse », section 6) : à trancher par le design.
16. **La copie du mail de fin à Justine** reste « en attente de sa réponse »
    (conception, §11). Rien n'est construit ; ce serait un `Cc` fixe.

**Hors dépôt**

17. **La rotation de la clé de service et le déploiement des fonctions du
    5 octobre restent à confirmer** (« Reste à faire, hors dépôt », ci-dessous).
    La séquence de samedi vérifie le second (`firebase functions:list`,
    étape 9) ; le premier se constate dans la console Google Cloud.

**Écarts assumés, notés pour qu'on ne les prenne pas pour des oublis** : la
couleur des marges de l'attestation est écrite `#302d2d` en dur dans les règles
`@page` (`src/styles/systeme.css`), la valeur de `--neutral-100`, parce qu'une
propriété personnalisée n'est pas assurée d'être héritée dans une zone de
marge ; et la ligne « Effectif porté de A à B le … » du rapport reste dans le
code (« Lot suivant — le document de réglages qualité »).

**Ajouté et fermé le 5 décembre 2026 : l'archivage d'un questionnaire.**
`archiverQuestionnaire` et `desarchiverQuestionnaire`
(`src/lib/serveur/questionnaires.ts`), route
`/api/qualite/questionnaires/{id}/archive`. Réversible ; refusé tant qu'une
édition n'est pas close — un brouillon compris —, et le refus mène à elle ;
journalisé (`archivage`, `desarchivage`) ; un questionnaire archivé ne reçoit
plus d'édition, n'en ouvre plus, et ne déclenche plus aucun rapport d'état
(`rapporterEdition` rend `'archive'`). Rien n'est effacé. Dans B1, une section
repliée en bas ; dans B2, un bandeau et « Désarchiver ». Aucun dessin : bâti
avec les composants du système, comme « Supprimer le questionnaire ».

**Fermés depuis leur report, vérifiés dans le code** : les quatre mineurs
reportés à la tâche 11 — `majLeMs` exposé, lecture des résultats en transaction
`readOnly`, nom de fichier borné, empreinte SHA-256 du CSV au journal — et le
préchargement de l'attestation, corrigé le 4 décembre 2026.

### La relance hebdomadaire de l'entraînement

Décidée le 26 novembre 2026, construite fin décembre. Chaque mardi, un message
privé Slack part aux commerciaux **qui n'ont pas joué depuis sept jours**, et à
eux seuls. Elle concerne le quiz commercial, pas les questionnaires. Elle est
portée par le cron unique de 8 h UTC, soit entre 9 h et 10 h à Paris l'hiver, et
entre 10 h et 11 h l'été (section 6).

**Pourquoi deux canaux.** Le questionnaire réglementaire reste au mail, pour la
trace datée qu'un auditeur peut lire ; la relance d'entraînement passe par Slack,
parce que son seul but est d'être lue.

**La règle (décidée le 30 décembre 2026 ; elle remplace celle du 30 novembre).**
Deux conditions, pas trois : statut actif, **et** identifiant Slack présent. La
case d'exclusion prévue le 30 novembre est abandonnée : tous les actifs
joignables reçoivent la relance, Vanessa comprise.

- **Avoir joué**, c'est avoir donné au moins une réponse
  (`users/{uid}/reponses`), quelle que soit son origine : la séance du jeudi
  compte. La fenêtre est de sept jours glissants, à l'instant près.
- **Jamais connecté** vaut jamais joué : la personne est relancée.
- **Une lecture qui échoue n'est pas « n'a pas joué »** : la personne n'est pas
  relancée, la panne est journalisée, et les autres partent.
- **Fail-closed sur l'absence d'identifiant** : on ne devine pas, on journalise
  (`console.warn`), et l'écran Formations montre qui n'est pas joignable.
- Le code ne connaît ni congés ni jours fériés.

**L'envoi** (`src/lib/slack/client.ts`). Application Slack « Quiz Medere »,
portée `chat:write` seule : `chat.postMessage` accepte l'identifiant d'une
personne comme `channel`, et Slack ouvre la conversation lui-même.
`SLACK_BOT_TOKEN` se lit **au moment de l'envoi** : absente ou mal formée, rien
ne part, et l'application continue de répondre. Elle n'est pas dans les
variables exigées au démarrage, et ne doit pas y entrer.

**La production seulement.** Le cron n'envoie que si `VERCEL_ENV` vaut
`production` : ni une prévisualisation, ni un poste local, ni la recette
n'écrivent à personne. Cette variable et `VERCEL_PROJECT_PRODUCTION_URL`, d'où
vient le lien, n'existent que si le projet Vercel expose les variables système.

**Un seul message par mardi et par personne.**
`relancesSlack/{AAAA-MM-JJ}_{identifiant Slack}` est créé par `create()` juste
avant l'envoi : un second passage du cron le trouve et n'envoie rien. Il porte le
numéro du texte et l'issue — `reservee`, `envoyee`, `echec`, ou `inconnue` après
un délai dépassé —, et aucun nom. **Rien n'est jamais repris** : un échec, une
issue inconnue ou un cron manqué attendent le mardi suivant. Un refus
d'authentification arrête la boucle. Les échecs vont au journal
(`console.error`), avec les natures des envois de mail.

**Le temps.** La fonction est coupée à 60 s, la reprise des mails peut en
prendre 40 : restent 20 s. La relance en prend 12 au plus, et en laisse 8 aux
synchronisations et aux planifications. Le détail du calcul est au-dessus de
`BUDGET_RELANCE_MS` (`src/lib/serveur/relance-slack.ts`). Une personne non
atteinte n'est pas réservée, et elle est comptée (`nonAtteints`).

**Dérogation du 30 décembre 2026 : les textes et le jour sont dans le code.** La
règle des trois places (`CLAUDE.md`, « Conventions ») les mettrait dans
l'interface. Ils sont dans `src/lib/relance/textes.ts` et dans
`src/lib/serveur/relance-slack.ts`, le temps de voir ce qui fonctionne ; l'écran
de réglage part au lot suivant. Ces textes tutoient et portent des emojis, là où
l'interface vouvoie et n'en porte aucun : ils se lisent dans Slack, pas dans
l'application.

**Contrôler avant l'envoi.**

```bash
npm run relance:controle                                   # à blanc : qui serait relancé maintenant, et pourquoi
npm run relance:controle -- --essai=U0XXXXXXX --confirmer  # les cinq textes, à cette seule personne
```

Le premier lit la production et n'écrit rien. Le second envoie cinq vrais
messages, sans réservation. En local, le lien de l'essai est
`http://localhost:3000`, sauf si `VERCEL_PROJECT_PRODUCTION_URL` est posée.

### Lot suivant — le document de réglages qualité

Décidé le 30 novembre 2026, **rien n'en est construit**. C'est l'application de
la règle des trois places (`CLAUDE.md`, « Conventions ») aux dernières décisions
métier restées dans le code du lot des questionnaires. L'audit est dans
`.superpowers/sdd/2026-11-25-questionnaires/audit-constantes.md`.

Un seul document de réglages, propre à la qualité et modifiable dans son espace,
portera d'abord :

- **A — le jour du rapport d'état hebdomadaire**, aujourd'hui le lundi
  (`estJourDeParis(…, LUNDI)`, `src/lib/serveur/envois.ts`). Le cron reste quotidien, à
  8 h UTC : seul le test du jour lit le réglage. Aucune donnée ne dépend du
  jour, puisque les identifiants d'envoi portent la date.
- **B — l'interlocutrice de l'échange après un échec**, aujourd'hui « Vanessa »,
  écrit en dur dans un message de l'espace qualité
  (`src/lib/serveur/questionnaires.ts`). Le nom n'est stocké nulle part : la
  base ne garde que qui a coché et quand.

Pourront les y rejoindre, comme valeurs proposées aux éditions neuves :

- **D — le seuil proposé**, `SEUIL_PAR_DEFAUT` = 90
  (`src/lib/questionnaires/modele.ts`), déjà réglable édition par édition ;
- **E — le texte d'exemple du rapport d'état**, `MODELE_RAPPORT_PAR_DEFAUT`
  (`src/lib/questionnaires/modele.ts`), copié dans chaque édition puis édité.

**Aucune migration** : aucune donnée en base ne dépend de ces valeurs. Personne
n'a demandé à les changer, c'est pourquoi elles ne sont pas déplacées dans ce
lot.

**Ce qui reste dans le code, volontairement** : la ligne « Effectif porté de A à
B le … » ajoutée au rapport (`src/lib/questionnaires/rapport.ts`). La rendre
réglable demanderait un bloc répétable dans le modèle de mail, pour un gain
minime.

### Lot suivant — les liens d'un plan d'action

Décidé le 30 novembre 2026, **rien n'en est construit**. Les adresses
`https://` tapées dans un plan d'action deviennent cliquables. Schéma `https`
seulement, jamais d'interprétation de HTML, liens ouverts avec
`rel="noopener noreferrer"`. Aucune migration en jeu.

Les trois choix de mise en page relevés par le brief des maquettes
(`docs/maquettes-questionnaires.md`) vont à Claude Design.

### Reste à faire, hors dépôt

Des trois gestes de mise en service, le nettoyage des données de recette a été
fait le 5 octobre 2026. Le déploiement des fonctions (qui supprime l'ancienne
agrégation) et la rotation de la clé de service restent à confirmer (voir plus
haut). La
stratégie TTL sur les marqueurs d'agrégation n'a plus lieu d'être : il n'y a
plus de marqueurs.

**Après le déploiement du lot de la formation transverse : relancer
`npm run formations:transverse -- --faire`.** Le document
`formations/transverse-dpc` a été créé le 29 septembre 2026 dans la base
partagée, avant que le code qui l'exempte soit en production. La tâche
planifiée quotidienne (8 h UTC depuis le 26 novembre 2026), qui tourne encore avec l'ancien code, le désactive à
chaque passage. Le script le remet à `actif: true` ; une fois le nouveau code
déployé, plus rien ne le désactive.

---

## 9. Qualité attendue

Navigation au clavier complète sur le parcours d'entraînement, avec focus visible : un commercial pressé doit pouvoir répondre sans souris. `prefers-reduced-motion` respecté partout, sauf la révélation du classement d'une séance (`RevelationClassement.tsx`) : exception délibérée, voir `CLAUDE.md`, « Interface ». Lisible jusqu'à 375 pixels de large. Contraste suffisant y compris sur les textes secondaires.

Règles de sécurité testées à l'émulateur avant chaque déploiement. `npm run build && npm run typecheck && npm run lint && npm test` verts avant tout commit.

---

## 10. Risques du projet

Ils ne sont pas techniques.

**Le volume de questions.** C'est 80 % de la valeur et 80 % de la charge, et cela repose sur Noémie. En dessous d'environ 150 questions publiées au lancement, les commerciaux bouclent la banque en deux sessions et décrochent. À cadrer avant le développement, pas après.

**L'adoption.** Personne ne s'entraîne spontanément. Il faut un rituel et un sponsor côté commercial — Jordan. Sans lui, l'outil reste optionnel.

**Le classement.** Un score visible par la direction transforme un outil d'apprentissage en outil d'évaluation, et les gens cessent de se tromper, donc d'apprendre. D'où le choix du privé en V1. **Révisé le 30 septembre 2026** : les administrateurs (`ADMIN_EMAILS`) lisent désormais la maîtrise de chacun, jusqu'au détail question par question, pour l'accompagner. Le risque demeure, et c'est la manière de s'en servir qui le tient : aucun classement entre commerciaux n'est publié, et aucun commercial ne voit le score d'un autre.

---

## 11. Sources

- Claude Code, mémoire et CLAUDE.md — https://code.claude.com/docs/en/memory
- Airtable, jetons d'accès personnels — https://airtable.com/developers/web/guides/personal-access-tokens
- Firestore, tarification et quotas — https://firebase.google.com/docs/firestore/pricing
- Firebase, règles de sécurité et authentification — https://firebase.google.com/docs/rules/rules-and-auth
- Firebase, custom claims — https://firebase.google.com/docs/auth/admin/custom-claims
