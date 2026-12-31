# Mise en service

La séquence à dérouler, seul, pour mettre en production le lot des
questionnaires. Chaque étape dit **quoi faire**, **quoi vérifier avant de
passer à la suivante**, et **quoi faire si la vérification échoue**. Une
vérification qui ne donne pas le résultat attendu arrête la séquence là : rien
ne se rattrape en sautant une étape.

- Projet Firebase : `medere-quiz-commerciaux`.
- Branche à livrer : `questionnaires`.
- Dernier commit de `main` avant ce lot : `b8e8b71` (sert au retour arrière).
- **Ce que le lot met en production** : l'espace qualité et les questionnaires
  (B1 à B7, et le parcours du salarié), le mail de fin par le SMTP de Gmail,
  l'annuaire des commerciaux et la bascule des statistiques sur lui, et la
  tâche planifiée déplacée de 4 h à 8 h UTC.
- **Ce qu'il ne touche pas** : `functions/` (aucune fonction à déployer), et le
  chemin d'écriture des commerciaux. Les règles ne changent que par des
  commentaires et par cinq fermetures explicites de collections que seul le
  serveur lit.

Les commerciaux sont en ligne depuis le 5 octobre 2026 : **jamais la veille ou
le jour d'une séance du jeudi**. Entre le déploiement (étape 5) et la
synchronisation (étape 6), les statistiques et la composition de séance sont en
échec : ces deux étapes s'enchaînent sans pause.

---

## 1. Les variables, avant tout

Une variable manquante ne casse pas une fonctionnalité : **le serveur refuse de
démarrer, et toutes les pages répondent 500**. La validation a lieu au
chargement de la configuration (`src/lib/env/serveur.ts`), au build comme à
l'exécution.

Dans Vercel → Settings → Environment Variables, environnement **Production**
(et **Preview** si les aperçus doivent démarrer), et dans `.env.local` :

| Variable | Pour ce lot | Ce qu'on vérifie |
|---|---|---|
| `QUALITE_EMAILS` | **Nouvelle** | Justine, Harry, Déthié : adresses du domaine, séparées par des virgules, sans espace parasite. |
| `MAIL_EXPEDITEUR` | **Nouvelle** | Une vraie boîte du domaine, adresse seule. C'est aussi l'utilisateur SMTP. |
| `MAIL_MOT_DE_PASSE_APPLICATION` | **Nouvelle** | Seize lettres minuscules, **sans espaces**, créées connecté à cette boîte (Annexe A). |
| `RECETTE_SANS_SMTP` | **Ne doit pas exister** | Elle ne sert qu'au harnais de recette, sur les émulateurs. Posée sans émulateur, elle fait refuser le démarrage : c'est voulu, mais elle n'a rien à faire là. |
| `ADMIN_EMAILS`, `ALLOWED_EMAIL_DOMAIN`, `CRON_SECRET`, `FIREBASE_ADMIN_*`, `AIRTABLE_*`, `NEXT_PUBLIC_*` | Inchangées | Présentes, comme avant. |

Et un réglage, pas une variable : **Vercel → Settings → Environment Variables →
« Automatically expose System Environment Variables » coché** (réglage par
défaut). Le lien du rapport d'état vient de `VERCEL_PROJECT_PRODUCTION_URL` :
sans lui, chaque rapport échoue. La relance Slack du mardi en dépend aussi
(`VERCEL_ENV`), et lit `SLACK_BOT_TOKEN`, facultative au démarrage.

Le mot de passe d'application ne se colle nulle part ailleurs que dans Vercel et
`.env.local` — conversation comprise.

**Si une variable manque** : la poser maintenant. Rien d'autre à faire, aucun
déploiement n'a encore eu lieu.

---

## 2. Les quatre commandes

```
git status
npm run build && npm run typecheck && npm run lint && npm test
firebase use medere-quiz-commerciaux
firebase use
```

**Vérifier :**

- `git status` : branche `questionnaires`, et seulement les fichiers du lot
  annoncés dans le compte rendu de la tâche 16.
- Les quatre commandes passent. `npm test` démarre son propre émulateur sur le
  port 8080 : **aucun émulateur de recette (`npm run recette:emulateurs`) ne
  doit tourner**, ni aucune autre suite (CLAUDE.md, « Jamais deux suites
  Vitest… »).
- `firebase use` affiche `medere-quiz-commerciaux`. Le dépôt n'a pas de
  `.firebaserc` : les étapes 7 et 8 visent le projet actif.

**Si une commande échoue** : ne rien commiter. Garder la sortie entière et me
la transmettre. Une suite qui échoue par `PERMISSION_DENIED` ou « Cette
édition n'existe pas » dans des fichiers sans lien est presque toujours une
seconde suite ou un Vitest orphelin : chercher un `node … vitest` et une
`java … cloud-firestore-emulator` qui survivent, n'arrêter que ceux de ce
projet, relancer.

