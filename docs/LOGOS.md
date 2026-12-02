# Objectif : 99 % de véritables icônes

Le dernier APK contrôlé comportait 12 864 enseignes dont 5 124 avec logo.
Le workflow Recherche des logos manquants produit un rapport et des candidats
WebP depuis les sites officiels, sans modifier les logos existants ni la signature APK.
Les données candidates ne sont pas automatiquement distribuées. Vérifier identité,
droits d'utilisation, absence d'icônes génériques (CMS, parking, etc.) et attribution
avant intégration. Une icône trouvée ne signifie pas une licence libre.

Barry's (fitness, barrys.com) : source de logo vérifiée :
https://commons.wikimedia.org/wiki/File:Barry%27s_Logo.svg (PD-textlogo, marque à respecter).
Les sites sans favicon raster, sans site identifié ou dont l'accès échoue nécessitent
une seconde passe (Wikidata P154, Wikimedia Commons, sources officielles, SVG).
Conserver un compteur séparé : logos vérifiés, candidats, pictogrammes génériques.

## Sources vérifiées individuellement

- 8 à Huit (Q2818601) : [Groupe Carrefour, Logo 8 A Huit.svg](https://commons.wikimedia.org/wiki/File:Logo_8_A_Huit.svg), PD-textlogo. Marque déposée.
- Aroma-Zone (Q56317220) : [Aroma-Zone (service marque), Logo-aroma-zone.png](https://commons.wikimedia.org/wiki/File:Logo-aroma-zone.png), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
- Adaptation des deux fichiers : redimensionnement, fond blanc et conversion WebP. Les logos identifient les enseignes et ne signifient ni partenariat ni approbation.

## Recherche de secours

Les fiches manquantes sont interrogées par identifiant Wikidata exact (P856, site officiel ; P154, logo). Les sites HTTPS non ambigus sont conservés sans écraser un site existant. Les fichiers Commons sont inventoriés avec métadonnées et licence pour validation avant import. Un rapport `manual-source-review.json` fournit des recherches Google Images pour retrouver les sources, sans aspiration de résultats ni création de faux logos. Les filtres d'importation des favicons restent inchangés. Les rapports sont accessibles dans l'artefact `candidats-logos`.
