# Questionnaires : ce que les maquettes doivent couvrir

Référence : la conception, `docs/superpowers/specs/2026-11-25-questionnaires-design.md`.

Ce document décrit le besoin, pas le dessin. Il est destiné à Claude Design, pour dessiner tous les écrans des questionnaires : le parcours du salarié (A) et l'espace de l'équipe qualité (B). La mécanique serveur existe ; aucun écran n'existe encore.

## Comment lire ce document

Chaque texte d'écran porte une marque :

- **(serveur)** : le texte est produit par le serveur, mot pour mot. Le reprendre tel quel, sans le reformuler. Il peut être long : prévoir la place.
- **(fixé)** : le libellé est décidé. Le reprendre tel quel.
- **(proposition)** : un texte que nous suggérons. Il peut être ajusté, sur le même ton.

Les exemples chiffrés (« 9 sur 12 », « 18 décembre ») sont des exemples : les vraies valeurs viennent du serveur.

## Le contexte

L'application d'entraînement des commerciaux de Médéré accueille un objet nouveau : des **questionnaires** que l'équipe qualité fait passer à **tous les salariés**. Le premier porte sur les comportements inappropriés, les violences sexistes et sexuelles et le handicap, pour la certification Qualiopi.

La règle, en entier :

- Un questionnaire se diffuse par **éditions**. Une édition est d'abord un brouillon, puis elle est ouverte (son contenu est alors figé), puis close.
- Un salarié passe l'édition en **tentatives** numérotées. Chaque tentative donne un pourcentage.
- **Au seuil ou au-dessus** (90 % par défaut), la tentative est réussie : le salarié reçoit la correction complète et le **plan de réussite**. Son parcours est clos, il ne refait plus le questionnaire.
- **Sous le seuil**, il reçoit le **plan de consolidation**, la liste des questions ratées par leur seul énoncé, et une **échéance** : il est invité à refaire le quiz dans le délai de l'édition (15 jours proposés). Un rappel part quelques jours avant l'échéance (5 jours avant, proposés). L'échéance n'est pas imposée : le questionnaire se refait tant que l'édition est ouverte.
- Chaque tentative terminée envoie un mail récapitulatif au salarié.
- Après un échec, le salarié est aussi invité à échanger avec Vanessa. Vanessa n'a pas accès à l'outil : l'équipe qualité coche l'échange sur son information.
- Chaque lundi, puis à la clôture, l'équipe qualité reçoit un **rapport d'état** sans aucun nom : des chiffres, des dates et un lien.
- **Clore** une édition ferme toutes les tentatives en cours et coupe tous les rattrapages.

## Le ton

- **Aucune gamification.** Pas d'étoile, de podium, de récompense, de série, de confettis, de couleur de victoire. Le sujet est grave, et certains salariés le vivent.
- Un résultat sous le seuil n'est **pas un échec affiché en rouge**. C'est un plan remis, sur un ton neutre et respectueux. Pas d'icône d'erreur.
- « Refaire le quiz » est une proposition, pas une sanction : aucun ton de reproche, aucune couleur d'alerte.
- Une réussite n'est pas célébrée : elle est confirmée.
- Le vocabulaire est sobre : « questionnaire », « tentative », « résultat », « plan de réussite », « plan de consolidation », « rattrapage », « échéance ».

## Les règles de dessin du projet

- **Le système de design Médéré existant**, et lui seul : ses tokens, ses polices, ses composants (`Bouton`, `Etiquette`, `EtiquetteStatut`, champs, cartes, dialogues). Ne pas créer de palette, de typographie ou de composant parallèle. Si un cas n'est pas couvert par le système, le signaler plutôt que d'improviser.
- **Aucun emoji.** Un seul jeu d'icônes vectorielles, aux tailles de l'échelle. Jamais un caractère typographique en guise d'icône.
- **Aucune bordure sur un seul côté** : pas de filet à gauche d'un bloc, pas de soulignement de l'onglet actif, pas de trait sous chaque ligne d'une liste. On distingue par le fond, l'espacement ou une bordure complète.
- **Pas de surtitre en majuscules** au-dessus d'un titre ou en tête de section. Les badges de statut (`Etiquette`, `EtiquetteStatut`) gardent leurs capitales.
- **Pas de flèche** ajoutée au texte d'un bouton, **pas de dégradé** décoratif.
- **États vides, erreurs et chargements sont des écrans à part entière**, à dessiner. Une erreur dit ce qui s'est passé et quoi faire ; elle ne s'excuse pas.
- Interface en français, au vouvoiement.
- Respect de la préférence de réduction des animations, partout.

## Largeurs

Chaque écran se dessine à trois largeurs :

- **375 px**, téléphone. Les salariés ouvrent le lien depuis un mail, souvent sur leur téléphone.
- **1024 px**, petit bureau ou tablette.
- **1280 px**, bureau.

Chaque écran ci-dessous dit ce qui change de l'une à l'autre. Quand rien n'est dit, la mise en page est la même, simplement plus ou moins large.

---

## A. Le salarié

Tout salarié du domaine peut répondre à un questionnaire ouvert. Les commerciaux, eux, ne voient de la fonctionnalité que l'écran ouvert par le lien de l'édition (A2 et la suite) : rien n'apparaît dans leur parcours habituel.

### A1. Accueil des questionnaires (`/questionnaires`)

**But.** L'accueil de tout salarié qui n'est pas commercial : la liste de ce qu'il a à faire.

**Contenu.**

- Une coquille minimale : l'entrée « Questionnaires », et pour l'équipe qualité, une entrée vers son espace. **Rien du parcours commercial.**
- La liste des **éditions ouvertes**, une carte par édition : le titre, le nombre de questions, et l'état de la personne. Un clic ouvre l'édition (A2).

**Les états d'une carte.** L'état vient du serveur ; le libellé est à dessiner. Cinq états possibles ici :

| État | Ce que dit la carte (proposition) | Ce qu'elle porte |
|---|---|---|
| À faire | « À faire » | rien d'autre |
| En cours | « En cours, 4 questions répondues sur 12 » | le nombre de réponses déjà données ; si c'est une tentative de rattrapage, l'échéance reste rappelée |
| Réussi | « Réussi le 3 décembre, 92 % » | le score de la dernière tentative et la **date de la réussite** (serveur : la fin de la tentative réussie) ; plus rien à faire |
| Rattrapage attendu | « À refaire avant le 18 décembre, dernière tentative 75 % » | l'échéance, le dernier score |
| Délai dépassé | « À refaire, échéance du 18 décembre dépassée » | l'échéance, le dernier score |

- « Délai dépassé » garde le **même ton** que le rattrapage attendu : pas de rouge, pas d'alerte. Le questionnaire se refait encore.
- « Rattrapage clos » et « interrompu » n'apparaissent pas ici : la liste ne montre que les éditions ouvertes. Ils se voient sur l'écran de l'édition (A9).

**États de l'écran.**

- Chargement.
- Aucun questionnaire ouvert (état vide). Proposition : « Aucun questionnaire ne vous attend. Quand l'équipe qualité en diffusera un, vous recevrez son lien par mail. »
- Erreur de lecture. Proposition : « La liste des questionnaires n'a pas pu être chargée. Rechargez la page ; si cela persiste, prévenez l'équipe qualité. »

**Largeurs.** 375 : une colonne de cartes pleine largeur, la navigation repliée. 1024 et 1280 : une colonne de cartes de largeur de lecture, ou une grille de deux ; la navigation visible.

### A2. Introduction d'une édition (`/questionnaires/[edition]`)

**But.** L'écran qu'ouvre le lien du mail : présenter le questionnaire et lancer, reprendre ou refaire une tentative.

**Mode focus**, sans navigation latérale, comme la série du quiz commercial. « Quitter » ramène à l'accueil.

**Contenu.**

- Le titre, la description (quelques paragraphes possibles), le nombre de questions.
- La règle, chiffrée. Le serveur donne à cet écran le seuil, le délai de rattrapage et le rappel de l'édition ; la règle les cite. Proposition, avec les valeurs proposées par défaut : « Le seuil de réussite est de 90 %. Une réussite clôt le questionnaire. Sous le seuil, un plan de consolidation vous est remis, et vous avez 15 jours pour refaire le quiz ; un rappel vous est envoyé 5 jours avant l'échéance. » Et : « Vos réponses sont enregistrées au fil de l'eau : vous pouvez vous arrêter et reprendre plus tard. » Les pluriels suivent les valeurs : « 1 jour », « 2 jours ».
- L'historique des tentatives terminées, s'il y en a (A8).
- Une seule action principale, selon le cas :
  - **« Commencer »** (fixé) : aucune tentative encore ;
  - **« Reprendre »** (fixé) : une tentative est en cours ; rappeler où l'on en est ;
  - **« Refaire le quiz »** (fixé) : la dernière tentative est sous le seuil et l'édition est ouverte. Rappeler le numéro de la tentative qui va commencer (« Tentative 2 ») et l'échéance du rattrapage. Un double clic ne crée qu'une tentative : le bouton se désactive pendant la demande.
- Après une réussite, aucune de ces actions : l'écran montre le résultat (A5).

**États.**

