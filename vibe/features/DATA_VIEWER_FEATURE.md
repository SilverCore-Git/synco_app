# Visionneuse de données (CSV, TSV, SQL, SQLite)

**Statut** : première version livrée le 2026-12-24 (lecture, filtres, requêtes). Pas de modification en tableau ni
de collaboration en direct pour l'instant.

## Objectif

Ouvrir dans la visionneuse de fichiers (`FileViewer`) les fichiers de données sous forme de tableau, avec des filtres,
un tri, un regroupement, une recherche et une console SQL, au même titre que les PDF (PdfEditor), le Markdown
(DocEditor) et le code (CodeEditor). Excel est hors périmètre.

| Format | Extensions | Affichage | Modification |
|---|---|---|---|
| CSV | `.csv` | Tableau par défaut, bascule « Texte » | En vue Texte (CodeEditor), enregistrement habituel |
| TSV | `.tsv`, `.tab` | Idem | Idem |
| Script SQL | `.sql` | Le script est exécuté dans une base en mémoire : une entrée par table créée | En vue Texte |
| SQLite | `.sqlite`, `.sqlite3`, `.db`, `.db3`, `.s3db`, `.sl3` | Tableau seulement (binaire) | Non |

## Briques (toutes libres, compatibles avec une application propriétaire)

- **Tabulator** 6.7.1 (MIT) : la grille. Seuls les modules utilisés sont enregistrés (filtre, format, tri,
  regroupement, déplacement et redimensionnement des colonnes, redimensionnement du tableau, info-bulles).
- **sql.js** 1.17.0 (MIT, SQLite compilé en WebAssembly) : la base en mémoire, dans un Web Worker.
- **PapaParse** 5.7.1 (MIT) : lecture des CSV et TSV (détection du séparateur), et copie en CSV.

Écartés : Handsontable (licence commerciale), AG Grid Enterprise, HyperFormula (GPLv3), FortuneSheet (inactif),
OnlyOffice et Collabora (AGPL, éditeurs côté serveur, incompatibles avec le chiffrement de bout en bout).
`@sqlite.org/sqlite-wasm` (version officielle) reste une option : sql.js a été préféré pour son ouverture directe
d'un fichier en mémoire (`new SQL.Database(octets)`) ; le moteur SQLite est le même.

## Architecture

```
FileViewer.vue
  ├─ dataFormatOf(nom) → csv | tsv | sql | sqlite | null   (services/dataViewer/dataFormats.ts)
  ├─ .sqlite : fetchDecryptedFile → octets → DataViewer
  └─ .csv/.tsv/.sql : texte déjà chargé pour CodeEditor → DataViewer (vue Tableau) ou CodeEditor (vue Texte)

components/dataViewer/DataViewer.vue      Interface : tables, barre d'outils, grille Tabulator, console SQL
services/dataViewer/dataViewerClient.ts   Requêtes au worker, délais, arrêt et réouverture
workers/dataViewer.worker.ts              sql.js + wasm (import ?url), une base par visionneuse
services/dataViewer/dataEngine.ts         Import CSV/TSV/SQL, lecture des tables, requêtes (testé avec bun)
services/dataViewer/dataFormats.ts        Formats, typage des colonnes, filtres d'en-tête, dialecte MySQL (testé)
```

- **Chargement paresseux** : `DataViewer` est un composant asynchrone ; Tabulator et PapaParse sont dans le chunk
  `vendor-data` (`vite.config.ts`), sql.js et son wasm (≈ 690 Ko, 340 Ko compressé) dans le worker. Rien n'est chargé
  au démarrage de l'application.
- **Limite** : 200 000 lignes envoyées à la grille par table ou résultat (`MAX_ROWS`). Au-delà, un avertissement
  invite à filtrer en SQL.
- **Délais** : 20 s pour une requête, 60 s pour lire une table, 120 s pour ouvrir le fichier. Au-delà, le worker est
  arrêté (seule façon d'interrompre SQLite) et la base est rouverte depuis la source.

### Typage des colonnes CSV

Une colonne est numérique si toutes ses valeurs non vides sont des nombres sans zéro en tête (codes postaux,
téléphones et identifiants restent du texte) et d'au plus 15 chiffres significatifs. Virgule ou point décimal.

### Scripts SQL d'autres bases

`adaptSqlDialect` retire ce que SQLite refuse dans un export MySQL (commentaires `/*! */`, `ENGINE=`, `AUTO_INCREMENT`,
`unsigned`, `LOCK TABLES`, `SET`, index secondaires `KEY`). Les instructions encore refusées sont sautées une à une
(jusqu'au « ; » de fin de ligne suivant) et comptées dans un avertissement. Les `COPY … FROM stdin` de pg_dump ne
sont pas pris en charge.

## Sécurité

- Le fichier est déchiffré côté client comme les autres ; ses octets ne vont qu'au worker, qui n'a ni réseau ni
  stockage. Rien n'est envoyé au serveur.
- Les requêtes SQL portent sur une copie en mémoire : le fichier n'est jamais réécrit depuis la vue Tableau.
- Les cellules sont posées en `textContent` (formateur Tabulator qui renvoie un élément) : aucun HTML venu du fichier
  n'est interprété. Les BLOB sont remplacés par « [BLOB n o] » dans le worker.
- Le CSP de l'application autorise déjà `'wasm-unsafe-eval'` et les workers `'self'`.
- Aucun contenu n'est journalisé (`console.error` ne reçoit que l'erreur de chargement du fichier).

## Suites possibles

1. Modifier les cellules d'un CSV en vue Tableau, avec collaboration Yjs (identifiants stables de ligne et de colonne).
2. Ouvrir les fichiers très volumineux page par page (requêtes `LIMIT/OFFSET` côté worker) au lieu de tout charger.
3. Exporter le résultat d'une requête en nouveau fichier CSV dans l'espace.
4. Tableaux de JSON (`.json` contenant un tableau d'objets) en vue Tableau.
