# Primio · Collections

Depuis la fiche d’un film, d’une série ou d’un anime, choisissez **Ajouter à Primio**. L’application vous montre le profil actif et les titres correspondants. Vérifiez le titre, son année et sa catégorie, puis choisissez **Ma liste**, une collection manuelle ou une nouvelle collection. Vous pouvez fermer la fenêtre sans enregistrer.

## Essayer la préversion

Installez d’abord [Primio 1.9 pour Windows](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/Primio-1.9.0-windows-x64-setup.exe). Ouvrez l’application, configurez vos catalogues et sélectionnez le profil qui doit recevoir les titres. L’installation enregistre les liens `primio://`.

Les deux archives sont des versions de test à charger manuellement. Vous pouvez vérifier leurs empreintes avec [SHA256SUMS.txt](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/SHA256SUMS.txt). Conservez le dossier décompressé tant que vous utilisez l’extension.

### Chrome

1. Décompressez [l’archive Chrome](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/Primio-Collections-1.9.0.1-chrome.zip) dans un nouveau dossier.
2. Ouvrez `chrome://extensions` et activez le mode développeur.
3. Choisissez **Charger l’extension non empaquetée** puis le dossier qui contient `manifest.json`.

### Firefox

1. Décompressez [l’archive Firefox](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/Primio-Collections-1.9.0.1-firefox.zip).
2. Dans Firefox 140 ou plus récent, ouvrez `about:debugging#/runtime/this-firefox`.
3. Choisissez **Charger un module complémentaire temporaire** et ouvrez `manifest.json`. Cette préversion sans signature Mozilla doit être rechargée à chaque redémarrage du navigateur.

Pour supprimer l’extension, utilisez le bouton de suppression de la page des extensions. Les titres déjà ajoutés restent dans Primio.

## Trouver le bouton

Il apparaît près du titre principal sur les fiches reconnues de 19 sites.

- **Cinéma et séries** — AlloCiné, IMDb, TMDB, Letterboxd, SensCritique, Critikat, Rotten Tomatoes, Metacritic et FilmAffinity.
- **Suivi et disponibilité** — JustWatch, Trakt, BetaSeries, TheTVDB et TVmaze.
- **Animation** — MyAnimeList, AniList, Kitsu, Anime-Planet et Nautiljon.

Seules les adresses HTTPS prévues dans [la liste des sites](sites.mjs) sont couvertes. Une page de recherche, un article, un autre sous-domaine ou une fiche sans titre exploitable peuvent rester sans bouton. Rechargez la fiche après l’installation ou si la navigation interne d’un site a changé son contenu. Les sites peuvent aussi changer de structure.

## Données et confirmation

Le bouton lit localement le titre et, selon la page, l’année, la catégorie et l’identifiant IMDb ou MyAnimeList. L’extension ne demande aucun accès aux cookies, à l’historique, aux comptes ou aux onglets. Elle ne contient ni clé ni session Primio. Firefox signale l’accès au contenu des sites car ces informations passent du navigateur à Primio par le lien lorsque vous cliquez.

Le navigateur peut demander d’ouvrir Primio. L’application examine d’abord les résultats locaux. Si nécessaire, corrigez le nom et lancez la recherche auprès des catalogues du profil. Un lien peut provenir de n’importe quelle page. Vérifiez toujours la proposition avant de la valider. La collection utilise ensuite les règles de synchronisation habituelles du profil. Les profils soumis au contrôle parental ne permettent pas cette opération.

## Construire et vérifier

Depuis la racine du dépôt avec Node.js 24 et les dépendances du client installées, exécutez les commandes suivantes.

```sh
node apps/extension/build.mjs
node apps/extension/check.mjs
```

La construction crée dans `apps/extension/dist` deux dossiers, deux archives ZIP et leurs manifestes V3. Les contrôles demandent Chromium et Firefox de Playwright. Ils chargent l’extension Chromium, exercent le script Firefox en conditions simulées et vérifient les URL, la navigation entre fiches et le refus des fiches non prises en charge. La signature et les publications dans les boutiques sont indépendantes.
