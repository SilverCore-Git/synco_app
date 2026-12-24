# Carte mentale des fichiers JSON

**Statut** : première version livrée le 2026-12-25 (lecture seule). La modification reste dans la vue Texte.

## Objectif

Ouvrir un fichier JSON dans la visionneuse de fichiers (`FileViewer`) sous deux formes : en schéma (carte mentale,
arbre ou organigramme) pour le lire, et en texte brut (CodeEditor) pour le modifier, comme la bascule Tableau / Texte
des CSV.

| Extensions | Affichage par défaut | Bascule | Modification |
|---|---|---|---|
| `.json`, `.geojson`, `.jsonld`, `.webmanifest` | Carte | Carte / Texte | Vue Texte, enregistrement habituel |

Un tableau blanc Excalidraw enregistré en `.json` reste ouvert en tableau blanc.

## Vue Carte

- **Dispositions** : Carte mentale (des deux côtés de la racine, style classique), Arbre (vers la droite, en cartes),
  Organigramme (vers le bas, en cartes).
- **Libellés** : `clé "valeur"` pour une valeur simple, `clé {n}` pour un objet, `clé [n]` pour un tableau. Un
  élément de tableau qui est un objet prend le nom de son premier champ `name`, `title`, `label`, `nom`, `titre`,
  `key`, `id` ou `type` (« [0] · Alice »).
- **Repli** : au départ, autant de niveaux que possible sans dépasser ~150 nœuds visibles (au moins la racine et ses
  enfants). Clic sur un rond pour replier ou déplier, Ctrl+clic pour toute la branche, boutons Déplier / Replier.
- **Gros fichiers** : 200 enfants au plus par objet ou tableau, 5 000 nœuds au plus en tout, 120 caractères au plus par
  chaîne ; le reste est résumé (« … 953 de plus (voir la vue Texte) ») et l'en-tête signale « affichage limité ».
- **JSON invalide** : message avec ligne et colonne quand le navigateur les donne, bouton « Corriger dans la vue
  Texte ».
- **Couleurs** : texte et fonds pris dans `style.css` (`--text`, `--bg`, `--bg2`), mode clair/sombre d'après
  `body.dark` ; couleurs de branches de markmap.

## Briques

- **markmap** 1.1.2 (`@markmap/view`, `@markmap/render`, `@markmap/core`, MIT). Les libellés sont des nœuds mdast en
  ligne (texte, gras, code) dessinés en SVG comme du texte, jamais comme du HTML : un JSON piégé ne peut rien
  exécuter (test dans `jsonTree.test.ts`). Tout est calculé dans le navigateur, aucun service tiers.
- La série 0.18 (`markmap-view`) est écartée : `markmap-common` y est marqué obsolète au profit de `@markmap/*` 1.x.

Écartés : jsoncrack-react (Apache-2.0, mais React, reaflow/reaviz, et lié au produit commercial ToDiagram) ; Vue Flow
+ elkjs reste la piste pour un vrai schéma éditable (cartes reliées par des flèches) si la carte ne suffit pas.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/services/jsonMap/jsonTree.ts` (+ test) | JSON → arbre markmap (libellés, limites, ids stables), lecture avec erreur positionnée, niveau de repli de départ |
| `src/components/jsonMap/JsonMapViewer.vue` | Vue Carte : barre d'outils, markmap, couleurs Synco, état d'erreur |
| `src/views/OrgSpace/components/popup/FileViewer.vue` | Bascule Carte / Texte pour les JSON ; pas de panneau latéral du code en vue Carte |
| `vite.config.ts`, `vite/excalidraw.ts` | markmap et ses dépendances hors du `vendor` chargé au démarrage (chunk `JsonMapViewer`, ~87 Ko, 31 Ko gzip) ; les modules d3 partagés avec Mermaid (tableau blanc) quittent aussi le démarrage |

## Pistes

- Recherche dans la carte (surligner et déplier jusqu'aux nœuds trouvés, `focusNode`).
- Clic sur un nœud → position dans la vue Texte.
- Export SVG/PNG (`toSVGString` de `@markmap/render`).
- YAML et XML avec la même vue.