---

## 3. Le commit, puis la demande de fusion

```
git add -A
git status
git commit
git push -u origin questionnaires
gh pr create --base main --head questionnaires
```

Le message de commit est celui proposé dans le compte rendu de la tâche 16.

**Vérifier** que `git status`, avant le commit, ne montre ni `.env.local`, ni un
fichier de cookie, ni un `.json` de clé : le harnais de recette écrit les siens
hors du dépôt (`%TEMP%\medere-recette`), mais un œil vaut mieux qu'une
promesse.

**Si `git push` est refusé** : la branche distante a bougé. `git pull --rebase`,
puis refaire l'étape 2 avant de pousser.

---

## 4. La bascule, à blanc — avant de fusionner

```
npm run commerciaux:bascule
```

En lecture seule, sur ta machine, avec ton `.env.local`. Le rapport dit qui
sort des statistiques (salariés non commerciaux, inactifs, comptes de test), la
maîtrise d'équipe avant et après, et les dix taux qui bougent le plus.

**Vérifier :** le rapport ne dit pas **« BLOQUÉE »**.

**Si « BLOQUÉE »** : un compte qui a déjà joué n'est pas dans l'annuaire, et
perdrait son parcours dans les statistiques. Corriger sa ligne dans Airtable
(adresse fausse, statut), relancer le script, et ne pas fusionner avant qu'il
passe.

