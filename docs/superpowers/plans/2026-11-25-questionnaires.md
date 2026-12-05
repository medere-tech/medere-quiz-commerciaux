# Questionnaires — plan d'implémentation

> **Pour les agents :** sous-compétence requise : superpowers:subagent-driven-development (recommandée) ou superpowers:executing-plans, tâche par tâche. Les étapes se suivent par cases à cocher (`- [ ]`).

**But :** un moteur de questionnaires pour tous les salariés, éditable par l'équipe qualité, séparé du parcours commercial. Il apporte aussi les trois périmètres d'accès et la population des statistiques tirée d'Airtable.

**Architecture :**
- Trois custom claims (`admin`, `qualite`, `commercial`) posés à la connexion.
- Un miroir Firestore de la table Airtable des commerciaux, écrit par la synchronisation existante.
- Des collections fermées à tout client : tout se lit et s'écrit par le serveur (SDK Admin), derrière `exigerQualite()` ou `exigerSession()`.
- Le mail passe par le SMTP de Gmail (depuis le 30 novembre 2026, tâche K ; d'abord par l'API Gmail), avec une file `envois/` reprise par le cron de synchronisation existant (aucun cron ajouté).

**Pile :** Next.js 16.3.4 (App Router), Firestore, Firebase Auth, SDK Admin 13.10, Vitest sur l'émulateur, API Airtable en lecture, SMTP de Gmail par Nodemailer (tâche K).

**Conception :** `docs/superpowers/specs/2026-11-25-questionnaires-design.md`. Brief des maquettes : `docs/maquettes-questionnaires.md`.

## Contraintes globales

- **Aucun commit, push ni merge** : chaque tâche se termine par « Arrêt : fichiers prêts, Déthié commite ». CLAUDE.md prévaut sur la compétence. Les PR sont fusionnées en squash, sans co-auteur ni mention d'outil.
- **Exécution** : un sous-agent par tâche, relu par un autre qui n'a pas écrit le code, avant la tâche suivante. On rend la main à Déthié à la fin de chaque phase.
- Avant chaque arrêt, les quatre commandes : `npm run build && npm run typecheck && npm run lint && npm test`.
- Code, noms, commentaires et messages en français. Interface en français, au vouvoiement.
- Airtable en GET seul, par identifiants (`returnFieldsByFieldId=true`, liste `fields[]`). Aucune écriture, jamais.
- Aucun secret côté navigateur. Aucun `localStorage` ni `sessionStorage`.
- `vi.mock(import('…'), …)`, jamais la forme à chaîne. Les conversions de type des faux restent dans `tests/aide/faux.ts`.
- Une fixture de document utilisateur se construit avec `documentUtilisateurNeuf`.
- Aucun formateur externe : on suit le style du fichier voisin (guillemets simples, point-virgule).
- La base est en production : aucun script n'écrit sans un `--appliquer` explicite. `commerciaux:bascule` n'écrit jamais.
- Les règles existantes ne changent pas. `estAdmin()` garde son nom.
- Seuil par défaut : **90**. Variables de mail : `{prenom}`, `{nom}`, `{questionnaire}`, `{score}`, `{seuil}`, `{date}`. Trois tentatives automatiques d'envoi, bail de cinq minutes.
- Airtable : base `app3GnMOzJn7VHMji`, table `tblaDpXcgiNZfcJiO`.
  - adresse `fldLeVuw8xOKAXXAa` ;
  - nom `fldqL6GltlCdw16ur` ;
  - statut `fldxi89ZfmHRj2CF4`, actif = `selL6zT24wBf7KSiK`.
- **Aucun écran avant les maquettes de Claude Design** (phase 3). Les phases 1 et 2 n'ont aucune interface, sauf le compte rendu de synchronisation déjà dessiné.

## Écart à la conception, décidé ici

**Les éditions passent en collection racine**, `editions/{editionId}` avec un champ `questionnaireId`, au lieu de `questionnaires/{id}/editions`. Le lien diffusé ne porte que l'identifiant d'édition, et la liste « ouvertes pour moi » devient une requête simple, `where('statut', '==', 'ouverte')`. Les passations deviennent `editions/{editionId}/passations/{uid}`. Tout le reste est inchangé ; la conception est corrigée en conséquence.

**`/serie` reçoit la même redirection que le parcours** : la série vit hors du groupe `(parcours)` (relevé de la relecture). `/rejoindre` redirige déjà vers `/session`, qui est dans le groupe.

## Points de vigilance

Ce sont les cas que la conception implique sans qu'aucun test ne les exerce naturellement. Chacun a son test dans la tâche indiquée.

1. **Le cookie d'un commercial antérieur au déploiement** n'a pas de claim `commercial` : il doit garder son parcours et renouveler sa session (tâches 4 et 5).
2. **Un double clic sur « Terminer »**, ou deux onglets ouverts, doit produire une passation et un mail, pas deux (tâches 9 et 10).
3. **Deux personnes enregistrent le même brouillon** : la seconde reçoit un 409, sans écraser la première (tâche 8).
4. **Airtable renvoie zéro commercial actif**, ou l'option « Actif » a disparu : le miroir reste intact (tâche 2).
5. **Une édition est close pendant qu'un salarié répond** : « Terminer » est refusé avec un message clair, et la passation reste « en cours » dans les résultats (tâche 9).

---

## Phase 1 — Périmètres, annuaire, bascule des statistiques

*Une PR à elle seule, livrée avant le reste : c'est elle qui touche aux chiffres de Noémie.*

### Tâche 1 : convertir la table Airtable des commerciaux

**Fichiers :**
- Créer : `src/lib/airtable/commerciaux.ts`
- Modifier : `docs/airtable-formations.md` (nouvelle section « Table Commerciaux »)
- Test : `tests/airtable/commerciaux.test.ts`

**Interfaces :**
- Produit :
  - `TABLE_COMMERCIAUX = 'tblaDpXcgiNZfcJiO'` ;
  - `CHAMPS_COMMERCIAL = { adresse: 'fldLeVuw8xOKAXXAa', nom: 'fldqL6GltlCdw16ur', statut: 'fldxi89ZfmHRj2CF4' } as const` ;
  - `OPTION_ACTIF = 'selL6zT24wBf7KSiK'`.
- Types :
  - `type MembreAnnuaire = { airtableId: string; email: string; nom: string }` ;
  - `type MotifEcart = 'sansAdresse' | 'horsDomaine' | 'adresseInvalide' | 'doublon'` ;
  - `type LigneEcartee = { airtableId: string; nom: string; motif: MotifEcart }` ;
  - `type AnnuaireCommerciaux = { membres: MembreAnnuaire[]; ecartees: LigneEcartee[] }`.
