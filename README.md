# Actualisation de la base des médicaments vétérinaires (ANSES) dans Grist

Le serveur de l'ANSES (`pro.anses.fr`) ne renvoie pas d'en-tête CORS : un widget Grist ne peut donc pas
télécharger le fichier directement. Ce dépôt contourne le problème :

1. **GitHub Actions** télécharge chaque nuit le fichier publié sur data.gouv.fr
   (`amm-vet-fr-v2.xls`) et le publie sur **GitHub Pages**, qui autorise les requêtes CORS.
2. Le **widget**, publié sur le même site, lit cette copie et met à jour les tables du document Grist.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `site/index.html` | Page du widget : structure et styles |
| `site/js/widget.js` | Interface : téléchargement, analyse, application, journal |
| `site/js/xlsx-worker.js` | Lecture du classeur hors du fil principal (préchargeur animé, page réactive) |
| `site/js/refresher.js` | Moteur (sans DOM) : correspondances onglets/colonnes, conversions, écriture par lots |
| `tests/*.test.js` | Tests du moteur avec une fausse API Grist (`npm install && npm test`) |
| `.github/workflows/miroir-anses.yml` | Copie nocturne du fichier ANSES et publication sur GitHub Pages |

| Ressource | URL |
|---|---|
| Widget | `https://dlafon31.github.io/anses-medvet/` |
| Copie du fichier | `https://dlafon31.github.io/anses-medvet/data/amm-vet-fr.xls` |
| Métadonnées | `https://dlafon31.github.io/anses-medvet/data/meta.json` |

## Mise en place

1. Créer le dépôt `anses-medvet` (public) et y pousser ces fichiers.
2. *Settings → Pages → Build and deployment → Source* : **GitHub Actions**.
3. *Actions → Miroir du fichier ANSES → Run workflow* pour la première publication.
4. Dans Grist : widget **Personnalisé** → URL `https://dlafon31.github.io/anses-medvet/`,
   accès **complet** au document.

## Utilisation

**1. Télécharger et analyser** → contrôler le récapitulatif → **2. Appliquer les modifications**.
`Medicaments` est mise à jour par `Num_Ident` (identifiants de ligne stables) ; les autres tables
sont remplacées uniquement si leur contenu a changé. Le bouton *Importer un fichier Excel…* reste
disponible si la copie est indisponible.

## Tables de paramétrage dans le document Grist

- **Admin** (colonnes `Table`, `Onglet`) : onglet du fichier qui alimente chaque table.
- **Admin_Colonnes** (colonnes `Table`, `Colonne`, `Entete`) : en-têtes Excel qui diffèrent du
  libellé de la colonne Grist (ex. `Medicaments.Num_Ident` ← « N° d'identification »).

Garde-fou : une table n'est jamais réécrite si sa colonne clé (utilisée par les références) ou
l'une de ses colonnes de référence n'est pas trouvée dans l'onglet.
L'inventaire des onglets et en-têtes du fichier est publié dans `data/inventaire.json`.

---

# Widgets « Fiche médicament » et « Classeur »

Deux widgets reprennent la page « 📄 Fiche médicament » du document Grist dans une interface Bootstrap 5
responsive (tableaux sur grand écran, listes de cartes sur téléphone, thème clair ou sombre selon Grist).
Ils affichent les mêmes sections et ne diffèrent que par la façon de choisir le médicament.

| Widget | URL | Choix du médicament |
|---|---|---|
| Fiche médicament | `https://envt-chuvac.github.io/anses-medvet/fiche/` | Ligne sélectionnée dans le document, ou barre de recherche (nom, n° AMM ; code GTIN ou n° d'identification, complet ou début à partir de 3 chiffres) |
| Classeur | `https://envt-chuvac.github.io/anses-medvet/classeur/` | Navigation de fiche en fiche parmi les médicaments retenus par quatre filtres |

Dans Grist : widget **Personnalisé** lié à la table **Medicaments**, accès **complet** (les widgets lisent
`Medicaments`, `Substances_Actives`, `Modeles_Vente_Cond_Deliv`, `Voies_Especes` et `Codes_GTIN` ; ils n'écrivent
rien). Ils suivent la ligne sélectionnée et déplacent le curseur quand on choisit ou parcourt une fiche.

## Sections de la fiche

- En-tête : nom du médicament, n° AMM, n° d'identification, nature, état de l'AMM, bouton « RCP » (`Lien_RCP`).
- **Nature, forme, RCP & AMM** : nature, forme pharmaceutique, titulaire, n° AMM, date de 1ère AMM, état AMM,
  type de procédure, date de mise à jour et lien du RCP.
- **Substances actives** : quantité et unité, fraction et sa quantité.
- **Conditionnement & délivrance** : conditions de délivrance résumées en tête (la colonne n'est affichée que si
  elles diffèrent selon les modèles), puis modèles destinés à la vente, nombre d'unités, présentation,
  conditionnement primaire.
- **Espèces, voies & temps d'attente** : par espèce, une ligne par denrée et temps d'attente, avec les voies
  d'administration concernées.
- **Codes GTIN** avec le modèle correspondant.

Les listes longues (jusqu'à plus de 200 modèles pour un médicament) affichent 15 lignes puis « Afficher les
autres lignes ».

## Classeur : filtres et navigation

Navigation de fiche en fiche (boutons ⏮ ◀ ▶ ⏭ ou flèches du clavier) parmi les fiches retenues par les quatre
filtres de la page, lus dans `Medicaments` : `Nom_du_medicament`, `Nom_du_titulaire`, `Codes_GTIN` et
`Substances_Actives` (colonnes listes : une valeur par code ou par substance). Chaque filtre propose ses
valeurs à cocher avec le nombre de fiches compte tenu des autres filtres, une recherche dans les valeurs
et les boutons Tout / Aucun (ou « Cocher les valeurs affichées » pendant une recherche). Le volet des filtres
se rabat (état mémorisé sur l'appareil) ; la ligne de navigation reste visible.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `site/commun/css/fiche.css` | Styles communs |
| `site/commun/js/fiche-core.js` | Fonctions sans DOM : formats, regroupements, recherche, filtres |
| `site/commun/js/fiche-ui.js` | Sections de la fiche, chargement des tables, thème, liaison avec Grist |
| `site/fiche/index.html`, `site/fiche/js/recherche.js` | Widget « Fiche médicament » : barre de recherche |
| `site/classeur/index.html`, `site/classeur/js/classeur.js` | Widget « Classeur » : filtres et navigation |
| `tests/fiche.test.js` | Tests de `fiche-core.js` |

Ouverts hors de Grist, les deux widgets affichent seulement un message : les données de l'ANSES sont publiées
en classeur Excel, que le mode démonstration de la version ANSM (fichiers texte) ne sait pas lire.
