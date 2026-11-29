<div align="center">

<img src="docs/logo.svg" width="96" alt="Logo provisoire Mes Cartes Fidélité">

# Mes Cartes Fidélité

**Vos cartes. Vos données. Rien de superflu.**

[![Android CI](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions/workflows/android-ci.yml/badge.svg)](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions/workflows/android-ci.yml)
[![Dernière version](https://img.shields.io/github/v/release/TheDwarfy01/mes-cartes-fidelite?label=Version%20publique&color=0d9488)](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases)

[Versions et téléchargements](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases) · [Feuille de route](ROADMAP.md) · [Historique](CHANGELOG.md) · [Sécurité](SECURITY.md)

</div>

> **En développement.** Socle Android 0.1.0 ; aucune version publique installable n'est encore validée. Le site de présentation est préparé dans `docs/` ; son activation GitHub Pages est à effectuer.

## L'essentiel, sans distraction

Mes Cartes Fidélité est un projet Android indépendant, conçu pour retrouver la simplicité d'un portefeuille de cartes de fidélité. Pas de publicité, d'achat intégré, de paiement ni de marketing imposé. L'objectif est de rendre les cartes accessibles rapidement, y compris sans connexion.

| Fonction | Objectif | État |
|---|---|---|
| Cartes, codes-barres, QR codes et favoris | Gestion et présentation en caisse | À développer |
| Bibliothèque et catégories | 10 000+ enseignes internationales, France prioritaire | À développer |
| Profils et partage | Autorisations explicites | À développer |
| Google Drive | Sauvegarde et restauration facultatives | À développer |
| Catalogues | Liens officiels, entièrement facultatifs | À développer |
| Mode clair / sombre | Adaptation au thème système | Socle présent, à tester |
| Compilation automatique | Lint, tests, APK de développement | Configurée, validation en cours |

Les logos et programmes seront vérifiés selon les sources et droits disponibles ; le nombre de 10 000 est un objectif, pas un décompte actuel.

## Versions et installation

Les futures versions approuvées seront proposées sur [GitHub Releases](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases). Les compilations de développement sont visibles dans [Actions](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions) ; elles ne sont pas des versions stables. Aucun téléchargement public n'est annoncé tant que le fichier et sa validation ne sont pas disponibles.

## Développement

- JDK 17, Gradle 8.11.1, Android SDK 36, Kotlin et Jetpack Compose.
- Compiler : `gradle :app:assembleDebug`.
- Vérifier : `gradle :app:lintDebug :app:testDebugUnitTest`.
- Le wrapper Gradle vérifié, les tests métier et la vérification des dépendances restent à finaliser.
- [Architecture](docs/ARCHITECTURE.md) · [Sécurité](SECURITY.md) · [Confidentialité (projet)](docs/confidentialite.html).

Ne publiez jamais de données personnelles ni de clés privées dans ce dépôt. La visibilité publique du code n'implique pas une licence de réutilisation ; celle-ci reste à choisir.

---
Projet indépendant, non affilié aux enseignes référencées.