- Fonction : `convertirCommerciaux(enregistrements: EnregistrementAirtable[], libelleActif: string, domaine: string): AnnuaireCommerciaux`.

- [ ] **Étape 1 : écrire les tests qui échouent.** Un enregistrement par cas :
  - un actif normal → `membres` contient `{ email: 'jordan@medere.fr' }` ;
  - un inactif → ni membre ni écarté ;
  - un actif sans adresse → `motif: 'sansAdresse'` ;
  - `x@gmail.com` → `'horsDomaine'` ;
  - `pas-une-adresse` → `'adresseInvalide'` ;
  - `'  Jordan@Medere.FR '` → membre `jordan@medere.fr` ;
  - deux actifs avec la même adresse → un membre, un écarté `'doublon'` ;
  - les membres sont triés par adresse.
- [ ] **Étape 2 :** `npx vitest run tests/airtable/commerciaux.test.ts`. Attendu : ÉCHEC, module introuvable.
- [ ] **Étape 3 : implémenter.** Le statut se compare au libellé reçu (`libelleActif`), puisque l'API rend le nom de l'option. Le domaine se teste avec `estDuDomaine` de `src/lib/auth/domaine.ts`.
- [ ] **Étape 4 :** relancer le test. Attendu : SUCCÈS.
- [ ] **Étape 5 :** documenter le contrat de la table dans `docs/airtable-formations.md` : les identifiants, et la résolution de l'option par le schéma.
- [ ] **Arrêt :** fichiers prêts.

### Tâche 2 : synchroniser l'annuaire

**Fichiers :**
- Modifier : `src/lib/airtable/client.ts`. Ajouter `lireCommerciaux()` et `libelleOption(table, champ, optionId)`, GET seul, sur le motif de `lirePage`.
- Créer : `src/lib/airtable/annuaire.ts` (`synchroniserCommerciaux`).
- Créer : `src/lib/serveur/annuaire.ts` (`lireAnnuaire`).
- Modifier : `src/app/api/airtable/sync/route.ts`. Appeler les deux synchronisations, rendre `{ formations, commerciaux }`, chacune avec son propre succès ou sa propre erreur.
- Modifier : le compte rendu de synchronisation du back-office (`src/app/admin/formations/`). Afficher les membres retenus et les lignes écartées, avec leur motif. **Composant existant seulement** : aucun nouveau dessin. S'il en faut un, signaler.
- Tests :
  - `tests/airtable/client.test.ts` : l'adresse demandée, `fields[]` limité aux trois champs, l'adresse de l'API des métadonnées ;
  - `tests/airtable/lecture-seule.test.ts` : doit rester vert ;
  - `tests/airtable/annuaire.test.ts` : sur l'émulateur.

**Interfaces :**
- Consomme : tâche 1.
- Produit :
  - `synchroniserCommerciaux(): Promise<RapportAnnuaire>`, avec `type RapportAnnuaire = { luesAirtable: number; membres: number; ecartees: LigneEcartee[] }` ;
  - `lireAnnuaire(): Promise<(AnnuaireCommerciaux & { syncLeMs: number }) | null>`, `server-only`, qui lit `annuaire/commerciaux` ;
  - `ErreurSynchronisation`, réemployée telle qu'elle existe dans `src/lib/airtable/synchronisation.ts`.

- [ ] **Étape 0 : vérifier la documentation Airtable avant d'écrire.** Il s'agit de la forme d'une sélection simple avec `returnFieldsByFieldId`, et de l'adresse `GET /v0/meta/bases/{baseId}/tables` (`options.choices[].id`/`name`). Noter la source dans le commentaire de `libelleOption`.
- [ ] **Étape 1 : écrire les tests qui échouent** (`annuaire.test.ts`, faux `fetch`) :
  - la synchronisation écrit `annuaire/commerciaux` avec `membres`, `ecartees` et `syncLe` ;
  - **le miroir compte deux membres, Airtable n'en renvoie aucun actif** : `ErreurSynchronisation`, miroir inchangé (point de vigilance 4) ;
  - **l'option `selL6zT24wBf7KSiK` est absente du schéma** : `ErreurSynchronisation`, miroir inchangé (point de vigilance 4) ;
  - l'option renommée « En poste » : les lignes « En poste » sont retenues ;
  - **une erreur Airtable sur l'annuaire** n'empêche pas la synchronisation des formations : test sur la route, réponse `commerciaux.erreur` définie, `formations` rempli.
- [ ] **Étape 2 :** `npm test -- tests/airtable`. Attendu : les nouveaux tests ÉCHOUENT.
- [ ] **Étape 3 :** implémenter les trois modules et la route.
- [ ] **Étape 4 :** `npm test -- tests/airtable`. Attendu : SUCCÈS, `lecture-seule.test.ts` compris.
- [ ] **Arrêt.**

### Tâche 3 : le script de bascule, en lecture seule

**Fichiers :**
- Créer : `src/lib/statistiques/bascule.ts`, pur : `comparerPopulations`.
- Créer : `scripts/bascule-commerciaux.ts`.
- Modifier : `package.json`, ajouter `"commerciaux:bascule": "node --env-file=.env.local scripts/bascule-commerciaux.ts"`.
- Test : `tests/statistiques/bascule.test.ts`.

**Interfaces :**
- Consomme : `agregerEtats` (`src/lib/statistiques/modele.ts`), `maitrise` et `avancementParFormation` (`src/lib/serie/maitrise.ts`), tâche 1.
- Produit : `comparerPopulations(entree: { comptes: CompteObserve[]; admins: string[]; membres: string[]; referentiel; etats: Map<string, Map<string, EtatComplet>> }): ComparaisonBascule`, avec :
  - `type CompteObserve = { uid: string; email: string; nom: string; seriesTerminees: number }` ;
  - `type ComparaisonBascule = { sortants: { uid; email; nom; etats: number }[]; enAlerte: { uid; email; nom }[]; entrants: { uid; email }[]; parFormation: { formationId; nom; avant: number; apres: number }[]; questionsQuiBougent: { questionId; enonce; avant: number | null; apres: number | null }[] }`.
- `questionsQuiBougent` donne au plus dix questions, triées par écart absolu de taux d'échec décroissant.

- [ ] **Étape 1 : écrire les tests qui échouent.** Avec trois comptes, `jordan` (membre, a joué), `elodie` (pas membre, jamais joué) et `marc` (pas membre, `seriesTerminees: 4`), et un administrateur :
  - `sortants` contient elodie et marc ;
  - `enAlerte` ne contient que marc ;
  - la maîtrise d'équipe d'une formation où seul jordan a joué passe de la moyenne sur trois (elodie et marc à zéro) à celle de jordan seul ;
  - une question à laquelle seul marc a répondu passe de `avant: <taux>` à `apres: null`.