- Chargement.
- Erreur au lancement. Les refus du serveur, à afficher tels quels :
  - « Vous avez réussi ce questionnaire : il ne se refait pas. » (serveur)
  - « Ce questionnaire est clos : il ne peut plus être commencé. » (serveur)
  - « Ce questionnaire n'est pas encore ouvert. Réessayez quand il aura été diffusé. » (serveur)
- Erreur réseau. Proposition : « La tentative n'a pas pu être lancée. Vérifiez votre connexion, puis réessayez. »

**Largeurs.** 375 : texte pleine largeur, l'action principale en bas de l'écran, toujours atteignable. 1024 et 1280 : une colonne centrée de largeur de lecture.

### A3. Une question

**But.** Répondre, une question par écran.

**Contenu.**

- « Question 3 sur 12 » (proposition), et une progression sobre.
- La **mise en situation**, quand la question en a une (champ `contexte`, facultatif) : trois ou quatre phrases, au-dessus de l'énoncé et visuellement distinctes de lui.
- L'énoncé : la question elle-même (« Que conclure ? »). Sans mise en situation, il peut être long.
- Trois types de question :
  - **vrai ou faux** : deux options ;
  - **choix unique** : une seule réponse possible ;
  - **choix multiple**, avec la consigne du quiz commercial : « Plusieurs réponses possibles ».
- « Précédente », « Suivante » (fixé). Sur la dernière question, « Suivante » mène au récapitulatif (A4).
- **Aucune correction en cours de route.** Rien ne dit si une réponse est juste.
- L'enregistrement de chaque réponse se voit discrètement : enregistrement en cours, puis enregistré.

**États.**

- Réponse en cours d'enregistrement, puis enregistrée.
- Erreur d'enregistrement : elle se voit clairement, **sans perdre la sélection**, avec un moyen de réessayer. Proposition : « Votre réponse n'a pas été enregistrée. Vérifiez votre connexion, puis réessayez. »
- Refus du serveur, à afficher tels quels :
  - « Ce questionnaire est clos : vos réponses ne peuvent plus être modifiées. Votre tentative reste enregistrée comme commencée. » (serveur)
  - « Votre tentative a été interrompue par la clôture du questionnaire : ses réponses ne se modifient plus. » (serveur)
  - « Votre tentative est terminée : ses réponses ne se modifient plus. Pour refaire le questionnaire, commencez-en une nouvelle. » (serveur)
  - « Cette question n'accepte qu'une seule réponse. » (serveur)
  - « Cette question ne fait pas partie du questionnaire. Rechargez la page. » (serveur)
  - « Cette réponse ne fait pas partie des options de la question. Rechargez la page. » (serveur)

**Largeurs.** 375 : options en pleine largeur, zones de toucher généreuses ; « Précédente » et « Suivante » fixés en bas de la fenêtre (une barre fixe face à la fenêtre, pas une barre collante dans son conteneur). 1024 et 1280 : une colonne centrée ; les deux actions sous les options.

### A4. Récapitulatif avant de terminer

**But.** Vérifier avant de rendre la tentative.

**Contenu.**

- La liste des questions, répondues ou non, chacune par son **intitulé** (champ `intitule`, facultatif : « Consentement ») ; sans intitulé, le début de son énoncé, tronqué sur un mot. Les non répondues sont signalées : elles compteront fausses. Proposition : « 2 questions sans réponse : elles compteront comme fausses. »
- Un retour possible à n'importe quelle question.
- **« Terminer »** (fixé), avec une confirmation explicite que c'est définitif pour cette tentative. Proposition : « Terminer la tentative ? Vos réponses ne pourront plus être modifiées. »

**États.**

- Terminaison en cours : le bouton se désactive.
- Refus du serveur, à afficher tels quels :
  - « Ce questionnaire est clos : votre tentative ne peut plus être terminée. Elle reste enregistrée comme commencée. » (serveur)
  - « Votre tentative a été interrompue par la clôture du questionnaire : elle ne peut plus être terminée. » (serveur)
  - « Vous n'avez pas commencé ce questionnaire. Commencez-le d'abord. » (serveur)
- Une tentative déjà terminée (un double envoi) affiche directement son résultat, sans erreur.

**Largeurs.** 375 : une liste pleine largeur, « Terminer » fixé en bas de la fenêtre. 1024 et 1280 : la liste dans une colonne centrée, ou sur deux colonnes de numéros.

### A5. Fin d'une tentative réussie

**But.** Confirmer la réussite, donner la correction complète, puis le plan de réussite.

**Contenu, dans cet ordre.**

1. **Le score** : le pourcentage, le nombre de bonnes réponses (« 10 sur 12 »), le numéro de la tentative. Un message de confirmation, sans célébration. Proposition : « Vous avez atteint le seuil de réussite. Ce questionnaire est terminé pour vous. »
2. **La correction complète**, question par question. C'est le seul écran qui la donne :
   - l'énoncé ;
   - la réponse donnée ;
   - la bonne réponse ;
   - l'explication.

   Dans un choix multiple, ce qui manquait doit se voir : une réponse partielle est fausse, et l'écran montre les options attendues que le salarié n'a pas cochées, comme dans le quiz commercial. Une question laissée sans réponse est fausse, et l'écran le dit.
3. **Le plan de réussite**, en entier, rendu selon « Le rendu d'un plan » plus bas.
4. **L'état du mail** (A7).
5. **L'historique** des tentatives précédentes, s'il y en a (A8).

Pas de « Refaire le quiz » : le parcours est clos. Revenir plus tard sur ce questionnaire affiche cet écran, jamais une nouvelle tentative.

**Largeurs.** 375 : tout en une colonne ; la correction se lit question après question, chaque question dans une carte. 1024 et 1280 : une colonne de largeur de lecture ; le score en tête peut tenir sur une ligne avec le numéro de tentative.

### A6. Fin d'une tentative sous le seuil

**But.** Remettre le plan de consolidation et inviter à refaire le quiz. L'écran se lit comme un accompagnement, pas comme une sanction : pas de rouge, pas d'icône d'erreur.

**Contenu, dans cet ordre.**

