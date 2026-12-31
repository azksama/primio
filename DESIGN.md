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

<!-- impeccable:design-map -->
Name: Primio
Colors: background #0B0E12, surface #14191F, text #F7F9FA, muted #A6AFBB, accent #FFCE58, accent-ink #101110
Fonts: Barlow Condensed (display); DM Sans Variable (headline, title, body, label, affinity)
Type sizes: display clamp(68px, 7.65vw, 140px), headline clamp(2rem, 3vw, 3rem), title clamp(1.38rem, 1.8vw, 1.8rem), body 1rem, label 1.05rem, affinity 14px
Spacing: inset 8px, compact 12px, gap 16px, section 24px
Radius: radius 12px, menu 18px, filter 22px, chip 24px, action 32px, pill 40px, circle 50%
Don't:
- Ne pas ajouter de navigation globale ni de marge résiduelle en haut de Direct ou d’une fiche Android hors TV.
- Ne pas ajouter d’ombre au pourcentage d’affinité ni au disque qui le porte.
- Ne pas superposer le titre à la vignette Lumio ni ouvrir la collection dans une modale.
Do:
- Conserver les dimensions de l’affiche pendant le chargement, en cas d’image absente et après un retour.
- Vérifier la recherche au clavier, le défilement tactile et le retour du focus à la télécommande.
- Tester un libellé long et une liste vide avec les mêmes commandes de retour et de filtre.
Components (4): Commandes et filtres, Navigation et fiche, Collections et recommandations, Direct
Map: apps/client/src/themes.ts
Map: apps/client/src/style.css
Map: apps/client/src/cinema.css
Map: apps/client/src/home-navigation.css
Map: apps/client/src/television.css
Map: apps/client/src/motion.ts
Map: apps/client/src/cinema-library.css
Map: apps/client/src/feature-detail.css
Full: .impeccable/design-full.md (read a section when you need its detail)
