<div align="center">

<img src="docs/logo.webp" width="96" alt="Logo Fidélia – Cartes & Courses">

# Fidélia – Cartes & Courses

**Vos cartes, vos courses, votre quotidien.**

[![Android CI](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions/workflows/android-ci.yml/badge.svg)](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions/workflows/android-ci.yml)
[![Dernière version](https://img.shields.io/github/v/release/TheDwarfy01/mes-cartes-fidelite?label=Version%20publique&color=0d9488)](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases)

[Versions et téléchargements](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases) · [Feuille de route](ROADMAP.md) · [Historique](CHANGELOG.md) · [Sécurité](SECURITY.md)

</div>

> **En développement.** Les APK publiés et leur état sont disponibles dans GitHub Releases. Les nouvelles fonctionnalités ne sont annoncées comme validées qu’après leurs tests.

## L'essentiel, sans distraction

Fidélia – Cartes & Courses (anciennement Mes Cartes Fidélité) réunit les cartes de fidélité, bons d’achat, listes de courses, favoris et un assistant local pour les menus et recettes. Le projet Android est indépendant, sans publicité, sans paiement intégré ni marketing imposé. Le code original est publié sous licence GNU GPL v3.

| Fonction | Objectif | État |
|---|---|---|
| Cartes, codes-barres, QR codes et favoris | Gestion et présentation en caisse | À développer |
| Bibliothèque et catégories | 10 000+ enseignes internationales, France prioritaire | À développer |
| Profils et partage | Autorisations explicites | À développer |
| Google Drive | Sauvegarde et restauration facultatives | À développer |
| Catalogues | Liens officiels, entièrement facultatifs | À développer |
| Mode clair / sombre | Adaptation au thème système | Socle présent, à tester |
| Compilation automatique | Lint, tests, APK de développement | Configurée, validation en cours |
| Listes de courses, historique et produits favoris | Catalogue et illustrations locales | Code intégré, couverture visuelle à étendre |
| Assistant de courses Gemma 4 E4B | IA locale, recettes, menus, commandes vocales | Code intégré ; validation des dernières modifications à poursuivre |
| Gestion du modèle IA | Téléchargement en arrière-plan, vérification, mise à jour et suppression | Code intégré, tests réels à poursuivre |

Les logos et programmes seront vérifiés selon les sources et droits disponibles ; le nombre de 10 000 est un objectif, pas un décompte actuel.

## Versions et installation

Les futures versions approuvées seront proposées sur [GitHub Releases](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases). Les compilations de développement sont visibles dans [Actions](https://github.com/TheDwarfy01/mes-cartes-fidelite/actions) ; elles ne sont pas des versions stables. Aucun téléchargement public n'est annoncé tant que le fichier et sa validation ne sont pas disponibles.

## Développement

- JDK 17, Gradle 8.11.1, Android SDK 36, Kotlin et Jetpack Compose.
- Compiler : `gradle :app:assembleDebug`.
- Vérifier : `gradle :app:lintDebug :app:testDebugUnitTest`.
- Le wrapper Gradle vérifié, les tests métier et la vérification des dépendances restent à finaliser.
- [Architecture](docs/ARCHITECTURE.md) · [Sécurité](SECURITY.md) · [Confidentialité (projet)](docs/confidentialite.html).

Ne publiez jamais de données personnelles ni de clés privées dans ce dépôt. Consultez les conditions de licence et les notices des composants tiers avant toute redistribution.

---
Projet indépendant, non affilié aux enseignes référencées.

## Licence

Le code original du projet est distribué sous la licence [GNU General Public License, version 3 uniquement (GPL-3.0-only)](LICENSE). Les composants tiers, notamment les modèles d’IA, ressources graphiques, logos, marques, bibliothèques et jeux de données, conservent leurs licences et conditions respectives. Voir [les notices et limites de redistribution](THIRD_PARTY.md).

## ☕ Offrir un café au développeur

L’application reste gratuite, sans fonctionnalité réservée aux donateurs. Un lien de contribution facultative sera proposé lorsque le moyen de paiement sera configuré. Le paiement sera traité exclusivement sur le site officiel du prestataire, sans identifiant ni clé de paiement dans le code.
