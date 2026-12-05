---
paths:
  - "src/app/api/airtable/**/*.ts"
  - "src/lib/airtable/**/*.ts"
---

# Airtable — lecture seule

La base Airtable est pilotée par des automatisations **en production**. Une écriture inattendue casse le travail d'autres personnes.

## Interdit

Toute écriture, création, mise à jour ou suppression d'enregistrement Airtable. Aucune exception. Si un besoin semble l'exiger, s'arrêter et le signaler à Déthié plutôt que de contourner.

## Le jeton

Scopes autorisés : `data.records:read` et `schema.bases:read`, rien d'autre. Accès restreint à la seule base Médéré (`app3GnMOzJn7VHMji`), qui porte les trois tables lues : Formations, Sujets et Commerciaux. Ainsi configuré, le jeton n'a pas la capacité technique d'écrire — ne pas ajouter de scope pour « simplifier ». `schema.bases:read` sert pour de bon : l'option « Actif » de la table Commerciaux se résout dans le schéma.

Les jetons Airtable n'expirent pas. En cas de 401 ou 403, la cause est un scope manquant ou une base non accordée, pas une expiration.

Le jeton s'envoie dans l'en-tête `Authorization: Bearer`, jamais en paramètre d'URL.

## Synchronisation

Trois miroirs, d'Airtable vers Firestore et jamais l'inverse : `formations` et `sujets`, rapprochés par `airtableId`, et l'annuaire des commerciaux actifs, recopié en un seul document `annuaire/commerciaux`. Les formations et les sujets disparus passent à `actif: false` — **jamais de suppression**, des questions y sont rattachées. L'annuaire, lui, est réécrit en entier à chaque passage ; une lecture vide ou illisible ne l'écrase pas.

Aucune page n'appelle l'API Airtable : les écrans lisent les miroirs dans Firestore, et la synchronisation est le seul chemin vers Airtable. Elle passe une fois par jour, vers 8 h UTC (tâche planifiée Vercel, limite du plan Hobby), plus à la demande depuis le bouton du back-office, refusé à moins de cinq minutes du passage précédent. Ne pas ajouter d'appel Airtable dans le rendu d'une page.