**Prévenir Noémie** avec les sections 1, 4 et 5 du rapport : ses chiffres
changent au déploiement (README, « La bascule, dans l'ordre »).

---

## 5. Fusion et déploiement Vercel

Fusionner la PR en **squash** (sur GitHub, ou `gh pr merge --squash`). Vercel
déploie `main` en production.

**Vérifier :**

- Vercel → Deployments : le déploiement de production est **Ready**, et son
  commit est celui de la fusion.
- Le site répond, la connexion fonctionne, `/qualite` s'ouvre avec un compte de
  la qualité, `/questionnaires` avec n'importe quel compte du domaine.
- Vercel → Settings → Cron Jobs : `/api/airtable/sync`, `0 8 * * *`.

**Si le build échoue** : la production reste sur le déploiement précédent,
personne n'est touché. Le journal de build nomme la variable en cause
(`ErreurConfiguration : …`) : la poser, puis **Redeploy**.

**Si le déploiement est Ready mais que les pages répondent 500** : Vercel →
Logs, chercher `ErreurConfiguration`. C'est presque toujours une variable
absente en **Production** alors qu'elle est posée en Preview, ou
`RECETTE_SANS_SMTP` présente. La corriger, **Redeploy**. Si la cause ne se
trouve pas en dix minutes : retour arrière (fin du document).

Enchaîner directement sur l'étape 6.

---

## 6. Synchroniser, aussitôt

Back-office → **Formations** → **« Synchroniser »**.

Jusqu'à ce clic, l'annuaire n'existe pas en production : `/admin/statistiques`
affiche « Maîtrise indisponible », la composition de séance « Banque
indisponible », et aucun cookie ne porte le claim `commercial`. Les sessions
ouvertes avant le déploiement se refont en silence au premier chargement.

**Vérifier** le compte rendu : formations et commerciaux lus, **dix commerciaux
actifs** (ou le nombre du jour dans Airtable), aucun refus. Puis
`/admin/statistiques` s'ouvre et affiche des chiffres.

**Si la synchronisation échoue** : son compte rendu dit pourquoi. Un Airtable
muet ou illisible **laisse le miroir intact** — elle refuse d'écrire zéro
membre. Relancer une fois ; si l'échec persiste, garder le message, et les
statistiques restent indisponibles jusqu'à la correction : les commerciaux, eux,
jouent normalement.

---

## 7. Règles Firestore

```
npm run regles:deploy
```

**Vérifier :** la sortie finit sur
`Les règles déployées sont exactement celles du dépôt.`

Pourquoi l'ordre importe peu ici, à l'inverse du 5 octobre : les nouvelles
règles n'ajoutent que des fermetures de collections que l'application lit par le
SDK Admin, qui ignore les règles. L'ancienne application passe les nouvelles
règles, la nouvelle passe les anciennes. Aucune migration n'est due : aucun
champ n'est ajouté à un `hasAll`.

**Si la sortie dit `Les règles déployées DIFFÈRENT de firestore.rules.`** :
vérifier `firebase use`, relancer une fois. Si l'écart persiste, ce qui tourne
n'est pas ce qui a été testé : s'arrêter et me transmettre la sortie.

---

## 8. Les index

```
npm run index:verifier -- --projet=medere-quiz-commerciaux --deployer
```

`--deployer` lance `firebase deploy --only firestore:indexes`, puis rejoue les
requêtes de la banque sur la vraie base, en lecture seule.

Ce que le lot ajoute : **sept exemptions de champ**, aucun index composite.
Les gros champs des questionnaires (`editions.questions`, `passations.reponses`,
`envois.corps`…) ne sont jamais filtrés : les indexer coûterait à chaque
écriture et pourrait buter sur la limite d'entrées d'index d'un document. Les
requêtes des questionnaires sont toutes des égalités, et le tri des
questionnaires porte sur un seul champ : Firestore les sert sans index
composite (relevé dans `src/lib/serveur/`, 4 décembre 2026).

**Si la CLI propose de supprimer des index présents en production mais absents
du fichier** : répondre **N**. Le fichier ne décrit que ce que le dépôt exige.

**Si le script attend** : un index se construit, il le dit et patiente. **S'il
échoue sur `FAILED_PRECONDITION` en nommant un index absent** : me transmettre
la requête qu'il nomme ; rien n'est cassé pour les commerciaux tant que l'écran
concerné n'est pas ouvert.

---

## 9. Fonctions et formation transverse — contrôles seulement

Ce lot ne touche pas `functions/` : **rien à déployer**.

```
firebase functions:list
npm run formations:transverse
```

**Vérifier :** exactement trois fonctions — `compterReponseSession`,
`classerSessionTerminee`, `publierPodiumRegularite` —, et
`formations/transverse-dpc existe déjà (actif : true).`

**S'il reste `agregerReponseEntrainement`** : le déploiement des fonctions du
5 octobre n'a pas été fait (README, « Reste à faire, hors dépôt »). Ce n'est pas
une panne de ce lot : le noter, et le faire à part (Annexe B, étape 4).
**Si la transverse est inactive** : `npm run formations:transverse -- --faire`.

---

## 10. L'envoi réel de recette, en production

Le 4 décembre 2026, un mail de fin est parti pour de bon depuis le harnais de
recette, par le SMTP et la boîte de `.env.local`, vers dethie@medere.fr :
la boîte et son mot de passe d'application sont éprouvés. Ce que ce passage-ci
éprouve en plus, c'est **ce que Vercel porte** : les variables de production et
le lien du rapport.

**Ce qu'il laisse en base, et c'est définitif** : une édition ouverte ne se
supprime plus (`supprimerQuestionnaire` refuse dès qu'une édition a été
ouverte). Rien ne s'efface, mais une fois l'édition close, l'essai **s'archive**
(étape 7) : il quitte la liste de Justine pour la section repliée « Questionnaires
archivés », sans rien perdre. D'où un titre qui le dit quand même.

1. `/qualite` → **Nouveau questionnaire**, titre
   **« Essai de mise en service — ne pas diffuser »**.
2. Une question, un seuil, des textes de mail courts ; effectif concerné : 1.
3. Destinataires du rapport d'état : **ta seule adresse**.
4. Ouvrir la diffusion, copier le lien, l'ouvrir, répondre faux, **Terminer**.
5. **Vérifier :** le mail arrive dans ta boîte, objet et corps accentués
   lisibles ; dans B6, « Voir les tentatives » sur ta ligne montre « Mail de
   fin » à « Envoyé le … ».
6. **Clore l'édition.** Le rapport de clôture part — à toi seul, puisque tu es
   le seul destinataire — et vérifie au passage le lien
   `VERCEL_PROJECT_PRODUCTION_URL` : il doit mener au site de production.

7. **Archiver l'essai** : page du questionnaire → **Archiver le questionnaire**.
   Il quitte la liste courante ; le journal garde qui et quand.

**Si le mail n'arrive pas** : B6 dit « En échec », avec le motif en clair sous
la ligne — ce qui ne va pas, et qui prévenir. **Le détail technique est dans
les journaux Vercel** : Logs, recherche `en échec`. Chaque échec y écrit une
ligne `Envoi {id} ({type}) en échec, tentative n/3 … Nature : … Motif : …` —
en avertissement tant qu'une reprise automatique viendra, en erreur au
troisième échec, quand seul « Relancer » le fera repartir. Le motif y est
entier, non tronqué. Un `535` est un mot de passe d'application refusé —
mauvaise boîte, ou révoqué : en recréer un (Annexe A), remplacer la variable,
**Redeploy**. La reprise de 8 h UTC renverra le mail ; « Relancer » ne s'offre
qu'après trois échecs automatiques.
**Si le rapport de clôture échoue** sur le lien : vérifier le réglage des
variables système (étape 1), **Redeploy**.

---

## 11. Une série, pour finir

Avec un compte administrateur, jouer **une série jusqu'au bout**. Le chemin
d'écriture des commerciaux n'a pas changé, mais c'est la seule preuve, sous les
vraies règles, que rien de ce lot ne l'a touché. Mêmes trois sources que
l'Annexe B, étape 5 : l'écran, la console du navigateur (F12), les journaux
Vercel (recherche `Panne navigateur`). **Une seule qui signale un refus : retour
arrière.**

---

## 12. Les textes de Justine : l'émulateur avant la fusion, la production après

La mise en service s'arrête à l'étape 11. **Aucun questionnaire n'est ouvert aux
salariés ce jour-là.** Les textes sont ceux de Justine — quinze questions, deux
plans d'action, le mail de fin —, remis à Déthié ; c'est Claude qui les saisit,
ni Justine à la main, ni Déthié.

**Le fichier source reste hors du dépôt**, qui est public : il vit dans
`Documents/medere-contenus/`, sur le poste de Déthié, et le script refuse un
chemin qui serait dans le dépôt. Une valeur `null` y est une valeur attendue :
elle part vide, comme dans un brouillon inachevé. Ce qu'il reste à demander à
Justine y est listé (`aDemanderAJustine`).

**Un seul script, deux passages** : `scripts/remplir-questionnaires.mjs`. Il
écrit **par les routes qualité**, jamais par le SDK Admin — les validations du
serveur s'exercent, c'est aussi leur épreuve —, relit chaque édition et la
compare à l'envoyé. **Au premier refus, il s'arrête** et l'imprime mot pour mot ;
le texte se corrige dans le fichier source, après décision de Justine. Si c'est
la validation qui a tort, c'est une correction de code, sur sa propre branche.

Il crée deux questionnaires, même contenu :

- **« Quiz respect et égalité »** : le vrai. Il **reste en brouillon**. Ses
  destinataires du rapport restent la liste initiale tirée de `QUALITE_EMAILS`
  tant que Justine n'en donne pas d'autres.
- **« Essai — ne pas diffuser »** : la copie, qui sert au test. Effectif 2.

Deux questionnaires, pas deux éditions du même : archiver l'essai emporterait le
vrai. Tant qu'aucune édition n'est ouverte, les deux se suppriment entièrement.

### Avant la fusion : sur les émulateurs

Fait le 4 décembre 2026 : aucun refus à l'enregistrement ; à l'ouverture, le
vrai n'est refusé que pour son effectif concerné, encore attendu.

```
npm run recette:emulateurs
npm run build
npm run recette:serveur
node scripts/remplir-questionnaires.mjs --source=<fichier> --ouvrir-essai
npm run recette:fenetre                  # naviguer soi-même, côté qualité
npm run recette:fenetre -- --salarie --chemin=/questionnaires/<édition>
npm run recette:parcours -- --ranger     # efface aussi ce que le script a créé
```

Sur les émulateurs, le rapport de l'essai ne vise que Déthié, et aucun mail ne
part (`RECETTE_SANS_SMTP`).

### Après la fusion : en production

1. **À blanc** — rien n'est écrit ; le script lit la liste et dit ce qu'il
   créerait :

   ```
   node --env-file=.env.local scripts/remplir-questionnaires.mjs \
     --source=<fichier> --cible=production --url=https://<domaine> \
     --compte=<adresse de Déthié>
   ```

   Le cookie est fabriqué sur ce compte, pour cinq minutes, dans un fichier hors
   du dépôt, jamais imprimé, effacé à la fin. **Le script ne pose aucun claim** :
   le rôle `qualite` vient de `QUALITE_EMAILS`, à la dernière connexion du
   compte, et le script refuse un compte qui ne l'a pas. **Cette voie n'a jamais
   tourné avant la fusion** : le premier passage à blanc est aussi son épreuve.
2. **Puis avec `--confirmer`.** En production, le rapport de l'essai vise
   Justine et Déthié. **Le script n'ouvre rien** : `--ouvrir-essai` y est
   refusé, ouvrir reste le geste de la qualité, à l'écran.
3. **On ouvre l'essai.** Justine et Déthié le passent en entier, du lien reçu
   jusqu'à l'attestation.
4. **Les retours de Justine.** Un texte qui change se corrige dans le vrai,
   encore brouillon, et dans le fichier source.
5. **Elle archive l'essai** — page du questionnaire → **Archiver le
   questionnaire**. Il quitte sa liste, ne déclenche plus de rapport, et reste
   consultable dans « Questionnaires archivés » : rien n'est effacé.
   **Alors seulement, on ouvre le vrai aux salariés.**

Pendant ces jours-là, **les journaux Vercel sont le témoin** : une ligne
`Envoi … en échec` en erreur veut dire qu'un mail ne repartira plus seul.

---

## Retour arrière

Les règles du lot sont compatibles avec l'ancienne application : **seule
l'application revient**.

1. Vercel → Deployments → le déploiement de production de `b8e8b71` → menu
   « … » → **Promote to Production** (ou **Instant Rollback**).
2. **Vérifier :** la production sert `b8e8b71`, une série passe, et Vercel →
   Cron Jobs affiche de nouveau `0 4 * * *`.
3. Ne **rien** effacer : l'annuaire, les questionnaires et le journal restent en
   base, l'ancienne application les ignore. Ce sont des données réelles.
4. Me transmettre la ligne de la console, celle du journal Vercel, et l'étape où
   la séquence s'est arrêtée.

Les règles et les exemptions d'index peuvent rester : elles ne gênent pas
l'ancienne application. Les ramener (`git show b8e8b71:firestore.rules`) n'est
utile que pour un retour durable.

---

## Annexe A — le mail de fin, en détail

**Le mail de fin de questionnaire, par le SMTP de Gmail : deux variables
posées partout avant de fusionner**, mêmes endroits que `QUALITE_EMAILS`,
en **Production et en Preview**. **Sans elles, le build échoue et toutes les
pages répondent 500** — même validation au chargement, et elles ne servent
pas qu'aux questionnaires : c'est le démarrage du serveur qui les exige.

| Variable | Contenu |
|---|---|
| `MAIL_EXPEDITEUR` | La boîte qui envoie, et l'utilisateur SMTP : une vraie boîte du domaine, adresse seule, sans nom affiché. Par exemple `qualite@medere.fr` |
| `MAIL_MOT_DE_PASSE_APPLICATION` | Le mot de passe d'application **de cette boîte** : seize lettres minuscules, **sans espaces** |

L'hôte, le port et le chiffrement ne sont pas des variables : `smtp.gmail.com`,
port 587, STARTTLS exigé (`src/lib/mail/smtp.ts`). Changer de fournisseur
serait un lot, pas un réglage.

La procédure, faite une fois, **connecté à la boîte expéditrice** :

1. **Activer la validation en deux étapes sur le compte de la boîte
   expéditrice** — pas sur le sien : Google ne propose de mot de passe
   d'application qu'à un compte qui l'a activée.
2. **Créer le mot de passe sur
   [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords),
   connecté à cette boîte et non à un compte personnel.** Un mot de passe
   créé depuis un compte personnel appartient à ce compte : il meurt avec
   lui — départ, changement de mot de passe, désactivation —, et les mails
   cessent de partir sans que rien ne change dans l'application. Le nommer
   d'après son usage (« Questionnaires Médéré »).
3. **Le coller sans espaces.** Google l'affiche en quatre groupes de quatre
   lettres séparés par des espaces ; la variable attend les seize lettres
   d'un seul tenant. Une valeur avec espaces fait refuser le démarrage, avec
   un message qui le dit — il n'y a pas de nettoyage silencieux.
4. **Poser `MAIL_EXPEDITEUR` et `MAIL_MOT_DE_PASSE_APPLICATION` dans
   Vercel, en Production et en Preview**, et dans `.env.local`. Le mot de
   passe ne vit que là : il ne se colle nulle part ailleurs, conversation
   comprise.

**Si la page des mots de passe d'application est indisponible**,
l'administrateur Workspace les a désactivés pour le domaine ou pour cette
boîte, et **seul lui peut les rouvrir**. Rien ne se contourne de ce côté-ci.

Ce mot de passe donne accès au compte de la boîte, pas seulement à l'envoi :
il se traite comme la clé du SDK Admin. Pour le révoquer, le supprimer sur la même
page ; en créer un autre, puis remplacer la variable et redéployer.

*Le 30 novembre 2026, l'envoi est passé de l'API Gmail, par un compte de
service à délégation au domaine, au SMTP avec un mot de passe d'application :
la délégation exigeait un super-administrateur Workspace.*

Le mail part après la réponse de « Terminer » (`after()`) ; les échecs sont
repris par l'appel planifié de 8 h UTC, soit 9 h à Paris l'hiver et 10 h
l'été (`/api/airtable/sync`, aucun cron ajouté), trois tentatives au plus,
puis « Relancer » dans l'espace qualité.
Le même appel planifie d'abord les rappels à l'échéance du rattrapage (dix
jours après un échec, voir la conception, §13.5), puis les rapports d'état à la
qualité (chaque lundi, sans aucun nom, §13.8), puis reprend la file :
toujours un seul cron. `vercel.json` ne peut pas porter de commentaire : JSON
n'en a pas, et Vercel refuse toute clé inconnue au déploiement. L'explication
de l'horaire vit dans la route et dans `tests/configuration/vercel.test.ts`
(README, section 6). L'ouverture d'une édition exige le texte du rappel
(`mailRappel`), celui du rapport d'état (`mailRapport`) et l'effectif concerné ;
un rappel qui n'est plus dû au moment de partir passe en `caduc`, sans mail. Le
rapport d'état part aux destinataires que porte le questionnaire, relus au
moment de chaque envoi : **un réglage de l'espace qualité, pas une variable
d'environnement**. Il n'y a rien à poser dans Vercel pour eux. La liste ne
donne aucun accès : on peut retirer quelqu'un des destinataires sans lui
retirer l'espace qualité. Une liste vide ou une adresse hors domaine relue en
base fait échouer l'envoi avec un message qui le dit, sans connexion SMTP.
**Le lien du rapport vient de `VERCEL_PROJECT_PRODUCTION_URL`**, que Vercel pose
lui-même : **vérifier que le projet Vercel expose les variables système**
(« Automatically expose System Environment Variables », réglage par défaut),
sinon chaque rapport échoue. Elle est obligatoire en production : il n'y a
jamais de lien local dans un mail (README, « Les questionnaires :
clôture, rapport d'état à la qualité »).
**Le premier envoi réel se fait à la main**, sur une édition de recette,
vers sa propre adresse : c'est lui qui vérifie la boîte et son mot de passe
d'application, aucun test ne le peut.
**« Relancer » n'a jamais été cliqué hors des tests** (recette de la tâche 14,
4 décembre 2026) : même sur l'émulateur, il aurait tenté un envoi SMTP réel.
Il emprunte le chemin d'envoi du mail de fin, que le premier envoi réel
exerce. Mais le bouton ne s'offre que sur un envoi **en échec définitif**,
après trois tentatives automatiques, réparties sur plusieurs reprises
nocturnes : le jour de la mise en service, il n'y en aura aucun, et il ne
faut pas en provoquer un en production. Le geste se fait donc **au premier
« En échec » qui apparaît** dans les résultats d'une édition : cliquer
« Relancer », puis vérifier que la ligne passe à « Envoyé le … », que le
destinataire a reçu le mail. Tant que ce
geste n'a pas été fait, « Relancer » reste vérifié par les tests seuls.

---

## Annexe B — la mise en service du 5 octobre 2026 (`lot-taux-depuis-etats`)

Gardée telle quelle : la rotation de la clé de service (étapes 1 et 6) et le
déploiement des fonctions (étape 4) restent à confirmer (README, « Reste à
faire, hors dépôt »). Les numéros d'étape renvoient à cette annexe.

### 0. Avant de commencer

```
git status
npm run build && npm run typecheck && npm run lint && npm test
npm run test:fonctions
firebase use medere-quiz-commerciaux
firebase use
```

**Vérifier :**

- `git status` : branche `lot-taux-depuis-etats`, rien de non commité.
- `npm test` : tous les tests passent.
- `npm run test:fonctions` : tous les tests passent.
- `firebase use` affiche `medere-quiz-commerciaux`. Le dépôt n'a pas de
  `.firebaserc` : les scripts de déploiement visent le projet actif, d'où ce
  contrôle.

---

### 1. Nouvelle clé privée — sans supprimer l'ancienne

Console Google Cloud → IAM et administration → Comptes de service → le compte
dont l'adresse est `FIREBASE_ADMIN_CLIENT_EMAIL` → onglet **Clés** → **Ajouter
une clé** → **Créer une clé** → JSON. Un fichier `.json` se télécharge.

- Dans ce fichier, copier la valeur de `private_key` **telle quelle**, avec ses
  `\n` écrits en toutes lettres, comme l'est la clé actuelle.
- La coller dans `FIREBASE_ADMIN_PRIVATE_KEY`, dans `.env.local`.
- La coller dans Vercel : Settings → Environment Variables →
  `FIREBASE_ADMIN_PRIVATE_KEY`, environnement **Production**.
- `FIREBASE_ADMIN_CLIENT_EMAIL` ne change pas : c'est le même compte de service.
- **Noter l'identifiant de la nouvelle clé** (`private_key_id` dans le JSON, ou
  la colonne « ID de la clé » de la console) : il servira à l'étape 6 pour ne
  pas supprimer la mauvaise.