- [ ] **Étape 2 :** lancer le test. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter la fonction pure.
- [ ] **Étape 4 : implémenter le script.** Il lit `users/`, les états, le référentiel (`chargerReferentiel` ou sa lecture directe), `ADMIN_EMAILS`, puis l'annuaire **directement depuis Airtable** (le miroir n'existe pas encore avant le premier déploiement). Il imprime les cinq sections de la conception (§7) et finit par « BASCULE POSSIBLE » si `enAlerte` est vide, « BASCULE BLOQUÉE » sinon. **Aucune écriture**, et un test lit le texte du script pour y vérifier l'absence de `.set(`, `.update(`, `.delete(`, `batch(` et `method: 'POST'`.
- [ ] **Étape 5 :** relancer le test. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 4 : les trois claims

**Fichiers :**
- Créer : `src/lib/auth/claims.ts`, pur.
- Modifier :
  - `src/lib/env/serveur.ts` : `QUALITE_EMAILS`, mêmes contrôles que `ADMIN_EMAILS` (non vide, dans le domaine), exposé en `adressesQualite` ;
  - `src/lib/auth/session-serveur.ts` : `Session.qualite: boolean`, `Session.commercial: boolean | null`, `exigerQualite()` ;
  - `src/app/api/auth/session/route.ts` : calcule et compare les trois claims ;
  - `src/lib/auth/document-utilisateur.ts` : `role` devient `'admin' | 'commercial' | 'salarie'`. C'est de l'affichage seulement ; vérifier qu'aucune règle ne lit la valeur (aujourd'hui, `champsUtilisateur` la nomme sans la valider) ;
  - `.github/workflows/verification.yml` : `QUALITE_EMAILS: justine@medere.fr` à côté de `ADMIN_EMAILS` ;
  - `docs/mise-en-service.md` : la nouvelle variable.
- Tests :
  - `tests/auth/claims.test.ts` ;
  - `tests/configuration/environnement.test.ts` ;
  - les tests existants de la route de connexion, s'il y en a. Sinon `tests/auth/route-session.test.ts`, avec les faux de `tests/aide/faux.ts`.

**Interfaces :**
- Consomme : `lireAnnuaire()` (tâche 2).
- Produit :
  - `type ClaimsMedere = { admin?: true; qualite?: true; commercial?: boolean }` ;
  - `calculerClaims(entree: { email: string; admins: string[]; qualite: string[]; membres: string[] | null }): ClaimsMedere`. `membres === null` (annuaire jamais synchronisé) donne un claim `commercial` **absent**, pas `false` ;
  - `memesClaims(jeton: Record<string, unknown>, attendus: ClaimsMedere): boolean` ;
  - `exigerQualite(): Promise<Session>`, qui lève `ErreurAcces("Cet espace est réservé à l'équipe qualité.", 403)`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `calculerClaims`, avec admins `['noemie@','harry@','dethie@']`, qualité `['justine@','harry@','dethie@']` et membres `['jordan@']` :

    | Adresse | Claims attendus |
    |---|---|
    | noemie | `{ admin: true, commercial: false }` |
    | justine | `{ qualite: true, commercial: false }` |
    | harry | `{ admin: true, qualite: true, commercial: false }` |
    | jordan | `{ commercial: true }` |
    | elodie | `{ commercial: false }` |
    | jordan, avec `membres: null` | `{}` |

  - `memesClaims({ admin: true }, { admin: true, commercial: false })` vaut `false`. `memesClaims({ commercial: false }, { commercial: false })` vaut `true`.
  - `lireSession`, sur un jeton `{ admin: true }` sans `commercial` : `commercial: null` et `renouvellementConseille: true` (point de vigilance 1).
  - `lireSession`, sur un jeton `{ commercial: true }` récent : `commercial: true` et `renouvellementConseille: false`.
  - `exigerQualite` sur une session `admin` seule lève, avec le statut 403.
  - L'environnement sans `QUALITE_EMAILS`, ou avec une adresse hors domaine, lève `ErreurConfiguration`.
- [ ] **Étape 2 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 3 : implémenter.** La route appelle `setCustomUserClaims(uid, attendus)` et rend le 409 `rafraichirJeton` quand `!memesClaims(jeton, attendus)`. Le document utilisateur reçoit `role` d'après les claims attendus.
- [ ] **Étape 4 :** `npm test`. Attendu : SUCCÈS. **Aucun test de `tests/regles/` ne doit changer.**
- [ ] **Arrêt.**

### Tâche 5 : la population des statistiques

**Fichiers :**
- Modifier :
  - `src/lib/serveur/maitrise-equipe.ts` : `lesCommerciaux()` filtre sur `annuaire.membres`. Annuaire absent : lève `ErreurAnnuaireAbsent("La liste des commerciaux n'a jamais été synchronisée depuis Airtable. Lancez la synchronisation depuis l'écran Formations.")` ;
  - le commentaire d'en-tête du même fichier : la population et la décision du 25 novembre ;
  - `scripts/nettoyer-recette.ts` : garde aussi les comptes de `QUALITE_EMAILS` ;
  - `README.md` : une section « Décision du 25 novembre 2026 — trois périmètres et la population des commerciaux », à côté de celle du 30 septembre.
- Test : `tests/serveur/maitrise-equipe.test.ts`.

**Interfaces :**
- Consomme : `lireAnnuaire()`.
- Produit : rien de nouveau. Les signatures exportées du module sont inchangées.

- [ ] **Étape 1 : adapter le test.** Le faux de `@/lib/serveur/annuaire` (forme `vi.mock(import(…))`) rend `membres` = les commerciaux des fixtures. Ajouter les cas suivants :
  - un compte `elodie@medere.fr` hors annuaire, avec des états, n'apparaît ni dans `commerciaux` ni dans `parQuestion` ;
  - un administrateur présent dans l'annuaire **est** suivi. C'est un changement de définition, et le test le nomme ;
  - annuaire `null` : `chargerMaitriseEquipe` lève `ErreurAnnuaireAbsent`.

  Les deux tests « écarte l'équipe pédagogique » et « ne suit pas un membre de l'équipe pédagogique » sont réécrits : « écarte qui n'est pas dans l'annuaire ».
