# Questionnaires — conception

25 novembre 2026. Branche `questionnaires`. Décisions de Déthié en conversation, le même jour.

**Mise à jour du 26 novembre.** Le contenu de Justine a changé la règle de la passation unique : un salarié qui échoue refait le questionnaire, avec un délai de quinze jours et un rappel. La §13 décrit ce qui a été construit ; là où les §1, §3, §5, §6, §8 et §9 disaient « une passation, définitive », elles renvoient à elle. **Second retour du même jour** : la clôture ferme les tentatives en cours, le cron passe à 8 h UTC (§13.7), et la qualité recevait un récapitulatif nominatif des délais dépassés. **Ce récapitulatif a été supprimé le 28 novembre** : un rapport d'état sans aucun nom le remplace, et les comptes de tentatives se disent en clair (§13.8), décidé et construit.

## 1. L'intention

Justine (qualité) doit faire passer à **tous les salariés du domaine** un questionnaire sur les comportements inappropriés, les violences sexistes et sexuelles et le handicap, pour le référentiel Qualiopi. Elle doit pouvoir en refaire un autre, sur un autre sujet, **seule** : créer, rédiger, ouvrir, clore, exporter, sans Déthié, sans fichier, sans déploiement.

Ce n'est pas un sujet de plus dans la banque : c'est un objet nouveau, à côté du parcours commercial, qui ne le touche pas.

### Ce qui distingue un questionnaire du quiz commercial

| | Quiz commercial | Questionnaire |
|---|---|---|
| Rythme | Séries répétées | **Une réussite par édition** ; un échec se refait, en tentatives numérotées (§13.1) |
| Questions | Tirage pondéré | **Toutes, dans l'ordre** fixé par l'auteur |
| Résultat | Étoiles, maîtrise | **Un pourcentage de réussite** |
| Suite | Questions à revoir | Sous le seuil (90 % par défaut) : **plan d'action**, rattrapage dans le délai de l'édition (15 jours proposés), rappel quelques jours avant l'échéance (5 proposés, soit J+10), réglages de l'édition (§13.10) |
| Communication | Aucune | **Un mail au salarié à la fin de chaque tentative, quel que soit le score**, et un rappel avant l'échéance du rattrapage (§13.5) |
| Gamification | Étoiles, podium, récompenses, assiduité | **Aucune**. On ne gamifie pas un questionnaire sur les violences sexuelles |

### Anti-objectifs

L'outil échoue même s'il « marche » techniquement :

- si un commercial voit son parcours changer ;
- si Justine atteint le back-office pédagogique, ou les scores des commerciaux, par un chemin quelconque. Harry, dirigeant, a les deux périmètres : décidé le 25 novembre, la décision du 30 septembre tient ;
- si Noémie voit les résultats d'un questionnaire ;
- si un non-commercial voit « 0 % du catalogue » ;
- si un salarié peut fausser son score, repasser après une réussite, ou lire les bonnes réponses avant de terminer — ou après un échec : le serveur ne les envoie alors pas (§13.2) ;
- si un mail en échec fait perdre une passation, ou si une passation part sans trace du mail ;
- si Justine ne peut pas produire seule, devant un auditeur, un document daté.

### Ce qui n'est pas touché

Le tirage, les séries, les étoiles, le podium, l'assiduité, les séances collectives, la banque de questions, les statistiques commerciales — **sauf leur population** (section 7, décidé). Le parcours du commercial ne change pas, navigation comprise.

## 2. Les trois périmètres

Trois custom claims, posés par la route de connexion, comparés à chaque ouverture de session.

| Claim | Source | Ouvre | Qui |
|---|---|---|---|
| `admin` (nom inchangé) | `ADMIN_EMAILS` | `/admin`, `/animer`, toutes les règles `estAdmin()` | Noémie, Harry, Déthié |
| `qualite` | `QUALITE_EMAILS` (nouvelle variable) | `/qualite` : éditeur, résultats, export | Justine, Harry, Déthié |
| `commercial` | miroir Firestore de la table Airtable des commerciaux (section 4) | le parcours commercial | les commerciaux actifs |

Tout compte du domaine, quels que soient ses claims, peut répondre à un questionnaire ouvert.

- **Le nom `admin` reste**, avec `estAdmin()` dans les règles : aucune règle existante ne bouge, et aucun des 146 usages de `NOEMIE` / `admin: true` dans `tests/regles` ne tombe.
- **`exigerQualite()`** s'ajoute à côté de `exigerAdmin()` dans `src/lib/auth/session-serveur.ts`. `Session` gagne `qualite: boolean` et `commercial: boolean | null`.
- **`QUALITE_EMAILS`** suit le contrôle de `ADMIN_EMAILS` dans `src/lib/env/serveur.ts` : obligatoire, non vide, adresses du domaine.
- **`setCustomUserClaims` remplace tous les claims d'un coup.** La route de connexion calcule donc les trois ensemble et compare les trois au jeton présenté, au lieu du seul `admin`. Un écart produit le même 409 `rafraichirJeton` qu'aujourd'hui.
- **Les règles Firestore** gagnent cinq blocs explicites, fermés à tout client, administrateurs et qualité compris : `questionnaires/**`, `editions/**`, `envois/**`, `annuaire/**` et `journalAudit/**`. Tout passe par le serveur. Le `match /{document=**}` final les fermait déjà ; les blocs explicites et leurs tests disent que c'est voulu.

### Le `commercial` absent : la transition

Les cookies de session existants n'ont pas de claim `commercial`. S'ils étaient lus comme `false`, **les dix commerciaux seraient redirigés hors de leur parcours** au premier chargement après le déploiement.

D'où `commercial: boolean | null` : un cookie sans ce claim vaut `null`, « pas encore connu ». Dans ce cas :

- la disposition du parcours **se comporte comme aujourd'hui** (aucune redirection) ;
- `renouvellementConseille` passe à `true` : `GardeNavigateur` refait la session en silence, la route de connexion pose les trois claims, et le cookie suivant les porte.

Un non-commercial déjà connecté avant le déploiement voit donc le parcours **une fois**, le temps du renouvellement. C'est le prix d'éviter que dix commerciaux le perdent.

### Ce que chacun atteint

| | Parcours `/` | `/admin`, `/animer` | `/questionnaires` | `/qualite` |
|---|---|---|---|---|
| Commercial | oui | non | par le lien de l'édition | non |
| Noémie (`admin`) | oui, comme aujourd'hui | oui | par le lien | non |
| Justine (`qualite`) | **redirigée** vers `/questionnaires` | non (« sans droits ») | oui | oui |
| Harry, Déthié (`admin` + `qualite`) | oui | oui | oui | oui |
| Elodie (aucun claim) | **redirigée** vers `/questionnaires` | non | oui | non |

La redirection tient en une condition, `doitQuitterLeParcours(session)` (`commercial === false && !admin`) → `redirect('/questionnaires')`. Elle s'applique à **deux** dispositions : `src/app/(parcours)/layout.tsx`, et `src/app/serie/layout.tsx`, parce que la série vit hors du groupe `(parcours)` et s'atteindrait sinon par son adresse. `/rejoindre` n'en a pas besoin : il redirige vers `/session`, qui est dans le groupe. Aucune autre ligne du parcours ne change.

**Ce que la redirection ne ferme pas.** Les règles Firestore ne connaissent pas le claim `commercial` : un non-commercial qui écrirait à la main dans son propre `users/{uid}` par le SDK pourrait encore se donner une régularité, et entrer au podium. C'est de la triche sur ses propres données, sans accès à celles d'un autre. Le fermer demanderait de toucher aux règles des séries, ce qui est hors périmètre. C'est noté, pas traité.

## 3. Le parcours du salarié

- **`/questionnaires`** : la liste des éditions ouvertes, chacune à faire, en cours, réussie (date, score) ou à rattraper (échéance, §13.3). C'est l'accueil des non-commerciaux, avec sa propre disposition (`src/app/questionnaires/layout.tsx`), hors du groupe `(parcours)`. Si l'utilisateur a `qualite`, un lien vers `/qualite`.
- **`/questionnaires/[editionId]`** : la passation, en **mode focus** comme la série (sans navigation latérale). C'est le lien que Justine diffuse, et ce que les commerciaux ouvrent : le seul écran qu'ils voient de la fonctionnalité. « Quitter » ramène à `/` pour un commercial, à `/questionnaires` pour les autres.

### Le déroulé

1. **Introduction** : titre, description, nombre de questions, et la règle : une réussite clôt le parcours, un échec se rattrape dans le délai de l'édition (quinze jours proposés, §13.10). Bouton « Commencer » (ou « Reprendre » si une tentative est en cours).
2. **Une question par écran**, « Question 3 sur 12 ». Vrai/faux, choix unique, choix multiple (même consigne que le QCM multiple du quiz). « Précédente » et « Suivante ». **Aucune correction en cours de route.** Chaque réponse est enregistrée par le serveur dès qu'on passe à la suivante : un rechargement, ou un retour le lendemain, reprend où l'on en était. Ni `localStorage` ni `sessionStorage`.
3. **Récapitulatif** : les questions sans réponse sont signalées. « Terminer » est définitif pour la tentative, avec une confirmation qui le dit.
4. **Résultat** : le pourcentage, le nombre de bonnes réponses, le numéro de la tentative. **Réussite** : un message de confirmation, puis la correction complète, question par question : la réponse donnée, la bonne, l'explication. **Échec** : **le plan d'action**, en entier, l'échéance du rattrapage et la liste des questions ratées **par ce que le salarié en a lu** — intitulé, mise en situation, énoncé (§13.12) ; ni bonnes réponses, ni explications, ni indication de ce qui était juste (§13.2) ; « Refaire le quiz » commence la tentative suivante. Dans les deux cas, l'état du mail : « Un récapitulatif vous a été envoyé à … » ou « Un récapitulatif vous est envoyé par e-mail. » (§13.12). L'historique liste les tentatives terminées, avec leur score seul.
5. **Revenir plus tard** sur l'édition affiche la tentative la plus récente : le résultat si elle est terminée, jamais une nouvelle tentative commencée à l'insu du salarié. Après une réussite, plus rien ne se commence.

**Une question sans réponse compte faux.** La règle du QCM multiple s'applique : une réponse n'est juste que si l'ensemble coché est exactement l'ensemble attendu.

**Une édition close** affiche « Ce questionnaire est clos » à qui ne l'a pas terminé, et son résultat à qui l'a terminé. Une tentative en cours au moment de la clôture ne peut plus être terminée : elle reste « en cours » dans les résultats, pour que l'audit voie qui avait commencé. **Clore coupe le rattrapage** : un salarié dont la dernière tentative est un échec passe en `rattrapageClos`, sans échéance, et ne peut plus en commencer une autre (§13.3).

## 4. L'annuaire des commerciaux

**La source de vérité est Airtable** : base `app3GnMOzJn7VHMji` (la même que les formations, donc le même jeton), table `tblaDpXcgiNZfcJiO`.

| Champ | Identifiant | Usage |
|---|---|---|
| Adresse | `fldLeVuw8xOKAXXAa` | La clé : comparée à l'adresse Google |
| Nom | `fldqL6GltlCdw16ur` | Compte rendu seulement |
| Statut | `fldxi89ZfmHRj2CF4` | Actif = option `selL6zT24wBf7KSiK` |

Lecture par identifiants (`returnFieldsByFieldId=true`, liste `fields[]` limitée à ces trois champs), par le client Airtable existant, en GET seul. Le contrat s'ajoute à `docs/airtable-formations.md` (ou à un `docs/airtable-commerciaux.md` voisin).

**Le statut se compare à l'identifiant d'option, pas au libellé.** Avec `returnFieldsByFieldId`, l'API renvoie le **nom** d'une sélection simple, pas son identifiant. La synchronisation lit donc aussi le schéma du champ (`schema.bases:read`, déjà dans le jeton) pour résoudre `selL6zT24wBf7KSiK` en libellé à chaque passage. Un « Actif » renommé « En poste » continue de marcher. Une option introuvable interrompt la synchronisation sans rien écrire. **À vérifier dans la documentation Airtable avant de coder** (`cellFormat`, `returnFieldsByFieldId`, API des métadonnées).

### Un miroir, pas une lecture à la connexion

La connexion ne lit pas Airtable. Si elle le faisait, une panne d'Airtable empêcherait tout le monde de se connecter. La synchronisation existante (`/api/airtable/sync` : cron quotidien à 8 h UTC, bouton du back-office) écrit en plus un document :