- **Supprimer le fichier `.json` téléchargé** une fois la valeur copiée, et
  fermer `.env.local` dans l'éditeur, aucune ligne sélectionnée — voir le
  README, section 3, « Rotation de la clé du compte de service ».
- **Ne pas supprimer l'ancienne clé maintenant** : la production tourne encore
  avec elle jusqu'au déploiement de l'étape 2.

**Vérifier** que la nouvelle clé fonctionne en local, en lecture seule :

```
npm run formations:transverse
```

Attendu : `formations/transverse-dpc existe déjà (actif : true).`, puis
`Essai à blanc : rien n'a été écrit. Relancez avec --faire.` Une erreur
d'authentification veut dire que la clé est mal copiée : s'arrêter.

---

### 2. Fusion et déploiement Vercel

**Pourquoi l'application avant les règles.** Les nouvelles règles refusent
l'ancienne application, et l'ancienne application ne passe pas les nouvelles
règles : aucun ordre n'évite une fenêtre. Mais si les règles passaient en
premier, c'est la production en place qui casserait, sous les yeux de qui s'en
sert, au moment où la publication aboutit. L'application d'abord, c'est elle
qui est refusée, et le moment où la fenêtre se ferme est celui où l'on lance
l'étape 3.

```
git push -u origin lot-taux-depuis-etats
gh pr create --base main --head lot-taux-depuis-etats
```