1. **Le score** : « 9 sur 12, 75 % », le seuil (« seuil de réussite : 90 % »), le numéro de la tentative.
2. **Les questions à retravailler**, par **ce que le salarié en a lu** : l'intitulé, la mise en situation et l'énoncé, quand la question les a (décision du 30 novembre : l'énoncé seul se réduit souvent à « Que conclure ? »). Rien d'autre : ni la bonne réponse, ni l'explication, ni les options choisies, ni un mot, une couleur ou une icône qui laisse deviner ce qui était juste. Le but est de vérifier la maîtrise, pas le tâtonnement. Proposition de titre : « Les questions à retravailler ».
3. **L'échéance du rattrapage**, en date et heure de Paris. Proposition : « Refaites le quiz avant le 18 décembre à 14 h 30. » Elle n'est pas imposée, et l'écran n'a pas à dire le contraire.
4. **Le plan de consolidation**, en entier, rendu selon « Le rendu d'un plan » plus bas.
5. **« Refaire le quiz »** (fixé), l'action principale, tant que l'édition est ouverte. Elle commence la tentative suivante ; un double clic n'en crée qu'une.
6. **L'état du mail** (A7).
7. **L'historique** des tentatives (A8).

Revenir plus tard sur ce questionnaire affiche cet écran tant que cette tentative est la plus récente, avec la même liste et jamais davantage. Une fois une tentative suivante commencée, cet échec ne se relit plus que dans l'historique, par son score seul.

**Le pourcentage** vient du serveur, tel quel : il est tronqué à l'entier, et coïncide toujours avec la décision. Un pourcentage égal ou supérieur au seuil est une réussite, un pourcentage inférieur un échec ; 26 sur 29 s'affiche « 89 % ». L'écran ne le recalcule pas.

**Largeurs.** 375 : une colonne ; « Refaire le quiz » visible après le plan, et rappelé en haut, sous le score. 1024 et 1280 : une colonne de largeur de lecture ; l'échéance et « Refaire le quiz » peuvent former un bloc d'action sous le score.

### A7. L'état du mail de fin

Sur A5 et A6, une ligne discrète. Le serveur donne le statut de l'envoi et l'adresse.

| Statut | Texte |
|---|---|
| Envoyé | « Un récapitulatif vous a été envoyé à prenom.nom@medere.fr. » (fixé) |
| À envoyer, ou en cours d'envoi | « Un récapitulatif vous est envoyé par e-mail. » (fixé le 1er décembre, remplace « Le récapitulatif part dans quelques instants. »). Une phrase sans horloge : l'écran ne se rafraîchit pas, elle reste donc vraie tant qu'il est ouvert, et l'état réel apparaît au rechargement. Jamais un indicateur qui tourne. |
| En échec, reprise automatique à venir | « Le récapitulatif n'est pas encore parti : son envoi sera retenté automatiquement. Votre résultat, lui, est enregistré. » |
| En échec définitif (reprises épuisées) | « Le récapitulatif n'a pas pu partir. Votre résultat, lui, est enregistré ; l'équipe qualité peut relancer l'envoi. » (proposition) : aucune reprise n'est promise, puisqu'il n'y en aura pas. |
| Caduc | rien. Pour un mail de fin, ce statut est une anomalie, journalisée par le serveur. |
| Aucun envoi | rien |

Sans s'excuser, sans alerte : le résultat ne dépend pas du mail.

### A8. Historique des tentatives

**But.** Rappeler les tentatives terminées, sans rien en redonner.

**Contenu.** Une liste courte, sur A2, A5 et A6 : une ligne par tentative **terminée**, de la plus ancienne à la plus récente, avec le numéro, la date de fin, le score, et « réussie » ou « sous le seuil » (proposition).

- **Le score seul.** Une tentative passée n'a ni correction, ni liste de questions ratées, ni plan : un salarié qui a échoué puis réussi ne retrouve pas ce qu'il a raté.
- Une tentative en cours n'y figure pas : elle a son écran (A3).
- Sans tentative terminée, la liste n'apparaît pas.

**Largeurs.** 375 : une ligne par tentative, sur deux lignes de texte si besoin. 1024 et 1280 : un petit tableau, sans trait sous chaque ligne.

### A9. Cas particuliers

Chacun est un écran à dessiner.

- **Édition close, jamais commencée.** Proposition : « Ce questionnaire est clos : il ne peut plus être commencé. » Aucune action.
- **Édition close, réussie.** Le résultat (A5), à l'identique.
- **Édition close, dernière tentative sous le seuil (rattrapage clos).** Le résultat (A6) sans « Refaire le quiz » et sans échéance, avec une phrase qui dit que le rattrapage n'est plus possible. Proposition : « Ce questionnaire est clos : il ne peut plus être refait. »
- **Édition close, tentative interrompue par la clôture.** Le salarié avait commencé une tentative sans la terminer ; la clôture l'a fermée. L'écran le dit, sans score et sans réponses : « Votre tentative a été interrompue par la clôture du questionnaire : elle ne peut plus être terminée. » (serveur). L'instant de l'interruption peut être donné. L'historique des tentatives terminées avant elle reste affiché. Ton neutre : ce n'est pas une faute du salarié.
- **Lien vers une édition inexistante, ou encore en brouillon.** Proposition : « Ce questionnaire est introuvable. Vérifiez le lien reçu par mail, ou demandez-le à l'équipe qualité. »

---

## Le rendu d'un plan

Le plan de réussite et le plan de consolidation s'affichent de la même façon, sur A5 et A6, dans l'aperçu de l'éditeur (B3) et dans l'aperçu salarié (B4).

**Ce que le serveur donne.** L'équipe qualité écrit le plan en texte brut. Le serveur le découpe en une suite ordonnée de **blocs** de trois sortes :

- un **intertitre**, le plus souvent une échéance : « Cette semaine », « D'ici un mois », « D'ici le 30 avril 2027 », « Toute l'année » ;
- un **paragraphe**, d'une seule ligne tapée : deux lignes qui se suivent donnent deux paragraphes ;
- une **liste** d'éléments : des lignes `- ` consécutives. Une ligne vide entre deux groupes de `- ` donne deux listes.

Chaque intertitre et chaque paragraphe porte un texte ; chaque liste, ses éléments, dans l'ordre. Un intertitre n'a pas d'enfants : ce qui le suit, jusqu'à l'intertitre suivant, forme sa section à l'œil, par l'espacement.

L'écran dessine ces blocs, et rien d'autre : ni gras, ni lien, ni mise en forme au-delà des trois sortes. Le texte des blocs s'affiche comme du texte, sans jamais interpréter de HTML : `**gras**` ou une balise s'affichent tels qu'ils ont été tapés.

**La lisibilité compte plus que la densité.** Un plan fait une quinzaine de lignes. Il se lit, il ne se parcourt pas : largeur de lecture confortable, interligne généreux, espacement net entre deux sections. Les intertitres se distinguent par la typographie et l'espacement, **pas par un filet à gauche ni par des capitales**. Les éléments de liste portent la puce de liste du système de design.

**Exemple complet, un plan de consolidation.** La première phrase est celle de l'équipe qualité ; le reste est un exemple inventé, à la longueur réelle. Tel qu'il est tapé :

```
Vous avez de bonnes bases et quelques repères à consolider.

# Cette semaine
- Relisez la charte de prévention des violences sexistes et sexuelles.
- Notez qui sont le référent handicap et la référente harcèlement, et comment les joindre.

# D'ici un mois
- Échangez avec Vanessa sur les questions à retravailler.
- Refaites le quiz avant votre échéance.

# D'ici le 30 avril 2027
Un atelier de sensibilisation est proposé au printemps. Il dure une demi-journée.
- Inscrivez-vous auprès de l'équipe qualité.

# Toute l'année
- Signalez sans attendre un comportement inapproprié dont vous êtes témoin.
- Demandez à une personne en situation de handicap ce dont elle a besoin, plutôt que de le supposer.
```

Ce que le serveur en fait, dans l'ordre : un paragraphe ; un intertitre et une liste de deux éléments ; un intertitre et une liste de deux éléments ; un intertitre, un paragraphe (« Un atelier de sensibilisation est proposé au printemps. Il dure une demi-journée. », tapé sur une seule ligne) et une liste d'un élément ; un intertitre et une liste de deux éléments. Ce qui se dessine : un paragraphe d'ouverture, puis quatre sections.

- **À 375 px** : une colonne pleine largeur, marges du système. Chaque section est séparée de la suivante par un espacement net. Les éléments de liste passent à la ligne sans casser l'alignement de la puce.
- **À 1024 et 1280 px** : la même colonne, limitée à une largeur de lecture (environ 65 à 75 caractères), dans le flux de l'écran de fin. Ne pas étaler le plan sur toute la largeur, ne pas le mettre en colonnes.

L'exemple du plan de réussite commence par la phrase de l'équipe qualité : « Vous maîtrisez les repères essentiels. Votre rôle est maintenant de les faire vivre autour de vous. » La suite a la même forme.

---

## B. L'équipe qualité (`/qualite`)

**Les utilisatrices.** Justine (qualité), Harry (dirigeant), Déthié (chef de projet). Ce sont des personnes qui rédigent et qui rendent compte, pas des développeurs. **Justine doit pouvoir tout faire seule.** Harry et Déthié ont aussi le back-office pédagogique : la coquille leur offre une bascule entre les deux espaces, comme la bascule existante entre le parcours et le back-office. **Ces bascules suivent le motif existant de `Coquille`, et le menu de l'espace qualité à 375 px reprend son tiroir**, sans nouveau passage par Claude Design (décision du 30 novembre 2026) : la maquette 10 ne dessine ni le passage du back-office vers la qualité, ni le contenu de ce menu.

**Ce que l'espace montre.** C'est le seul endroit où les noms des salariés apparaissent à côté de leurs résultats. Le rapport d'état envoyé par mail n'en porte aucun.

### B1. Liste des questionnaires

**But.** Voir tous les questionnaires d'un coup d'œil, et ce qui demande une action.

**Contenu.** Une ligne ou une carte par questionnaire :

- le titre ;
- l'édition courante, son numéro et son statut, en badge (brouillon, ouverte, close) ;
- le nombre de **salariés ayant terminé** l'édition courante. Ce sont des personnes : un salarié qui a échoué puis réussi compte une fois. Proposition : « 14 salariés ont terminé » ;
- les **envois en échec** de l'édition courante, s'il y en a : ceux qui attendent « Relancer », et à part ceux que la reprise automatique retentera. Ce sont des envois, pas des personnes : un salarié qui a refait le quiz en a un par tentative.

L'action **« Nouveau questionnaire »** (proposition) demande un titre, puis ouvre le brouillon de la première édition (B3).

**États.**

- Chargement.
- Vide, au premier usage : il faut donner envie de créer le premier. Proposition : « Aucun questionnaire pour l'instant. Créez le premier : vous pourrez le rédiger, le prévisualiser, puis le diffuser par un lien. »
- Erreur de lecture.
- Refus de création :
  - « Le questionnaire ne peut pas être créé sans titre. », avec, sur le champ, « Le titre est obligatoire. » (serveur)
  - un refus de configuration : « Le questionnaire n’a pas été créé : la liste initiale des destinataires du rapport d’état, fixée dans la configuration du serveur, contient une adresse refusée. Prévenez l’administrateur technique ; une fois la configuration corrigée, créez de nouveau le questionnaire. » (serveur, `MESSAGE_GRAINE_REFUSEE`). **Ni nom de variable ni adresse à l'écran** (décision du 1er décembre 2026, comme les motifs techniques des rapports) : le détail, `QUALITE_EMAILS` et l'adresse refusée, part dans les journaux du serveur.

**Largeurs.** 375 : des cartes empilées. 1024 et 1280 : un tableau, sans trait sous chaque ligne.

### B2. Un questionnaire

**But.** Les éditions d'un questionnaire, et les destinataires de son rapport d'état.

**Contenu.**

- **Les éditions**, de la plus récente à la plus ancienne : numéro, statut en badge, dates d'ouverture et de clôture, nombre de salariés ayant terminé. Un clic ouvre l'éditeur (brouillon, B3) ou les résultats (ouverte ou close, B6).
- **« Nouvelle édition »** (proposition) : copie la dernière édition en brouillon, avec tout son contenu, pour la rejouer, avec d'autres questions si besoin. **Le brouillon ne dit pas de quelle édition il est la copie** (décision du 30 novembre 2026) : la maquette écrivait « Copie de l'édition n° 2, jamais ouverte » ; aucun champ de provenance n'est ajouté, il n'aiderait Justine en rien.
- **Supprimer un brouillon** jamais ouvert, avec confirmation. Une édition ouverte ou close ne se supprime pas : « Une édition ouverte ou close ne se supprime pas : elle est la trace de ce qui a été diffusé. » (serveur)
- **Les destinataires du rapport d'état** : voir ci-dessous.

**Les destinataires du rapport d'état.** C'est un réglage du questionnaire : la liste des adresses qui reçoivent son rapport d'état, chaque lundi puis à la clôture, pour toutes ses éditions.

- **Ce n'est pas la liste de l'équipe qualité**, et l'écran ne doit pas la présenter comme telle : y ajouter une adresse ne donne aucun accès, l'en retirer n'en retire aucun. Proposition de libellé : « Destinataires du rapport d'état », avec l'aide « Ces adresses reçoivent le rapport d'état de chaque édition. Cette liste ne donne aucun accès à l'espace qualité. »
- Un questionnaire neuf part de la liste de l'équipe qualité, que la qualité modifie ensuite.
- **Le champ** : une liste d'adresses, éditable, avec « Enregistrer ». Seules les adresses du domaine sont acceptées. Une seule adresse refusée fait refuser tout l'enregistrement, et la liste en place ne change pas. Les refus, à montrer sur le champ :
  - « L'adresse « x@gmail.com » est refusée : seules les adresses du domaine medere.fr sont acceptées. » (serveur ; l'adresse citée est celle qui a été saisie)
  - « Une adresse est vide. Seules les adresses du domaine medere.fr sont acceptées. » (serveur)
  - « Le rapport d'état doit partir à au moins une adresse du domaine medere.fr. » (serveur)

  Le titre du refus : « Les destinataires du rapport d'état n'ont pas été modifiés. » (serveur)