```
annuaire/commerciaux
  membres : [{ airtableId, email, nom }]       // actifs, adresses normalisées
  ecartees : [{ airtableId, nom, motif }]      // lignes actives non retenues
  syncLe : timestamp
```

Ce document est lu une fois par connexion (claims) et une fois par chargement des statistiques (`lesCommerciaux()`). **Une embauche** apparaît le lendemain matin, ou tout de suite si l'on clique « Synchroniser » au back-office. **Un départ** fait sortir le commercial des statistiques à la synchronisation suivante, et de son parcours à sa prochaine connexion.

### Ce que fait le code des lignes douteuses (ta question)

Seules les lignes au statut Actif sont examinées. Les lignes inactives ne sont ni retenues ni signalées.

| Cas | Ce qui se passe |
|---|---|
| Ligne active **sans adresse** | Écartée, motif « sans adresse ». La personne n'a pas le claim `commercial`. |
| Adresse **hors domaine** (`@gmail.com`…) | Écartée, motif « hors domaine ». Elle ne pourrait de toute façon pas se connecter. |
| Adresse **mal formée** | Écartée, motif « adresse invalide ». |
| Majuscules, espaces | Normalisées (`trim`, minuscules) avant comparaison. Pas d'écart. |
| **Deux lignes actives**, même adresse | Une seule entrée retenue, motif « doublon » sur l'autre. |
| Adresse **qui ne correspond pas au nom** | **Indétectable par le code** : c'est une adresse valide. La personne qui porte cette adresse devient commerciale, la vraie ne l'est pas. C'est pour cela que la bascule (section 7) liste qui perdrait son parcours. |

Les lignes écartées sont **listées dans le compte rendu** de la synchronisation, sur l'écran qui l'affiche au back-office. Une ligne écartée **n'interrompt jamais** la synchronisation des autres.

### Deux garde-fous

- **Une liste vide n'écrase pas une liste pleine.** Si Airtable renvoie zéro commercial actif alors que le miroir en compte, la synchronisation s'interrompt sans rien écrire, comme pour les formations (`ErreurSynchronisation`). Sans ce garde-fou, tous les commerciaux perdraient leur parcours à leur prochaine connexion.
- **Les formations et l'annuaire échouent séparément.** Une panne de l'un n'empêche pas l'autre ; le rapport dit lequel a échoué.

## 5. Le modèle

Tout est écrit par le serveur (SDK Admin), derrière `exigerQualite()` pour l'édition et `exigerSession()` pour la passation. Aucun client n'écrit ni ne lit ces collections directement.

```
questionnaires/{questionnaireId}
  titre : string
  description : string
  creeLe, modifieLe : timestamp
  creePar : string                      // email

editions/{editionId}                    // racine : le lien diffusé ne porte que cet identifiant
  questionnaireId : string
  numero : number                       // 1, 2, 3… dans le questionnaire
  statut : 'brouillon' | 'ouverte' | 'close'
  titre : string                        // copié du questionnaire, figé à l'ouverture
  description : string
  questions : [{
    id : string,                        // stable dans l'édition
    type : 'vf' | 'choixUnique' | 'choixMultiple',
    intitule? : string,                 // facultatif, absent plutôt que vide (§13.12)
    contexte? : string,                 // la mise en situation, facultative, absente plutôt que vide (§13.12)
    enonce : string,                    // la question elle-même
    options : [{ id, libelle }],        // dans l'ordre d'affichage
    bonnesReponses : string[],
    explication : string                // obligatoire, affichée à la correction
  }]
  seuil : number                        // 0 à 100, 90 par défaut
  plansAction : { reussite : string, consolidation : string }   // texte structuré, découpé par blocsDuPlan (§13.11)
  mail : { objet : string, corps : string }          // le mail de fin de chaque tentative
  mailRappel : { objet : string, corps : string }    // le rappel à l'échéance (§13.5)
  mailRapport : { objet : string, corps : string }   // le rapport d'état à la qualité, sans aucun nom (§13.8)
  effectifConcerne : number | null      // entier >= 1, déclaré par la qualité, exigé à l'ouverture (§13.8) ; hors de l'empreinte, modifiable tant que l'édition est ouverte, figé à la clôture (§13.9)
  cloturePrevueLe : string | null       // 'AAAA-MM-JJ', facultative (§13.8)
  empreinte : string | null             // SHA-256, posée à l'ouverture
  version : number                      // verrou optimiste de l'éditeur
  creeLe, modifieLe, ouverteLe, closeLe : timestamp | null
  ouvertePar, closePar : string | null
  // closeLe est pris à l'horloge du serveur applicatif (Timestamp.fromMillis(Date.now())), le même instant que celui du calcul du rapport de clôture (§13.9)
  // posé par la clôture seule, dans sa transaction, quand son rapport n'a pu être établi (§13.8) ; ce n'est pas du contenu, il n'entre pas dans l'empreinte ; retiré par produireRapportFinal quand le rapport final est produit (§13.9)
  rapportClotureEnEchec : { motif : string, le : timestamp } | null   // `motif` : une phrase fixe, sans donnée nominative

editions/{editionId}/passations/{uid}_{numero}    // une tentative (§13.1)
  uid, email, nom : string              // copiés au début : la trace survit au compte
  numero : number                       // entier >= 1, dans l'édition pour ce salarié
  statut : 'enCours' | 'terminee' | 'interrompue'
  reponses : { [questionId] : string[] }
  // posés à la fin, puis plus jamais modifiés
  correction : [{ questionId, optionsChoisies, correcte }]
  bonnes, total, pourcentage : number   // pourcentage tronqué : floor(bonnes × 100 / total) (§13.11)
  reussi : boolean                      // bonnes × 100 >= seuil × total, sans arrondi (§13.11)
  planRemis : 'reussite' | 'consolidation'   // le plan remis à l'écran, selon reussi (§13.11)
  empreinteEdition : string
  commenceLe, termineLe : timestamp
  // posés par la clôture sur une tentative encore en cours (§13.7), et eux seuls :
  // une tentative interrompue n'a ni score, ni correction, ni termineLe, et garde ses réponses
  motifInterruption : 'cloture'
  interrompueLe : timestamp

editions/{editionId}/suivis/{uid}       // l'échange avec Vanessa (§13.4)
  echangeFaitLe : timestamp | null      // les deux champs, et eux seuls ; null quand la case est décochée
  echangePar : string | null            // email

envois/{editionId}_{uid}_{numero}       // le mail de fin d'une tentative
envois/{editionId}_{uid}_{numero}_rappel  // le rappel de la tentative échouée (§13.5)
envois/{editionId}_rapport_{AAAA-MM-JJ}  // le rapport d'état du lundi à la qualité (§13.8, date de Paris)
envois/{editionId}_rapport_cloture    // le dernier rapport d'état, créé par la clôture (§13.8)
  questionnaireId, editionId : string
  uid : string                          // sauf sur un rapport
  numero : number                       // la tentative que l'envoi concerne ; absent d'un rapport
  type : 'fin' | 'rappel' | 'rapport'
  destinataire : string                 // fin et rappel, fixé à la création ; absent d'un rapport
  objet, corps : string                 // le mail tel qu'il est envoyé, rendu une fois
  statut : 'aEnvoyer' | 'enCours' | 'envoye' | 'echec' | 'caduc'
  tentatives : number
  derniereErreur : string | null
  reserveJusquA : timestamp | null      // le bail de l'envoi en cours
  idMessage : string | null
  creeLe, envoyeLe : timestamp | null
  motifCaduc : string                   // seulement sur un rappel `caduc` (§13.5)
  caducLe : timestamp                   // idem
  // le rapport seulement (§13.8) : aucun nom, aucune adresse, aucun uid, et pas de destinataires stockés
  moment : 'hebdomadaire' | 'cloture'
  jour : string                         // AAAA-MM-JJ, date de Paris de la création
  chiffres : { concernes, termines, pourcentageTermines, reussisPremierPassage, enRattrapage, delaiDepasse, pasCommence }   // sept nombres, figés à la création
  destinatairesServis : string[]        // posé à l'envoi : les adresses que le serveur SMTP a acceptées.
  destinatairesRefuses : { adresse, codeSmtp }[] // posé à l'envoi : les adresses refusées et leur code, jamais le texte du serveur ; montrées dans les résultats. Les destinataires se relisent dans `QUALITE_EMAILS` à chaque départ, ils ne sont pas stockés avant

journalAudit/{id}
  action : 'ouverture' | 'cloture' | 'export' | 'echange' | 'effectif' | 'rapportFinal'
  // relance (4 décembre 2026) : { action, envoiId, par, le }, rien d'autre — qui, quand, quel envoi
  questionnaireId, editionId : string
  par : string                          // email
  le : timestamp
  empreinte : string
  details : map                         // export : format, lignes (tentatives), salaries ; echange : uid, fait (§13.4) ; ouverture : numero, effectifConcerne ; cloture : numero, tentativesInterrompues (§13.7), effectifConcerne (l'effectif figé) ; effectif : ancien, nouveau ; rapportFinal : envoiId (§13.9)
```

### Les règles du modèle

- **Brouillon** : modifiable, versionné. Chaque sauvegarde envoie la `version` lue. Un écart renvoie 409, « Ce brouillon a été modifié par quelqu'un d'autre ». Justine et Harry ne s'écrasent pas.
- **Ouvrir** valide l'édition et refuse si l'une des conditions manque : au moins une question, chaque question avec une bonne réponse et une explication, un vrai/faux avec exactement deux options, un choix unique avec une seule bonne réponse, seuil entre 0 et 100, les deux plans d'action valables (§13.11 : non vides, sans accolade, sans élément ni intertitre vide, sans intertitre orphelin, 6 000 caractères au plus), objet et corps du mail non vides, objet et corps du mail de rappel non vides, objet et corps du rapport d'état non vides, sans variable propre à un salarié, un effectif concerné entier d'au moins 1, une clôture prévue vide ou une date `AAAA-MM-JJ` qui existe (§13.8). L'ouverture calcule l'**empreinte**, SHA-256 du JSON canonique de `{titre, description, questions, seuil, plansAction, mail, mailRappel, mailRapport, cloturePrevueLe, delaiRattrapageJours, rappelAvantEcheanceJours}`, et l'écrit dans le journal ; l'effectif concerné n'en fait pas partie (§13.9). Ensuite, **plus rien du contenu de l'édition ne change**, sauf `statut`, `closeLe` et `closePar`, le marqueur `rapportClotureEnEchec` et l'effectif concerné, tant que l'édition est ouverte (§13.9).
- **Une seule édition ouverte par questionnaire.** Ouvrir une édition n°2 exige que la n°1 soit close.
- **Nouvelle édition** = copie de la dernière, en brouillon, `numero + 1`. C'est ainsi qu'on rejoue un questionnaire avec d'autres questions.
- **Un brouillon jamais ouvert se supprime.** Une édition ouverte ou close ne se supprime pas, et un questionnaire qui a eu une édition ouverte non plus. Conservation illimitée, décidé.
- **Clore ferme chaque tentative en cours** (`interrompue`, §13.7), dans la même transaction que le changement de statut de l'édition. Une tentative interrompue est terminale, comme une tentative terminée.
- **Une tentative est créée par `create()`**, qui échoue si le document existe ; une nouvelle tentative suit les règles de §13.1. Terminer passe par une transaction qui vérifie `statut == 'enCours'` et `edition.statut == 'ouverte'`.
- **Les bonnes réponses et les explications ne sortent du serveur que dans le résultat d'une tentative réussie.** Pendant la tentative, l'écran ne reçoit que l'intitulé, la mise en situation, l'énoncé et les options ; après un échec, que ces trois textes pour les questions ratées (§13.2, §13.12).
- **L'empreinte se vérifie** : une fonction recalcule celle de l'édition et la compare à celle des passations. L'attestation imprime le résultat de cette vérification.

## 6. Le mail

**SMTP de Gmail, décidé le 30 novembre 2026.** Nodemailer, `smtp.gmail.com`, port 587, STARTTLS exigé (`secure: false`, `requireTLS: true`), authentifié par la boîte expéditrice, `MAIL_EXPEDITEUR`, et un mot de passe d'application de cette boîte. L'hôte, le port et le chiffrement sont des constantes du code : changer de fournisseur serait un lot. C'est le montage du simulateur de recertification de Médéré, en production depuis avril.

