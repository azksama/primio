# Primio 1.9.1 · Stable

La branche 1.9 arrive sur le canal stable. Installez la mise à jour par-dessus la version précédente pour conserver les données locales. Le numéro 1.9.1 permet aussi la mise à jour depuis la préversion 1.9.0.

- [Windows x64](https://github.com/azksama/primio/releases/download/v1.9.1/Primio-1.9.1-windows-x64-setup.exe)
- [Android et Android TV](https://github.com/azksama/primio/releases/download/v1.9.1/Primio-1.9.1-android-universal.apk) · APK universel ARMv7, ARM64 et x86-64
- [Empreintes SHA-256](https://github.com/azksama/primio/releases/download/v1.9.1/SHA256SUMS.txt)

## Connecter une TV

Dans les applications du téléviseur, ouvrez **Primio** et choisissez **Se connecter avec le téléphone**. Scannez le QR code avec l’appareil photo du téléphone. Vous pouvez aussi ouvrir [primio.azks.fr/tv](https://primio.azks.fr/tv) et saisir les huit caractères affichés à l’écran.

Connectez-vous au compte voulu, vérifiez que le code correspond sur les deux écrans puis touchez **Autoriser cette TV**. Ne validez que le téléviseur que vous avez devant vous. Le code expire au bout de cinq minutes. Le bouton **Nouveau code** permet de recommencer. Depuis la même page, vous pouvez déconnecter les TV associées sans fermer vos autres sessions.

L’APK déclare une entrée dédiée au lanceur TV et fournit des bannières pour plusieurs densités. Si Primio figure dans les applications mais n’apparaît pas sur la première rangée, ajoutez-le aux favoris du lanceur.

## Accueil et lecture

- À l’ouverture, le logo animé de Primio s’accompagne d’une ambiance grave et discrète. Un appui permet de passer l’animation. Primio respecte la réduction des animations et évite de rejouer l’ouverture à chaque retour dans l’application.
- Sur tablette Android, les affiches passent de quatre colonnes en portrait à cinq en paysage. Le téléphone conserve trois colonnes et l’interface TV en utilise six.
- L’accueil réutilise les données en cache pendant leur actualisation. Les calculs de progression, des sorties du jour et des notifications parcourent moins de données. Déplacez les sections de l’accueil à l’aide de leur poignée.
- Sur Windows, **Ctrl+F** ouvre la recherche pendant la lecture en miniature. Les commandes de transport sont centrées dans la fenêtre arrondie. La lecture prend en compte la fiabilité des sources et peut préparer le prochain épisode.
- Vous pouvez programmer une séance WatchParty, retrouver l’épisode commun du salon ou suivre une série à deux profils sur un même compte.

## Collections dans le navigateur

Les modules [Chrome](https://github.com/azksama/primio/releases/download/v1.9.1/Primio-Collections-1.9.1-chrome.zip) et [Firefox](https://github.com/azksama/primio/releases/download/v1.9.1/Primio-Collections-1.9.1-firefox.zip) ajoutent **Ajouter à Primio** sur les fiches compatibles. Le choix du profil, du titre et de la collection reste dans Primio. Consultez le [guide d’installation manuelle](https://github.com/azksama/primio/tree/v1.9.1/apps/extension). Firefox décharge le module temporaire à sa fermeture.