- [ ] **Étape 2 :** lancer le test. Attendu : les nouveaux cas ÉCHOUENT.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** **faire tomber le test** en remettant temporairement l'ancien filtre. Il doit échouer sur le cas elodie. Puis rétablir le nouveau filtre.
- [ ] **Étape 5 :** `npm run build && npm run typecheck && npm run lint && npm test`. Attendu : SUCCÈS.
- [ ] **Arrêt de phase.** Procédure de bascule pour Déthié, écrite dans la description de la PR :
  1. lancer `npm run commerciaux:bascule` ;
  2. si le script répond « BLOQUÉE », corriger Airtable, puis relancer ;
  3. prévenir Noémie, à partir des sections 1, 4 et 5 du rapport ;
  4. déployer ;
  5. cliquer « Synchroniser » au back-office **aussitôt** : jusque-là, les statistiques affichent l'erreur d'annuaire absent et les cookies restent `commercial: null` ;
  6. vérifier le compte rendu.

---

## Phase 2 — Modèle et serveur, sans écran

### Tâche 6 : le modèle pur

**Fichiers :**
- Créer :
  - `src/lib/questionnaires/modele.ts` : types, validation, correction ;
  - `src/lib/questionnaires/mail.ts` : rendu des variables ;
  - `src/lib/questionnaires/empreinte.ts` : `server-only`, `node:crypto`.
- Tests : `tests/questionnaires/modele.test.ts`, `mail.test.ts`, `empreinte.test.ts`.

**Interfaces — produit :**
- Types :
  - `type TypeQuestionnaire = 'vf' | 'choixUnique' | 'choixMultiple'` ;
  - `type QuestionQuestionnaire = { id: string; type: TypeQuestionnaire; enonce: string; options: { id: string; libelle: string }[]; bonnesReponses: string[]; explication: string }` ;
  - `type ContenuEdition = { titre: string; description: string; questions: QuestionQuestionnaire[]; seuil: number; planAction: string; mail: { objet: string; corps: string } }`.
- Constantes : `SEUIL_PAR_DEFAUT = 90`, `VARIABLES_MAIL = ['prenom', 'nom', 'questionnaire', 'score', 'seuil', 'date'] as const`.
- Fonctions :
  - `problemesAvantOuverture(contenu: ContenuEdition): { champ: string; message: string }[]` ;
  - `corriger(questions: QuestionQuestionnaire[], reponses: Record<string, string[]>, seuil: number): { correction: { questionId: string; optionsChoisies: string[]; correcte: boolean }[]; bonnes: number; total: number; pourcentage: number; reussi: boolean }` ;
  - `variablesInconnues(texte: string): string[]` ;
  - `rendreMail(modele: { objet: string; corps: string }, variables: Record<(typeof VARIABLES_MAIL)[number], string>): { objet: string; corps: string }` ;
  - `prenomDe(nom: string): string`, le premier mot du nom Google ;
  - `empreinteDe(contenu: ContenuEdition): string`, SHA-256 hexadécimal du JSON aux clés triées récursivement.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `corriger` :
    - 9 bonnes sur 10 au seuil 90 → `pourcentage: 90, reussi: true` ;
    - 8 sur 10 → `80, false` ;
    - 2 sur 3 → `67` ;
    - une question absente de `reponses` → `correcte: false, optionsChoisies: []` ;
    - un choix multiple `['a','c']` attendu, `['a']` donné → faux ; `['c','a']` → juste ;
    - `['a','a','c']` → juste, après déduplication.
  - `problemesAvantOuverture` signale :
    - zéro question ;
    - un vf à trois options ;
    - un choixUnique avec deux bonnes réponses ;
    - une bonne réponse qui n'est pas une option ;
    - une explication vide ;
    - un seuil de 101 ;
    - un plan d'action vide ;
    - un objet de mail vide ;
    - `{montant}` dans le corps (« Variable inconnue : {montant} »).

    Un contenu complet rend `[]`.
  - `rendreMail` :
    - `{prenom}` et `{score}` sont remplacés ;
    - le plan d'action n'entre pas dans le mail : il se remet à l'écran, à la fin de la passation ;
  - `empreinteDe` :
    - stable si l'ordre des clés d'un objet change ;
    - différente si l'ordre des questions change ;
    - différente si une virgule change dans une explication.
- [ ] **Étape 2 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 7 : les règles, fermées

**Fichiers :**
- Modifier : `firestore.rules`. Blocs `questionnaires/{document=**}`, `editions/{document=**}`, `envois/{document=**}`, `annuaire/{document=**}` et `journalAudit/{document=**}`, tous en `allow read, write: if false;`, avec un commentaire qui renvoie à la conception.
- Test : `tests/regles/questionnaires.test.ts`.

- [ ] **Étape 1 : écrire le test.** Pour chacune des cinq collections, chaque opération (get, list, create, update, delete) est refusée par `assertFails` pour JORDAN, pour NOEMIE (`admin`) et pour un compte `{ uid: 'uid-justine', email: 'justine@medere.fr', qualite: true }`. Étendre `connecte()` dans `tests/regles/aide.ts` pour poser `qualite`.
- [ ] **Étape 2 :** `npm test -- tests/regles/questionnaires.test.ts`. Attendu : SUCCÈS dès maintenant, puisque le bloc final ferme déjà tout. **Faire tomber le test** en ouvrant temporairement `editions` en lecture à `domaineAutorise()` : il doit échouer. Refermer.
- [ ] **Étape 3 :** `npm test`. Attendu : SUCCÈS, aucun test de règle existant modifié.
- [ ] **Arrêt.** Le déploiement des règles reste un geste de Déthié : `npm run regles:deploy`.

### Tâche 8 : l'éditeur, côté serveur

**Fichiers :**
- Créer :
  - `src/lib/serveur/questionnaires.ts` (`server-only`) ;
  - les routes `src/app/api/qualite/questionnaires/route.ts` (GET, POST) ;
  - `src/app/api/qualite/editions/[editionId]/route.ts` (GET, PUT, DELETE) ;
  - `src/app/api/qualite/editions/[editionId]/ouvrir/route.ts` et `…/clore/route.ts` (POST) ;
  - `src/app/api/qualite/questionnaires/[questionnaireId]/editions/route.ts` (POST : nouvelle édition).
- Tests :
  - `tests/serveur/questionnaires.test.ts`, sur l'émulateur, sur le modèle de `maitrise-equipe.test.ts` ;
  - `tests/serveur/questionnaires-garde.test.ts`.

