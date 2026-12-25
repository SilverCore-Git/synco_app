# Éditeur Office (Word, Excel, PowerPoint) — bêta

**Statut** : module d'organisation `office` livré le 2026-12-24 (API + paramètres). Éditeurs Word (`.docx`, le
2026-12-25) et Excel (`.xlsx`, le 2026-12-25) intégrés : édition, collaboration chiffrée, enregistrement
automatique, couleurs de Synco ; recette navigateur à faire. PowerPoint à venir. ODT : pas pris en charge
(ooxml le lit mais l'enregistre en .docx).

## Objectif

Ouvrir, modifier et **co-éditer en direct** les documents Office dans la visionneuse de fichiers (`FileViewer`), au même
titre que les PDF (PdfEditor), le Markdown (DocEditor), le code (CodeEditor) et les données (DataViewer), sans casser
le chiffrement de bout en bout : le serveur ne voit jamais le contenu d'un document.

| Phase | Format | Extensions | Affichage | Modification | Co-édition |
|---|---|---|---|---|---|
| 1 | Word | `.docx` (`.doc` converti à l'ouverture, avec pertes) | Oui | Oui | Oui |
| 2 | Excel | `.xlsx` | Oui | Oui | Oui (guide amont à lire) |
| 3 | PowerPoint | `.pptx` | Oui, et présentation | Plus tard | Plus tard (pas encore stable en amont) |

## Brique retenue : ooxml (Apache-2.0)

Projet [ChristopherVR/ooxml](https://github.com/ChristopherVR/ooxml) : paquets `ooxml-core`, `ooxml-ui`, `docx-core`,
`docx-vue-viewer` (composant Vue 3 `WordEditor`), puis `xlsx-vue-viewer` et `pptx-vue-viewer`.

- Licence Apache-2.0, sans offre payante : intégrable dans Synco, qui est propriétaire.
- Collaboration Yjs (`y-prosemirror`) sur un **transport fourni par l'hôte** (`transportProvider({ transport })`) :
  on y branche le relais chiffré `board:<fileId>`, comme pour le Markdown et le PDF.
- Synchronisé : texte et mise en forme, suivi des modifications, commentaires et réponses, images, listes ; en-têtes,
  pieds de page et mise en page une entrée à la fois.
- Non synchronisé à ce jour : styles modifiés en même temps, commandes de tableau autres que « ajouter une ligne »,
  même en-tête modifié par deux personnes en même temps. Pagination approximative, pas d'écriture de droite à gauche.

**Écartés** : OnlyOffice, Euro-Office, CryptPad, SuperDoc (AGPL : incompatibles avec une intégration directe dans une
application propriétaire) ; Collabora Online et OnlyOffice Document Server (éditeurs côté serveur : lisent les
documents en clair) ; eigenpal `@docx-editor.dev` (collaboration, commentaires et export PDF dans une offre Pro
payante ; ne jamais installer ni lire `@docx-editor.dev/pro`) ; Univer (collaboration et import .docx fermés).

## Copie privée `SilverCore-Git/synco_ooxml`

GitHub n'autorise pas un fork privé d'un dépôt public : on utilise une **copie privée indépendante** du dépôt amont.

- Branche `upstream` : miroir fidèle de `ChristopherVR/ooxml`, on n'y écrit jamais.
- Branche `synco` : `upstream` + nos modifications. C'est la seule qu'on compile.
- Tags `synco-v<version amont>-<n>`, par exemple `synco-v3.3.0-1`.
- L'intégration continue de la copie compile les paquets utilisés et joint leurs `.tgz` à une release GitHub.
  synco_app les référence par URL, avec leur empreinte dans `bun.lock`. Pas d'archive dans le dépôt synco_app
  (`ooxml-core` pèse 237 Mo décompressé).

### Mise à jour depuis l'amont (règle des 15 jours)

1. Choisir une version amont **publiée depuis au moins 15 jours** (règle propre à ooxml ; les autres dépendances
   restent à 7 jours, y compris celles qu'ooxml ajoute).
2. Mettre `upstream` à jour, fusionner dans `synco`.
3. Relire l'écart, en priorité : nouvelles dépendances, workflows, lecture des fichiers (`opc`, `xml`, parties
   OOXML), collaboration (`room`, étapes reçues des autres).
4. Faire passer : leurs tests, dont le corpus de sécurité (`src/core/test-support/security-corpus/`), notre corpus de
   documents réels, le test de co-édition à deux navigateurs.
5. Taguer, publier la release, mettre à jour synco_app.

- **Exception** : un correctif de sécurité amont peut être pris avant 15 jours, après relecture du changement.
  L'amont ne corrige que la dernière version : pas de branche de maintenance sur laquelle attendre.
- **Version majeure** (ex. 2 → 3 le 2026-12-23) : relecture dédiée, jamais en même temps qu'autre chose.
- Rythme : une mise à jour planifiée par mois, pas de mise à jour automatique.

### Nos modifications

- Marquer chaque fichier modifié (Apache-2.0 §4), garder `LICENSE`, `NOTICE` et `THIRD-PARTY-LICENSES`.
- Ce qui est propre à Synco reste dans synco_app (composant d'enveloppe), pas dans la copie, autant que possible.
- Ce qui sert à tous (correctifs, exemple de transport chiffré) est proposé à l'amont, pour limiter l'écart.

## Module d'organisation `office` (bêta)

Même mécanisme que Tableau blanc, Tâches et Agenda : **disponible** si l'administrateur l'a mis dans `features`,
**actif** si l'organisation l'a allumé dans `activeModules`. Désactivable à tout moment dans Paramètres › Modules.

- Badge **« Bêta »** sur la ligne du module et dans l'en-tête de l'éditeur, avec : « Fonctionnalité en bêta : gardez
  une copie de vos documents importants. »
- Dépend du module Fichiers : sans `files`, `office` est forcé à `false` (comme les autres dépendances côté serveur).
- **Module éteint** : les documents Office redeviennent de simples fichiers à télécharger. Rien n'est supprimé :
  « Retirer de l'organisation » ne purge aucune donnée (les fichiers appartiennent au module Fichiers).
- Activation par format possible ensuite (`activeModules.office` → `{ docx, xlsx, pptx }`) quand Excel et
  PowerPoint arriveront.
- Un lien « Signaler un problème de rendu » dans l'éditeur, vers le support Synco.

Fait (2026-12-24) : API `middleware/officeModule.ts` (`isOfficeModuleOn`, `clampOfficeModule`, tests), création
d'organisation, `orgService.ts`, `admin.ts`, script `office-module-backfill.ts` ; app `var.ts` (`officeEnabled`),
`orgModules.ts` (badge Bêta, `requires: 'files'`), `ModulesSettings.vue`, `GeneralSettings.vue`, `settingsSearch.ts`,
`OrgsQuota.vue`. Pas fait : outil Synco AI de configuration (il ne gère pas non plus `whiteboard`), et
`FileViewer.vue` (avec l'éditeur).

Fichiers prévus à l'origine (sur le modèle de `whiteboard`) :

- API : `routes/orgs.ts` (`ORG_MODULES`), `services/orgService.ts` et `routes/admin.ts` (forçage à `false` si absent
  de `features`), `services/orgModuleEvents.ts`, outils Synco AI de configuration (`services/ai/tools/orgConfig.ts`).
- App : `assets/var.ts` (`isOfficeModuleOn`, `officeEnabled`), `settings/orgModules.ts`, `settings/settings.ts`,
  `settings/settingsSearch.ts`, `settings/setup/setupModel.ts`, `ModulesSettings.vue`, `admin/OrgsQuota.vue`,
  `composables/useSettingsAccess.ts`, `FileViewer.vue`.

## Architecture

```
FileViewer.vue
  └─ officeKind : .docx → Word, .xlsx → Excel, si le module office est actif (officeEnabled)
     (.docm/.xlsm exclus : l'éditeur ne garde pas leurs macros)
       └─ fetchDecryptedFile → octets → OfficeEditor

components/officeEditor/OfficeEditor.vue      Seul composant qui affiche ooxml (WordEditor). Statut, enregistrement
                                              automatique (élu), conflits, départ (leave).
services/officeEditor/docSessionProvider.ts   useDocSession (salle board:<fileId>, boardCrypto, docSync) présenté
                                              comme SyncProvider de createCollabSession (ooxml-core/collab).
```

- Collaboration : le poste qui part du fichier (personne d'autre n'écrit) initialise la salle
  (`startYjsCollaboration(…, { initializeIfEmpty: true })`) ; les suivants reprennent l'état d'un écrivain
  présent. Lignée tirée au hasard par l'initiateur ; deux initiateurs simultanés divergent → rechargement.
- Présence : `sanitizeAwareness(…, withPresence)` reconstruit le champ `presence` d'ooxml depuis l'expéditeur
  authentifié par le serveur ; seuls `user`, `cursor` et `presence` passent.
- Enregistré : annonce `empreinte du vecteur d'état Yjs:blobId` ; les autres postes se marquent propres et
  attendent ce blobId au prochain enregistrement (passage de relais de l'enregistreur sans faux conflit).
- Récupération automatique d'ooxml neutralisée (stockage `readRecovery`/`writeRecovery` vides) : sinon, une fois
  activée par l'utilisateur, une copie en clair du document irait dans IndexedDB.
- Excel : le modèle fusionne, l'éditeur amorce lui-même une salle vide (`startCollaboration({ session })`).
  Sa présence porte la sélection (`sheet`, `range`, `joined`) : validée par `sanitizeXlsxPresence` à la
  réception, identité imposée par l'expéditeur.
- Macros (VBA) : `disable-macros` posé sur l'élément avant tout chargement ; jamais exécutées.
- Couleurs : `themeColors` reliés aux variables de `style.css` (`var(--bg)`…), icônes du ruban via
  `--office-accent` / `--office-info` ; suivent palette et thème sans recréer l'éditeur.
- Versions (règle des 15 jours) : docx-vue-viewer 2.4.1, xlsx-vue-viewer 2.3.1, ooxml-core 2.14.1,
  ooxml-ui 2.13.1, docx-core 2.2.0, @christophervr/xlsx-core 2.1.0 (attention : `xlsx-core` sans portée est
  un autre paquet).
- Fichier › Ouvrir et Partager retirés (`customization.capabilities`) : Synco gère fichiers et droits.
- Enregistrement : export `.docx` par l'éditeur → chiffrement → nouvelle version du fichier, comme DocEditor.
- Une seule copie de `yjs`, `y-prosemirror` et `prosemirror-*` dans le bundle (`overrides`) : Synco utilise déjà
  `yjs` 13.6.33 et `@tiptap/y-tiptap`. Deux copies de Yjs cassent la collaboration. Vérifié à la compilation.
- Chargement à la demande (`defineAsyncComponent`) ; plafond de taille du bundle vérifié en intégration continue.

## Garde-fous de sécurité

- **Fichier ouvert = entrée hostile** : taille maximale avant ouverture, lecture dans un Web Worker si la
  bibliothèque le permet, CSP stricte (pas d'`eval`, aucun appel réseau sortant), liens ouverts par le mécanisme sûr
  de Synco, macros et objets intégrés jamais exécutés.
- **Mises à jour reçues des autres = entrée hostile** : le chiffrement protège le trajet, pas contre un participant
  malveillant. Limites de taille (le relais accepte ~190 Kio chiffrés par message). Un membre en lecture seule ne
  peut pas envoyer de modifications : contrôle côté serveur sur le relais (les rôles d'ooxml sont indicatifs).
- **Audit** : pas d'audit externe publié pour ooxml (seulement leur outillage : CodeQL, corpus de 90 cas de
  sécurité, `bun audit`, provenance npm). Ajouter ce module au prochain pentest Synco (`audits/`), avec un .docx
  piégé comme surface d'attaque principale.
- **Licences** : NOTICE Apache et licences tierces (`mtx-decompressor` MPL-2.0, `emf-converter`, `opentype.js`,
  `lit`, etc.) dans les mentions légales.

## Continuité

- Surveiller l'amont (versions, avis de sécurité). Un mainteneur principal (~85 % des commits) : si plus rien ne
  bouge pendant 3 mois, la copie `synco_ooxml` devient la référence et on la maintient nous-mêmes.
- Composant d'enveloppe unique : la bibliothèque reste remplaçable.

## Recette du prototype (phase 1, Word)

1. Deux navigateurs co-éditent un vrai `.docx` : texte, mise en forme, curseurs.
2. Les commentaires et le suivi des modifications passent de l'un à l'autre.
3. Le fichier enregistré s'ouvre correctement dans Word et LibreOffice.
4. Le serveur ne relaie que des messages chiffrés (vérification sur le relais).
5. Module éteint : le fichier redevient téléchargeable, rien n'est perdu.

## Questions ouvertes

- ~~Module allumé ou éteint par défaut ?~~ Tranché : disponible (`features`) mais éteint (`activeModules.office =
  false`) à la création ; organisations existantes : `bun run office:module-backfill --apply` (synco_api).
- Guide de collaboration Excel (`docs/xlsx/collaboration.md`) à lire avant la phase 2.
- Taille réelle d'ooxml dans le bundle et possibilité de lire les fichiers dans un Web Worker.
