# Barres latérales des fichiers par type

## Objectif
Une seule barre latérale (`components/collab/SidePanel.vue`) pour tous les fichiers ouverts dans `FileViewer`, avec
des onglets propres au type de fichier ; « Présents » toujours en dernier. Un seul bouton de barre latérale dans
l'en-tête de la fenêtre ; « En direct · N » ouvre l'onglet Présents.

## Onglets
| Type | Onglets |
|---|---|
| Markdown (`DocInfoPanel`) | Plan · Statistiques · Présents |
| Tableau blanc (`BoardSidePanel`) | Cadres (cliquables, zoom sur le cadre) · Statistiques (éléments par type, mots, images, étendue) · Présents |
| PDF (`PdfSidePanel`, dans le contexte EmbedPDF) | Signets (si le PDF en a) · Annotations (fils, filtres auteur / à traiter / résolues, résoudre, aller à) · Signatures (signatures et verdicts, zones libres / réservées / signées, signer ici, demander) · Infos (pages, métadonnées, annotations, fichier) · Présents |
| Texte et code (`CodeSidePanel`) | Symboles (arbre syntaxique Lezer, si le langage en donne) · Infos (langage, lignes, mots, fins de ligne, indentation, taille) |

## Architecture
- `collab/SidePanel.vue` : en-tête d'onglets + emplacement nommé par onglet ; icônes seules au-delà de 3 onglets.
- `collab/PanelGroups.vue` + `collab/panelFormat.ts` : lignes « libellé → valeur », groupe « Fichier » commun.
- Tableau : `services/whiteboard/boardStats.ts` (pur, testé) ; la scène est relue à l'ouverture du panneau et
  au fil des changements (au plus toutes les 250 ms).
- PDF : plugins EmbedPDF `outline` et `metadata` ajoutés ; fils via `useCommentThreads`, résolution via
  `comments.setStatus(ref, 'completed' | 'none')`. Le bandeau des demandes de signature en attente reste au-dessus
  du PDF (verrou, copier le lien, annuler).
- Code : `components/codeEditor/codeOutline.ts` (symboles depuis l'arbre syntaxique, stats du texte, pur, testé).

## Sécurité
Tout est calculé sur l'appareil, sur le contenu déchiffré déjà en mémoire ; rien n'est envoyé au serveur.
Résoudre un fil n'est proposé que si le moteur le permet (`canSetStatus`), donc pas en lecture seule.
