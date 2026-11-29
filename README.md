# Mes Cartes Fidélité

Application Android indépendante de gestion de cartes de fidélité, sans publicité, achat ni marketing imposé.

## État
Socle technique initial, non destiné à la production. Aucune carte réelle, bibliothèque de marques ni synchronisation Google Drive n'est encore intégrée.

## Développement
- JDK 17, Gradle 8.11.1, Android SDK 36, Kotlin et Jetpack Compose.
- Compiler : `gradle :app:assembleDebug`.
- Vérifier : `gradle :app:lintDebug :app:testDebugUnitTest`.
- GitHub Actions produit un APK de test sur succès de ces étapes. Aucun APK de production ni secret de signature dans Git.
- Un wrapper Gradle vérifié et la vérification des dépendances sont à finaliser avant la publication.

## Périmètre validé
Cartes et QR/codes-barres, favoris, recherche, profils, partage familial avec autorisations, sauvegarde Drive facultative, mode hors ligne et thèmes clair/sombre. Bibliothèque indépendante visant 10 000 enseignes internationales (France prioritaire), classées par pays et catégorie, avec logos autorisés et liens de catalogues facultatifs.

Voir [sécurité](SECURITY.md) et [architecture](docs/ARCHITECTURE.md). Aucune donnée personnelle ou clé privée ne doit être commise.