**Interfaces :**
- Consomme : tâches 4 et 6.
- Produit, chaque fonction commençant par `await exigerQualite()` :
  - `listerQuestionnaires(): Promise<ResumeQuestionnaire[]>`, avec `type ResumeQuestionnaire = { id; titre; editionCourante: { id; numero; statut } | null; passationsTerminees: number; envoisEnEchec: number }` ;
  - `creerQuestionnaire(titre: string): Promise<{ questionnaireId: string; editionId: string }>`, qui crée l'édition n° 1 en brouillon avec `SEUIL_PAR_DEFAUT` ;
  - `lireEdition(editionId): Promise<EditionComplete | null>` ;
  - `enregistrerBrouillon(editionId, contenu: ContenuEdition, versionLue: number): Promise<{ version: number }>`, qui lève `ErreurConflit` (409) si la version a bougé et `ErreurEtat` (409) si l'édition n'est pas un brouillon ;
  - `ouvrirEdition(editionId): Promise<{ empreinte: string }>`, qui lève `ErreurValidation` avec les problèmes, ou `ErreurEtat` si une autre édition du questionnaire est ouverte ;
  - `cloreEdition(editionId): Promise<void>` ;
  - `nouvelleEdition(questionnaireId): Promise<{ editionId: string }>` ;
  - `supprimerBrouillon(editionId): Promise<void>`, qui lève `ErreurEtat` hors brouillon.

  Les erreurs portent un `statut` HTTP, comme `ErreurAcces`.

- [ ] **Étape 1 : écrire le test de garde.**
  - le fichier importe `server-only` ;
  - chaque fonction exportée a pour première instruction `await exigerQualite()` (lecture du texte, comme dans `maitrise-equipe.test.ts`) ;
  - le module n'est importé que sous `src/app/qualite/` et `src/app/api/qualite/` ;
  - avec une session `admin` seule, chaque fonction lève **et l'émulateur ne compte aucune lecture**.
- [ ] **Étape 2 : écrire les tests de comportement qui échouent.**
  - créer, enregistrer, puis relire rend le contenu ;
  - **deux `enregistrerBrouillon` avec la même `versionLue`** : le second lève `ErreurConflit` et le contenu reste celui du premier (point de vigilance 3) ;
  - ouvrir un contenu incomplet lève `ErreurValidation` avec la liste des problèmes ;
  - ouvrir un contenu complet pose `statut: 'ouverte'`, `empreinte === empreinteDe(contenu)`, `ouverteLe` et `ouvertePar`, et écrit une entrée `journalAudit` d'action `ouverture` ;
  - `enregistrerBrouillon` sur une édition ouverte lève `ErreurEtat` ;
  - ouvrir une édition n° 2 pendant que la n° 1 est ouverte lève `ErreurEtat` ;
  - `nouvelleEdition` copie le contenu, avec `numero: 2` et `statut: 'brouillon'` ;
  - supprimer une édition ouverte lève `ErreurEtat`.
- [ ] **Étape 3 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 4 : implémenter.** Le module, puis les routes : chaque route traduit `ErreurAcces`, `ErreurConflit`, `ErreurEtat` et `ErreurValidation` en JSON `{ erreur, problemes? }` avec leur statut. **Toute autre erreur remonte** : pas de `catch` large (CLAUDE.md, « Un catch qui rend une valeur normale efface la panne »).
- [ ] **Étape 5 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 9 : la passation, côté serveur

**Fichiers :**
- Créer :
  - `src/lib/serveur/passations.ts` (`server-only`) ;
  - les routes `src/app/api/questionnaires/[editionId]/commencer/route.ts`, `…/reponse/route.ts` et `…/terminer/route.ts` (POST).
- Test : `tests/serveur/passations.test.ts`, sur l'émulateur.

**Interfaces :**
- Consomme : tâche 6 (`corriger`, `rendreMail`, `prenomDe`).
- Produit, chaque fonction commençant par `await exigerSession()` :
  - `editionsOuvertesPourMoi(): Promise<{ editionId; titre; total: number; etat: 'aFaire' | { enCours: number } | { termineeLeMs: number; pourcentage: number } }[]>` ;
  - `lirePassation(editionId): Promise<VuePassation | null>`. Hors passation terminée, les questions sont **sans** `bonnesReponses` ni `explication` ;
  - `commencer(editionId): Promise<void>`, qui crée la passation avec `create()` et `{ uid, email, nom, statut: 'enCours', reponses: {}, commenceLe }`, sans effet si elle existe déjà ;
  - `repondre(editionId, questionId: string, options: string[]): Promise<void>` ;
  - `terminer(editionId): Promise<ResultatPassation>`. Une transaction vérifie que la passation est `enCours` et l'édition `ouverte`, corrige, écrit la passation terminée et crée `envois/{editionId}_{uid}` avec le mail rendu et `statut: 'aEnvoyer'`. Elle lève `ErreurEtat` (« Ce questionnaire est clos… ») ou `ErreurDejaTerminee` (409, qui porte le résultat existant).

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `lirePassation` en cours : aucune question ne porte `bonnesReponses` (on vérifie le JSON sérialisé) ;
  - `repondre` avec une option qui n'appartient pas à la question, ou sur une question inconnue, lève `ErreurValidation` ;
  - `repondre` après `terminer` lève `ErreurEtat` ;
  - `terminer` rend le score attendu et pose `empreinteEdition`. Le document `envois` contient `{prenom}` remplacé, sans le plan d'action, qui se remet à l'écran ;
  - **deux `terminer` simultanés** (`Promise.all`) : un succès et un `ErreurDejaTerminee`, une seule passation terminée, **un seul** document `envois` (point de vigilance 2) ;
  - **édition close entre `repondre` et `terminer`** : `terminer` lève `ErreurEtat`, la passation reste `enCours` (point de vigilance 5) ;
  - `commencer` deux fois laisse `commenceLe` inchangé ;
  - un salarié ne lit jamais la passation d'un autre : `lirePassation` ne prend pas d'uid, il lit celle de la session (vérifié par la signature et par un test).
- [ ] **Étape 2 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 10 : l'envoi Gmail, la reprise, la relance