*Le 30 novembre 2026, ce montage a remplacé l'API Gmail et son compte de service à délégation au domaine : la délégation exige un super-administrateur Workspace.*

**Ce que le mot de passe ouvre.** Il appartient à la boîte expéditrice et n'ouvre qu'elle ; il donne accès à son compte, pas seulement à l'envoi. Il ne vit donc que dans les variables Vercel, comme la clé du SDK Admin, et n'apparaît dans aucun message : ni l'erreur de configuration, ni `derniereErreur`, ni le journal (le module le retire, avec l'adresse expéditrice, de toute réponse du serveur).

### Variables d'environnement

| Variable | Contenu |
|---|---|
| `QUALITE_EMAILS` | Adresses du périmètre qualité, et destinataires du rapport d'état (§13.8), relues à chaque envoi |
| `MAIL_EXPEDITEUR` | La boîte qui envoie, et l'utilisateur SMTP : une vraie boîte du domaine, adresse seule. Par exemple `qualite@medere.fr` |
| `MAIL_MOT_DE_PASSE_APPLICATION` | Le mot de passe d'application de cette boîte : seize lettres minuscules, sans espaces |

Ces variables sont validées au démarrage comme les autres. `MAIL_EXPEDITEUR` doit être une adresse simple du domaine ; le mot de passe, exactement seize lettres de `a` à `z`. Une valeur avec les espaces qu'affiche Google est refusée avec la consigne de les retirer, sans nettoyage silencieux, et aucun message ne cite la valeur.

### Ce qu'il faut faire, une fois, connecté à la boîte expéditrice

1. Activer la validation en deux étapes sur le compte de la boîte expéditrice.
2. Créer le mot de passe sur `myaccount.google.com/apppasswords`, connecté à cette boîte et non à un compte personnel : sinon il meurt avec ce compte.
3. Le coller sans espaces.
4. Poser `MAIL_EXPEDITEUR` et `MAIL_MOT_DE_PASSE_APPLICATION` en Production et en Preview.

Si la page des mots de passe d'application est indisponible, l'administrateur Workspace les a désactivés, et seul lui peut les rouvrir. Le détail : `docs/mise-en-service.md`.

### Le contenu

L'auteur écrit l'**objet** et le **corps** en texte brut, avec des variables fermées :

- `{prenom}`, `{nom}` ;
- `{questionnaire}` ;
- `{score}` (« 83 % »), `{seuil}` ;
- `{date}` ;
- `{echeance}`, **dans le mail de rappel seulement** (§13.5) : la date limite du rattrapage, au format de `{date}` ;
- les onze variables du **rapport d'état à la qualité seulement** (§13.8) : des chiffres, des dates et un lien, jamais un nom. Il n'accepte aucune des variables ci-dessus, hors `{questionnaire}`.

Une variable inconnue est refusée à l'ouverture de l'édition, pas découverte à l'envoi. **Le mail est unique et identique pour tous** : le plan d'action n'y figure pas, il se remet à l'écran, à la fin de la passation, sous le seuil. Le mécanisme de variables reste. Le mail part en `text/plain`, UTF-8 ; les adresses `https://` restent cliquables dans tous les clients. Le mail est rendu **une fois**, à la fin de chaque tentative, et stocké dans `envois/` : une reprise renvoie exactement le même texte, et l'on sait ce qui est parti.

### Le circuit, et ce qui se passe quand l'envoi échoue