Fusionner la PR (sur GitHub, ou `gh pr merge`). Vercel déploie `main` en
production, avec la nouvelle clé de l'étape 1.

**Vérifier :**

- Vercel → Deployments : le déploiement de production est **Ready**, et son
  commit est celui de la fusion.
- Le site répond, la connexion fonctionne, `/admin/statistiques` s'ouvre.
- Vercel → Settings → Environment Variables : `QUALITE_EMAILS` existe en
  Production (voir les prérequis). Les sessions ouvertes avant ce déploiement
  n'ont pas le claim `commercial` : elles se refont en silence au premier
  chargement, sans reconnexion. Tant que l'annuaire des commerciaux n'a jamais
  été synchronisé, ce claim n'est pas posé et rien ne change pour personne —
  lancer « Synchroniser » au back-office pour le poser dès la première visite.

> **Entre la fin de cette étape et la fin de l'étape 3, la production tourne
> avec une application que les règles publiées refusent** : séries et votes
> échouent. Les commerciaux sont en ligne depuis le 5 octobre 2026 : un
> déploiement de ce genre se fait hors des heures d'usage, jamais la veille ou
> le jour d'une séance du jeudi, les deux étapes enchaînées sans pause.

Enchaîner directement sur l'étape 3.

---

### 3. Règles Firestore

