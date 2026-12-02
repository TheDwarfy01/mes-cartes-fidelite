# Historique des versions

Les entrées de ce fichier décrivent les changements du code source. Une version n'est distribuée qu'après compilation et validation ; les publications officielles sont sur [GitHub Releases](https://github.com/TheDwarfy01/mes-cartes-fidelite/releases).

## Identité Fidélia — modifications du code

- Nouveau nom : Fidélia – Cartes & Courses.
- Slogan : Vos cartes, vos courses, votre quotidien.
- Application, invitations, notifications et site de présentation actualisés.
- Identifiant Android, signature et lien APK permanent inchangés.

## 0.1.0 — Socle technique (non publié)

### Ajouté
- Projet Android Kotlin / Jetpack Compose et écran initial adapté au thème système.
- Configuration CI, Dependabot, exclusions de fichiers sensibles et documentation de sécurité.

### En cours / non validé
- Première compilation : échec initial lié à l'absence de sdkmanager dans le PATH ; installation explicite du SDK ajoutée. Le deuxième essai échoue sur le paquet obsolète tools ; le workflow utilise désormais directement le sdkmanager préinstallé. Nouvelle validation nécessaire.
- Aucune gestion de cartes, synchronisation ou bibliothèque d'enseignes utilisable à ce stade.

## Non publié — Vitrine et suivi

- Présentation publique responsive, logo provisoire, feuille de route et projet de notice de confidentialité.
- Affichage des releases officielles depuis GitHub avec gestion de l'absence de version et des erreurs réseau.
- Activation GitHub Pages à effectuer par le propriétaire.