- Les adresses sont normalisées (espaces, majuscules, doublons) : la liste affichée après l'enregistrement est celle que rend le serveur. Enregistrer la même liste ne change rien.
- **L'historique**, sous le champ, du plus ancien au plus récent : chaque modification avec **qui** (l'adresse de la personne de la qualité), **quand**, **l'ancienne liste et la nouvelle**. Sans modification, l'état vide le dit. Proposition : « Jamais modifiée depuis la création du questionnaire. »
- **Un état de panne**, qui ne bloque pas l'écran : la liste est illisible en base. L'écran le dit, et l'enregistrement d'une nouvelle liste la répare. Proposition : « La liste des destinataires est illisible. Le rapport d'état ne partira pas tant qu'elle n'est pas corrigée : saisissez-la de nouveau, puis enregistrez. »
- **Une entrée d'historique illisible ne se dessine pas** (décision du 1er décembre 2026) : elle est sautée et journalisée côté serveur, et le reste de l'historique s'affiche. La maquette dessinait un état « L'historique des modifications n'a pas pu être lu » : il n'existe plus, une seule entrée abîmée ne devant pas cacher toutes les autres.
- **« Supprimer le questionnaire » n'a pas de dessin** (décision du 1er décembre 2026). Il ne se propose que si aucune édition n'a jamais été ouverte ; il est construit avec les composants du système (bouton, dialogue de confirmation), sans aller-retour Claude Design pour un geste qui servira quelques fois.

**Largeurs.** 375 : les éditions en cartes, puis le bloc des destinataires dessous ; l'historique replié par défaut. 1024 : les éditions, puis les destinataires, en une colonne. 1280 : les éditions à gauche, les destinataires à droite, ou en une colonne si le système le préfère.

### B3. Éditer un brouillon

**But.** L'écran principal de l'espace. Il doit tenir **un questionnaire entier** : une vingtaine de questions, avec leurs options et leurs explications, deux plans, trois modèles de mail et quatre réglages.

**Contenu, par section.**

**1. Titre et description.**

**2. Les questions.**

- Ajouter une question, en choisissant son type : **« Vrai ou faux »**, **« Choix unique »** (fixé), **« Choix multiple »**.
- Écrire, facultatifs, l'**intitulé** (« Intitulé », un texte court : le libellé de la question dans le récapitulatif et son repère dans la correction) et la **mise en situation** (« Mise en situation », quelques phrases au-dessus de l'énoncé). Ils se placent **au-dessus de l'énoncé**, dans l'ordre du document de Justine : intitulé, mise en situation, question.
- Écrire l'énoncé : la question elle-même (long possible).
- Écrire les options et marquer la ou les bonnes réponses. Un vrai ou faux a exactement deux options ; un choix unique, une seule bonne réponse ; un choix multiple, au moins une.
- **Les deux options d'un vrai ou faux sont modifiables** (décision du 30 novembre 2026). Elles sont préremplies « Vrai » et « Faux » quand on choisit ce type, et Justine peut écrire « D'accord » et « Pas d'accord » si sa question le demande : le modèle n'exige que deux options, pas leurs libellés. **Passer une question à « Vrai ou faux »** garde ses deux premières options, libellés tapés compris, et retire les autres ; il n'efface rien de ce qui reste.
- Écrire l'**explication**, obligatoire : elle est montrée à la correction d'une réussite.
- Monter, descendre, supprimer (avec confirmation).
- À dessiner : une question en cours d'édition, une question repliée (son numéro, son type, le début de l'énoncé), une liste de vingt questions.

**3. Le seuil de réussite**, en pourcentage entier **de 1 à 100**, 90 par défaut. Une aide dit comment il se lit. Proposition : « Un salarié réussit s'il obtient au moins ce pourcentage de bonnes réponses. Le pourcentage n'est jamais arrondi vers le haut : 26 sur 29 font 89 %. »

**4. Les deux plans d'action.** Deux champs de texte brut, distincts, tous deux obligatoires pour ouvrir :

- **« Plan de réussite »** (fixé) : remis avec la correction quand la tentative atteint le seuil ;
- **« Plan de consolidation »** (fixé) : remis sous le seuil, avec les questions à retravailler.

Chaque champ porte :

