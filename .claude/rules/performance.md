---
paths:
  - "src/**"
  - "next.config.ts"
  - "scripts/convertir-polices.py"
---

# Performance — ce qui est acquis, et ne doit pas régresser

Sorti de CLAUDE.md le 4 décembre 2026, mot pour mot. Le résumé y reste.

Ces points ont été gagnés en rattrapant six lots d'accumulation, mesure à
l'appui. Ils se défont en une ligne d'import mal placée. Les traiter comme les
tests : on ne livre pas en les cassant.

**Polices.** Du woff2 sous-ensemblé, chargé par `next/font/local`
(`src/styles/polices.ts`). Jamais un `.ttf` servi, jamais un `@font-face` écrit
à la main. Toute nouvelle face passe par `scripts/convertir-polices.py` —
déposer le `.ttf` dans `polices-source/`, l'ajouter à `FACES`, relancer, puis la
déclarer. Servir depuis `public/` ferait retomber les polices sous le
`Cache-Control: max-age=0, must-revalidate` de Vercel, soit un aller-retour par
police et par visite.

**Navigation.** Tout ce qui navigue est un `<Link>` — la primitive `Bouton`
accepte un `href` pour ça. Pas de `router.push` pour une navigation simple : il
ne précharge rien. Les listes cliquables, qui ne peuvent pas être des liens,
utilisent `useIntentionDeNavigation` ; les sorties connues d'avance,
`usePrechargementCertain`. **Toute nouvelle section a son `loading.tsx`** : sans
frontière de chargement, le clic reste figé le temps de l'aller-retour serveur —
mesuré à 425 ms contre 23 ms avec.

**Firestore n'est importé que par les modules qui s'en servent.** Ne jamais
remettre un `import` de `firebase/firestore` dans `src/lib/firebase/client.ts` :
ce module est le chemin d'accès à l'authentification, et l'écran de connexion
embarquerait de nouveau tout le SDK — 166 ko pour du code qu'il n'exécute pas.
`baseDeDonnees()` vit dans `src/lib/firebase/firestore.ts`, et nulle part
ailleurs.

**Cache.** Les ressources statiques sont `immutable` — c'est ce que donne
`/_next/static`, nom de fichier haché compris. Le HTML reste `no-store` : il
porte le prénom, l'avancement et le rôle. Ces deux règles ne se négocient pas
l'une contre l'autre.

**Aucune ressource lourde sur un écran qui ne s'en sert pas.** Avant d'ajouter
un import en tête d'un module partagé, se demander quel écran le tirera sans
l'employer.

**Ce qu'un écran ne peint pas, il ne doit pas le télécharger.** Masquer en CSS
ne coûte pas rien : un `display: none` sur une image la fait quand même
demander. Les quatre formes de fond de l'écran de jonction étaient chargées sur
téléphone pour n'être jamais visibles — même défaut que les polices servies
depuis `public/`. Quand une maquette ne dessine pas un élément à une largeur, le
retirer du **document**, pas seulement de l'œil.

**Une barre collante ne sort jamais de son conteneur.** `position: sticky` se
cale sur l'ancêtre qui défile, et **s'arrête au bord de son bloc conteneur** :
dès que ce bloc quitte l'écran, la barre part avec lui. Si l'élément doit tenir
face à la **fenêtre**, c'est `fixed`, pas `sticky` — avec une réserve de hauteur
sur la page, posée uniquement quand cette page porte la barre.

Le piège s'est présenté **trois fois**, et à chaque fois il ne se voyait qu'en
défilant, jamais à la lecture du CSS :

1. **Le panneau de composition** (lot 11) — les deux actions décrochaient de
   126 px en fin de défilement, parce que la réserve de bas de page valait pour
   tous les écrans mobiles alors que seuls certains portent un pied.
2. **Les commandes de la salle d'attente** (lot 10) — déclarées `sticky`, effet
   nul : `.salle-attente` porte `overflow: hidden` pour rogner un collage, et
   **un conteneur qui rogne est un conteneur de défilement**. Il ne défile
   jamais, donc rien ne colle.
3. **« Rejoindre » sur l'écran de jonction** — `sticky` au bas de la carte du
   formulaire, il quittait la fenêtre dès que la carte passait. C'est l'écran
   que dix commerciaux ouvrent chaque jeudi.

Corollaire : **un collant se vérifie en défilant, pas en lisant la règle qui le
déclare.** Mesurer sa position avant et après un défilement complet, à chaque
largeur de la maquette.

**Le quatrième cas est d'une autre nature : la barre tient, c'est ce qu'elle
couvre qui disparaît.** Le pied fixe des questionnaires (`.focus-q-pied`)
restait bien au bas de la fenêtre, mais la page lui réservait 150 px fixes. Un
avis — « Réessayer », un refus du serveur — le faisait monter à 214, puis
291 px à 375 : en fin de défilement, les dernières options d'une question et la
dernière ligne du récapitulatif passaient **sous** le pied, hors d'atteinte, au
moment même où l'écran demandait d'agir. La mesure de la tâche 5 avait conclu
« rien de caché » : elle portait sur une question trop courte pour le voir.
Trouvé le 1er décembre 2026, à la recette du récapitulatif ; la réserve suit
désormais la hauteur mesurée du pied (`reserve-pied.ts`).

