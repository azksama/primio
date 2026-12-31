# Primio

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primio s’adresse aux personnes qui cherchent un film, suivent une série ou un anime, organisent leur bibliothèque et reprennent une lecture sur Android ou Windows. Sur un appareil partagé, chaque profil retrouve ses choix et sa progression.

## Product Purpose

Faire passer d’une envie de visionnage à la lecture, puis retrouver le bon titre, le bon épisode et la bonne position. Une source lente ou indisponible doit laisser la possibilité de revenir au catalogue ou de choisir une autre source.

## Positioning

Le spectateur choisit ses fournisseurs et ses extensions. Primio réunit leurs catalogues, les collections Lumio, les univers et la bibliothèque du profil dans une même application. Les lecteurs intégrés réutilisent les préférences de pistes et peuvent préparer le titre suivant.

## Operating Context

Le client partagé est une interface web React embarquée dans Tauri. Le téléphone et la tablette utilisent le tactile, Windows la souris et le clavier, Android TV la télécommande. Le lecteur Android utilise libmpv, le lecteur Windows utilise mpv. Un aperçu dans le navigateur vérifie la partie web. Les parcours natifs se vérifient séparément.

## Capabilities and Constraints

### Parcours et contenu

- **Accueil et Explorer.** Parcourir les recommandations, chercher un titre ou ouvrir une collection. Consulter la fiche, choisir une source et lancer la lecture.
- **Ma liste.** Organiser les titres en collections, retrouver les univers et réordonner les films à lire à la suite. Conserver la progression par profil et par épisode, indépendamment de l’adresse du flux.
- **Direct.** Importer une liste M3U autorisée, associer un guide XMLTV et suivre ses favoris. Le rappel fonctionne dans Primio ouvert sur le profil concerné.
- **Réglages.** Gérer les extensions, téléchargements, services connectés, pistes audio et sous-titres. Les données peuvent rester locales. Un compte permet la synchronisation avec gestion des conflits.

Les catalogues, métadonnées, sources et sous-titres dépendent des services configurés. Prévoir un état vide, une attente et une erreur récupérable. Respecter les [capacités des addons](docs/STREMIO-COMPATIBILITY.md).

### Contrat de personnalisation

Les plugins sont des manifestes déclaratifs validés par le [SDK](packages/sdk/README.md). Primio affiche les permissions avant installation. Un thème fournit des propriétés. L’application garde la maîtrise des composants et des interactions et ne charge ni CSS ni code exécutable fourni par le thème.

[Neo Graphite](docs/THEME-NEO-GRAPHITE.md) est facultatif. Le parcours **Plugins → Magasin → Thèmes → Neo Graphite → Installer → Autoriser et installer** active le thème localement et désactive les autres. Les nouvelles lectures reprennent le thème actif. Sa désactivation ou sa désinstallation rétablit le rendu par défaut si aucun autre thème n’est actif.

## Brand Commitments

Employer le nom Primio et les libellés de l’application, dont « Pour vous », « Explorer », « Ma liste » et « Direct ». Utiliser les traductions existantes et décrire l’action attendue. Garder distincts les termes profil, collection, univers et source.

## Evidence on Hand

- [Navigation et état](apps/client/src/App.tsx), [gestion des plugins](apps/client/src/plugin-store.tsx), [thèmes](apps/client/src/themes.ts) et [contrat des plugins](docs/PLUGINS.md).
- [Catalogue](scripts/check-catalog-ui.mjs), [recommandations et fiches](scripts/check-recommendations-ui.mjs), [Direct et file de lecture](scripts/check-media-ui.mjs), [navigation TV](scripts/check-tv.mjs) et [enchaînement](scripts/check-episode-transition-ui.mjs). Ces scénarios utilisent des données simulées.

## Product Principles

1. Donner accès aux titres dès que leurs informations utiles arrivent.
2. Préserver la position de lecture, la sélection et le point de retour.
3. Respecter les choix explicites du profil, y compris lors de l’enchaînement automatique.
4. Signaler les limites d’une source et permettre d’en changer sans perdre le contexte.

## Accessibility & Inclusion

Conserver des commandes tactiles adaptées, des libellés accessibles, une sélection lisible et un focus visible au clavier comme à la télécommande. Accepter la saisie au clavier dans les filtres. Respecter la réduction des animations et les préférences typographiques du profil.
