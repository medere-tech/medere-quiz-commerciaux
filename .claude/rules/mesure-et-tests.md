---
paths:
  - "tests/**"
  - "vitest*.ts"
  - "scripts/recette/**"
---

# Mesurer, et ne pas croire un instrument

Sorti de CLAUDE.md le 4 décembre 2026, mot pour mot. Le résumé y reste. Le harnais de mesure est versionné dans `scripts/recette/` (README, « Le harnais de recette »).


À chaque lot qui touche au front, **avant livraison**, mesurer sur les écrans
touchés :

1. le **poids transféré** au premier chargement ;
2. le **délai entre le clic et le premier affichage**.

**Sur un écran authentifié, avec une banque réaliste, et en disant lequel.**
Deux lots de chiffres ont été annoncés sans cela : ils portaient sur l'écran de
connexion, et l'outil de mesure oubliait les ressources tierces et le document.
« 310,8 ko » en valait 903,9. Les écarts entre lots restaient justes, la valeur
absolue était fausse d'un facteur trois. Un poids qu'on ne peut pas rattacher à
un écran nommé et à un état de connexion nommé ne vaut rien.

**Et la leçon générale, qui dépasse la mesure : un chiffre cohérent avec
lui-même n'est pas un chiffre juste.** Les deux erreurs de ce harnais étaient
invisibles précisément parce qu'il se trompait de la même façon à chaque lot.
Une série de mesures qui évoluent proprement ne prouve rien sur ce qu'elles
mesurent. Vérifier ce qu'on compte, pas seulement que les comptes se suivent.

**Et le même motif, un cran plus loin : un faux qui rend ce qui arrange ne
prouve rien.** Un test double — `vi.mock`, une fausse dépendance, un faux
crochet — décide de ce que le monde répond. S'il répond ce qui rendrait le code
juste, le test passe et ne garde rien. Il ne se signalera jamais tout seul, pour
la même raison que le harnais ci-dessus : il se trompe identiquement à chaque
exécution.

**Constaté au 16.** Les tests d'écran faisaient rendre à `useSearchParams` une
adresse mise à jour après un `history.replaceState`. C'était commode, et c'était
faux : le vrai `useSearchParams` de Next 16.3.4 ne provoque aucun rendu dans ce
cas. Les tests passaient, **le filtre était cassé en silence sur quatre
écrans** — l'adresse changeait, l'écran ne bougeait pas, et le choix suivant,
reparti d'une adresse périmée, effaçait le précédent. Seul le navigateur l'a vu.

**Constaté le 30 septembre, et c'est le plus grave : une fixture qui pose ce
que le vrai chemin oublie.** Les règles exigent, à chaque mise à jour de
`users/{uid}`, un avatar et un nom de séance. La connexion n'en posait aucun.
La fixture `utilisateur()`, elle, posait les deux — si bien que **tous** les
tests partaient d'un compte que la vraie connexion ne produisait jamais. Sur
l'émulateur, avec un compte tel que la connexion le crée, trois des sept
écritures du premier jour tombaient : les deux crédits de série et le nom de
séance mémorisé. Dix commerciaux se seraient inscrits le lundi sans pouvoir
finir une série, et personne n'aurait compris pourquoi — les réponses, elles,
passaient. Les comptes de recette ne l'ont jamais montré : ils avaient tous
rejoint une séance, seul endroit qui écrivait ces deux champs.

D'où deux règles de plus :

- **Une fixture qui imite un document écrit par le serveur est construite par
  le code du serveur.** Le compte neuf vient de `documentUtilisateurNeuf`, la
  fonction même de la route de connexion — pas d'un objet recopié à la main.
- **Le premier jour se joue de bout en bout.** `tests/depot/compte-neuf.test.ts`
  part d'un compte neuf et exerce, par le vrai dépôt et sous les vraies règles,
  chaque écriture qu'un commercial fait depuis son navigateur. Une écriture
  nouvelle côté commercial s'y ajoute.

La règle qui en sort, et qui se vérifie en deux gestes :

1. **Un faux imite le comportement réel, pas le comportement souhaitable.**
   Quand on ignore ce que fait le vrai, on va le lire ou on le mesure — ici,
   quatre lignes dans `node_modules/next/dist/client/components/app-router.js`
   et une frappe dans un navigateur.
2. **Un test doit pouvoir tomber.** Avant de croire un test neuf, le faire
   échouer : remettre l'ancienne implémentation, casser la valeur attendue. Un
   test vert qui ne tombe sur rien ne garde rien.

Corollaire : **ce qui traverse une frontière qu'on a simulée n'est pas
vérifié.** Le faux dit ce qui s'écrit, jamais ce que l'autre côté en fait. Les
règles Firestore se testent donc sur l'émulateur, les écrans se recettent au
navigateur, et les deux restent dus même quand la suite est verte.

**Et le compilateur peut tenir cette règle à notre place : `vi.mock` prend
`import('…')`, pas une chaîne.**

```ts
vi.mock(import('@/lib/serie/depot'), async (original) => { … });
```

La forme à promesse type la fabrique en `Partial<typeof module>` : **un faux
qui promet moins, ou autre chose, que le vrai ne compile plus.** La forme à
chaîne ne vérifie rien. Le passage des deux formes a trouvé trois écarts que
l'audit à l'œil avait laissés — dont `crediterSerie` rendant `undefined` là où
le vrai rend la liste des récompenses gagnées, sur laquelle l'écran appelle
`.includes`.

Quelques surfaces tierces ne s'y plient pas raisonnablement — les SDK Firebase,
client et Admin, deux types de Next et Nodemailer. **Les conversions de type vivent donc
toutes dans `tests/aide/faux.ts`, nommées, justifiées, et comptées** : il y en a
cinq — `Auth` de Firebase, `FirebaseApp`, `ReadonlyURLSearchParams`, `Auth`
du SDK Admin et `fauxCreerTransport` (le `createTransport` de Nodemailer) —, plus un faux de module non typé (`firebase/firestore`, dans
`tests/questions/comptages.test.ts`). Une conversion dispersée dans chaque fichier se
multiplie sans que personne ne la recompte ; rassemblée, elle se corrige en un
endroit et se relit d'un coup d'œil.

Comparer au lot précédent. **Si l'un des deux se dégrade, le dire avec le
chiffre — même quand la dégradation est justifiée.** Une régression annoncée est
un arbitrage ; une régression tue se découvre six lots plus tard, et coûte une
journée à rattraper. C'est exactement ce qui vient d'arriver.