```
npm run regles:deploy
```

La commande publie `firestore.rules`, puis relit le jeu publié et le compare au
fichier.

**Vérifier :** la sortie finit sur
`Les règles déployées sont exactement celles du dépôt.` Si elle dit
`Les règles déployées DIFFÈRENT de firestore.rules.`, ce qui tourne n'est pas
ce qui a été testé : s'arrêter.

---

### 4. Cloud Functions

```
npm run fonctions:deploy
```

La CLI annonce que `agregerReponseEntrainement` existe en production mais plus
dans le code, et demande s'il faut la supprimer : répondre **y**. Sans terminal
interactif : `npm run fonctions:deploy -- --force`.

**Vérifier :**

```
firebase functions:list
```

Exactement trois fonctions : `compterReponseSession`, `classerSessionTerminee`,
`publierPodiumRegularite`. Plus d'`agregerReponseEntrainement`.

---

### 5. Essai en production

C'est le vrai chemin d'écriture sous les vraies règles : la seule preuve que
l'application et les règles publiées s'accordent. Les données qu'il écrit
restent en base : un compte administrateur absent de l'annuaire des
commerciaux n'entre ni dans les taux ni dans la maîtrise d'équipe.

**Avant de commencer :**

1. Ouvrir le site dans un navigateur de bureau, **F12** → onglet **Console**,
   et le laisser ouvert pendant tout l'essai.
