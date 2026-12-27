# Primio 1.9.0 · Préversion 1

Cette préversion apporte une interface pour les téléviseurs, des séances qui reprennent au même endroit et un moyen d’ajouter des titres depuis le navigateur. Les téléchargements stables restent en 1.7.0. Installez la préversion sur vos appareils de test pour utiliser ensemble les nouvelles fonctions.

## Installer

- **[Windows x64](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/Primio-1.9.0-windows-x64-setup.exe)** — installez la mise à jour par-dessus la version existante. En mini-lecteur, utilisez **Ctrl+F** pour chercher un autre titre pendant la lecture. Les commandes de lecture et les sauts de dix secondes sont centrés. Le compteur est agrandi et les coins de la fenêtre sont arrondis.
- **[Android et Android TV](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/Primio-1.9.0-android-universal.apk)** — le même APK signé couvre ARM 32 bits, ARM64 et x86-64. Lancez Primio depuis l’écran d’accueil du téléviseur. L’interface change avec le type d’appareil. Les flèches déplacent la sélection, la touche centrale valide et Retour ferme d’abord le panneau en cours. Les modèles et télécommandes restent à vérifier en conditions réelles.
- **[Chrome et Firefox](https://github.com/azksama/primio/tree/v1.9.0-preview.1/apps/extension)** — consultez le guide d’installation manuelle des extensions. Sur une fiche compatible, choisissez **Ajouter à Primio**. Vérifiez le profil et l’œuvre avant de l’ajouter à une collection. Firefox charge le module de test jusqu’à sa fermeture.
- [Empreintes SHA-256 des fichiers](https://github.com/azksama/primio/releases/download/v1.9.0-preview.1/SHA256SUMS.txt)

## Organiser une soirée

Depuis la fiche du titre, ouvrez WatchParty puis **Programmer une séance**. Choisissez le salon, le jour et l’heure. Les membres répondent à l’invitation. Les rappels dépendent des autorisations de l’appareil.

Le propriétaire d’un salon peut y suivre une série. La séance permanente mémorise l’épisode commun et le dernier point de lecture transmis. Revenez dans le salon pour reprendre. Un arrêt brutal peut faire perdre les dernières secondes. Les barres et le nombre de millisecondes indiquent le temps aller-retour récent de chaque participant avec le service. Un indicateur absent signifie que la mesure manque ou a expiré.

**Séries à deux** associe deux profils du même appareil. Dans les options de la série, choisissez le partenaire. Primio propose le premier épisode disponible que vous n’avez pas terminé tous les deux. Une lecture commune met à jour les deux progressions. Si vous lancez seul la série, vous pouvez annuler avant de modifier votre propre progression.

## Retrouver un titre

La recherche commence dans les données du profil et complète les résultats à mesure que les catalogues répondent. Elle tolère les petites fautes et distingue titres, interprètes, réalisateurs, personnages et univers. Les correspondances dépendent des fiches et des listes disponibles. L’historique de recherche reste sur l’appareil.

L’accueil réaffiche son dernier contenu en cache pendant l’actualisation. Dans la personnalisation, déplacez une section avec sa poignée, au doigt, à la souris ou avec le clavier. Les catalogues lents laissent des places aux actions en cours. Primio interrompt les demandes abandonnées et met temporairement à l’écart les fournisseurs en échec.

Les recommandations tiennent compte de vos goûts durables et récents, des revisionnages, des abandons, des titres que vous laissez passer et du moment de la semaine. Précisez le temps dont vous disposez ou sortez de vos habitudes. L’affinité est une estimation locale. **Pas maintenant** met un titre de côté pendant sept jours. Le retour négatif et l’exclusion gardent un effet distinct.

## Regarder

- La liste des sources tient compte des démarrages, interruptions et échecs précédents. Primio sonde quelques liens directs compatibles. Une absence de mesure reste indéterminée. Une source lente peut rester utilisable.
- En fin d’épisode, Primio peut préparer le suivant. Sur une connexion non facturée au volume et avec une source compatible, il peut conserver en mémoire jusqu’à 1 Mio du début de la vidéo. Ce tampon temporaire est indépendant des téléchargements automatiques. Si la réserve vidéo diminue pendant la lecture, le lecteur signale le risque de coupure et limite les aperçus.
- Les choix de piste et de sous-titres sont mémorisés par série. Le recalage automatique cherche une concordance temporelle avec une piste de référence. S’il manque suffisamment de repères, utilisez le réglage de décalage manuel.
- **Apprentissage** permet de revoir une réplique, de sélectionner une deuxième piste de sous-titres quand elle existe et de sauvegarder un mot. La traduction ouvre Google Traduction à votre demande avec le mot choisi. Le vocabulaire se retrouve dans les réglages des sous-titres. Sur Windows, la touche **L** ouvre le mode.
- Dans les réglages du lecteur, **Écran ultralarge** tente de reconnaître des bandes noires intégrées sur un écran large. L’image reste entière si la détection manque de stabilité.
- **Guide des fillers** marque les épisodes hors intrigue quand les données sont disponibles. L’import Jikan, avec correspondance Kitsu si nécessaire, est facultatif et limité aux numérotations compatibles. Corrigez une marque dans le menu d’épisode. L’option de saut concerne les enchaînements automatiques. Chaque épisode reste accessible manuellement.

## Écoute privée et voyage

Sur PC, ouvrez une vidéo. Sur un téléphone Android connecté au même compte et au même profil, branchez vos écouteurs, ouvrez la bulle puis **Télécommande → Écoute privée**. Gardez cette fenêtre au premier plan. Le téléphone charge lui-même la piste audio de la même source via ses addons, ce qui demande une deuxième connexion au média. Primio échange un repère de synchronisation temporaire sans transmettre le lien de la vidéo au service. Réglez le décalage si nécessaire. **Arrêter l’écoute** rend le son au PC. Une perte de liaison provoque une pause de sécurité après expiration de la session.

Dans **Téléchargements → Mode voyage**, vérifiez les fichiers terminés, les langues et les pistes de sous-titres intégrées. Un contrôle rapide ne garantit pas la lecture intégrale. Essayez les titres hors connexion avant de partir. Épinglez les fichiers à conserver pour les protéger du nettoyage automatique.

## Profils et récupération

- Le **profil invité** utilise les catalogues configurés avec une liste et une progression temporaires. Fermer la session efface ces données locales. Les fournisseurs sollicités peuvent recevoir les recherches et les demandes de lecture.
- Le **contrôle parental** associe un code responsable, une limite d’âge, des horaires et une limite d’épisodes consécutifs. Les titres sans classification sont bloqués par défaut. Les règles sont locales à cet appareil et dépendent des classifications transmises par les fournisseurs. Configurez chaque appareil séparément.
- Dans **Ma liste → Corbeille**, restaurez un titre, une collection ou un élément d’historique supprimé sur cet appareil. La corbeille conserve au maximum 200 entrées par profil pendant 30 jours, dans la limite du stockage disponible. La suppression physique d’un fichier téléchargé reste définitive.
