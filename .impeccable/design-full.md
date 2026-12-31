---
name: "Primio"
description: "Interface Cinéma du client Android et Windows"
colors:
  background: "#0B0E12"
  surface: "#14191F"
  text: "#F7F9FA"
  muted: "#A6AFBB"
  accent: "#FFCE58"
  accent-ink: "#101110"
typography:
  display:
    fontFamily: "\"Barlow Condensed\", \"DM Sans Variable\", sans-serif"
    fontSize: "clamp(68px, 7.65vw, 140px)"
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: "0.065em"
  headline:
    fontFamily: "\"DM Sans Variable\", Inter, sans-serif"
    fontSize: "clamp(2rem, 3vw, 3rem)"
    fontWeight: 750
    lineHeight: 1.1
    letterSpacing: "-0.035em"
  title:
    fontFamily: "\"DM Sans Variable\", Inter, sans-serif"
    fontSize: "clamp(1.38rem, 1.8vw, 1.8rem)"
    fontWeight: 700
    lineHeight: 1.24
    letterSpacing: "-0.02em"
  body:
    fontFamily: "\"DM Sans Variable\", Inter, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  label:
    fontFamily: "\"DM Sans Variable\", Inter, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1.2
  affinity:
    fontFamily: "\"DM Sans Variable\", Inter, sans-serif"
    fontSize: "14px"
    fontWeight: 800
    letterSpacing: "-0.025em"
rounded:
  radius: "12px"
  menu: "18px"
  filter: "22px"
  chip: "24px"
  action: "32px"
  pill: "40px"
  circle: "50%"
spacing:
  inset: "8px"
  compact: "12px"
  gap: "16px"
  section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.radius}"
    padding: "12px 22px"
  button-secondary:
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.radius}"
    padding: "12px 22px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.chip}"
    padding: "8px 19px"
  chip-selected:
    backgroundColor: "{colors.text}"
    textColor: "{colors.background}"
    rounded: "{rounded.chip}"
    padding: "8px 19px"
  live-search:
    textColor: "{colors.text}"
    rounded: "{rounded.chip}"
    padding: "0 16px"
  floating-nav:
    height: "66px"
    rounded: "{rounded.pill}"
    padding: "6px 7px"
  lumio:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
  affinity:
    textColor: "{colors.accent}"
    typography: "{typography.affinity}"
    rounded: "{rounded.circle}"
    size: "40px"
  recommendation-filters:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.filter}"
    padding: "0 14px"
---

# Primio · Système de design

## Overview

**Les affiches au premier plan**

Sur l’accueil, le visuel identifie le titre et la commande de lecture donne la prochaine action. Dans une rangée, chaque affiche garde sa silhouette et le titre se lit au-dessous. En revenant d’une fiche, on retrouve le même titre au même endroit.

La référence est le thème Cinéma du client. Laisser les préférences du profil remplacer la police, la couleur et le rayon quand le composant les accepte. Les lecteurs natifs et les thèmes optionnels ont leurs propres adaptations.

- Une image lisible même lorsque le titre est long.
- Des commandes regroupées près du contenu qu’elles modifient.
- Une sélection et un focus repérables sans survol.

## Colors

Le thème [Cinéma](../apps/client/src/themes.ts) compose le fond graphite (`background`), les panneaux (`surface`), le texte clair (`text`) et les précisions secondaires (`muted`). Les horaires du Direct doivent rester lisibles même au second plan.

Le jaune (`accent`) aide à reconnaître la lecture, la progression et les favoris. Sur fond jaune, utiliser l’encre calculée (`--accent-ink`). Pour le focus et les libellés actifs, réutiliser `--accent-ui` qui ajuste le contraste du thème OLED. Un filtre choisi inverse le texte et le fond. Garder l’état accessible correspondant.

## Typography

La [base](../apps/client/src/style.css) de 15 px donne sa valeur à `1rem`. [Cinéma](../apps/client/src/cinema.css) utilise DM Sans Variable, avec Inter en repli. La police du profil passe avant celle du thème.

- **Mise en avant.** Barlow Condensed en capitales pour un titre court. Réduire la taille et l’approche pour les titres moyens ou longs. La classe « serif » ne suffit pas à identifier la police réellement affichée.
- **Page et rangée.** Employer `headline` pour la page et `title` pour les rangées. À 799 px et moins, un titre de page avec retour passe à 1,4 rem. Laisser de la place au bouton de filtre.
- **Affiche et action.** Sous l’affiche ordinaire, le titre sur une ligne passe de 1,14 à 1 rem en largeur compacte. Lumio autorise deux lignes. Les commandes standard emploient `label`. L’affinité utilise des chiffres tabulaires.

## Layout

