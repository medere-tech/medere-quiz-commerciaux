# Mise en service

La séquence à dérouler pour ouvrir l'outil aux commerciaux, dans l'ordre. Chaque
étape dit **quoi faire** et **quoi vérifier avant de passer à la suivante**. Si
une vérification ne donne pas le résultat attendu, on s'arrête là.

- Projet Firebase : `medere-quiz-commerciaux`.
- Branche à livrer : `lot-taux-depuis-etats`.
- Dernier commit de `main` avant ce lot : `7f87f38` (sert au retour arrière).

---

## Prérequis — à avoir une fois, avant le jour J

- **Firebase CLI connectée** au compte qui administre le projet :
  `firebase login:list` affiche ce compte. Sinon : `firebase login`.
- **GitHub CLI connectée** : `gh auth status` répond « Logged in ».
- **Vercel** : la production est déployée **automatiquement depuis `main`**.
  Vérifier une fois dans Vercel → Settings → Git que la branche de production
  est `main`. Si ce n'est pas le cas, l'étape 2 ne déploie rien.
- **Accès console** Google Cloud (IAM, comptes de service) et Vercel (Settings,
  Deployments, Logs) sur le bon projet.
- **Un navigateur de bureau** pour l'étape 5, avec les outils de développement
  (F12).
- **`QUALITE_EMAILS` posée partout avant de fusionner** — dans `.env.local` et
  dans Vercel (Settings → Environment Variables, environnement
  **Production**, et Preview si les aperçus doivent démarrer). C'est la liste
  de l'équipe qualité, qui reçoit le claim `qualite` : adresses du domaine,
  séparées par des virgules, par exemple
  `justine@medere.fr,harry@medere.fr,dethie@medere.fr`. Une adresse peut
  figurer aussi dans `ADMIN_EMAILS`. Elle donne aussi leur liste initiale aux
  destinataires du rapport d'état d'un questionnaire créé, qui se règlent
  ensuite dans l'espace qualité. **Elle est obligatoire** : absente, vide
  ou avec une adresse hors domaine, le serveur refuse de démarrer et **toutes
  les pages répondent 500** — la validation a lieu au chargement de la
  configuration (`src/lib/env/serveur.ts`).
- **Le mail de fin de questionnaire, par le SMTP de Gmail : deux variables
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

## 0. Avant de commencer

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

## 1. Nouvelle clé privée — sans supprimer l'ancienne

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

## 2. Fusion et déploiement Vercel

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

## 3. Règles Firestore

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

## 4. Cloud Functions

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

## 5. Essai en production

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

## 6. Supprimer l'ancienne clé

Console Google Cloud → même compte de service → **Clés**. Il y en a deux.
Supprimer celle dont l'identifiant **n'est pas** celui noté à l'étape 1.

**Vérifier :** recharger le site, se reconnecter, rouvrir
`/admin/statistiques` — tout répond.

---

## 7. Table rase — faite le 5 octobre 2026, retirée depuis

La table rase des données de recette a été exécutée le 5 octobre 2026, avant
l'ouverture aux commerciaux. **Le mode `--table-rase` a été retiré de
`scripts/nettoyer-recette.ts` le 25 novembre 2026** : la base porte depuis des
données réelles, et cette étape ne se rejoue pas.

---

## 8. Formation transverse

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

## 9. Ouverture aux commerciaux — faite le 5 octobre 2026

La banque de Noémie a été importée et publiée sur la base vidée, puis l'accès
ouvert aux commerciaux. Le piège reste vrai pour toute base neuve :
l'écran de connexion promet « Votre série du jour vous attend : 10 questions »,
et ne le vérifie pas.

**Pas de stratégie TTL à poser.** Elle ne servait qu'aux marqueurs de
dédoublonnage de `questionStats`, qui n'existent plus, et elle n'avait jamais
été créée.

---

## Retour arrière, si l'étape 5 conclut à un échec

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

## Ce que coûte le nouveau jeu de règles

Les règles lisent désormais, par réponse, l'état et la réponse du même lot
(deux lectures), en plus de la question ; par crédit de série, la réponse qui le
justifie (une lecture). À dix commerciaux et une série de dix questions par
jour, c'est de l'ordre de 300 lectures de règle par jour, pour un quota gratuit
de 50 000.

---

## Fichiers liés

- `docs/formations-actives-sujets-proposes.csv` — les 163 formations actives
  d'Airtable au 1er octobre 2026, avec un sujet proposé, à vérifier, pour le
  regroupement par sujet.
- README, section 3, « Une source pour les taux » et « Ce qu'un client écrit,
  et ce qui le garantit ».