2. Dans Vercel → le projet → **Logs**, régler la période sur les quinze
   dernières minutes, et garder l'onglet à portée.

**L'essai :** avec un compte administrateur, jouer **une série jusqu'au bout**,
jusqu'à l'écran de fin.

**Conclure à un succès seulement si les trois sources le disent :**

| Où regarder | Succès | Échec |
|---|---|---|
| **L'écran** | Correction après chaque réponse, sans message rouge ; l'écran de fin annonce les étoiles. | « Cette réponse n'a pas pu être enregistrée… » pendant la série, ou « Vos étoiles n'ont pas pu être enregistrées. Vos réponses, si. » à la fin. |
| **La console du navigateur** | Aucune ligne rouge mentionnant Firestore. | `Réponse non enregistrée (permission-denied)`, `Série non créditée (permission-denied)`, ou une erreur `FirebaseError` / « Missing or insufficient permissions ». |
| **Les journaux Vercel** (Logs, recherche `Panne navigateur`) | Aucune ligne. | `Panne navigateur [ecriture] sur /serie (équipe pédagogique) : …` |

**Pourquoi trois sources et pas l'écran seul.** Un refus attrapé par un `catch`
peut disparaître de l'écran — c'est arrivé trois fois sur ce projet. Les deux
`catch` de la série et celui du vote de séance écrivent désormais le refus dans
la console **et** le versent au journal du serveur (origine `ecriture`) : un
refus que l'écran ne montrerait pas se voit quand même dans les deux autres.
Les journaux Vercel ne reçoivent que cinq pannes par chargement de page, sans
doublon : une seule ligne suffit à conclure.