**Fichiers :**
- Créer :
  - `src/lib/mail/gmail.ts` (`server-only`), l'envoi par l'API Gmail, sans dépendance. **Remplacé le 30 novembre 2026 par `src/lib/mail/smtp.ts`** (tâche K : SMTP de Gmail par Nodemailer, mot de passe d'application ; la délégation au domaine exigeait un super-administrateur Workspace) ;
  - `src/lib/serveur/envois.ts` ;
  - `src/app/api/qualite/envois/[envoiId]/relancer/route.ts` (POST, `exigerQualite`).
- Modifier :
  - `src/lib/env/serveur.ts` : les variables du transport et `MAIL_EXPEDITEUR` (dans le domaine) — depuis la tâche K, `MAIL_EXPEDITEUR` et `MAIL_MOT_DE_PASSE_APPLICATION` ;
  - `src/app/api/airtable/sync/route.ts` : sur le seul appel planifié (GET, `CRON_SECRET`), après les deux synchronisations, appeler `reprendreEnvois()`, et ajouter `envois` au rapport. Une panne de la reprise n'efface pas le rapport des synchronisations. Le bouton du back-office (POST) ne reprend pas les envois. **`vercel.json` ne change pas** : un seul cron, décidé ;
  - la route `terminer` de la tâche 9 : appelle `after(() => envoyer(id))` (`next/server`) ;
  - `.github/workflows/verification.yml` et `docs/mise-en-service.md` : les variables du mail et la procédure de la conception (§6) — depuis la tâche K, deux variables et le mot de passe d'application.
- Tests : `tests/mail/gmail.test.ts` (faux `fetch`), devenu `tests/mail/smtp.test.ts` à la tâche K, `tests/serveur/envois.test.ts` (émulateur).

**Interfaces :**
- Produit :
  - `envoyerMail(message: { a: string | readonly string[]; objet: string; corps: string }): Promise<{ id: string; acceptes: string[]; refuses: { adresse: string; codeSmtp: number | null }[] }>` (forme de la tâche K), qui lève `ErreurEnvoi` avec le code et la réponse du serveur SMTP ;
  - `envoyer(envoiId: string): Promise<'envoye' | 'echec' | 'dejaPris'>` ;
  - `reprendreEnvois(): Promise<{ repris: number; envoyes: number; echecs: number }>` ;
  - `relancerEnvoi(envoiId): Promise<'envoye' | 'echec'>` (`exigerQualite`).

- [ ] **Étape 0 : vérifier la documentation officielle avant d'écrire.** Points à confirmer (tâche K) : les options du transport SMTP de Nodemailer et la forme de ses erreurs, lues dans `node_modules/nodemailer`, l'encodage MIME d'un objet UTF-8 (`=?UTF-8?B?…?=`), et `after()` dans `node_modules/next/dist/docs/`. Citer les sources en commentaire.
- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `envoyerMail` : l'envoi se fait au nom de l'expéditeur ; le `raw` décodé contient `To:`, l'objet encodé, `Content-Type: text/plain; charset=UTF-8`, et le corps avec ses accents intacts ;
  - `envoyer` : succès → `envoye`, `envoyeLe` et `idMessage` posés ; refus du serveur SMTP → `echec`, `tentatives: 1`, `derniereErreur` sans le mot de passe ni l'adresse expéditrice ; refus partiel → `envoye`, `destinatairesServis` et `destinatairesRefuses` ;
  - **deux `envoyer` simultanés** sur le même id : un seul appel à `envoyerMail`, l'autre rend `dejaPris` (point de vigilance 2) ;
  - `reprendreEnvois` prend un `echec` à deux tentatives et un `enCours` au bail expiré ; il laisse un `echec` à trois tentatives et un `enCours` au bail valide ;
  - `relancerEnvoi` remet `tentatives` à 0, puis envoie ;
  - la route de synchronisation en GET avec `CRON_SECRET` appelle `reprendreEnvois()` après les synchronisations, et rend `envois` même si la synchronisation de l'annuaire a échoué ; en POST, elle ne l'appelle pas ;
  - `vercel.json` ne déclare toujours qu'un seul cron.
- [ ] **Étape 2 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.** Le premier envoi réel se fait par Déthié, sur une édition de recette, vers sa propre adresse.

### Tâche 11 : résultats, export, attestation

**Fichiers :**
- Modifier : `src/lib/serveur/questionnaires.ts`.
- Créer :
  - `src/lib/questionnaires/csv.ts`, pur ;
  - `src/app/api/qualite/editions/[editionId]/export/route.ts` (GET, `text/csv; charset=utf-8`, `Content-Disposition` avec le titre et la date).
- Tests : `tests/questionnaires/csv.test.ts`, `tests/serveur/questionnaires.test.ts` (ajouts).

**Interfaces :**
- Produit :
  - `resultatsEdition(editionId): Promise<ResultatsEdition>`, avec `type ResultatsEdition = { edition: EditionComplete; compteurs: { terminees; enCours; reussies; plansRemis }; passations: LignePassation[]; empreinteVerifiee: boolean }` ;
  - `type LignePassation = { uid; nom; email; statut; commenceLeMs; termineLeMs: number | null; pourcentage: number | null; reussi: boolean | null; mail: { statut; envoyeLeMs: number | null } | null }` ;
  - `exporterCsv(editionId): Promise<string>`, qui journalise `export` avec `{ format: 'csv', lignes }` ;
  - `donneesAttestation(editionId): Promise<ResultatsEdition & { genereLeMs: number; generePar: string }>`, qui journalise `export` avec `{ format: 'attestation' }` ;
  - `enCsv(lignes: LignePassation[]): string`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `enCsv` :
    - commence par la marque d'ordre des octets (BOM) et utilise `;` ;
    - un nom `=SOMME(A1)` sort `'=SOMME(A1)` ; un nom `-Marc` sort `'-Marc` ;
    - un nom avec `;` ou `"` est entre guillemets, doublés ;
    - les dates sont à l'heure de Paris, `JJ/MM/AAAA HH:MM`.
  - `resultatsEdition` :
    - `empreinteVerifiee: false` si l'on altère `questions` en base par le SDK Admin après l'ouverture ;
    - une passation `enCours` apparaît avec `pourcentage: null`.
  - `exporterCsv` écrit une entrée `journalAudit`.
- [ ] **Étape 2 :** lancer les tests. Attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :** `npm run build && npm run typecheck && npm run lint && npm test`. Attendu : SUCCÈS.
- [ ] **Arrêt de phase.**

---

## Phase 3 — Écrans, après les maquettes

*Ne commence pas sans les maquettes de Claude Design, importées et triées dans `docs/design-imports.md` comme les précédentes. Les tâches ci-dessous fixent le branchement ; le dessin vient des maquettes.*

### Tâche 12 : l'espace du salarié et la redirection

**Fichiers :**
- Créer :
  - `src/app/questionnaires/layout.tsx`, `page.tsx` et `loading.tsx` ;
  - `src/app/questionnaires/[editionId]/page.tsx` et `loading.tsx` ;
  - les composants sous `src/composants/questionnaires/`.
- Modifier : `src/app/(parcours)/layout.tsx` et `src/app/serie/layout.tsx`, une condition chacun : `if (doitQuitterLeParcours(session)) redirect('/questionnaires')`. La fonction `doitQuitterLeParcours(session: Pick<Session, 'commercial' | 'admin'>): boolean` vit dans `src/lib/auth/claims.ts`.
- Tests : `tests/ecrans/questionnaires.test.tsx`, `tests/ecrans/parcours-redirection.test.tsx`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - parcours :
    - `{ commercial: false, admin: false }` redirige, depuis `/` **et depuis `/serie`** ;
    - `{ commercial: null }` rend le parcours (point de vigilance 1) ;
    - `{ commercial: false, admin: true }` (Noémie) rend le parcours ;
    - `{ commercial: true }` rend le parcours, **avec exactement les quatre entrées de navigation actuelles** ;
  - passation :
    - « Terminer » demande une confirmation ;
    - le résultat sous le seuil affiche le plan d'action ;
    - au-dessus du seuil, il ne l'affiche pas ;
    - l'écran ne contient aucun `<Etoile>`, aucun élément du podium, aucune récompense.
- [ ] **Étape 2 : implémenter d'après les maquettes.** La navigation passe par des `<Link>`, chaque section a son `loading.tsx`, et `firebase/firestore` n'est pas importé dans le navigateur (tout passe par le serveur).
- [ ] **Étape 3 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 13 : l'espace qualité

**Fichiers :**
- Créer : `src/app/qualite/layout.tsx` (garde sur `session.qualite`, sur le modèle de `src/app/admin/layout.tsx`), les pages des écrans B1 à B7 de `docs/maquettes-questionnaires.md`, chacune avec son `loading.tsx`, et les composants sous `src/composants/qualite/`.
- Modifier :
  - la coquille du back-office : la bascule vers `/qualite` quand `session.qualite` ;
  - `src/app/admin/layout.tsx` : seulement si la bascule l'exige.
- Tests : `tests/ecrans/qualite.test.tsx`.

- [ ] **Étape 1 : écrire les tests qui échouent.**
  - `/qualite` sans le claim rend l'écran « sans droits » ;
  - l'éditeur affiche les problèmes de `problemesAvantOuverture` avant ouverture ;
  - un 409 de conflit affiche « Ce brouillon a été modifié par quelqu'un d'autre » ;
  - après ouverture, le lien de l'édition est affiché avec « Copier le lien ».
- [ ] **Étape 2 :** implémenter d'après les maquettes.
- [ ] **Étape 3 :** lancer les tests. Attendu : SUCCÈS.
- [ ] **Arrêt.**

### Tâche 14 : recette et mesures

- [ ] **Étape 1 : recette au navigateur**, dans un onglet créé pour l'occasion et un `tabId` passé à chaque appel (CLAUDE.md), à 375 px et au bureau. Parcours de bout en bout :
  1. Justine crée et ouvre un questionnaire ;
  2. Elodie se connecte, est redirigée, répond, termine sous le seuil ;
  3. le mail part ;
  4. un commercial ouvre le lien et revient à son parcours inchangé ;
  5. Justine exporte, imprime l'attestation et clôt l'édition.

  Mesurer les **collants**, les **chevauchements** (détecteur de `.claude/rules/interface.md`) et l'**impression**.
- [ ] **Étape 2 : mesures** sur `/questionnaires`, la passation, l'éditeur et les résultats : poids transféré au premier chargement et délai clic-affichage, sur un écran authentifié nommé. Comparer l'accueil commercial avant et après : **il ne doit pas bouger**. Le dire avec le chiffre s'il bouge.
- [ ] **Étape 3 : README.** Section « Questionnaires », modèle (§3), règles (§4), écrans (§7), mesures. Le trou du podium (un non-commercial qui écrit à la main dans son propre document) s'inscrit à côté des autres limites connues.
- [ ] **Arrêt final.**

## 26 novembre : tentatives, rattrapage, rappel

Décisions du 26 novembre, décrites dans la conception, §13 (`docs/superpowers/specs/2026-11-25-questionnaires-design.md`) : un salarié qui échoue refait le questionnaire, sous quinze jours, avec un rappel. Sept tâches, construites côté serveur, sans écran ; les tâches D et E sont le second retour du même jour (conception, §13.7), la tâche F la décision du 28 novembre (conception, §13.8), la tâche G celle du 30 novembre (conception, §13.9). Les tâches 1 à 14 ci-dessus ne sont pas réécrites : là où elles disent « une passation, définitive » (tâches 9, 10 et 11), `passations/{uid}` ou `envois/{editionId}_{uid}`, la §13 fait foi.

- [x] **Tâche A : les tentatives numérotées.** Une passation devient une tentative, `passations/{uid}_{numero}` ; `commencer`, `repondre` et `terminer` agissent sur la plus récente ; l'écran reçoit, après un échec, les énoncés des questions ratées et le plan d'action, après une réussite, la correction. Module pur `src/lib/questionnaires/rattrapage.ts` (échéance à quinze jours, états du salarié). Un mail de fin par tentative, `envois/{editionId}_{uid}_{numero}`.
- [x] **Tâche B : les tentatives côté qualité.** Résultats par salarié, deux taux de réussite, compteurs de salariés et de tentatives, avertissement de clôture, état `rattrapageClos` ; export CSV à une ligne par tentative ; attestation ; l'échange avec Vanessa (`marquerEchange`, `editions/{editionId}/suivis/{uid}`, action `echange` du journal).
- [x] **Tâche C : le rappel à l'échéance.** `mailRappel` (variable `{echeance}`), dans l'empreinte ; `planifierRappels` dans la tâche planifiée, avant la reprise de la file (à 4 h UTC à l'époque ; 8 h UTC depuis la tâche E) ; échéance et J+10 en jours du calendrier de Paris ; état d'envoi `caduc` pour un rappel qui n'est plus dû au moment de partir ; l'échange rend 200 avec l'état en place.
- [x] **Tâche D : la clôture ferme les tentatives en cours.** `cloreEdition` passe chaque tentative `enCours` à `interrompue`, avec `motifInterruption: 'cloture'` et `interrompueLe`, dans la même transaction que le statut de l'édition ; ni score, ni correction, ni mail ; les réponses restent. Une tentative interrompue est terminale : `repondre` et `terminer` la refusent, `lirePassation` la rend sans ses réponses, aucun rappel n'est dû après elle. Nouvel état `interrompu` (jamais terminé, coupé par la clôture) ; `rattrapageClos` couvre aussi une interruption après un échec. L'avertissement de clôture prend sa forme définitive, `cloture : { rattrapageAttendu, dontEnCours, enCoursSansEchec, derniereEcheance }`, avec l'invariant `dontEnCours + enCoursSansEchec === compteurs.tentativesEnCours` ; `compteurs.tentativesInterrompues`. L'export compte une ligne par tentative interrompue (« Interrompue par la clôture ») et une dernière colonne, « Interrompue le ». Tests : `tests/serveur/questionnaires.test.ts` (clôture à trois salariés, clôture concurrente d'un `terminer` sur six tours), `tests/serveur/passations.test.ts`, `tests/serveur/envois.test.ts` (rappel planifié avant la clôture), `tests/questionnaires/rattrapage.test.ts` et `csv.test.ts`.
- [x] **Tâche E : le cron à 8 h UTC et le récapitulatif « délai dépassé » à la qualité (le récapitulatif a été remplacé par la tâche F).** `vercel.json` passe à `0 8 * * *` (9 h à Paris l'hiver, 10 h l'été), toujours un seul cron ; l'explication vit dans la route et dans `tests/configuration/vercel.test.ts`, qui exige un seul cron, aucune clé de premier niveau autre que `crons` et aucune clé de cron autre que `path` et `schedule` (JSON n'a pas de commentaire, et Vercel refuse toute clé inconnue). Elle avait aussi construit un récapitulatif nominatif des salariés en délai dépassé, avec son modèle de mail, ses marqueurs `signalements` et son envoi `recapitulatif` : **la tâche F l'a supprimé le 28 novembre** (conception, §13.8). Ce qui en reste : les destinataires relus dans `QUALITE_EMAILS` à chaque départ (`destinatairesServis`), et l'en-tête `To:` de Gmail à plusieurs adresses. Tests : `tests/configuration/vercel.test.ts`, `tests/serveur/envois.test.ts`, `tests/airtable/route-sync.test.ts`, `tests/mail/gmail.test.ts`, `tests/questionnaires/{modele,mail,empreinte}.test.ts`, `tests/serveur/questionnaires.test.ts`.
- [x] **Tâche F : le rapport d'état sans nom, et les comptes en clair (28 novembre).** **Elle remplace le récapitulatif nominatif de la tâche E**, supprimé parce que le mail faisait circuler une information RH sensible (conception, §13.8).
  - **Le modèle** : `mailRapport` (onze variables, celles d'un salarié refusées), `effectifConcerne` (entier ≥ 1, exigé à l'ouverture) et `cloturePrevueLe` (facultative), tous dans l'empreinte ; `MODELE_RAPPORT_PAR_DEFAUT`, un texte d'exemple qui dit que l'effectif est déclaré. Retirés : `mailRecapitulatif`, `{liste}`, `signalements`, `planifierRecapitulatifs`, le type `recapitulatif`.
  - **Les chiffres** : `src/lib/questionnaires/rapport.ts` (pur), qui réemploie `tauxDesSalaries` et `etatSalarie` ; `pourcentageTermines` non borné.
  - **Le rapport du lundi** : `planifierRapports`, entre les rappels et la reprise, `envois/{editionId}_rapport_{AAAA-MM-JJ}`, une transaction relit le seul document de l'édition.
  - **Le rapport de clôture** : créé dans la transaction de `cloreEdition`, `envois/{editionId}_rapport_cloture`, envoyé par `after()` ; en cas d'échec, la clôture se fait et l'édition porte `rapportClotureEnEchec`.
  - **Le lien** : `VERCEL_PROJECT_PRODUCTION_URL`, obligatoire en production, `http://localhost:3000` hors production (`src/lib/serveur/rapports.ts`).
  - **Les résultats** : `rapports` et `rapportClotureEnEchec`.
  - **Les comptes en clair** : `src/lib/questionnaires/comptes.ts` (`comptesTentatives`, `decrireTentatives`) ; `ResumeSalarie` porte `echecs`, `reussites` et `nonTerminees`, son total `tentatives` est retiré ; l'export gagne trois colonnes ; trois pluriels écrits au hasard corrigés.
  - Tests : `tests/questionnaires/{rapport,comptes,modele,mail,empreinte,csv}.test.ts`, `tests/serveur/{rapports,envois,questionnaires,questionnaires-routes}.test.ts`, `tests/airtable/route-sync.test.ts`.