- **l'aide de syntaxe**, toujours visible, courte. Proposition : « Une ligne qui commence par « # » suivi d'une espace est un intertitre. Les lignes qui commencent par « - » suivi d'une espace forment une liste. Chaque autre ligne est un paragraphe. Une ligne vide sépare deux blocs. » ;
- un **aperçu du rendu**, tel que le salarié le verra (« Le rendu d'un plan ») ;
- un compteur de caractères, la limite étant 6 000.

Le champ s'écrit dans une police de texte, pas une police de code : c'est un texte que Justine tape.

Les refus de validation (serveur), sur le champ du plan concerné. Chaque message commence par « Le plan de réussite » ou « Le plan de consolidation » selon le champ ; un même plan peut en porter plusieurs à la fois, à afficher ensemble :

- plan vide : « Le plan de réussite est obligatoire : il est remis aux salariés qui atteignent le seuil. » et « Le plan de consolidation est obligatoire : il est remis aux salariés sous le seuil. » ;
- plus de 6 000 caractères : « Le plan de consolidation dépasse 6 000 caractères (6 412) : raccourcissez-le. » (le second nombre est la longueur du texte) ;
- une variable : « Le plan de réussite ne peut pas contenir de variable comme {prenom} : l'écran n'en remplace aucune, elle s'afficherait telle quelle. » ;
- une autre accolade : « Le plan de réussite ne peut pas contenir d'accolade : il s'affiche tel quel à l'écran. » ;
- un élément de liste vide : « Le plan de consolidation a un élément de liste vide : écrivez un texte après « - », ou retirez la ligne. » ;
- un intertitre vide : « Le plan de consolidation a un intertitre vide : écrivez un texte après « # », ou retirez la ligne. » ;
- un intertitre sans contenu sous lui : « Le plan de consolidation a un intertitre sans contenu sous lui : « D'ici un mois », « Toute l'année ». Ajoutez-y un paragraphe ou une liste, ou retirez-le. » (tous les intertitres en cause sont cités).

**5. Les trois modèles de mail.** Trois blocs distincts, chacun avec un objet et un corps en texte brut, la liste de ses variables, insérables d'un clic, et ses erreurs sur le champ concerné. Tous trois sont obligatoires pour ouvrir. Les variables ne sont pas obligatoires : un mail sans variable est valable.

- **Le mail de fin.** Il part au salarié à la fin de **chaque tentative**, réussie ou non. Une mention dit qu'il est le même pour tous et ne contient pas le plan, remis à l'écran. Variables : `{prenom}`, `{nom}`, `{questionnaire}`, `{score}`, `{seuil}`, `{date}`.
- **Le mail de rappel.** Il part au salarié qui n'a pas refait le quiz, le nombre de jours réglé avant l'échéance (section 7). Un seul par tentative sous le seuil, jamais après l'échéance. Variables : celles du mail de fin, plus **`{echeance}`**, la date limite du rattrapage (« 18 décembre 2026 »).
- **Le rapport d'état.** Il part aux destinataires du questionnaire (B2), **chaque lundi** tant que l'édition est ouverte, puis **une dernière fois à la clôture**. Il ne contient que des chiffres, des dates et un lien : **aucun nom, aucune adresse**. Onze variables, qui n'existent que dans ce mail :
  - `{questionnaire}`, `{ouverteLe}`, `{cloturePrevue}` ;
  - `{concernes}`, `{termines}`, `{pourcentageTermines}`, `{reussisPremierPassage}` ;
  - `{enRattrapage}`, `{delaiDepasse}`, `{pasCommence}` ;
  - `{lien}`, vers l'écran de l'édition dans l'espace qualité.

  Un brouillon neuf le porte **déjà rempli**, avec ce modèle (serveur), à modifier :

  ```
  Objet : Rapport d’état : {questionnaire}

  Bonjour,

  Où en est le questionnaire « {questionnaire} » :

  Ouvert le : {ouverteLe}
  Clôture prévue : {cloturePrevue}
  Salariés concernés (effectif déclaré par la qualité) : {concernes}
  Ont terminé : {termines} ({pourcentageTermines})
  Au-dessus du seuil au premier passage : {reussisPremierPassage}
  En rattrapage : {enRattrapage}
  Dont délai dépassé : {delaiDepasse}
  N’ont pas commencé : {pasCommence}

  Ce mail ne nomme aucun salarié. Le détail est dans l’espace qualité : {lien}
  ```

  Une mention dit que chaque changement d'effectif s'ajoute en fin de mail, une ligne par changement, sans variable à placer.

Chaque variable a une courte description dans sa liste (propositions : `{prenom}` « le prénom du salarié », `{echeance}` « la date limite du rattrapage », `{concernes}` « l'effectif déclaré », `{lien}` « le lien vers cette édition dans l'espace qualité »…).

Les erreurs des mails (serveur, sur le champ concerné) :

- « L'objet du mail est vide. », « Le corps du mail est vide. »
- « L'objet du rappel est vide : il part avant l'échéance aux salariés qui n'ont pas refait le questionnaire après un échec. » (et « Le corps du rappel est vide : … »)
- « L'objet du rapport d'état est vide : il part à la qualité chaque lundi, puis à la clôture. » (et « Le corps du rapport d'état est vide : … »)
- « Variable inconnue : {prénom}. Variables disponibles : {prenom}, {nom}, {questionnaire}, {score}, {seuil}, {date}. » La liste citée est celle du mail concerné.
- Dans le mail de fin : « La variable {echeance} n'existe que dans le rappel : le mail de fin part avant qu'il y ait une échéance. Retirez-la de ce mail. »
- Dans le rapport d'état : « La variable {prenom} est propre à un salarié : le rapport d'état part à la qualité et ne nomme personne. Retirez-la : il ne donne que des chiffres et des dates. » Même message pour `{nom}`, `{score}`, `{seuil}` et `{echeance}`.
- « Accolade isolée dans le corps du rappel : vérifiez l'écriture des variables, par exemple {prenom}. » (« l'objet du mail », « le corps du rapport d'état »… selon le champ)

**Une faute d'écriture refuse l'enregistrement, pas seulement l'ouverture** (décision du 2 décembre 2026). Une variable que le mail n'a pas — `{echance}` pour `{echeance}`, `{echeance}` dans le mail de fin —, ou une accolade isolée, empêche d'enregistrer le brouillon : « Ce brouillon n'a pas été enregistré : un mail contient une variable qu'il n'a pas, ou une accolade isolée. Corrigez-la, puis enregistrez : sinon, elle partirait telle quelle dans le mail. » (serveur, 422, avec les messages ci-dessus sur leurs champs). Un mail **vide**, lui, s'enregistre : un brouillon a le droit d'être incomplet, pas d'être mal écrit. L'éditeur refuse avant d'envoyer, et **pointe chaque faute dans le texte** : la ligne, l'extrait où elle se trouve (la faute marquée par le fond), « Montrer dans le texte », qui la sélectionne dans le champ, et, quand elle ressemble à une variable de ce mail, « Remplacer par {echeance} ». Ces repères sont un écart à la maquette, qui ne les dessine pas.

**Les plans suivent la même règle** (décision du 3 décembre 2026) : une variable ou une accolade dans un plan refuse l'enregistrement, pas seulement l'ouverture, avec le message de l'ouverture sur son champ, et elle est pointée sous le champ (sans « Remplacer par » : un plan n'a aucune variable vers laquelle corriger). Un plan vide ou à moitié tapé — un intertitre vide, une liste ouverte — s'enregistre : il est incomplet, pas mal écrit. Le message de refus devient « Ce brouillon n'a pas été enregistré : un mail ou un plan contient une variable qu'il ne peut pas avoir, ou une accolade isolée. Corrigez-la, puis enregistrez : sinon, elle apparaîtrait telle quelle à son lecteur. »

**Une variable mal fermée est une seule faute** (même jour) : une ouvrante isolée suivie, sur la même ligne, d'une fermante isolée font un seul repère, l'extrait complet marqué (`{prenom, votre score }`), au lieu de deux au même extrait.

**Une accolade oubliée n'est pas une variable** (2 décembre 2026). Ce qui se lit comme une variable ne franchit ni une ligne, ni une ponctuation de phrase, ni quarante caractères : `Bonjour {prenom, votre score }` est signalé comme accolade isolée, et non plus comme « Variable inconnue : {prenom, votre score } ».

**6. L'effectif concerné et la clôture prévue**, près du rapport d'état :

- **« Effectif déclaré »** : le nombre de salariés à qui s'adresse le questionnaire. L'outil n'a aucune liste du personnel : c'est la qualité qui le déclare, et le rapport en déduit ceux qui n'ont pas commencé. Un entier d'au moins 1, obligatoire pour ouvrir. Il reste modifiable après l'ouverture, dans les résultats (B6). Refus : « L'effectif concerné est obligatoire : un nombre entier d'au moins 1, celui des salariés à qui s'adresse le questionnaire. Le rapport d'état en déduit ceux qui n'ont pas commencé. » (serveur)
- **« Clôture prévue »** : une date, facultative. Vide, le rapport écrit « non fixée ». Elle n'a aucun effet : la clôture reste un geste de la qualité. Refus : « La clôture prévue doit être une date au format AAAA-MM-JJ, ou rester vide. » (serveur)

**7. Le délai de rattrapage et le rappel**, deux champs en jours :

- **« Délai de rattrapage »** : le nombre de jours laissés après un échec pour refaire le quiz. Proposé à **15**.
- **« Rappel, en jours avant l'échéance »** : le libellé le dit en entier. 5 veut dire cinq jours avant l'échéance, quel que soit le délai. Proposé à **5**, soit le matin du dixième jour avec un délai de 15.

Une aide dit qu'ils seront figés à l'ouverture. Proposition : « Ces deux valeurs seront figées à l'ouverture : elles ne changeront plus pour cette édition. »

Un brouillon de questionnaire neuf les préremplit à 15 et 5. **Une nouvelle édition reprend ceux de la précédente**, comme tout le contenu : la maquette d'une deuxième édition montre les valeurs de la première, pas 15 et 5.

Les refus, un par cas, sur le champ concerné (serveur ; les nombres cités sont ceux saisis) :

- délai absent : « Le délai de rattrapage est obligatoire : c'est le nombre de jours laissés à un salarié pour refaire le questionnaire après un échec. »
- délai à 0, négatif ou décimal : « Le délai de rattrapage doit être un nombre entier de jours, d'au moins 1 : 0 ne l'est pas. »
- délai de plus d'un an : « Le délai de rattrapage ne peut pas dépasser 365 jours : 366 jours, c'est sans doute une faute de frappe. Il ne changera plus une fois l'édition ouverte. »
- rappel absent : « Le rappel est obligatoire : c'est le nombre de jours avant l'échéance où il part, au moins 1. »
- rappel négatif ou décimal : « Le rappel doit être un nombre entier de jours avant l'échéance, d'au moins 1 : -1 ne l'est pas. »
- rappel à 0 : « Le rappel doit partir au moins un jour avant l'échéance : à 0, il arriverait après elle. »
- rappel égal au délai : « Le rappel doit partir avant l'échéance : 15 jours avant un délai de 15 jours, ce serait le jour même de l'échec. »
- rappel supérieur au délai : « Le rappel doit partir avant l'échéance : 20 jours avant un délai de 15 jours, ce serait avant même l'échec. Choisissez moins de jours que le délai. »

Rien n'est ajusté en silence.

**Une saisie qui n'est pas un nombre** (« vingt », « 15 j ») ou une date de clôture à moitié tapée ne peut pas entrer dans le brouillon, qui ne porte que des nombres et des dates complètes (décision du 2 décembre 2026). L'éditeur le dit sous le champ (« « vingt » n'est pas un nombre : écrivez-le en chiffres, par exemple 25. », « Cette date est incomplète : complétez-la, ou videz le champ. ») et refuse l'enregistrement tant qu'elle reste, plutôt que d'enregistrer un champ vide à sa place. Écart à la maquette, qui ne couvre pas ce cas.

**Les actions.** « Enregistrer », « Aperçu » (B4), « Ouvrir la diffusion » (B5) (fixé).

**États de l'écran.**

- Modifications non enregistrées.
- Enregistrement en cours, puis enregistré.
- **Conflit** (décision du 1er décembre 2026) : **rien ne se recharge**, recharger effacerait ce qu'elle a tapé. Le refus nomme qui a enregistré : « Ce brouillon a été enregistré par harry@medere.fr pendant que vous le modifiiez. Votre enregistrement n'a pas été fait, pour ne pas écraser le sien. » (serveur ; « depuis une autre fenêtre ouverte avec votre compte » quand c'est elle-même). L'éditeur relit la version de l'autre, garde le texte à l'écran, dit les sections que chacun a modifiées et propose « Garder ma version » ou « Prendre la sienne », ce second choix confirmé. La maquette dessinait « Recharger le brouillon » : ce bouton n'existe plus. Justine et Harry ne s'écrasent pas.
- **La copie de travail** (décision du 1er décembre 2026) : « une donnée tapée une fois doit pouvoir survivre même si l'onglet a été fermé brusquement ». Ce qui n'est pas enregistré est gardé côté serveur, trois secondes après la dernière frappe, jamais plus d'une fois toutes les cinq secondes : au pire, huit secondes de frappe perdues. Au départ de la page, le reste part encore. Au retour, un dialogue donne la date de la copie et propose « Les reprendre » ou « Les abandonner » ; si le brouillon a été enregistré depuis, il le dit, et la reprise mène au choix entre les deux versions. **Une copie de moins de trente jours est toujours proposée**, même si quelqu'un a enregistré le brouillon depuis ; au-delà, elle s'efface. Si quelqu'un d'autre a des modifications en cours, un avis le nomme, sans rien montrer de son texte. Si la copie ne passe plus (réseau), une ligne sous la barre le dit. **Un brouillon trop long pour être copié à la fermeture** (vers cent questions, compressé) le dit à l'écran : « Enregistrez avant de fermer l'onglet ».
- **Les écarts à la maquette, validés le 1er décembre 2026** : les champs « Intitulé » et « Mise en situation », calqués sur celui de l'énoncé ; le dialogue de reprise de la copie ; l'avis sur la copie d'un autre ; la ligne qui dit que la copie ne passe plus ; à 375, la pastille « Sommaire » de la maquette 1024, que la maquette 375 ne dessine pas. « Recharger le brouillon » n'existe plus (voir « Conflit »).
- **Réseau coupé à l'enregistrement** : « Ce brouillon n'a pas été enregistré : le serveur n'a pas répondu. Vos modifications sont toujours à l'écran. Vérifiez votre connexion, puis réessayez. », avec « Réessayer » ; l'enregistrement repart seul au retour du réseau.
- Édition qui n'est plus un brouillon : « Cette édition a été ouverte : elle ne se modifie plus. Créez une nouvelle édition. » (serveur)
- Erreurs de validation, champ par champ, chacune à côté de son champ, avec un résumé en tête qui mène à chacune. **Elles ne se montrent qu'une fois le champ quitté, ou après une première tentative d'enregistrement** (décision du 1er décembre 2026) : un brouillon neuf entièrement rouge ne dit rien d'utile. Le résumé n'apparaît qu'après une tentative d'enregistrement ou d'ouverture. Le sommaire et ses compteurs, eux, comptent tout dès l'ouverture : ils informent, ils n'accusent pas. Les erreurs des questions (serveur) : « La question 3 n'a pas d'énoncé. », « La question 3 n'a pas de bonne réponse. Désignez-en au moins une. », « La question 3 n'a pas d'explication. », « La question 3 est un vrai ou faux : elle doit avoir exactement deux options, elle en a 3. », « La question 3 a besoin d'au moins deux options de réponse. », « La question 3 a une option sans libellé. », « La question 3 n'accepte qu'une seule bonne réponse, elle en désigne 2. ». Et : « Le titre est obligatoire : c'est lui que le salarié voit. », « Le questionnaire ne contient aucune question. Ajoutez-en au moins une. », « Le seuil doit être un nombre entier entre 1 et 100. » (serveur)

**Largeurs.**

- **375 px** : une colonne. Les sections se suivent ; les questions sont repliées par défaut, une seule dépliée à la fois. L'aperçu d'un plan se place sous son champ, repliable. « Enregistrer » reste atteignable dans une barre fixée en bas de la fenêtre.
- **1024 px** : une colonne de travail ; un sommaire des sections peut se replier. L'aperçu d'un plan passe sous son champ, ou dans une bascule « Texte / Aperçu » (dont l'état actif se marque par le fond, jamais par un soulignement).
- **1280 px** : un sommaire des sections à gauche, la colonne de travail au centre. Chaque plan s'écrit à gauche et s'aperçoit à droite, côte à côte.

### B4. Aperçu

**But.** Voir l'édition comme un salarié la verra, sans rien enregistrer.

**Contenu.** Les écrans A2 à A8, avec un bandeau clair et permanent : « Aperçu, rien n'est enregistré » (proposition). **L'indicateur d'enregistrement d'une réponse (« Réponse enregistrée ») n'y apparaît pas** (décision du 30 novembre 2026) : rien n'est enregistré, l'afficher serait mentir, et contredirait le bandeau. L'aperçu doit permettre de voir **les deux fins** : une réussite (correction et plan de réussite) et un échec (questions à retravailler, échéance calculée sur le délai saisi, plan de consolidation). Il montre aussi les trois mails, rendus avec des valeurs d'exemple.

**Largeurs.** Les mêmes que les écrans du salarié. Au bureau, une bascule permet de voir l'aperçu à la largeur d'un téléphone.

### B5. Ouvrir la diffusion

**But.** Figer le contenu et obtenir le lien à diffuser.

**Contenu.**

- **La confirmation** dit ce qui va être figé : tout le contenu, plus aucune modification possible, une nouvelle édition sera nécessaire pour changer quoi que ce soit. Elle rappelle le délai de rattrapage et le rappel choisis (« 15 jours ; rappel 5 jours avant l'échéance »), avec la phrase : **« Ces deux valeurs ne changeront plus pour cette édition. »** (fixé). Elle rappelle aussi que l'effectif déclaré, lui, restera modifiable.
- **Ce qui manque**, s'il manque quelque chose : la liste des refus de validation, chacun avec le message du serveur et un lien vers son champ dans l'éditeur. Le titre : « L'édition ne peut pas être ouverte : corrigez d'abord ce qui manque. » (serveur)
- **Après l'ouverture** : le lien de l'édition, très visible, avec « Copier le lien » (proposition) et la confirmation de la copie. C'est ce que Justine colle dans son mail d'annonce.
- **La forme du lien** (décision du 30 novembre 2026) : `https://{adresse de l'application}/questionnaires/{identifiant de l'édition}`, l'identifiant Firestore tel quel, une vingtaine de caractères. **Pas de lien court** : la maquette montrait `medere.fr/q/vss-handicap-2`, qui demanderait une table de correspondance et une redirection, pour une adresse que Justine colle dans un mail et que personne ne tape.

**Refus possibles à l'ouverture** (serveur) :

- « L'édition n° 1 de ce questionnaire est encore ouverte. Clôturez-la avant d'en ouvrir une autre. »
- « Ce brouillon a été modifié depuis que vous l'avez relu. Relisez-le avant de l'ouvrir. »
- « Cette édition n'est plus un brouillon : elle a déjà été ouverte. »

**Largeurs.** 375 : la confirmation en plein écran ; le lien sur plusieurs lignes, « Copier le lien » en pleine largeur. 1024 et 1280 : un dialogue centré.

### B6. Résultats d'une édition ouverte ou close

**But.** Suivre l'édition, savoir qui relancer, régler l'effectif, clore, et produire les preuves.

**En-tête.** Le titre, le numéro, le statut en badge, les dates d'ouverture et de clôture, le délai et le rappel de l'édition. Les actions : « Clore » (sur une édition ouverte), « Exporter en CSV », « Attestation » (fixé), et « Produire le rapport final » quand il est offert.

#### Les compteurs

Ils disent ce qu'ils comptent.

- **Des salariés** : ceux qui ont commencé (au moins une tentative), et leur répartition par état.
- **Des salariés qui n'ont pas commencé**, déduits de l'effectif déclaré : l'effectif moins ceux qui ont au moins une tentative, jamais en dessous de 0. L'outil n'a pas de liste du personnel : le compteur le dit. Proposition : « 3 n'ont pas commencé, d'après l'effectif déclaré ». Quand l'effectif est illisible, le serveur ne donne rien : un tiret, pas un « 0 ».
- **Des tentatives** : terminées, en cours, interrompues par la clôture, et les plans remis, en deux nombres : plans de réussite et plans de consolidation. Chaque tentative terminée en remet un.
- L'état « À faire » ne compte personne dans la répartition par état : ceux qui n'ont pas commencé sont le compteur ci-dessus, pas un badge.

#### Les deux taux de réussite

Côte à côte, chacun avec ce sur quoi il porte :

- **au premier passage** : « 8 sur 12, 67 % », les salariés dont la tentative 1 est réussie ;
- **final** : « 10 sur 12, 83 % », ceux dont la dernière tentative terminée est réussie.

Même dénominateur : les salariés qui ont terminé au moins une tentative. Sans aucun, un tiret, pas « 0 % ».

#### L'effectif déclaré et son historique

- **Le champ** « Effectif déclaré », éditable **seulement sur une édition ouverte** : un entier d'au moins 1, avec « Enregistrer ». Un recrutement en cours de campagne change l'effectif. Une aide dit que chaque modification change les pourcentages du rapport d'état, et qu'une ligne s'y ajoute pour la signaler. Enregistrer la valeur déjà en place ne change rien.
- Sur une édition close, il se lit sans se modifier, avec la mention qu'il est figé.
- **Les refus** (serveur) :
  - « L'effectif concerné est un nombre entier d'au moins 1 : celui des salariés à qui s'adresse le questionnaire. », sous le titre « L'effectif n'a pas été modifié. »
  - « Cette édition est close : son effectif est figé, c'est celui de son rapport final. »
- **L'historique**, sous le champ, du plus ancien au plus récent : il commence par l'effectif à l'ouverture, puis chaque modification avec **qui**, **quand**, et **de combien à combien** (« 12 à 15 »). Une ancienne valeur illisible se dit « non lisible ». Sans modification : « Jamais modifié depuis l'ouverture. » (proposition)
- **L'incohérence** : quand l'historique ne retrace pas la valeur actuelle (l'effectif a été écrit hors de l'outil), un message sobre le dit, sans bloquer ni masquer les résultats. Proposition : « L'historique ne retrace pas l'effectif actuel : il a été modifié hors de l'outil. Les résultats restent lisibles. » Discret, comme la vérification de l'empreinte.

#### Les salariés

**Le tableau**, à deux niveaux. Une ligne par **salarié**, triée par nom, dépliable en une ligne par **tentative**.

**Un filtre par état**, au-dessus du tableau, avec le nombre de salariés de chaque état (« Tous 15 », « Délai dépassé 2 ») : ajouté par la maquette, retenu. **Sans pagination.** « 7 salariés sur 15 affichés » ne s'écrit **que quand un filtre est actif** (décision du 30 novembre 2026).

Pour chaque salarié :

- nom et adresse ;
- **ses comptes, écrits en clair** (serveur, à reprendre tels quels) : « 2 échecs », « 1 échec, 1 tentative non terminée », « 1 réussite après 1 échec », « 1 réussite », « aucune tentative ». On n'affiche **jamais** un total de tentatives, ni « (s) » : un total se lit « il a raté deux fois » alors qu'il a peut-être raté une fois et abandonné une fois, et ces deux situations n'appellent pas la même action ;
- **son état**, en badge (`EtiquetteStatut`) ;
- **son échéance**, en date et heure de Paris, quand il en a une ;
- **la case « Échange avec Vanessa fait »** ;
- **le rappel** de son échec le plus récent.

**Les sept états du salarié** (libellés serveur) :

| État | Quand | Ton |
|---|---|---|
| « À faire » | n'a rien commencé ; n'apparaît pas dans le tableau, qui ne connaît que ceux qui ont commencé (voir les compteurs) | neutre |
| « En cours » | une tentative est commencée | neutre |
| « Réussi » | plus rien à attendre de lui | sobre, pas de vert de victoire |
| « Rattrapage attendu » | dernière tentative sous le seuil, échéance pas encore passée | neutre |
| « Délai dépassé » | sous le seuil, échéance passée ; l'outil n'écrit plus au salarié, c'est la qualité qui le relance | doit se repérer, sans ton de faute |
| « Rattrapage clos » | sous le seuil, sur une édition close ; ou tentative interrompue par la clôture après un échec | neutre |
| « Interrompu par la clôture » | sur une édition close, sa tentative la plus récente a été interrompue, sans échec avant elle | neutre, rien qui ressemble à un échec |

Sept états distingués sans rouge-vert criard. Sur une édition close, plus aucun salarié n'est « En cours » : la clôture a fermé toutes les tentatives.

Pour chaque **tentative**, dans la ligne dépliée :

- le numéro ;
- le statut : « En cours », « Terminée », « Interrompue par la clôture » (serveur) ;
- la date et l'heure de fin ;
- le score ;
- le plan remis : « Plan de réussite » ou « Plan de consolidation » (proposition) ;
- l'état du mail de fin : envoyé le…, à envoyer, en cours d'envoi, en échec ; un échec définitif offre « Relancer ».

Une tentative **interrompue par la clôture** n'a ni date de fin, ni score, ni plan, ni mail : elle montre « Interrompue par la clôture » (serveur) et l'instant de la clôture. Ne pas dessiner un « 0 % » ni un « sous le seuil ».

**La case « Échange avec Vanessa fait »** (fixé) :

- elle n'est **offerte qu'à un salarié qui a au moins une tentative sous le seuil**, y compris s'il a réussi depuis, et sur une édition close. Sinon, il n'y a rien à cocher, et aucune place vide qui laisse croire à un oubli ;
- un libellé rappelle qu'elle se coche **sur l'information de Vanessa**, qui n'a pas accès à l'espace qualité ;
- cochée, elle affiche **la date et l'auteur**. Proposition : « Fait le 5 décembre, par justine@medere.fr » ;
- décocher est possible, et s'enregistre aussi ;
- états : décochée, enregistrement en cours, cochée, erreur d'enregistrement (la case revient à son état d'avant, avec un message). Refus du serveur : « Ce salarié n'a échoué à aucune tentative de cette édition : l'échange avec Vanessa ne se coche qu'après un échec. » ;
- si une collègue l'a déjà cochée depuis un autre onglet, le serveur rend l'état en place : l'écran montre sa coche, sa date et son auteur.

**Le rappel**, sur chaque tentative sous le seuil (états à dessiner) :

- « Rappel envoyé le 15 décembre à 9 h 02 » (proposition) ;
- « Rappel à envoyer », « Rappel en cours d'envoi » (propositions) ;
- « Rappel en échec » (proposition), avec « Relancer » une fois les reprises automatiques épuisées ;
- **« Sans objet, plus dû »** (serveur) : le rappel n'avait plus lieu d'être au moment de partir. C'est un état final : **pas de « Relancer »**, et il ne compte pas parmi les envois en échec. Ce n'est pas une erreur : ton neutre. Le serveur en donne le **motif**, une phrase fixe à afficher sous le statut, telle quelle (serveur) : « Le salarié a réussi le questionnaire depuis. », « Le salarié a commencé une nouvelle tentative depuis. », « L'échéance est passée. », « L'édition est close. », « Une tentative plus récente a échoué depuis : son propre rappel la remplace. », « Le salarié n’a plus de tentative dans cette édition. », « L'édition n'existe plus. » D'autres phrases du même registre peuvent venir du serveur ; sans motif, le statut seul ;
- rien, quand aucun rappel n'a été planifié.

Un rappel parti reste visible sur sa tentative, même si le salarié échoue de nouveau ensuite.

**« Relancer »** (fixé), sur un mail de fin, un rappel ou un rapport d'état en échec définitif. Le bouton se désactive pendant la demande, puis l'écran relit les résultats. Les refus (serveur) :

- « Ce mail est déjà parti : il n’y a rien à relancer. »
- « Ce mail est en cours d’envoi. Rechargez la page dans quelques minutes pour voir son sort. »
- « Ce rappel n’a plus d’objet : Le salarié a réussi le questionnaire depuis. Il ne se relance pas. » Le motif du milieu varie : « Le salarié a commencé une nouvelle tentative depuis. », « L'échéance est passée. », « L'édition est close. », « Une tentative plus récente a échoué depuis : son propre rappel la remplace. »

**Largeurs du tableau.**

- **375 px** : une liste de cartes, une par salarié : nom, badge d'état, comptes en clair, échéance ; la case Vanessa et le rappel dans la carte ; les tentatives dans un dépliant.
- **1024 px** : un tableau réduit (nom, comptes, état, échéance, échange) ; l'adresse sous le nom ; le rappel et les tentatives dans la ligne dépliée.
- **1280 px** : le tableau complet. Pas de trait sous chaque ligne : alternance de fond ou espacement.

#### Les rapports d'état envoyés

Une courte liste : les rapports du lundi, du plus ancien au plus récent, puis celui de la clôture, toujours le dernier. Pour chacun :

- la date du constat, et s'il est hebdomadaire ou de clôture. Propositions : « Rapport du lundi 7 décembre », « Rapport de clôture du 18 décembre » ;
- l'état du mail : envoyé le… à telle heure, à envoyer, en cours d'envoi, en échec ; un échec définitif offre « Relancer » ;
- **les destinataires refusés**, s'il y en a : un envoi peut partir aux autres adresses et être refusé pour l'une d'elles par le serveur de messagerie. L'écran le montre, avec l'adresse et le code du refus. Proposition : « Parti, mais refusé pour harry@medere.fr (code 550). Vérifiez l'adresse dans les destinataires du questionnaire. »

Aucun nom de salarié, aucun chiffre nominatif.

La liste est vide tant qu'aucun lundi ne s'est écoulé depuis l'ouverture : un état vide qui le dit. Proposition : « Aucun rapport d'état pour l'instant. Le premier partira lundi prochain, au matin. »

#### Clore

**« Clore »** (fixé), sur une édition ouverte, ouvre une confirmation qui porte **l'avertissement de clôture**. **Il ne bloque jamais la clôture** : un salarié qui laisse une tentative ouverte ne doit pas empêcher d'arrêter l'édition.

Le serveur donne quatre valeurs :

- **en rattrapage attendu** : les salariés dont la clôture coupe le rattrapage ;
- **dont en cours** : ceux d'entre eux qui ont une tentative en cours ; c'est le « dont » de la phrase ;
- **en cours sans échec** : les tentatives en cours sans échec avant elles, qui seront fermées aussi, sans rattrapage derrière ;
- **la dernière échéance** à venir, ou rien.

L'avertissement parle de **deux populations**, en deux phrases séparées (propositions, sur la forme fixée) :

- « 3 salariés en rattrapage attendu, dont 1 en cours de passation : clore coupe leur rattrapage. La dernière échéance est le 18 décembre. »
- « 2 passations en cours, sans échec antérieur, seront fermées. »

Puis : « Les tentatives fermées ne pourront plus être terminées. » Et ce que la clôture fige : l'effectif, les résultats, le rapport de clôture qui part.

Les règles de la phrase :

- ne pas additionner : « dont en cours » est compris dans le premier nombre, « en cours sans échec » ne l'est pas ;
- chaque nombre nul fait tomber sa phrase, ou son « dont » ;
- sans échéance à venir, la dernière phrase tombe ;
- si tout est nul, la confirmation ne parle que de ce qui est figé ;
- les pluriels s'écrivent en entier : « 1 salarié », « 2 salariés », jamais « salarié(s) ».

Refus possibles (serveur) : « Cette édition est déjà close. »

#### Une édition close sans rapport final

Le **rapport final** est le rapport d'état de la clôture : la pièce que Justine montre à l'auditeur. Si la clôture n'a pas pu l'établir, l'édition est quand même close, et l'écran le dit.

- **Le marqueur** : un bandeau qui dit ce qui s'est passé et quoi faire, avec l'instant de la clôture et le **motif**, une phrase du serveur, sans aucun nom. Les motifs possibles (serveur), à prévoir longs :
  - « L'édition n'a pas de délai de rattrapage ou de rappel valables : les échéances ne peuvent pas être jugées. »
  - « Le contenu de l'édition est illisible. »
  - « L'édition n'a pas de date d'ouverture. »
  - « L'édition n'a pas d'effectif concerné. »
  - « Une tentative de l’édition est illisible : les chiffres ne peuvent pas être établis. Consultez les journaux du serveur. »
  - « Le rapport n’a pas pu être produit : l’adresse de l’application n’est pas configurée sur le serveur. Prévenez l’administrateur technique ; une fois la configuration corrigée, utilisez « Produire le rapport final ». »
  - « Le modèle du rapport d'état ne se rend pas. »
  - « L'édition n'a pas de questionnaire. »
  - « Une modification de l’effectif est illisible dans le journal : le rapport ne peut pas dire ce qui a changé. Consultez les journaux du serveur. »
  - « Un rapport d’état précédent de l’édition n’a pas d’instant lisible : le rapport ne peut pas dire ce qui a changé depuis. Consultez les journaux du serveur. »
- **« Produire le rapport final »** (fixé), dans le marqueur. Offert seulement sur une édition close sans rapport final. Il recalcule les chiffres de l'instant de la clôture, avec l'effectif figé, crée le rapport et retire le marqueur ; le rapport part alors, et rejoint la liste des rapports. Pas de « Relancer » ici : aucun envoi n'existe encore.
- **Pendant la demande**, le bouton est désactivé : un double clic n'en crée qu'un.
- **Après la réponse, toujours relire les résultats**, succès comme refus : l'écran ne se fie pas au message. Après un refus :
  - si le rapport existe déjà, le bouton disparaît et le rapport figure dans la liste. Le serveur l'a dit : « Le rapport final existe déjà : il a été créé à la clôture, ou produit depuis. Son envoi se suit dans la liste des rapports de l’édition. » ;
  - si les données sont toujours illisibles, le bouton reste, et le marqueur affiche le motif : « Le rapport final ne peut toujours pas être établi. » suivi du motif (serveur).
- Quand tout va bien, pas de marqueur.

#### L'export CSV et l'attestation

- **« Exporter en CSV »** (fixé) télécharge un fichier lisible dans Excel, nommé d'après le titre et la date. **Une ligne par tentative**, avec, sur chacune, ce qui vaut pour le salarié entier. Les colonnes : Nom ; Adresse ; Tentative ; Statut ; Commencé le ; Terminé le ; Score ; Réussi ; Plan remis (« Réussite » ou « Consolidation », vide pour une tentative en cours ou interrompue) ; Mail ; Horodatage Firestore ; État du salarié ; Échecs ; Réussites ; Tentatives non terminées ; Échéance ; Échange fait le ; Échange par ; Rappel ; Interrompue le. Chaque export est journalisé. À dessiner : le bouton, son état pendant la préparation, et une erreur.
- **« Attestation »** (fixé) ouvre la page imprimable (B7). **Chaque affichage de l'attestation est journalisé**, pas chaque impression (décision du 30 novembre 2026) : l'impression réelle ne se saisirait que par un événement du navigateur peu fiable, et « qui a consulté » répond à la même question que « qui a imprimé ».

#### L'empreinte

Discrète, en pied d'écran : l'empreinte de l'édition (une longue chaîne, tronquée avec possibilité de la copier) et le résultat de sa vérification. Proposition : « Contenu vérifié : identique à celui de l'ouverture » ou « Vérification en échec : 2 tentatives portent une autre empreinte. »

#### États de l'écran

- Chargement.
- Erreur de lecture.
- Une édition encore en brouillon : « Cette édition est un brouillon : elle n'a jamais été ouverte, elle n'a ni passations ni résultats. » (serveur)
- Une édition ouverte sans aucune tentative : un état vide. Proposition : « Personne n'a encore commencé. Le lien de l'édition : … », avec « Copier le lien ».

#### Largeurs de l'écran entier

- **375 px** : une colonne. Dans l'ordre : en-tête et actions (repliées dans un menu sauf « Clore »), marqueur s'il y en a un, taux, compteurs, effectif, cartes des salariés, rapports, empreinte.
- **1024 px** : taux et compteurs sur une rangée, effectif et rapports en dessous, puis le tableau réduit.
- **1280 px** : taux et compteurs sur une rangée ; le tableau complet ; l'effectif et les rapports dans une colonne latérale, ou sous le tableau.

### B7. Attestation (impression)

**But.** Une page faite pour l'impression A4 et l'enregistrement en PDF, à remettre à un auditeur Qualiopi.

**Contenu.**

- le titre, le numéro de l'édition, les dates d'ouverture et de clôture ;
- l'empreinte et le résultat de sa vérification ;
- les totaux : tentatives terminées, en cours et interrompues par la clôture, plans de réussite et de consolidation remis, salariés qui n'ont pas commencé d'après l'effectif déclaré, et les deux taux de réussite ;
- le tableau des **tentatives**, une ligne chacune avec son numéro, son statut, ses dates, son score et le plan remis (réussite ou consolidation) ; une tentative interrompue y figure, sans score ;
- les rapports d'état envoyés (date, hebdomadaire ou de clôture, état du mail), **sans aucun nom**, et le marqueur du rapport final manquant s'il y en a un ;
- les notes du serveur, à reprendre telles quelles :
  - « L'heure de fin de chaque passation (« Terminé le ») est prise par l'horloge du serveur applicatif, dans la transaction qui la termine, au même instant que la date du mail. L'horodatage de dernière écriture (« Horodatage Firestore »), posé par Firestore dans la même opération, en est le témoin indépendant. »
  - « Chaque ligne est une tentative, numérotée à partir de 1. Un salarié qui échoue peut refaire le questionnaire tant que l'édition est ouverte : il a alors plusieurs lignes, et chacune reste telle qu'elle a été terminée. Une tentative interrompue par la clôture de l'édition n'a jamais été terminée : elle n'a ni score ni mail, l'instant de l'interruption est dans « Interrompue le », et ses réponses restent en base. »
- « Document généré le … par … » (proposition, avec la date, l'heure et l'adresse).

Sobre, lisible en noir et blanc, sans la coquille de l'application.

**Deux versions à dessiner** : la **version écran**, avec « Imprimer » (proposition) et un retour aux résultats ; la **version imprimée**, A4 portrait, avec l'en-tête du tableau répété sur chaque page.

**Largeurs.** La version écran à 375, 1024 et 1280 : à 375, le tableau devient une liste de lignes empilées. La version imprimée n'a que la largeur A4.

---

## C. Ce qui ne se dessine pas

- **Le contenu des mails** eux-mêmes : ce sont des textes bruts, écrits par la qualité dans l'éditeur. Seuls leurs champs d'édition et leur aperçu se dessinent.
- **Ce qui n'apparaît dans aucun écran** : la tâche planifiée du matin, la file des envois, les reprises automatiques, les journaux.
- **Rien dans le parcours commercial** : ni entrée de navigation, ni bandeau, ni carte sur l'accueil.
- **Rien dans le back-office pédagogique.**