**Si une seule des trois sources signale un refus : c'est un échec.**
S'arrêter, appliquer le retour arrière en fin de document, et me transmettre
la ligne de la console et celle du journal.

---

### 6. Supprimer l'ancienne clé

Console Google Cloud → même compte de service → **Clés**. Il y en a deux.
Supprimer celle dont l'identifiant **n'est pas** celui noté à l'étape 1.

**Vérifier :** recharger le site, se reconnecter, rouvrir
`/admin/statistiques` — tout répond.

---

### 7. Table rase — faite le 5 octobre 2026, retirée depuis

La table rase des données de recette a été exécutée le 5 octobre 2026, avant
l'ouverture aux commerciaux. **Le mode `--table-rase` a été retiré de
`scripts/nettoyer-recette.ts` le 25 novembre 2026** : la base porte depuis des
données réelles, et cette étape ne se rejoue pas.

---

### 8. Formation transverse

« DPC et réglementation » ne vient pas d'Airtable et ne se reconstruit pas par
synchronisation. Contrôle à blanc :

```
npm run formations:transverse
```

**Vérifier :** le script indique qu'elle existe. Seulement si elle manque :

```
npm run formations:transverse -- --faire
```

---

### 9. Ouverture aux commerciaux — faite le 5 octobre 2026

La banque de Noémie a été importée et publiée sur la base vidée, puis l'accès
ouvert aux commerciaux. Le piège reste vrai pour toute base neuve :
l'écran de connexion promet « Votre série du jour vous attend : 10 questions »,
et ne le vérifie pas.

**Pas de stratégie TTL à poser.** Elle ne servait qu'aux marqueurs de
dédoublonnage de `questionStats`, qui n'existent plus, et elle n'avait jamais
été créée.

---

### Retour arrière, si l'étape 5 conclut à un échec

**Quand :** dès qu'une des trois sources de l'étape 5 signale un refus.

Les règles et l'application vont ensemble : on les ramène ensemble.

1. **Application** — Vercel → Deployments → le déploiement de production
   d'avant la fusion → menu « … » → **Promote to Production** (ou
   **Instant Rollback**).
   **Vérifier :** le déploiement en production est celui de `7f87f38`.
2. **Règles** — republier celles d'avant ce lot :

   ```
   git show 7f87f38:firestore.rules > firestore.rules
   npm run regles:deploy
   git checkout -- firestore.rules
   ```

   **Vérifier :** `regles:deploy` finit sur « Les règles déployées sont
   exactement celles du dépôt. » — le dépôt, à ce moment-là, contenant
   l'ancien fichier. Le `git checkout` final remet le fichier du lot.
3. **Fonctions** — à laisser en l'état pour un retour de quelques heures.
   L'ancienne application lit `questionStats`, qui ne s'incrémente plus : ses
   statistiques sont figées, rien ne casse. Pour un retour durable seulement :

   ```
   git checkout 7f87f38 -- functions/
   npm run fonctions:deploy
   git checkout -- functions/
   ```

**Vérifier après le retour :** refaire l'essai de l'étape 5 sur l'ancienne
version — une série passe, aucune des trois sources ne signale de refus.

Puis me transmettre la ligne de la console et celle du journal Vercel.

---

### Ce que coûte le nouveau jeu de règles

Les règles lisent désormais, par réponse, l'état et la réponse du même lot
(deux lectures), en plus de la question ; par crédit de série, la réponse qui le
justifie (une lecture). À dix commerciaux et une série de dix questions par
jour, c'est de l'ordre de 300 lectures de règle par jour, pour un quota gratuit
de 50 000.

---

### Fichiers liés

- `docs/formations-actives-sujets-proposes.csv` — les 163 formations actives
  d'Airtable au 1er octobre 2026, avec un sujet proposé, à vérifier, pour le
  regroupement par sujet.
- README, section 3, « Une source pour les taux » et « Ce qu'un client écrit,
  et ce qui le garantit ».