- [x] **Tâche G : l'effectif modifiable et journalisé, le rapport final récupérable (30 novembre).** Conception, §13.9.
  - **L'effectif** : `effectifConcerne` quitte l'empreinte (`empreinteDe`, dont la valeur figée est recalculée) et vit sur le document de l'édition, hors empreinte ; `ouvrirEdition` le recopie, `modifierEffectif` (édition ouverte, entier ≥ 1, rien d'écrit si la valeur est la même) le change, et sa route `POST /api/qualite/editions/{editionId}/effectif` rend 200 avec `{ effectifConcerne }`. Chaque modification s'inscrit au journal (`action: 'effectif'`, qui, quand, `ancien`, `nouveau`). Les entrées `ouverture` et `cloture` portent l'effectif, et `ResultatsEdition.effectif` vaut `{ courant, ouverture, historique, incoherent }`.
  - **Le rapport final** : `produireRapportFinal` et sa route `POST …/rapport-final` (204, `after()`) créent après coup `envois/{editionId}_rapport_cloture`, retirent `rapportClotureEnEchec` et journalisent `rapportFinal` ; 409 s'il existe déjà ou s'il reste illisible, et l'écran relit alors les résultats. `ResultatsEdition.rapportFinal` dit `existe` et `aProduire`. `envoiDuRapportDeCloture` est la fonction commune à la clôture et au rapport final ; le rapport du lundi se calcule sur l'édition relue dans sa transaction.
  - **`closeLe` vient de l'horloge du serveur applicatif** : `cloreEdition` prend un seul instant (`Date.now()`) pour le calcul du rapport, `closeLe`, `interrompueLe` et le journal, comme `termineLe`. Un rapport final refait donne ainsi les chiffres de la clôture.
  - Tests : `tests/questionnaires/empreinte.test.ts`, `tests/serveur/{questionnaires,questionnaires-routes,questionnaires-garde,envois}.test.ts`. Chutes éprouvées : le journal de l'effectif, le calcul à `Date.now()` au lieu de `closeLe`, l'effectif retiré de l'entrée `ouverture`, `closeLe` remis à `serverTimestamp()`.
- [ ] **Reste** : les écrans de la phase 3, à dessiner d'après `docs/maquettes-questionnaires.md` (section « Ce qui a changé le 26 novembre ») ; la relance hebdomadaire de l'entraînement, par **Slack**, hors de ce lot (§13.6, §13.8 ; le README, « Lot suivant », dit ce qui est vérifié), dont la question de l'heure est réglée (le cron unique à 8 h UTC la portera). Le rappel (§13.5) est validé par Déthié (§13.7).
- [ ] **Arrêt.**