- **Android hors TV.** Dans la [grille principale](../apps/client/src/home-navigation.css), compter trois colonnes sur téléphone. Avec un petit côté d’au moins 600 px, en compter quatre en portrait et cinq en paysage. La détection tablette conserve cinq colonnes en paysage si les barres système réduisent la hauteur disponible. Tourner un téléphone ne doit pas lui donner la disposition tablette.
- **Windows.** La grille standard passe de quatre à cinq, six et sept colonnes à 961, 1 200 et 1 650 px. Les rangées compactes et les préférences ont leurs propres règles. Conserver la zone de déplacement de la fenêtre.
- **TV.** La [vue TV](../apps/client/src/television.css) utilise six colonnes de base et une marge latérale de 10,85 vw. Chaque changement de rangée doit laisser la sélection à l’écran.
- **Espaces.** Respecter les zones sûres et les variables `--gutter` et `--gap`. L’intervalle entre affiches descend de 16 à 12 px à 960 px, puis à 9 px à 360 px. La grille d’affiches sépare ses lignes de 26 px.

## Elevation & Depth

Le fond et le ton des surfaces séparent les rangées. Les affiches n’ont pas d’ombre. La navigation flottante combine une ombre, un fin reflet intérieur et un flou de 22 px. Le menu « Pour vous » s’ancre à son bouton, hors de la zone défilante.

Une pression sur une commande standard réduit son opacité à 78 % sans modifier sa géométrie. Pour les animations conditionnelles, consulter [allowMotion](../apps/client/src/motion.ts) et respecter la réduction des mouvements, le clavier et le mode TV.

## Shapes

L’image et les actions ordinaires partagent le rayon du thème. Les filtres ont des extrémités rondes, les commandes de lecture en vedette sont plus arrondies. Conserver les icônes circulaires dans une cible assez grande pour le doigt. Le disque d’affinité est informatif et ne capte aucune interaction.

## Components

### Commandes et filtres

- **Lire et Annuler.** Hauteur minimale de 50 px. Le bouton principal s’éclaircit au survol, le secondaire utilise la surface rehaussée. La mise en avant porte l’action à 52 px minimum. Une commande désactivée utilise une opacité de 50 %.
- **Focus.** La règle partagée trace un contour de 3 px à 3 px du bord. Éviter qu’un conteneur défilant le coupe. Conserver un nom accessible pour les actions réduites à une icône.
- **Filtres et saisie.** Les [pastilles](../apps/client/src/cinema-library.css) mesurent au moins 44 px de haut. Signaler la sélection par le fond et l’état du bouton. Garder le texte saisi pendant le chargement. Laisser corriger un filtre invalide sur place.

### Navigation et fiche

La barre flottante regroupe quatre destinations. Son entrée active reçoit un fond jaune translucide. Sur Android hors TV, la [fiche](../apps/client/src/feature-detail.css) et le Direct assurent leur propre retour. Masquer la barre et son espace, puis les rétablir à la sortie.

Sur tablette, placer « … » après « Ma liste » et « Bande-annonce » à droite des commandes de lecture, comme sur PC. Aligner statut, partage, note et avis près des onglets. Entre 600 et 759 px, réserver une ligne à ces actions au-dessus des onglets.

### Collections et recommandations

- **[Lumio](../apps/client/src/lumio.css).** Un visuel arrondi au format 16∶9 ou 2∶3, puis le titre à 10 px de l’image. Une pression ouvre une page avec retour et recherche. Réserver le dialogue à la configuration du service.
- **[Pour vous](../apps/client/src/recommendations.css).** Placer le filtre à droite du titre avec 24 px d’intervalle sur grand écran. Sous 600 px, placer le chevron après le titre et pousser le filtre vers la droite. À 375 px et moins, afficher le libellé compact.
- **Affinité.** En haut à gauche, afficher uniquement le pourcentage jaune sur verre dépoli avec un flou de 14 px. Sous 600 px, le disque passe de 40 à 36 px et le texte de 14 à 12 px. En haut à droite, « … » garde une cible de 44 px. Le menu réunit « Pourquoi ce titre ? », « Pas maintenant » et « Pas intéressé ». Rendre le focus à la fermeture.

### Direct

Dans le [guide](../apps/client/src/media-extra.css), aligner la chaîne, l’émission en cours et la suivante. L’étoile indique un favori. La progression se lit sous l’émission. Entre 761 et 960 px, réserver 242 px à la recherche pour afficher « Chercher une chaîne » en entier. À 760 px et moins, la recherche précède les filtres et chaque ligne reprend ses horaires. Le menu « … » reste accessible si un import échoue.

## Do's and Don'ts

### Do

- Conserver les dimensions de l’affiche pendant le chargement, en cas d’image absente et après un retour.
- Vérifier la recherche au clavier, le défilement tactile et le retour du focus à la télécommande.
- Tester un libellé long et une liste vide avec les mêmes commandes de retour et de filtre.

### Don't

- Ne pas ajouter de navigation globale ni de marge résiduelle en haut de Direct ou d’une fiche Android hors TV.
- Ne pas ajouter d’ombre au pourcentage d’affinité ni au disque qui le porte.
- Ne pas superposer le titre à la vignette Lumio ni ouvrir la collection dans une modale.
