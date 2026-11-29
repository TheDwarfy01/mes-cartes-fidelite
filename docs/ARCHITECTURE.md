# Architecture cible

## Application
Kotlin / Jetpack Compose ; Room pour les cartes locales (à intégrer), génération de codes-barres selon le format original et lecture hors ligne. Aucune permission réseau ou caméra n'est encore demandée par le socle. Ajouter les permissions uniquement à l'introduction d'une fonctionnalité qui les nécessite.

## Catalogue public
Identifiant stable, noms et alias, pays ISO 3166-1, catégories, site officiel, lien catalogue facultatif, références et licence des logos, formats de codes connus, statut de vérification du programme et provenance. Objectif 10 000+ enseignes, pas de plafond. France en priorité. Dédupliquer et distinguer les marques des programmes de fidélité réellement confirmés. Importer uniquement depuis les sources autorisées ; ne pas redistribuer les logos sans droits. Prévoir index local et mises à jour indépendantes, signées, atomiques, avec retour à la version précédente.

## Données personnelles
Séparer complètement le catalogue public des cartes, profils et préférences. Stockage local privé, chiffrement des données sensibles et clés Android Keystore selon le modèle de menace. Synchronisation Drive facultative ; fichier privé appDataFolder et fichiers partagés à accès explicite (périmètres OAuth minimaux à valider). Aucune donnée privée sur GitHub, aucun outil d'analyse publicitaire. Tester restauration, révocation, conflits, isolation et suppression.

## Validation
Le socle n'est pas une application fonctionnelle. Avant publication : tests unitaires, tests instrumentés sur appareils, lint, validation des codes en caisse, tests de recherche et catalogue 10 000+, tests des autorisations, conformité Google Play et confidentialité. Utiliser exclusivement des données fictives dans les tests.
