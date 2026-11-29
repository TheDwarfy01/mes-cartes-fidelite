# Sécurité

## Signalement
Ne publiez jamais un secret, numéro de carte, jeton, donnée personnelle ou détail exploitable dans une issue publique. Utilisez le signalement privé de vulnérabilité GitHub si disponible, sinon contactez le mainteneur en privé sans transmettre de données réelles.

## Règles de développement
- Aucun secret, export utilisateur, compte de service, certificat de signature privé ou base personnelle dans Git ni dans les journaux CI.
- Les exclusions Git sont une protection de confort, pas une garantie contre une fuite. Révoquer et remplacer immédiatement tout secret exposé.
- Permissions Android minimales ; communications HTTPS ; stockage privé. Les sauvegardes Android automatiques sont désactivées dans le socle.
- OAuth Google : accès limité aux fichiers nécessaires, aucun secret OAuth serveur dans l'APK ; jetons protégés, révocables et jamais journalisés.
- Séparer fichiers privés et partagés ; contrôler les droits par utilisateur, les révocations et les conflits. La suppression des droits ne peut effacer les copies déjà reçues.
- Les mises à jour du catalogue devront être vérifiées (signature, version, limites de taille et validation de schéma). Aucune donnée utilisateur dans le catalogue.
- Les workflows n'ont pas de permission d'écriture par défaut, n'utilisent pas pull_request_target, et épinglent les actions par SHA.
- La signature de production sera distincte de la signature debug ; clés protégées hors dépôt.

## Avant publication
Activer et vérifier la protection de branche, les alertes de dépendances et le signalement privé ; finaliser la vérification cryptographique des dépendances, les tests de sécurité, le consentement et la politique de confidentialité. Aucun statut d'audit de sécurité n'est revendiqué.