La leçon : **une réserve se calcule sur la hauteur réelle, pas sur la hauteur du
cas qu'on a mesuré.** Et la mesure qui le vérifie se fait dans l'état où le pied
est le plus haut — avis ouvert, au téléphone, contenu le plus long —, pas dans
l'état de repos.

**Un nœud qui existe ne dit rien de ce qu'on voit — et c'est la troisième fois
que ce piège se referme.** Après les deux collants ci-dessus, la confirmation
de suppression : trois libellés écrits dans une colonne large de deux icônes,
avec `white-space: nowrap`. Ils se sont superposés, illisibles. Le contrôle qui
précédait la livraison cherchait des nœuds — les trois étaient là, dans le bon
ordre, avec les bons libellés et les bons `aria-label` — et il a conclu que
l'écran allait bien.

Chercher un nœud, lire son texte, vérifier son rôle : **aucune de ces trois
vérifications ne touche à la mise en page**, et jsdom comme happy-dom n'en font
aucune. Un test d'écran ne verra jamais un chevauchement ; ce n'est pas un
manque à combler, c'est leur nature.

Deux mesures l'attrapent, et elles tiennent en quelques lignes : **l'
intersection des rectangles de deux frères**, et **la somme des largeurs des
enfants comparée à celle du conteneur** — trois commandes de 24 px et deux
interstices de 4 font 80, une colonne déclarée à 64 est fausse avant même qu'on
regarde. Le détecteur et ses deux précautions d'emploi sont dans
`.claude/rules/interface.md`.

Corollaire : **« le nœud est là » et « la personne le voit » sont deux énoncés
différents.** Le second ne se déduit jamais du premier, et seul le navigateur
en répond.

**`router.replace` est une navigation, `history.replaceState` n'en est pas
une.** Filtrer, trier, chercher ne sont pas des navigations : `router.replace`
change bien l'adresse, mais il fait aussi ce que fait toute navigation — **il
redemande au serveur la charge du segment**. Sur cet outil, cela veut dire le
rendu serveur de la page — donc la banque entière relue par le SDK Admin —,
puis un nouvel objet `referentiel` passé au composant client, donc les états et
la progression relus dans Firestore.
`window.history.replaceState` change l'adresse **sans** passer par le routeur :
aucune requête, aucun rendu serveur. **Mesuré** : un onglet de format passe de
six requêtes à zéro, un sélecteur de tri de quatre à zéro, trois frappes de
recherche de trois charges RSC à aucune.

**Mais l'adresse seule ne redessine pas l'écran, et la documentation de Next
l'annonce à tort.** Elle promet que `pushState` et `replaceState` tiennent
`usePathname` et `useSearchParams` à jour ; en 16.3.4, sur une page dynamique,
`useSearchParams` ne provoque aucun rendu. Mesuré : l'adresse passait à
`?format=vf`, l'onglet actif ne bougeait pas, la liste ne se filtrait plus — et
le choix suivant, reparti d'une adresse périmée, effaçait le précédent. La
valeur courante doit donc vivre dans un état React, semée depuis l'adresse, et
`replaceState` ne sert plus qu'à rendre la vue rechargeable et partageable. Voir
`useParametresUrl`.

**Ce que cela a coûté sans que personne le voie.** `useParametresUrl` porte
l'état des listes — filtre, tri, recherche, nombre de lignes chargées — sur
quatre écrans : la banque de questions, les formations, les statistiques et « À
revoir ». Chacun de ces gestes rejouait la chaîne complète, **depuis le lot où
ces onglets existent**. Rien ne clignotait, rien n'était faux à l'écran : le
même résultat arrivait, simplement payé deux fois.

La condition qui rend `replaceState` légitime tient en une ligne, et il faut la
vérifier avant de s'en servir : **aucune de ces pages ne lit `searchParams` côté
serveur.** Une page qui le ferait ne verrait pas le changement — c'est la seule
raison qui justifierait de revenir au routeur. `router.push` reste la bonne
primitive pour ce qui est vraiment une navigation, et `<Link>` pour tout ce qui
en est une visiblement.

Corollaire, et il rejoint celui du collant : **un aller-retour serveur ne se
lit pas dans le code, il se compte au réseau.** Ni la déclaration ni le rendu ne
disent qu'une requête part.

**Une requête ne s'arrête pas parce que son écran est parti.** Un drapeau
`vivant` dans un effet empêche d'**écrire** dans un composant démonté ; il
n'empêche pas les requêtes suivantes de **partir**. Une boucle qui en émet
soixante continue de les émettre après la navigation, et l'écran suivant attend
derrière la file.

**Mesuré au lot 17 :** l'écran des formations lance une agrégation par
formation visible. Atteindre les séances **depuis cet écran** prenait
**24 978 ms** ; sans y passer, **1 824 ms**. Treize fois, pour un écran dont
rien ne signalait qu'il était en cause.

La règle : **toute boucle qui émet des requêtes prend un `AbortSignal`**, et
l'effet qui la lance l'abandonne dans son ménage. Le SDK Firestore n'accepte
pas de signal sur ses lectures : ce qui est déjà parti ne s'annule pas — c'est
la seconde raison de borner le parallélisme, après le HTTP/2. Une vague en vol
au plus, jamais soixante.

Corollaire, qui vaut au-delà des requêtes : **ce qu'on mesure sur un écran ne
dit rien de ce qu'il coûte au suivant.** Les soixante agrégations avaient été
mesurées — cinq secondes, annoncées — et le vrai prix se payait ailleurs.