1. « Terminer » écrit la tentative **et** le document `envois/` dans la même transaction. Le résultat s'affiche : il ne dépend pas du mail.
2. Après la réponse, `after()` de Next tente l'envoi.
3. **Un envoi se réserve avant de partir** : une transaction passe `aEnvoyer` (ou `echec` avec moins de trois tentatives) à `enCours` avec un bail de cinq minutes. L'envoi après la réponse et le cron ne peuvent pas envoyer deux fois le même mail.
4. Succès : `envoye`, `envoyeLe`, `idMessage` (le `Message-ID` du message). Échec : `echec`, `tentatives + 1`, `derniereErreur` (le code et la réponse du serveur SMTP, sans le mot de passe ni l'adresse expéditrice).
5. **Le cron existant, et lui seul** (décidé le 25 novembre : aucun cron ajouté). Après les synchronisations, l'appel planifié de 8 h UTC à `/api/airtable/sync` (GET, `CRON_SECRET`) planifie les rappels dus (§13.5), puis les rapports d'état du lundi à la qualité (§13.8), puis traite la file des envois. Il reprend les `echec` à moins de trois tentatives, les `enCours` dont le bail a expiré (une fonction coupée en plein envoi), et les `aEnvoyer` de plus de cinq minutes (un `after()` qui n'a jamais tourné).
6. **Après trois échecs**, plus de reprise automatique. L'espace qualité liste ces envois, avec « Relancer », qui remet le compteur à zéro et tente aussitôt. Un rappel qui n'est plus dû au moment de partir est exclu de cette règle : il passe en `caduc` et « Relancer » le refuse (§13.5). Un rapport d'état à la qualité suit cette règle sans exception : il ne se revérifie pas, et « Relancer » le fait repartir à `QUALITE_EMAILS` lue à cet instant (§13.8).
7. L'écran de résultat du salarié dit l'état du mail tel qu'il est, sans s'excuser.

Le mail part en direct avec `after()` ; le cron n'est qu'un filet, et un rattrapage le lendemain matin suffit pour un mail de confirmation. Pour les cas pressés, le bouton « Relancer » de l'espace qualité reste.

## 7. La séparation des statistiques et la bascule

### Ce qui change dans le code

`lesCommerciaux()` (`src/lib/serveur/maitrise-equipe.ts`) ne prend plus « tout `users/` sauf `ADMIN_EMAILS` ». Elle prend **les comptes `users/` dont l'adresse figure dans `annuaire/commerciaux`**. Le reste du module suit sans modification, puisque tout part de cette liste : la maîtrise, les taux par question (`agregerEtats`), la répartition des réponses, la composition de séance.

Un commercial actif dans Airtable qui ne s'est **jamais connecté** n'a pas de document `users/` : il n'est pas compté, comme aujourd'hui. Pas de changement de ce côté.

Le podium n'est pas touché. Il lit tout `users/`, mais un non-commercial redirigé ne joue pas, donc n'a pas de régularité.

### Ce qui bouge dans les chiffres de Noémie

**Population avant** : tout compte connecté qui n'est pas dans `ADMIN_EMAILS`. **Population après** : les comptes connectés présents dans l'annuaire Airtable actif.

**Sortent** tous les comptes de l'ancienne population absents de l'annuaire :

- les salariés non commerciaux qui se sont déjà connectés ;
- les commerciaux passés inactifs dans Airtable ;
- les comptes de test ;
- **et un commercial dont l'adresse Airtable est fausse.** Celui-là est le cas dangereux : il perdrait aussi son parcours.

**Entre** quiconque est dans l'annuaire et dans `ADMIN_EMAILS` à la fois : sans doute personne.

L'effet, écran par écran :

| Où Noémie le lit | Ce qui bouge |
|---|---|
| Statistiques, « Maîtrise par commercial » | Les lignes des sortants disparaissent |
| Statistiques et Formations, « maîtrise équipe » | Moyenne sur moins de comptes. Un sortant qui n'avait jamais joué comptait **à zéro** : sa sortie fait **monter** la moyenne |
| Statistiques, taux d'échec par question | Les états des sortants ne comptent plus : un taux peut monter ou descendre, et une question peut sortir de la liste si seul un sortant y avait répondu |
| Écran d'une question | Même effet sur le taux, la liste des commerciaux et la répartition des réponses |
| Suivi d'un commercial | La « maîtrise équipe » de comparaison suit. La page d'un sortant répond « introuvable » |
| Composer une séance | Les taux qui orientent le choix des questions suivent |
| Podium, parcours des commerciaux | Rien |

**Les chiffres exacts ne se déduisent pas du code** : ils dépendent de qui s'est connecté en production. Le premier livrable est donc un script **en lecture seule**, `npm run commerciaux:bascule`, que Déthié lance sur sa machine avec son `.env.local` (aucun secret ne quitte la machine). Il imprime :

1. les comptes qui **sortent** de la population, avec le nombre de questions qu'ils ont rencontrées (les états, pas l'historique des réponses, qu'on ne relit pas en production) ;
2. **en alerte**, ceux qui ont déjà joué (états non vides, ou `seriesTerminees > 0`) et qui ne sont pas dans l'annuaire : les commerciaux qui perdraient leur parcours ;
3. les lignes Airtable écartées, et pourquoi ;
4. par formation, la maîtrise d'équipe avant et après ;
5. les dix questions dont le taux d'échec bouge le plus, avant et après.

Il n'écrit rien : ni Firestore, ni Airtable. **On ne bascule que quand la liste 2 est vide.** Le message à Noémie s'écrit à partir des listes 1, 4 et 5.

### Une contradiction à signaler

CLAUDE.md dit encore : « Jusqu'à la mise en service, la base ne contient que de la recette. » Tu dis que l'outil est en production. Je traite donc la base comme réelle : aucun nettoyage, aucune migration destructive. La phrase de CLAUDE.md est à mettre à jour, et c'est à toi de décider comment.

## 8. La preuve pour l'audit

Elle découle du modèle :

- des passations immuables une fois terminées. `termineLe` est pris par l'horloge du serveur applicatif dans la transaction qui termine (le même instant que la date du mail) ; `majLe`, posé par Firestore dans la même écriture, en est le témoin indépendant ;
- l'identité copiée au moment de la passation ;
- l'empreinte de l'édition dans chaque passation ;
- un journal des ouvertures, clôtures et exports.

Depuis §13.1, lire « passation » comme « tentative terminée ». Dans `/qualite`, pour chaque édition :

- **L'export CSV**, **une ligne par tentative** (§13.1) : nom, adresse, tentative, statut (en cours / terminée), commencé le, terminé le (date et heure de Paris), score, réussi, plan d'action remis, mail (envoyé le / en échec / en cours), horodatage Firestore, puis ce qui vaut pour le salarié entier et se répète sur chacune de ses lignes : état, échecs, réussites, tentatives non terminées (§13.8), échéance, échange fait le, échange par ; puis le rappel de cette tentative (§13.3 à §13.5) et, en dernière colonne, « Interrompue le » (§13.7), remplie sur la seule tentative interrompue par la clôture.
  - Séparateur point-virgule, UTF-8 avec BOM, pour qu'Excel l'ouvre correctement.
  - Toute cellule qui commence par `=`, `+`, `-` ou `@` est préfixée d'une apostrophe, contre l'injection de formules (un nom est une saisie Google).
- **L'attestation** : une page imprimable (`@media print`), à enregistrer en PDF depuis le navigateur. Elle contient :
  - le titre et le numéro de l'édition ;
  - les dates d'ouverture et de clôture ;
  - l'empreinte, et le résultat de sa vérification ;
  - le nombre de tentatives terminées et en cours, et les deux taux de réussite (§13.3) ;
  - le tableau des tentatives, avec leur numéro, et une note qui dit qu'une ligne est une tentative ;
  - « Document généré le … par … ».
- **Chaque export et chaque impression d'attestation** s'inscrivent dans `journalAudit`, comme chaque coche ou décoche de l'échange avec Vanessa (§13.4).

**Ce qui manque à l'audit, et qui viendra de Justine** : la liste des salariés concernés. Sans elle, l'attestation dit qui a répondu, pas qui n'a pas répondu. Le modèle laisse la place à un `destinataires` sur l'édition, sans le construire maintenant.

## 9. L'espace qualité (`/qualite`)

Sa disposition est gardée par le claim `qualite`, sur le modèle de `src/app/admin/layout.tsx`. Tout le module serveur (`src/lib/serveur/questionnaires.ts`) commence chaque fonction exportée par `exigerQualite()` et n'est importé que par `src/app/qualite/` et `src/app/api/qualite/`. Un test vérifie ces deux points, comme `tests/serveur/maitrise-equipe.test.ts`.

| Écran | Ce qu'on y fait |
|---|---|
| Questionnaires | La liste : titre, édition en cours et son statut, salariés ayant terminé (`salariesAyantTermine`, des personnes et non des tentatives), envois en échec. « Nouveau questionnaire » |
| Un questionnaire | Les éditions, de la plus récente à la plus ancienne. « Nouvelle édition » (copie de la dernière) |
| Éditer un brouillon | Titre, description. Les questions : ajouter, modifier, monter, descendre, supprimer. Le seuil. Le plan d'action. L'objet et le corps du mail de fin, puis ceux du mail de rappel, puis ceux du rapport d'état à la qualité, avec la liste des variables (`{echeance}` n'existe que dans le rappel ; les onze variables du rapport, que dans le rapport, qui refuse celles d'un salarié), l'effectif concerné et la clôture prévue. « Enregistrer », « Aperçu », « Ouvrir la diffusion » |
| Aperçu | La passation telle que la verra un salarié, sans rien enregistrer |
| Ouvrir | Ce qui va être figé, ce qui manque s'il manque quelque chose. Puis le lien de l'édition, à copier |
| Une édition ouverte ou close | Les tentatives (une ligne chacune) et les salariés : état, échéance, case « échange avec Vanessa fait », rappel. Les compteurs, les deux taux, l'avertissement de clôture, les rapports d'état envoyés à la qualité, et le marqueur « rapport de clôture en échec » s'il y en a un. L'effectif concerné, avec son historique et son indication d'incohérence, modifiable tant que l'édition est ouverte. « Produire le rapport final » sur une édition close qui n'en a pas (§13.9). Pour chaque salarié, ses comptes en clair (« 1 échec, 1 tentative non terminée », §13.8). « Clore », « Exporter en CSV », « Attestation », « Relancer » sur un envoi en échec |
| Attestation | La page imprimable |

Harry et Déthié ont `admin` et `qualite` : la coquille offre la bascule entre les deux espaces, comme celle qui existe entre le parcours et le back-office.

**Ce qui passe par des routes serveur** (`src/app/api/qualite/…`) : chaque écriture de l'éditeur, gardée par `exigerQualite()`, validée côté serveur par les mêmes fonctions pures que l'écran.

**Ce qui passe par `src/app/api/questionnaires/…`** : les écritures de la passation (commencer, répondre, terminer), gardées par `exigerSession()`.

## 10. Les approches considérées

| Choix | Retenu | Écarté, et pourquoi |
|---|---|---|
| Où lire les résultats | Serveur, SDK Admin | Règles ouvertes au claim `qualite` : donnerait à Justine les passations brutes depuis n'importe quel navigateur, et ferait dépendre la sincérité du score de ce qu'un client écrit |
| Qui corrige | Le serveur, à partir de l'édition | Le client : les bonnes réponses partiraient au navigateur, et le score se fabriquerait |
| Source des commerciaux | Airtable, avec un miroir Firestore | Variable d'environnement (un redéploiement par embauche, refusé). Airtable lu à la connexion (une panne d'Airtable bloquerait toutes les connexions) |
| Envoi du mail | Route Next, `after()` et cron | Cloud Function sur création : relances automatiques, mais la surface de déploiement de `functions/` nous a coûté deux fois (CLAUDE.md, « Pièges connus ») |
| Contenu | Éditeur dans l'application | Script de publication : décidé contre, Justine doit être autonome |
| Questions d'un questionnaire | Copiées dans l'édition | Liens vers `questions/` : la banque est celle de Noémie, gouvernée par d'autres règles, et une modification après coup effacerait la trace de ce qui a été posé |

## 11. Ce qui reste à décider ailleurs

- Les **maquettes** : à faire par Claude Design, d'après `docs/maquettes-questionnaires.md`. Aucun écran ne se code avant elles. La mécanique (modèle, serveur, règles, mail, annuaire, bascule) n'en dépend pas.
- La **copie du mail** à Justine : en attente de sa réponse. Si elle est demandée, c'est un `Cc` fixe par questionnaire, ou par variable, à trancher alors.
- La **liste des salariés concernés** : en attente de Justine.
- La **mise à jour de CLAUDE.md** sur l'état de la base (section 7).

## 12. Les choix que j'ai faits seul, à vérifier

- Trois types de question (vrai/faux, choix unique, choix multiple), sans « mise en situation ». Un contexte peut s'écrire dans l'énoncé.
- L'explication est obligatoire pour chaque question : la correction finale n'a de valeur que si elle explique.
- Une question laissée sans réponse compte faux.
- Pas de correction en cours de route : uniquement à la fin.
- Le pourcentage est arrondi à l'entier, et `reussi` vaut `pourcentage >= seuil`. 9 sur 10 font donc 90 % et réussissent.
- Le plan d'action n'est pas dans le mail : il se remet à l'écran, à la fin de la tentative, sous le seuil. Le mail est le même pour tous.
- Une tentative commencée et non terminée à la clôture est **interrompue** par elle, visible comme telle, et ne se termine plus (§13.7).
- Le mail part en texte brut.
- Trois tentatives automatiques, puis la relance à la main.

## 13. Décisions du 26 novembre : tentatives, rattrapage, rappel

Le contenu de Justine dit : « 13 ou moins : refaites le quiz dans les 15 jours et échangez avec Vanessa. » Ce qui suit remplace, là où ils divergent, les §1, §3, §5, §6, §8 et §9. Décisions de Déthié, sauf la §13.5, qui est la proposition de Claude : **elle est construite, et validée par Déthié au second retour (§13.7)**. Tout ce qui suit est construit côté serveur ; aucun écran n'existe (phase 3).

### 13.1 Plusieurs tentatives numérotées dans la même édition

- Une passation devient une **tentative** : `editions/{editionId}/passations/{uid}_{numero}`, `numero` à partir de 1. Elle porte `uid` et `numero`. Créée par `create()`, elle est **immuable une fois terminée**.
- Une tentative n+1 ne se crée que si la tentative n est terminée **et échouée**, et que l'édition est ouverte (`commencer`). La transaction relit les tentatives du salarié : un double clic sur « Refaire le quiz » donne une seule tentative. Une tentative déjà en cours se reprend ; la clôture, elle, ferme toute tentative en cours (§13.7), si bien qu'aucune ne reste sur une édition close.
- **Pas de plafond.** Une réussite clôt le parcours du salarié pour cette édition : `commencer` répond alors 409, « Vous avez réussi ce questionnaire : il ne se refait pas. »
- **Un mail de fin par tentative**, le même texte pour tous : `envois/{editionId}_{uid}_{numero}`, `type: 'fin'`, `numero`.
- **Le moteur n'a jamais été déployé** : aucune migration. L'ancien chemin `passations/{uid}` n'existe plus.

### 13.2 Ce que l'écran reçoit à la fin d'une tentative

- **Après un échec** : le numéro, le score, la liste des questions ratées par ce que le salarié en a lu (`{ id, intitule?, contexte?, enonce }`, §13.12), l'échéance du rattrapage, et le plan d'action. Le serveur n'envoie ni les bonnes réponses, ni les explications, ni les options choisies, ni l'indication de ce qui était juste. Le but est de vérifier la maîtrise, pas le tâtonnement. La correction complète reste en base, pour l'audit.
- **Après une réussite** : la correction complète, comme aujourd'hui, sans plan d'action.
- Une tentative échouée relue plus tard ne montre pas davantage, même après une réussite ultérieure : la correction complète accompagne la tentative réussie. Elle n'apparaît alors que dans l'**historique** : numéro, score, réussite, date de fin.
- Une tentative terminée n'expose pas ses réponses : à côté des questions ratées, elles diraient ce qui était juste.

### 13.3 Le rattrapage et son délai (15 jours proposés, réglage de l'édition depuis la §13.10)

- **L'échéance** est la fin de la tentative échouée la plus récente, plus le délai de l'édition, `delaiRattrapageJours` (15 jours proposés au brouillon, figé à l'ouverture, §13.10), **en jours du calendrier de Paris, à la même heure locale** : un changement d'heure entre les deux ne déplace ni la date ni l'heure affichées. Une fin le 20 octobre à 0 h 30 donne une échéance le 4 novembre à 0 h 30, là où quinze fois 24 h tomberaient le 3 à 23 h 30. Chaque nouvel échec ouvre un nouveau délai.
- Elle n'est **pas imposée** : une nouvelle tentative reste possible après, tant que l'édition est ouverte.
- **État d'un salarié dans l'édition** (`etatSalarie`) :
  - `aFaire` ;
  - `enCours` ;
  - `reussi` ;
  - `rattrapageAttendu`, jusqu'à l'instant de l'échéance **compris** ;
  - `delaiDepasse`, strictement après ;
  - `rattrapageClos` : le dernier échec d'un salarié, sur une **édition close**, ou une tentative interrompue par la clôture après un échec (§13.7). Il n'y a plus d'échéance (`null`) : plus aucune tentative ne peut se créer ;
  - `interrompu` : sur une édition close, la tentative la plus récente a été interrompue par la clôture, sans échec avant elle : jamais terminé, coupé par la clôture (§13.7). Pas d'échéance non plus. Il n'y a plus de salarié `enCours` sur une édition close : la clôture ferme toutes les tentatives en cours.
- **Les résultats donnent deux taux**, chacun `{ reussis, sur, pourcentage }` (`pourcentage` arrondi à l'entier, `null` quand `sur` vaut 0), sur le même dénominateur : les salariés qui ont terminé au moins une tentative. La réussite au premier passage : la tentative 1 réussie. La réussite finale : la dernière tentative terminée réussie.
- **Les compteurs disent ce qu'ils comptent.** `compteurs.salaries` (salariés ayant au moins une tentative) et `compteurs.parEtat` comptent des personnes ; `tentativesTerminees`, `tentativesEnCours`, `tentativesInterrompues` (§13.7) et `plansRemis` des tentatives ; `plansRemis` vaut `{ reussite, consolidation }`, un plan par tentative terminée selon son issue (§13.11). `tentativesEnCours` compte les tentatives dont le statut est `enCours`, les interrompues à part. `parEtat.aFaire` reste à 0 tant que la liste des salariés concernés n'existe pas (§8). Dans la liste des questionnaires, `passationsTerminees` est devenu `salariesAyantTermine` (des salariés, non des tentatives) ; `envoisEnEchec` et `envoisEnAttenteDeReprise` restent des envois, donc un par tentative.
- **Avant la clôture**, les résultats portent `cloture : { rattrapageAttendu, dontEnCours, enCoursSansEchec, derniereEcheance }`, de quoi avertir avant de confirmer (§13.7). Clore coupe le rattrapage de ces salariés et ferme leurs tentatives en cours :
  - `rattrapageAttendu` : les salariés que la clôture coupe dans leur rattrapage, avec un échec, aucune réussite, et soit une échéance pas encore passée, soit une tentative en cours depuis l'échec **quelle que soit l'échéance** (elle n'est pas imposée). Ceux qui sont en cours restent `enCours` dans `parEtat` : seul l'avertissement les compte dans le rattrapage ;
  - `dontEnCours` : ceux d'entre eux dont la tentative la plus récente est en cours ;
  - `enCoursSansEchec` : les tentatives en cours sans échec antérieur, que la clôture ferme aussi ;
  - `derniereEcheance` : la plus tardive des échéances **à venir** de `rattrapageAttendu`, en millisecondes (le nom suit la lettre du brief, sans suffixe `Ms`), ou `null` ;
  - **invariant** : sur une édition ouverte, `dontEnCours + enCoursSansEchec` vaut `compteurs.tentativesEnCours`. Chaque tentative que la clôture fermera est annoncée une fois et une seule ;
  - sur une édition close : des zéros et `null`.

### 13.4 La trace de l'échange avec Vanessa

- **Une case par salarié et par édition**, cochée depuis l'espace qualité (`exigerQualite`), sur l'information de Vanessa. Vanessa n'a pas accès à l'espace qualité.
- **Le document** : `editions/{editionId}/suivis/{uid}`, `{ echangeFaitLe, echangePar }`, exactement ces deux champs. Décocher les remet à `null`, le document reste.
- **La route** : `POST /api/qualite/editions/{editionId}/suivis/{uid}/echange`, corps `{ fait: boolean }`. Elle rend **200** et `{ echangeFaitLe (millisecondes), echangePar }`, l'état en place après le geste, ou les deux à `null`. 400 sur un corps sans `fait` booléen, 404 sur une édition ou un identifiant impossible, 409 si le salarié n'a aucune tentative terminée échouée, 401 ou 403 sans le rôle qualité, avant tout 400.
- **Cocher et décocher** sont tous deux journalisés dans `journalAudit` (action `'echange'`, `details : { uid, fait }`), avec qui et quand, dans la même transaction que le suivi. **Un geste sans effet** (cocher une case déjà cochée) n'écrit rien et n'est pas journalisé : la date du premier cochage est conservée, et la route rend l'état en place, ce qui montre qui a coché avant.
- La case n'est offerte qu'à un salarié qui a au moins une tentative échouée, et reste offerte après une réussite ultérieure ou sur une édition close (`echangeOffert`).
- **L'export d'audit** porte deux colonnes : échange fait le, et par. Ses colonnes, dans l'ordre : Nom ; Adresse ; Tentative ; Statut ; Commencé le ; Terminé le ; Score ; Réussi ; Plan remis (« Réussite » ou « Consolidation », §13.11) ; Mail ; Horodatage Firestore ; État du salarié ; Échecs ; Réussites ; Tentatives non terminées (§13.8) ; Échéance ; Échange fait le ; Échange par ; Rappel ; Interrompue le (§13.7, remplie sur la seule tentative interrompue). Une ligne par tentative ; l'état, les trois comptes, l'échéance et l'échange se répètent sur chacune des lignes du salarié, en nombres nus.

### 13.5 Le rappel à l'échéance (construit, validé par Déthié le 26 novembre, §13.7)

- **Un seul rappel par échec, `rappelAvantEcheanceJours` jours avant l'échéance** (5 proposés au brouillon, figé à l'ouverture, §13.10), **compté en jours du calendrier de Paris** (`rappelDu`). Le cron passe une fois par jour vers 8 h UTC, soit 9 h ou 10 h à Paris : on compare la **date** de Paris du moment à celle de l'échéance moins ce nombre de jours, pas l'heure. Avec 15 et 5, un échec terminé à 23 h le jour J reçoit donc son rappel le matin de J+10, avec cinq jours devant lui ; avec 30 et 5, le matin de J+25 ; avec un rappel à 1, la veille de l'échéance. L'échéance, elle, reste **à la même heure** que la fin de l'échec.
- **Il n'est dû que si** le salarié est en `rattrapageAttendu` : aucune tentative plus récente, l'édition ouverte, l'échéance pas passée.
- **Au-delà de l'échéance, aucun mail automatique au salarié.** Il passe en `delaiDepasse` dans l'espace qualité, la qualité en voit le nombre dans le rapport d'état du lundi, sans nom (§13.8), et c'est Justine qui relance. Un salarié passé en `delaiDepasse` sans avoir reçu son rappel (cron en panne plusieurs jours) n'en reçoit pas.
- **Le texte du rappel** est un second modèle de l'édition, `mailRappel { objet, corps }` :
  - exigé à l'ouverture (`mailRappel.objet`, `mailRappel.corps`), et compris dans l'empreinte ;
  - il accepte les variables du mail de fin, plus `{echeance}` (la date, au format de `{date}`, « 1er » pour le premier du mois), refusée dans le mail de fin avec son message ;
  - `{date}` et `{score}` sont ceux de la tentative échouée ; le brouillon neuf le porte vide, comme le mail de fin.
- **Il passe par la même file** : `envois/{editionId}_{uid}_{numero}_rappel`, `type: 'rappel'`, `numero`. La création est idempotente (`create()` sur un identifiant fixe : un second passage compte « déjà là »). Il a le même circuit : réservation, trois tentatives automatiques, puis « Relancer ». Un salarié qui échoue deux fois peut en recevoir deux, un par échec.
- **Le même cron, dans la même exécution** : la route de 8 h UTC synchronise les formations et l'annuaire, **planifie** les rappels dus (`planifierRappels`) et les rapports d'état à la qualité (`planifierRapports`, §13.8), puis **reprend** la file : un rappel `aEnvoyer` part tout de suite, sans le délai de cinq minutes qui laisse sa chance à `after()` pour un mail de fin. **Toujours un seul cron.** Une panne de la planification se journalise et ne bloque pas la reprise. Le bouton du back-office (`POST`) ne planifie ni ne reprend.
- **Une tentative illisible n'arrête que son salarié** : il est écarté, la panne est journalisée et comptée dans `erreurs`, les autres sont planifiés.
- **Un rappel se revérifie au moment de partir.** Entre sa planification et son envoi (échec chez Google, trois jours de reprise, « Relancer » des jours plus tard), le salarié a pu réussir, recommencer, ou l'édition se clore. La transaction de réservation relit l'édition et les tentatives (`motifCaducite`). Si le rappel n'est plus dû, il passe à l'état terminal **`caduc`**, avec `motifCaduc` et `caducLe`, **sans mail** ; « Relancer » répond 409 et fait passer l'envoi en `caduc` s'il ne l'était pas encore (il sort ainsi du compte des envois en échec). Le CSV l'écrit « Sans objet, plus dû ». Un mail de fin n'est jamais relu : il part toujours, il dit ce qui a eu lieu.

### 13.6 Lot suivant, hors de ce lot

Une relance hebdomadaire des commerciaux pour leur entraînement, le **mardi à 9 h**, seulement à ceux qui n'ont pas joué de la semaine. Elle concerne le quiz commercial, pas les questionnaires. **Le canal est Slack** (§13.8). Rien n'en est construit ici.

### 13.7 Second retour du 26 novembre : clôture, cron (décidé et construit ; le récapitulatif nominatif est supprimé, §13.8)

**Validé par Déthié** : le rappel à J+10 (devenu un réglage de l'édition, 5 jours avant l'échéance proposés, §13.10), l'arrêt des mails après l'échéance, le cron unique, l'état `rattrapageClos`, et l'absence de journal pour un geste sans effet sur la case. **Décidé et construit côté serveur** ; aucun écran n'existe (phase 3). Chaque point ci-dessous est relu dans le code.

**L'avertissement de clôture** distingue deux populations : « 3 salariés en rattrapage attendu, dont 1 en cours de passation ». Il compte aussi à part les passations en cours sans échec antérieur, qui seront fermées. Sa forme est celle du §13.3 (`cloture`).

**Il ne bloque jamais la clôture.** Un salarié qui laisse une tentative ouverte bloquerait l'audit pour toujours.

**La clôture ferme explicitement chaque tentative en cours**, dans la même transaction que le changement de statut de l'édition (`cloreEdition`) :
- `statut: 'interrompue'`, `motifInterruption: 'cloture'`, `interrompueLe` (horodatage du serveur), et rien d'autre : `majLe` n'est pas touché ;
- aucun score, aucune correction, aucun mail, aucun envoi ;
- les réponses déjà données restent telles quelles, en base ;
- l'entrée du journal d'audit porte `details : { numero, tentativesInterrompues }`.

Dans six mois, on doit pouvoir distinguer un abandon d'une main coupée par la clôture. Toutes les lectures de la transaction (l'édition et les tentatives en cours) passent avant ses écritures : un `terminer` concurrent se rejoue avant ou après elle, et une tentative n'est jamais à la fois terminée et interrompue.

**Il n'y a pas de limite de 500 écritures à contourner.** Firestore ne borne plus le nombre d'écritures d'une transaction : la limite est la taille de la requête, 10 Mio (quotas relus le 26 novembre 2026). Une clôture écrit n + 2 documents, n étant au plus le nombre de salariés ; aucun découpage n'est construit.

**Une tentative interrompue est terminale**, comme une tentative terminée :
- `repondre` et `terminer` la refusent (`ErreurEtat`), `commencer` répond « clos » ;
- `lirePassation` la rend avec `interrompueLeMs` et **sans ses réponses** ;
- aucun rappel n'est dû après elle, et un rappel déjà planifié passe en `caduc` (« L'édition est close. »).

Sur l'édition close, l'état du salarié est :
- `rattrapageClos` s'il avait échoué avant ;
- `interrompu` sinon : jamais terminé, coupé par la clôture.

**L'export et l'attestation** portent une ligne pour la tentative interrompue : statut « Interrompue par la clôture », ni score, ni résultat, ni plan, ni mail, ni rappel, et la dernière colonne, « Interrompue le », vide sur toute autre ligne.

**Le cron passe de `0 4 * * *` à `0 8 * * *`** : 8 h UTC, soit 9 h à Paris l'hiver et 10 h l'été. Il n'y a toujours qu'un cron. Un rappel à 4 h du matin arrivait sous la pile de la nuit, et la synchronisation n'a besoin que d'un passage par jour. Le plan Hobby ne garantit que l'heure : le passage tombe entre 8 h 00 et 8 h 59 UTC.

`vercel.json` ne peut pas porter de commentaire : JSON n'en a pas, et Vercel refuse toute clé inconnue au déploiement. L'explication vit donc :
- dans la route du cron (`src/app/api/airtable/sync/route.ts`) ;
- au README (section 6) ;
- dans un test qui fige l'horaire et dit pourquoi (`tests/configuration/vercel.test.ts` : un seul cron, aucune clé de premier niveau autre que `crons`, aucune clé de cron autre que `path` et `schedule`).

Le même cron portera la relance hebdomadaire du mardi (§13.6), à 9 h à Paris l'hiver et 10 h l'été : la question de l'heure est réglée.

**La case Vanessa** est proposée dès qu'une tentative échouée figure dans l'historique du salarié, y compris après une réussite. C'est déjà le cas (`marquerEchange`), et un test le couvre.

**Le récapitulatif nominatif décidé ici a été supprimé le 28 novembre : voir §13.8.**

### 13.8 Décisions du 28 novembre : comptes en clair, rapport d'état sans nom, terrain Slack (décidé et construit, sauf Slack)

Le rapport d'état et les comptes en clair sont **décidés par Déthié et construits côté serveur** ; aucun écran n'existe encore (phase 3). Chaque point ci-dessous est relu dans le code. Ce qui reste un choix de Claude est marqué « à valider par Déthié ». La relance Slack n'est pas construite : elle est au lot suivant.

**Le récapitulatif nominatif du §13.7 est supprimé.** C'est la décision de Déthié. Le mail faisait circuler une information RH sensible : il nommait les salariés en échec à un questionnaire sur les violences sexistes et le handicap, dans des boîtes où elle s'archive et se transfère. L'auditeur Qualiopi ne demande pas cette liste : il demande la couverture et le traitement. Les noms restent dans l'espace qualité. Sont supprimés avec lui : les marqueurs `signalements`, `planifierRecapitulatifs`, le type d'envoi `recapitulatif`, `mailRecapitulatif`, le rendu de `{liste}` et `recapitulatifs` dans le compte rendu du cron et dans les résultats.

**Il est remplacé par un rapport d'état sans aucun nom**, adressé aux destinataires que porte le questionnaire (`destinatairesRapport`), un réglage de l'espace qualité (§13.9).
- **Fréquence** : un rapport par édition ouverte, chaque lundi (date de Paris), au passage du cron de 8 h UTC, tant que l'édition est ouverte. Un dernier rapport part à la clôture.
- **Contenu** :
  - le titre de l'édition ;
  - sa date d'ouverture ;
  - sa clôture prévue ;
  - le nombre de salariés concernés ;
  - combien ont terminé, et leur pourcentage ;
  - combien étaient au-dessus du seuil au premier passage ;
  - combien sont en rattrapage, et combien d'entre eux ont dépassé leur délai (rattrapage abandonné compris) ;
  - combien n'ont pas commencé ;
  - un lien vers l'écran qualité de l'édition ;
  - après le corps du modèle, une ligne par changement d'effectif depuis le rapport précédent (§13.9).
- **Aucune adresse, aucun nom, aucun identifiant de salarié dans ce mail.** Un test le vérifie sur l'objet et le corps entiers, contre chaque nom, adresse et uid d'un jeu de cinq salariés, sur le rapport du lundi comme sur celui de la clôture, et sur la liste `rapports` des résultats.

**Le modèle.** Le troisième modèle de mail de l'édition est `mailRapport { objet, corps }` (`src/lib/questionnaires/modele.ts`).
- **Les onze variables** (`VARIABLES_RAPPORT`) : `{questionnaire}`, `{ouverteLe}`, `{cloturePrevue}`, `{concernes}`, `{termines}`, `{pourcentageTermines}`, `{reussisPremierPassage}`, `{enRattrapage}`, `{delaiDepasse}`, `{pasCommence}` et `{lien}`.
- **Les variables d'un salarié** (`{prenom}`, `{nom}`, `{score}`, `{seuil}`, `{echeance}`) sont refusées à l'ouverture avec un message dédié, « La variable {x} est propre à un salarié : le rapport d'état part à la qualité et ne nomme personne. », et de nouveau au rendu, qui lève sur toute variable hors liste. Toute autre variable est inconnue ; `{liste}` et `{nombre}` le sont désormais.
- **Un modèle vide est refusé** à l'ouverture. Les accolades suivent la règle des autres mails.
- **Le modèle par défaut** (`MODELE_RAPPORT_PAR_DEFAUT`, posé par `contenuVide`) est un texte d'exemple qui présente les chiffres en lignes « libellé : n » et dit que l'effectif est déclaré : « Salariés concernés (effectif déclaré par la qualité) : {concernes} ». Sa dernière ligne dit : « Ce mail ne nomme aucun salarié. Le détail est dans l'espace qualité : {lien} ». Il passe la validation. Le brouillon neuf ne s'ouvre pourtant pas sans effectif. **Le texte est à valider par Déthié.**
- **L'effectif concerné** (`effectifConcerne`) est un entier ≥ 1, exigé à l'ouverture, puis modifiable tant que l'édition est ouverte (§13.9). **La clôture prévue** (`cloturePrevueLe`) est une date `AAAA-MM-JJ` facultative : mal formée, elle donne un 400 à l'enregistrement ; absente, elle se rend « non fixée ». `mailRapport` et `cloturePrevueLe` entrent dans l'empreinte, dont la valeur figée du test a changé ; `effectifConcerne` en est sorti le 30 novembre (§13.9), et la valeur figée a changé une seconde fois.

**Les chiffres** (`src/lib/questionnaires/rapport.ts`, pur). Ce sont des nombres nus : le modèle par défaut les présente en lignes « libellé : n », ce qui évite tout pluriel faux. `{pourcentageTermines}` prend le format de `{score}` (« 33 % »), les dates celui de `{date}`.
- `termines` : les salariés qui ont terminé au moins une tentative. `reussisPremierPassage` : ceux dont la tentative 1 est réussie. Ce sont les deux termes du taux du premier passage de `resultatsEdition`, calculé par la même fonction (`tauxDesSalaries`).
- `enRattrapage` : les salariés en `rattrapageAttendu` ou `delaiDepasse`, ou `enCours` avec une échéance posée, c'est-à-dire un échec sans réussite depuis. `delaiDepasse` : ceux d'entre eux dont l'instant dépasse l'échéance, rattrapage abandonné compris. À l'instant même de l'échéance, le délai n'est pas dépassé.
- `pasCommence` : `max(0, effectifConcerne − salariés ayant au moins une tentative)`.
- **`pourcentageTermines` n'est pas borné.** Au-delà de 100 %, l'effectif déclaré est trop bas : c'est le seul signe de l'erreur, alors que `pasCommence` est borné à zéro. Un « 120 % » se corrige en modifiant l'effectif, sans rouvrir l'édition : la question est tranchée au §13.9.

**Le rapport du lundi** (`planifierRapports`, `src/lib/serveur/envois.ts`).
- Il ne fait rien hors du lundi de Paris. Le dimanche à 23 h 30 UTC est déjà un lundi à Paris : il part.
- Il prend chaque édition `ouverte` et lit ses tentatives **par projection** (`uid`, `numero`, `statut`, `reussi`, `termineLe`), sans nom ni adresse, hors transaction.
- **Une transaction relit ensuite le seul document de l'édition** et l'envoi du jour : close, rien ; envoi déjà là, `dejaLa` ; sinon `create()`. `cloreEdition` écrit ce même document : les deux se sérialisent, et rien d'autre n'est verrouillé. Une édition close pendant le passage ne reçoit donc pas de rapport hebdomadaire de ce lundi.
- Un second passage le même lundi ne crée rien ; le lundi suivant crée un nouveau rapport. Une édition illisible est journalisée (« Rapport d'état de l'édition X non créé ») et comptée dans `erreurs` ; les autres passent.
- Son compte rendu est `{ planifies, dejaLa, erreurs }`.

**Le rapport de clôture** (`cloreEdition`, `src/lib/serveur/questionnaires.ts`).
- La clôture lit désormais **toutes** les tentatives dans sa transaction, avant toute écriture, et calcule le rapport à `Date.now()`, pris une fois, sur ces lectures (cet instant est aussi `closeLe`, §13.9) : les tentatives en cours y sont encore en cours, et l'échéance de chacun se juge comme avant la fermeture.
- Elle `create()` l'envoi `{editionId}_rapport_cloture` **dans la même transaction** que les interruptions, le changement de statut et le journal : une panne n'en commet rien.
- La route `clore` confie l'envoi à `after()` et rend toujours 204. Le filet est la reprise de la file, qui laisse le bail de cinq minutes au rapport de clôture, comme à un mail de fin ; le rapport du lundi, lui, part tout de suite, comme un rappel.
- **Si le rapport ne s'établit pas** (`RapportIllisible`, cause seule attrapée), **la clôture se fait quand même** : elle écrit `rapportClotureEnEchec: { motif, le }` sur l'édition, dans la même transaction que `statut: 'close'`. Le motif est une phrase fixe, sans donnée nominative, qui dit ce qui manque et quoi faire (contenu illisible, date d'ouverture, effectif, tentative illisible, adresse de l'application, modèle qui ne se rend pas, questionnaire absent). La cause, qui peut porter un uid, reste dans les journaux. Le marqueur n'est pas du contenu : il n'entre pas dans l'empreinte. **Il n'est plus définitif** (§13.9) : `produireRapportFinal` crée le rapport après coup et retire le marqueur.

**Les envois.** `envois/{editionId}_rapport_{AAAA-MM-JJ}` et `envois/{editionId}_rapport_cloture`, `type: 'rapport'`, créés par `create()`, donc idempotents. Ils portent `moment`, `jour`, `chiffres` (figés à la création), `objet` et `corps` rendus, `instantMs` (l'instant du rapport, §13.9), puis les champs de la file. Aucun nom, aucune adresse, aucun uid, et pas de destinataires : ils se relisent **à chaque départ** — premier envoi, reprise, « Relancer » — dans le questionnaire de l'édition (`edition.questionnaireId`, champ `destinatairesRapport`), deux lectures dans la transaction qui réserve l'envoi (§13.9). Un envoi parti écrit `destinatairesServis` (les adresses acceptées par le serveur SMTP) et `destinatairesRefuses` (les refusées, avec leur code) : un refus partiel reste `envoye`, et les résultats le montrent ; un refus total est un échec compté. **Une liste relue vide, ou qui porte une adresse mal formée ou hors du domaine, fait échouer l'envoi** : échec compté, sans connexion SMTP, rien ne part, pas même aux autres adresses. C'est une défense en profondeur, puisque l'enregistrement les refuse déjà. Les messages disent quoi faire : « Le questionnaire n'a aucun destinataire pour son rapport d'état. Corrigez la liste dans l'espace qualité, puis relancez-le. » et « La liste des destinataires du rapport d'état contient une adresse mal formée ou hors du domaine : il n'est pas parti. Corrigez la liste dans l'espace qualité, puis relancez-le. » Le second ne nomme pas l'adresse. Même file que les autres : bail, trois tentatives, « Relancer ». Un envoi accepte une liste : un seul en-tête `To: a, b, c`, chaque adresse refusée si elle contient une virgule, un espace ou une fin de ligne.

**Le lien** vaut `{adresse}/qualite/editions/{editionId}` (`src/lib/serveur/rapports.ts`). L'adresse vient de `VERCEL_PROJECT_PRODUCTION_URL`, lue dans la documentation Vercel (« System environment variables », relue le 28 novembre 2026) : disponible à la construction et à l'exécution, le plus court des domaines personnalisés de production ou, à défaut, le `vercel.app`, posée même sur une prévisualisation, et sans le protocole, que le code ajoute (`https://`).
- **Elle est obligatoire en production** (`NODE_ENV === 'production'`) : sans elle, le rapport échoue, et il n'y a **jamais** de lien local. Le garde porte sur `NODE_ENV`, pas sur `VERCEL`, qui est elle aussi une variable système et disparaît avec le même réglage.
- **Hors production**, le repli est `http://localhost:3000`.
- Elle suppose que le projet Vercel expose les variables système (« Automatically expose System Environment Variables », réglage par défaut). Sinon chaque rapport échoue : à la clôture, le marqueur le montre ; pour le rapport du lundi, seul le compte rendu du cron et les journaux le disent.

**Le cron** enchaîne : formations, annuaire, rappels (`planifierRappels`), rapports (`planifierRapports`), puis reprise de la file. Son compte rendu porte `rapports`. Une panne des rapports est journalisée (« Planification des rapports d'état interrompue ») et dite sans détail ; la reprise passe quand même. Le `POST` du bouton ne planifie rien et ne porte pas `rapports`.

**Ce que la qualité voit.** `resultatsEdition`, donc l'attestation, porte :
- `rapports`, une entrée par rapport, les hebdomadaires par jour puis celui de la clôture, toujours le dernier : `{ envoiId, moment, jour, statut, envoyeLeMs, definitif }`, sans aucune donnée nominative ;
- `rapportClotureEnEchec : { motif, leMs } | null`.

**Les choix de Claude, à valider par Déthié :**
- **Les salariés concernés.** Il n'existe aucune liste du personnel, donc l'outil ne peut ni les compter ni dire qui n'a pas commencé. L'édition porte un effectif déclaré par la qualité, et le rapport dit qu'il est déclaré.
- **La clôture prévue**, facultative, saisie par la qualité.
- **Les chiffres en nombres nus**, et le texte du modèle par défaut.
- **Un rapport de clôture illisible ne bloque pas la clôture**, et se signale par le marqueur plutôt que par un échec de la clôture.
- **Le « 120 % » non borné**, signe d'un effectif sous-déclaré.

**Le rappel individuel ne change pas** (J+10 avec les valeurs proposées ; réglage de l'édition depuis la §13.10). C'est lui qui relance le salarié.

**Les comptes de tentatives se disent en clair**, partout où un nombre s'affiche : écran qualité, export, et tout texte rendu par le serveur.
- Les tentatives terminées en échec se comptent à part de celle restée en l'air : « 1 échec, 1 tentative non terminée », pas « 2 tentatives ». Un comptage global se lit « il a raté deux fois » alors qu'il a raté une fois et abandonné une fois, et ces deux situations n'appellent pas la même action. `decrireTentatives` (`src/lib/questionnaires/comptes.ts`, pur, partagé par l'écran, l'export et le serveur) rend ces phrases : « 2 échecs », « 1 échec, 1 tentative non terminée », « 1 réussite après 1 échec », « aucune tentative » ; un compte nul est omis.
- **Le résumé par salarié** (`ResumeSalarie`) porte `echecs`, `reussites` et `nonTerminees` (en cours ou interrompue). Le total `tentatives` en est **retiré** : aucun écran n'existe, et un total ne dit pas ce que disent les trois comptes.
- **L'export** porte les colonnes « Échecs », « Réussites » et « Tentatives non terminées », après « État du salarié », qui laissent « Interrompue le » en dernier : vingt colonnes. Ce sont des nombres nus, répétés sur chaque ligne du salarié.
- **Les pluriels s'écrivent en entier**, jamais « (s) ». Trois textes du serveur étaient écrits au hasard et sont corrigés : la synchronisation de l'annuaire (`src/lib/airtable/annuaire.ts`), celle des sujets (`src/lib/airtable/synchronisation.ts`, « 1 est enregistré », « n sont enregistrés ») et la validation de l'environnement (`src/lib/env/validation.ts`, « Renseignez-la » ou « Renseignez-les »).

**La relance Slack** reste au lot suivant (§13.6). **Le canal est Slack** ; le README (« Lot suivant ») dit ce qui est vérifié et ce qui ne l'est pas.

### 13.9 Décisions du 30 novembre : effectif modifiable, rapport final récupérable, règle de la relance Slack (décidé et construit, sauf la relance Slack)

**Validés par Déthié** : l'effectif déclaré, la clôture prévue facultative et les chiffres en variables nues.

**L'effectif concerné reste modifiable après l'ouverture**, tant que l'édition est ouverte : un recrutement en cours de campagne change l'effectif. **Décidé et construit** (`src/lib/serveur/questionnaires.ts`).
- **Où il vit.** Un seul champ, `effectifConcerne`, sur le document de l'édition, à côté du statut. `empreinteDe` le met de côté avant de sérialiser (`src/lib/questionnaires/empreinte.ts`) : il n'est plus dans l'empreinte, dont la valeur figée du test est recalculée. Le brouillon l'exige toujours à l'ouverture, `ouvrirEdition` le recopie sur l'édition dans la même mise à jour que le statut, et seul `modifierEffectif` le change ensuite. Les rapports et les résultats le lisent par `effectifDe` (`src/lib/serveur/lecture-edition.ts`). Il n'y a pas de second champ « effectif d'ouverture » : deux nombres qui divergent seraient à expliquer à l'écran, et le journal dit d'où l'on vient.
- **`modifierEffectif(editionId, effectif)`**, derrière `exigerQualite`. Une valeur qui n'est pas un nombre est un 400. Puis, dans une transaction : édition absente, 404 ; édition qui n'est pas ouverte, 409 (un message pour le brouillon, un pour l'édition close, dont l'effectif est figé) ; nombre qui n'est pas un entier ≥ 1, 422 sur `effectifConcerne`. Une valeur égale à celle en place n'écrit rien. Sinon l'édition et le journal s'écrivent dans la même transaction. Elle rend `{ effectifConcerne }`, l'effectif en place après le geste. Sur une édition ouverte dont l'effectif n'est pas lisible, elle l'accepte avec `ancien: null` : c'est une réparation.
- **Sa route** : `POST /api/qualite/editions/{editionId}/effectif`, corps `{ effectif }`, 200 avec `{ effectifConcerne }`. 400, 404, 409 ou 422 sinon. Le corps part brut au module, qui vérifie le rôle d'abord : le 403 passe avant le 400.
- **Le journal** : `journalAudit`, `action: 'effectif'`, avec `par` (qui), `le` (quand), `empreinte` et `details: { ancien, nouveau }`. Chaque modification change tous les pourcentages du rapport.
- **L'effectif d'ouverture et de clôture** est porté par les entrées du journal : `ouverture` a `details: { numero, effectifConcerne }`, `cloture` a `details: { numero, tentativesInterrompues, effectifConcerne }`, l'effectif figé. Sans cela, plus rien n'attesterait l'effectif d'ouverture, que l'empreinte ne couvre plus.
- **Ce que les résultats disent** : `ResultatsEdition.effectif` vaut `{ courant, ouverture, historique, incoherent }`. `historique` se lit dans le journal par deux égalités (`editionId`, `action == 'effectif'`), sans index composite, trié par `le` ; une entrée mal formée est une panne. `ouverture` se lit dans l'entrée `ouverture` : `null` s'il n'y a pas exactement une entrée, ou si elle ne porte pas un entier ≥ 1. `incoherent` vaut `true` quand la chaîne ne se tient pas : pas d'ouverture lisible, un premier `ancien` qui n'est pas l'ouverture, un `ancien` qui n'est pas le `nouveau` précédent, ou une valeur courante qui n'est pas la dernière. L'effectif a alors été écrit hors de `modifierEffectif`. C'est un signal, symétrique d'`empreinteVerifiee`, jamais une panne : les résultats se lisent quand même.
- **Chaque rapport porte l'effectif de son instant.** Le rapport du lundi se calcule dans sa transaction, sur l'édition relue (`rapporterEdition`, `src/lib/serveur/envois.ts`) : une modification entre la lecture des tentatives et la transaction est comptée. Après la clôture, l'effectif est figé, et les rapports disent toujours qu'il est déclaré.

**Le rapport final ne peut pas être perdu.** C'est la pièce que Justine montre à l'auditeur. **Décidé et construit.**
- La clôture continue de passer même si le rapport échoue : elle pose `rapportClotureEnEchec`.
- **`produireRapportFinal(editionId)`**, derrière `exigerQualite`, et sa route `POST /api/qualite/editions/{editionId}/rapport-final`. La route rend 204 et confie l'envoi à `after(() => envoyer(...))`, comme `clore` ; 403, 404 ou 409 sinon. Une transaction lit l'édition, ses tentatives et `envois/{editionId}_rapport_cloture` avant toute écriture. Elle refuse une édition qui n'est pas close, et un rapport déjà présent (409, « Le rapport final existe déjà »). Une édition close sans `closeLe` est une panne, pas un refus.
- **Le calcul** passe par `envoiDuRapportDeCloture`, **la** fonction que `cloreEdition` et `produireRapportFinal` partagent (`src/lib/serveur/rapports.ts`), avec `clotureMs` égal à `closeLe`. L'effectif est celui que l'édition porte, figé depuis la clôture. Une tentative `interrompue` se relit `enCours`, comme à l'instant du rapport de clôture : seule la clôture interrompt, sur des tentatives qui étaient en cours. Le `jour` est la date de Paris de `closeLe`.
- **Les écritures**, dans la même transaction : `create()` de l'envoi, suppression de `rapportClotureEnEchec`, et une entrée de journal `action: 'rapportFinal'` (`par`, `le`, `empreinte`, `details: { envoiId }`).
- **S'il ne s'établit toujours pas** (`RapportIllisible`) : rien n'est écrit, le marqueur reste, la cause va à `console.error`, et le refus est un 409 « Le rapport final ne peut toujours pas être établi. {motif} », le motif étant la phrase fixe, sans donnée nominative. L'action reste offerte.
- **Quatre causes donnent un 409** : édition ouverte, brouillon, rapport déjà présent, rapport toujours illisible. Elles appellent deux réactions opposées de l'écran. **L'écran ne lit pas le message : après tout 409, il relit les résultats** et suit `rapportFinal.aProduire` et `rapportClotureEnEchec`. « Existe déjà » retire le bouton, « illisible » le garde avec le motif.
- **Ce que les résultats disent** : `ResultatsEdition.rapportFinal` vaut `{ envoiId, existe, statut, envoyeLeMs, definitif, aProduire }`. Il se déduit de l'envoi `_rapport_cloture`, que la requête sur `editionId` ramène déjà. `aProduire` vaut `statut === 'close' && !existe`.
- **`closeLe` vient de l'horloge du serveur applicatif.** `cloreEdition` prend `clotureMs = Date.now()` une fois par passage de la transaction, puis `instant = Timestamp.fromMillis(clotureMs)`. Le calcul du rapport, `closeLe`, `interrompueLe`, le `le` du marqueur et le `le` du journal `cloture` portent ce seul instant ; `FieldValue.serverTimestamp()` n'est plus utilisé dans la clôture. C'est le même principe que `termineLe`, que `terminer` prend à `Timestamp.now()`. C'est ce qui garantit qu'**un rapport final refait donne les chiffres de la clôture** : sans cela, `closeLe` serait l'horodatage du commit, postérieur au calcul, et une échéance tombée dans l'intervalle changerait `delaiDepasse`. Contrepartie : un `terminer` validé juste avant peut porter un `termineLe` postérieur de quelques millisecondes à `closeLe`, si les horloges divergent ; le calcul n'en dépend pas, la transaction sérialise les deux.

**Le changement d'effectif se dit dans le rapport.** **Décidé par Déthié et construit** (`lignesDeLEffectif`, `src/lib/questionnaires/rapport.ts` ; `src/lib/serveur/rapports.ts`). La qualité ne doit pas voir la couverture passer de 79 % à 73 % sans savoir pourquoi.
- **La forme** : une ligne par changement, ajoutée **après le corps du modèle**, séparée par une ligne vide, sans variable à placer : « Effectif porté de 24 à 26 le 8 décembre. » La date est celle de Paris, au format de `{date}` sans l'année, « 1er » compris. Dans l'ordre chronologique ; une modification qui revient à la valeur précédente reste écrite telle qu'elle a eu lieu. Une réparation sans ancienne valeur lisible s'écrit « Effectif porté à 26 le … ». Aucun changement : aucune ligne.
- **La source** : les entrées `action: 'effectif'` du journal pour l'édition. **Jamais `par`**, ni aucun autre nom : le test de fuite cherche aussi l'adresse de la personne de la qualité qui a modifié l'effectif.
- **La fenêtre** : après le rapport précédent de la même édition (exclu) — le dernier envoi `type: 'rapport'` dont l'instant est antérieur —, **sans borne haute** : tous les changements que la transaction du rapport a lus. Sans rapport précédent, elle part de l'ouverture. Chaque envoi de rapport porte `instantMs`, départ de la fenêtre suivante : `max(instant des chiffres, dernier le lu)` (`creeLe` en est le repli). Un changement validé pendant le passage du cron, après l'instant des chiffres, a donc sa ligne dans ce rapport-là, et pas dans le suivant. Pour le rapport de clôture et le rapport final produit après coup, l'instant des chiffres est `closeLe`, et aucun changement ne suit une clôture : le rapport final refait donne la même ligne, et `instantMs` vaut `closeLe`.
- **Les lectures** — le journal de l'effectif et les rapports de l'édition, deux requêtes à deux égalités, sans index composite — se font dans la transaction qui lit l'édition et son effectif : celle de `rapporterEdition`, de `cloreEdition` ou de `produireRapportFinal`. Une entrée ou un rapport illisible rend le rapport illisible (`RapportIllisible`, motif fixe), comme le reste.

**Les destinataires du rapport sont un réglage du questionnaire, découplé de l'accès.** **Décidé par Déthié le 30 novembre 2026, et construit** (`modifierDestinatairesRapport`, `src/lib/serveur/questionnaires.ts`). `QUALITE_EMAILS` servait à deux choses : poser le claim `qualite` et adresser le rapport ; retirer quelqu'un des destinataires lui aurait retiré l'accès. Déthié refuse que l'accès dépende d'une liste d'envoi de mail. La variable `RAPPORT_QUALITE_DESTINATAIRES`, essayée d'abord, est retirée : elle mettait une décision métier dans l'environnement.
- **La règle des trois places** (Déthié) : une décision métier se règle dans l'interface — qui reçoit, qui est exclu, un effectif, un seuil, un délai, un texte de mail ; un contrôle d'accès ou un secret reste une variable d'environnement ; un attribut qui suit une personne est un champ de sa ligne Airtable. Les destinataires du rapport sont une décision métier.
- **Le champ** : `questionnaires/{id}.destinatairesRapport: string[]`, des adresses en minuscules, sans doublon. `creerQuestionnaire` l'initialise avec `QUALITE_EMAILS`, **passée par la même normalisation et la même validation qu'une modification** (`jugerDestinataires`) : une adresse de `QUALITE_EMAILS` refusée fait échouer la création (409), avant toute écriture. Le motif affiché ne nomme ni la variable ni l'adresse (`MESSAGE_GRAINE_REFUSEE` : « Le questionnaire n’a pas été créé : la liste initiale des destinataires du rapport d’état, fixée dans la configuration du serveur, contient une adresse refusée. … ») ; le détail — `QUALITE_EMAILS`, l'adresse refusée, quoi corriger — part dans les journaux (décision du 1er décembre 2026). **Un questionnaire sans le champ se lit comme `QUALITE_EMAILS`** (`destinatairesDu`, `src/lib/serveur/lecture-edition.ts`) ; il n'en existe aucun en production, rien n'y ayant été déployé.
- **La modification** : `POST /api/qualite/questionnaires/{questionnaireId}/destinataires`, corps `{ adresses: string[] }`, derrière `exigerQualite()` en premier (401 ou 403 avant tout 400). **Validation fail-closed** : une liste non vide d'adresses simples (`estAdresseSimple`) **du domaine seulement** (`estDuDomaine`) ; une seule adresse vide, mal formée ou hors domaine fait échouer tout l'enregistrement en 422, et le message la nomme : « L'adresse « x@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées. » Une liste vide : « Le rapport d'état doit partir à au moins une adresse du domaine medere.fr. » Une adresse simple refuse aussi tout caractère de contrôle (`\x00-\x1F`, `\x7F`) ou invisible (`U+200B-U+200D`, `U+2060`, `U+FEFF`), à l'enregistrement comme à l'envoi (`estAdresseSimple`) : `harry\u200b@medere.fr` s'afficherait comme `harry@medere.fr`. Normalisée (espaces, casse, doublons, dans l'ordre), dans une transaction ; **la même liste, comparée comme un ensemble dans les deux sens** (ni l'ordre ni un doublon n'y changent rien), n'écrit rien. Sinon une écriture et une entrée `journalAudit` : `action: 'destinatairesRapport'`, `questionnaireId`, `par`, `le`, `details: { ancien, nouveau }`. Rend `{ destinatairesRapport }` en place.
- **La lecture** : `listerQuestionnaires` expose `destinatairesRapport` et `historiqueDestinataires` (qui, quand, ancien, nouveau, du plus ancien au plus récent), lus dans `journalAudit` par **une seule requête sur l'action**, regroupée en mémoire par questionnaire.
- **Un champ illisible ne fait rien tomber.** `destinatairesRapport` qui n'est pas une liste de textes se lit `null` (`destinatairesDu`) : la liste de l'espace qualité le signale (`destinatairesRapport: null`, journalisé) et affiche les autres ; une entrée de journal illisible rend `historiqueDestinataires: null` pour son seul questionnaire. À l'envoi, c'est un **échec compté**, sans connexion SMTP : « La liste des destinataires du rapport d'état est illisible : il n'est pas parti. Corrigez la liste dans l'espace qualité, puis relancez-le. » ; « Relancer » rend `{ statut: 'echec' }`, pas une 500. `modifierDestinatairesRapport` répare un champ illisible, journalisé avec `ancien: null`.
- **L'accès ne la lit jamais** : le claim `qualite` se calcule sur `QUALITE_EMAILS` seule (`calculerClaims`, à la connexion). Une adresse présente dans `destinatairesRapport` sans être dans `QUALITE_EMAILS` n'ouvre rien (test de la route de connexion).

**L'accès de Harry aux routes nouvelles est testé** par la vraie garde (`tests/serveur/questionnaires-routes-roles.test.ts`) : une session `admin` et `qualite` franchit `effectif`, `rapport-final` et `destinataires` ; une session `admin` seule (Noémie) reçoit 403 sur les trois, avant tout 400 ou 422, et rien ne s'écrit.

**La règle de la relance Slack, pour le lot suivant** : un commercial est relancé seulement s'il réunit les trois conditions suivantes. Une seule qui manque, et il ne l'est pas.
- son statut est actif ;
- il a un identifiant Slack ;
- sa case d'exclusion n'est pas cochée.

L'exclusion est un champ de sa ligne dans la table Commerciaux d'Airtable (décision du 30 novembre 2026, second retour). Déthié le crée et en donne l'identifiant `fld…` avant le lot. Le miroir le lira en lecture seule, comme le statut et l'identifiant Slack (`fldSXmJ0ZQytalyGt`) : deux champs nouveaux à synchroniser au lot Slack. L'accès du jeton Airtable de Vercel à ces deux champs se vérifie au démarrage du lot. Vanessa aura la case cochée. Ce n'est ni une variable d'environnement ni une constante du code : c'est un attribut qui suit la personne (`CLAUDE.md`, « Conventions »). Rien n'en est construit dans ce lot.

**Vanessa** a accès au parcours d'entraînement et compte dans les statistiques de Noémie, comme toute commerciale active. Elle n'a pas accès à l'espace qualité : la case de l'échange est cochée par Justine. Elle ne reçoit pas la relance Slack.

### 13.10 Décision du 30 novembre, dernier tour : le délai de rattrapage et le rappel deviennent des réglages de l'édition

**Deux champs du contenu de l'édition** :
- `delaiRattrapageJours`, le délai de rattrapage en jours ;
- `rappelAvantEcheanceJours`, le rappel exprimé en **jours avant l'échéance**.

Le formulaire les propose à 15 et 5 : ce sont les valeurs du brouillon neuf. Elles sont proposées, pas imposées.

**Le rappel se compte à l'envers.** Avec un J+10 figé, un délai porté à 30 jours enverrait le rappel 20 jours trop tôt. « 5 jours avant l'échéance » reste juste quel que soit le délai. Avec 15 et 5, le rappel tombe à J+10, comme avant.

**Figés à l'ouverture, comme le contenu, et non modifiables comme l'effectif.** Ils entrent dans l'empreinte. Un délai modifiable en cours de route déplacerait l'échéance de salariés déjà en rattrapage, qui ont reçu une date par mail. Chaque édition garde le délai avec lequel elle a démarré, et Justine ajuste pour la suivante. L'écran d'ouverture le dit : ces deux valeurs ne changeront plus pour cette édition.

**Validation fail-closed à l'ouverture** :
- le délai est un entier strictement positif, d'au plus 365 jours (une borne de garde contre la faute de frappe, ajoutée au tour de relecture : 150 pour 15 se figerait pour toute l'édition) ;
- le rappel est un entier d'au moins 1, strictement inférieur au délai (décision de Déthié, ci-dessous) ;
- un rappel supérieur ou égal au délai fait échouer l'ouverture, avec un message qui dit pourquoi. Aucun ajustement silencieux.

**Pas de rappel à 0 (décision de Déthié).** L'échéance tombe à la même heure que la fin de l'échec, et le cron passe vers 9 h à Paris (10 h l'été). Un rappel le jour même ne partirait que pour un échec terminé après ce passage : un échec à 8 h n'en recevrait aucun. Un champ qui accepte 0 promettrait un rappel qui ne partira jamais. L'ouverture refuse donc 0 : « Le rappel doit partir au moins un jour avant l'échéance : à 0, il arriverait après elle. » Conséquence : un délai d'un jour ne laisse place à aucun rappel, il faut au moins deux jours.

**Une nouvelle édition reprend le délai et le rappel de la précédente**, comme le reste du contenu, seuil compris (§5). Seul le brouillon vide d'un questionnaire neuf part de 15 et 5.

**Une édition qui a perdu ses réglages** (écrite hors de l'outil) : la lecture lève la panne nommée `ErreurReglagesRattrapage`. La liste du salarié l'écarte et la journalise, les autres s'affichent ; un rappel déjà planifié devient un échec compté au départ, avec un message qui le dit ; le rapport d'état et la clôture la traitent comme tout rapport illisible (la clôture se fait, sans rapport, avec son motif).

**Les calculs lisent l'édition.** L'échéance (`etatSalarie`, `echeanceRattrapage`), le rappel (`planifierRappels`, `motifCaducite`), le rapport d'état et la clôture lisent les valeurs de l'édition. Les constantes `ECHEANCE_RATTRAPAGE_JOURS` et `RAPPEL_APRES_JOURS` disparaissent, remplacées par les deux valeurs proposées au brouillon. Une édition ouverte sans ces champs est une panne, pas un retour silencieux à 15 et 5.

### 13.11 Décision du 30 novembre, contenu réel de Justine : deux plans d'action, texte structuré, seuil exact

**Deux plans d'action par édition**, qui remplacent le plan unique :
- le **plan de réussite**, remis quand la tentative atteint le seuil. Exemple de Justine : « Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous. » ;
- le **plan de consolidation**, remis sous le seuil : « Vous avez de bonnes bases et quelques repères à consolider. ».

**Les deux sont exigés à l'ouverture**, entrent dans l'empreinte, et sont figés avec le contenu.

**L'écran de fin** reçoit le plan qui correspond au score :
- **après une réussite** : la correction complète, puis le plan de réussite ;
- **après un échec** : le score, les questions ratées par ce que le salarié en a lu (§13.12), puis le plan de consolidation.

Le champ `planActionRemis` devient `planRemis: 'reussite' | 'consolidation'`, et l'export porte cette colonne.

**Le texte structuré.** Chaque plan fait une quinzaine de lignes, sous des intertitres d'échéance (« Cette semaine », « D'ici un mois », « D'ici le 30 avril 2027 », « Toute l'année »), avec des éléments listés dessous. Aucun éditeur riche : une convention de texte brut, lisible telle qu'elle se tape.
- une ligne qui commence par `# ` est un **intertitre** ;
- une ligne qui commence par `- ` est un **élément de liste**, rattaché à l'intertitre qui précède ;
- toute autre ligne non vide est un **paragraphe** ;
- une ligne vide sépare les blocs.

Le serveur découpe le texte en blocs typés (`{ type: 'intertitre' | 'paragraphe' | 'liste', … }`) et les rend à l'écran, qui les dessine sans jamais interpréter de HTML ni de Markdown au-delà de ces deux préfixes. La validation à l'ouverture refuse :
- un plan vide ;
- une accolade ;
- un élément de liste sans texte ;
- un intertitre sans contenu sous lui ;
- un plan de plus de 6 000 caractères.

**Le seuil se compare exactement**, sans arrondi.
- La réussite vaut `bonnes × 100 ≥ seuil × total`. Le pourcentage affiché ne décide plus de la réussite ; il est **tronqué** (`floor(bonnes × 100 / total)`, décidé le même jour) : avec un seuil entier, il ne la contredit jamais, et 26 sur 29 s'affiche 89 %.
- Avant cette correction, la réussite se décidait sur le pourcentage arrondi. Un 26 sur 29 (89,66 %) passait donc à 90, et un 35 sur 39 (89,74 %) aussi.
- Avec 15 questions, rien ne change. Avec 10, un 9 sur 10 réussit.

**Le format « choix unique »** est accepté sous ce nom par le modèle des questionnaires (`choixUnique`, au moins deux options, exactement une bonne réponse). Les questionnaires n'ont pas d'import : Justine saisit ses questions dans l'éditeur, et le format y est proposé sous le libellé « Choix unique ». Le refus « format inconnu » de l'import du quiz commercial ne la concerne pas.

**Le mail de fin de Justine** est un texte unique, sans variable. Il entre tel quel dans le modèle existant.

### 13.12 Décisions du 30 novembre, après la maquette du salarié : intitulé et mise en situation, échéance rendue par la fin, état du mail

**Deux champs facultatifs à la question.** Les quinze questions de Justine ont la même structure : « 4. Consentement. Lors d'un événement Médéré, une personne ne répond pas à vos avances insistantes sans pour autant dire non. Que conclure ? ». Soit un intitulé, une mise en situation, et la question.
- `intitule` : un texte court. Il sert de libellé au récapitulatif et de repère dans la correction. Absent, l'écran tronque l'énoncé (`repereQuestion`).
- `contexte` : la mise en situation, affichée au-dessus de l'énoncé et distincte de lui. L'énoncé reste la question elle-même.
- **Absents plutôt que vides** : `formeContenu` retire un texte blanc. Une question qui n'en porte aucun n'a pas les clés, si bien que **l'empreinte d'un contenu sans intitulé ni contexte est restée celle d'avant leur arrivée**. Les deux entrent dans l'empreinte quand ils existent. Aucune édition n'existait en base : aucune migration.
- Aucune règle d'ouverture ne les exige.
- **Le CSV n'en porte pas** : il compte une ligne par tentative et ne contient aucune question. Un export du contenu, s'il en faut un, relève de l'espace qualité.

**Ce qu'un échec montre des questions ratées.** Avec ce découpage, l'énoncé seul se réduit à « Que conclure ? » et ne dit plus rien. La liste des questions ratées porte donc ce que le salarié a lu : identifiant, intitulé, mise en situation, énoncé. La règle de la §13.2 ne change pas d'objet : ni options, ni bonnes réponses, ni explications, ni ce qui avait été choisi.

**L'échéance est rendue par la fin de la tentative.** `ResultatEchec.echeanceMs`, calculée par `echeanceRattrapage` dans la transaction de `terminer`, sur les tentatives telles qu'elles en sortent. L'écran de fin ne relit rien pour la dire : une seule source, un seul instant. La lecture (`lirePassation`) calcule la même valeur une seule fois, pour la vue et pour le résultat de la tentative la plus récente. Sur une édition close, `null`.

**Le numéro de l'édition** est rendu dans `VuePassation.edition.numero`.

**L'état du mail de fin** porte `definitif`, vrai pour un échec que la reprise automatique ne retentera plus. L'écran dit alors que l'envoi n'est pas parti, sans promettre de reprise. Pendant que le mail part (`aEnvoyer`, `enCours`), une phrase sans horloge, jamais un indicateur qui tourne : « Un récapitulatif vous est envoyé par e-mail. ». Elle reste vraie sans rafraîchissement ; l'état réel, échec définitif compris, apparaît au rechargement. **Un mail de fin `caduc` est une anomalie** : ce statut ne vaut que pour un rappel. L'écran n'en dit rien, le serveur le journalise.

**Les libellés d'état** (`LIBELLES_ETAT`) vivent dans `rattrapage.ts`, à côté du type : l'export et les écrans lisent la même liste.
