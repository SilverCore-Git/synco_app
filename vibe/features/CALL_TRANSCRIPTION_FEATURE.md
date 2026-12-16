# Transcription des appels — conception

> Conception L18 (2026-12-08), sortie de la refonte Synco AI (PC163), puis reprise et tranchée le
> 2026-12-15 avec l'utilisateur (porte G). Document de conception : aucun code.
> Branches : `feat/call-transcription` dans `synco_app` et `synco_api` (worktrees dans
> `~/.cache/synco-worktrees/`).
> Sources : code de `synco_app` et `synco_api` lu le 2026-12-08 et le 2026-12-15 ; recherches web citées
> au §10 avec leur date.

## 0. Résumé des décisions (2026-12-15)

| # | Sujet | Décision |
|---|---|---|
| G1 | Architecture | **Chacun transcrit sa propre voix, sur son appareil** (option A). Pas de bot du runtime (option B abandonnée). |
| G2 | Repli cloud | **Aucun.** Local seulement. Un appareil trop lent ne transcrit pas, et sa voix est marquée « non transcrite ». |
| G3 | Consentement | **Accord explicite de chacun** : carte Accepter / Refuser, rien n'est transcrit tant que la personne n'a pas répondu. Bandeau visible par tous. |
| G4 | Démarrage | Nouvelle politique d'org **`call_transcription`** (tous / personne / liste), **ouverte par défaut** (décision du 2026-12-16 : le chiffrement de bout en bout est préservé et chacun donne son accord). |
| G5 | Temps réel | La transcription s'affiche **en direct** dans le salon vocal : **brouillon en gris** pendant que la personne parle (toutes les ~2 s), puis **phrase définitive**. |
| G6 | Interface | **Panneau latéral droit**, repliable (feuille du bas sur mobile) ; pastille « transcrit » sur les tuiles. |
| G7 | Stockage | Un **dossier** par appel transcrit, dans `Transcriptions d'appels / <salon>` des fichiers de l'espace. |
| G8 | Nom du dossier | Complet : `Transcription de l'appel — <salon> — <date>, <début> → <fin> (<durée>)`. |
| G9 | Contenu | Un fichier **d'informations de l'appel** + une **transcription fusionnée** + **un fichier par personne transcrite**. Format **Markdown**. |
| G10 | Droits | **Lecture et écriture pour les seules personnes présentes dans l'appel** pendant la transcription, y compris celles qui ont refusé d'être transcrites. |
| G11 | Chiffrement | Droits du dossier (contrôle serveur) **et** fichiers chiffrés sous la **clé du salon** (`ThreadKey`) : même un serveur qui triche ne donne le contenu qu'aux membres du salon. |
| G12 | Durée | **Sans expiration** : le dossier reste jusqu'à ce qu'un participant le supprime (ou que le salon soit supprimé, §4.9). |
| G13 | Effacement de sa voix | Supprimer son fichier personnel **ne modifie pas** la transcription fusionnée. |

Ce qui ne change pas par rapport à L18 : la dérivation de clé `TrK`, l'AAD des segments, les gardes de
rotation, l'exclusion des salons sans clé, des invités, des réunions privées et des appels de MP.

## 1. État actuel (vérifié dans le code)

| Élément | Constat | Où |
|---|---|---|
| Clé média des appels de salon | `HKDF-SHA256(ThreadKey_v, sel 0³², info "synco-livekit-media-v1:<threadId>")`, **une clé partagée** posée par `ExternalE2EEKeyProvider.setKey` ; échec fermé si la clé manque | `src/composables/useLiveKit.ts` (`deriveMediaKey`, `connectToRoom`) |
| Option E2EE de LiveKit | L'app passe l'option **dépréciée `e2ee`** à `new Room` (`livekit-client` 2.18.1). Avec elle, les **messages de données ne sont pas chiffrés** ; seule l'option `encryption` les chiffre [L6] | `useLiveKit.ts` l. 305-308 |
| Clé servie avec le jeton | `e2eeKey`, `e2eeKeyVersion`, enveloppe FC4 ; `e2eeRequired` dès qu'un membre a une `ThreadKey` | `synco_api/src/routes/LiveKit.ts` |
| Rotation (L21) | Ouvrir un appel chiffré est une **écriture** (`guardThreadWrite`) ; un appel en cours garde sa clé média jusqu'à la fin ; le membre retiré est sorti de la salle (PC120) | `routes/LiveKit.ts` ; `synco_ai_runtime/docs/plan/14-rotation-des-cles.md` §4.2 |
| Vue du salon vocal | Grille de tuiles (ou une tuile en focus + grille), badge E2EE en haut à gauche ; **aucune zone de texte** | `src/views/OrgSpace/views/VoiceThreadView.vue` |
| Appels invités | L'invité n'a pas de `ThreadKey` : un salon chiffré le refuse ; un salon sans clé se rejoint en clair applicatif | `src/views/GuestVoiceView.vue` |
| Réunions privées / MP | P2P, texte et fichiers seulement (réunions privées) ; appels de MP par `useSecurePeer.ts`, hors LiveKit | — |
| Reconnaissance vocale existante | `STTService.ts` + `workers/stt.worker.ts` : `@xenova/transformers` 2.x, `whisper-tiny`. **Branché nulle part** (code mort) | `src/services/STTService.ts` |
| Dossiers et droits | `Folder` (arborescence `parentId`, `workspaceId`) ; droits par rôle **ou par utilisateur** : `FolderPermission { folderId, roleId?, userId?, permission, value: ALLOW/DENY/INHERIT }`, priorité sur l'espace ; `FilePermission` au-dessus | `synco_api/prisma/schema.prisma` (`Folder`, `FolderPermission`) ; `services/filesService.ts` |
| Clé d'un fichier | DEK par fichier (format v3 par morceaux), emballée par une **KEK selon le contexte** : espace → clé d'espace ; DM → clé de conversation ; **salon → `ThreadKey`** (avec la chaîne des versions de rotation) ; ticket → clé du canal. **`workspaceId` passe avant `threadId`** dans la résolution | `src/assets/utils/fileKeys.ts` (`resolveFileKek`, `resolveFileKekAtVersion`) ; `downloadFile.ts` (`fileKekOf`) |
| Scellement par utilisateur | Seulement en RSA-OAEP (mémoire de l'agent, tableaux perso) ; **aucune clé ML-KEM par utilisateur** | `src/services/whiteboard/personalBoardCrypto.ts` |
| Politique d'org | `runtime_transcription` réservée (PC42) | `synco_api/src/services/aiRuntime/featurePolicyContract.ts` |

## 2. Contraintes

1. **E2EE** : ni le serveur LiveKit ni `synco_api` n'obtiennent jamais l'audio ni le texte en clair.
2. **Rotation (L21, PC113, PC114, PC120)** : toute écriture sous la clé du salon est gardée comme un message.
3. **RGPD** : aucun audio stocké, nulle part ; consentement de chaque orateur ; rien d'indexé côté serveur.
4. **Orgs de 1 000 membres et plus** : aucune ligne par membre de l'org. Tout est borné par appel.
5. **Politiques nouvelles fermées par défaut (PC146)**, sauf `call_transcription`, ouverte par décision du 2026-12-16.
6. **Crypto post-quantique pour le neuf** : AES-256-GCM, HKDF-SHA-256 ; aucun RSA/ECDH ajouté.
7. **Aucune fenêtre native** (`alert`, `confirm`) ; style visuel copié des composants voisins.

## 3. Vue d'ensemble

```
                    appareil de chaque participant qui a accepté
micro local ─► VAD (Silero) ─► Whisper local (WebGPU, sinon WASM, dans un Worker)
                                  │
              ┌───────────────────┴─────────────────────────┐
         brouillon (~2 s)                          phrase définitive
              │ chiffré sous TrK                           │ chiffrée sous TrK
              ▼                                            ├──────────────► POST segment (API, table temporaire)
   canal de données LiveKit ◄─────────────────────────────┘
   (sujet « synco-transcript »)
              │
              ▼
   panneau latéral de tous les participants (déchiffrent avec TrK)

fin de l'appel : un appareil « finaliseur » relit les segments, écrit le dossier
(infos + fusionnée + un fichier par personne, chiffrés sous ThreadKey), puis l'API purge les segments.
```

## 4. Conception

### 4.1 Démarrage et état

- Bouton « Transcrire l'appel » dans les contrôles d'appel, visible si la politique `call_transcription`
  autorise l'utilisateur **et** si le salon est chiffré (`ThreadKey`). Sinon, le bouton n'apparaît pas.
- `POST /api/orgs/:orgId/threads/:threadId/call-transcriptions` → crée un `CallTranscript` actif (un seul
  actif par salon : `409 transcription_active` sinon). Gardé par `guardThreadWrite`.
- L'état fait foi côté API. Il est :
  - renvoyé avec le jeton LiveKit (`transcription: { transcriptId, startedBy, startedAt } | null`), pour
    qu'un arrivant le voie **avant** que son micro soit capté ;
  - diffusé par socket `voc:transcription` (démarrage, arrêt, accords et refus) aux participants de la salle.
- Arrêt : celui qui a démarré, ou un gestionnaire du salon (`POST …/:transcriptId/stop`). Arrêt automatique
  à la fin de l'appel (dernier participant parti) ou après 4 h.

### 4.2 Consentement (G3)

- À chaque participant (y compris l'auteur du démarrage), une carte « Transcrire ma voix ? » avec Accepter et
  Refuser, sans choix par défaut. Tant qu'il n'a pas répondu, **son appareil ne transcrit pas**.
- Il peut changer d'avis à tout moment depuis le panneau (« Arrêter de transcrire ma voix » / « Reprendre »).
- La réponse est enregistrée côté API (`POST …/:transcriptId/consent { accepted }`), seulement pour
  l'affichage et le fichier d'informations. **La garantie vient de l'appareil** : un appareil qui n'a pas
  l'accord ne lance pas le moteur.
- L'API refuse un segment d'un orateur qui n'a pas accepté (`403 consent_required`), en défense en
  profondeur.
- Le consentement vaut pour cet appel seulement.

### 4.3 Moteur local (G1, G2)

- **`@huggingface/transformers` v4.3.x** (version épinglée, publiée depuis au moins 7 jours), Whisper,
  dans un Web Worker : `device: 'webgpu'` si l'adaptateur existe (`powerPreference: 'high-performance'`),
  sinon WASM [W1].
  - WebGPU : `whisper-small` (ou `large-v3-turbo` quantifié si la mesure le permet).
  - WASM : `whisper-base`. C'est le cas de **Firefox Linux stable**, toujours sans WebGPU par défaut en
    novembre 2026 [W3].
  - **Fuite mémoire GPU connue** de Whisper en WebGPU (≈ 650 Mo par morceau de 30 s, #1739 [W7]) : vérifier
    la version retenue ; sinon recréer le pipeline périodiquement ou rester en WASM. **Bloquant à lever en
    L19b.**
  - Une session WebGPU refusée empoisonne le worker [W7] : le repli WASM se fait dans un **nouveau** worker.
- Le code mort `STTService.ts` et `stt.worker.ts` est remplacé, et `@xenova/transformers` retiré.
- **VAD obligatoire** : `@ricky0123/vad-web` (Silero, ≈ 2 Mo, version épinglée ≥ 7 jours) [V1]. Sans parole,
  rien n'est envoyé au modèle (principal remède aux hallucinations de Whisper sur le silence [W6]).
- **Brouillons (G5)** : pendant un tour de parole, toutes les ~2 s, le moteur retranscrit la fenêtre en cours
  (≤ 30 s) et produit un brouillon. À la fin du tour (fin de parole détectée par la VAD, ou 30 s), il produit
  la phrase définitive.
  - Si l'appareil est trop lent pour tenir les brouillons (facteur temps réel mesuré), il passe
    automatiquement en **phrases définitives seules**.
- **Test de capacité** au premier usage (10 s d'audio, résultat gardé localement par appareil). Sous le
  seuil, même pour les phrases seules : « Votre appareil ne peut pas transcrire votre voix ». La tuile et
  le fichier d'informations indiquent alors « non transcrit (appareil) ». **Pas de repli cloud** (G2).
- Langue : réglage « Langue de ma voix » (défaut : langue de l'app). Chaque appareil transcrit sa langue.
- Le modèle (≈ 75 à 250 Mo) se télécharge **à la première acceptation**, avec une progression visible ;
  jamais au lancement de l'app.
- Le moteur lit la **piste micro locale** (`MediaStreamTrack` du `localParticipant`), en clair sur
  l'appareil, avec l'annulation d'écho du navigateur. Micro coupé = rien à transcrire.
- Mobile (Capacitor) et desktop (Tauri) : même moteur dans la WebView ; support WebGPU des WebView à mesurer
  en recette. Moteur natif hors périmètre.

### 4.4 Clés et formats

- **Clé de transcription en direct** :
  `TrK_v = HKDF-SHA256(ThreadKey_v, sel 0³², info "synco-call-transcript-v1:<threadId>:<transcriptId>")`.
  Distincte de la clé de messages et de la clé média (pas de réutilisation entre protocoles, audit FC3 §4).
- **Message chiffré** (brouillon ou définitif) : AES-256-GCM, IV aléatoire de 12 octets, format `gcm1`.
  - AAD = `synco-call-transcript-v1:<orgId>:<threadId>:<transcriptId>:<kind>:<seq>:<speakerUserId>:<keyVersion>`,
    avec `kind` = `draft` ou `final`.
  - Clair en JCS : `{ v: 1, text, lang, startMs, endMs }`, plafonné à 4 Kio. `startMs`/`endMs` relatifs à
    `startedAt` du `CallTranscript`.
- **Canal de données** : `room.localParticipant.sendText(chiffré, { topic: "synco-transcript" })`.
  - On chiffre **nous-mêmes** sous `TrK`, sans dépendre de l'option LiveKit : avec l'option `e2ee` actuelle
    les données passent en clair au serveur LiveKit [L6]. Passer à `encryption` est souhaitable (lot LiveKit
    séparé), mais ne lierait pas l'orateur.
  - Le récepteur vérifie que `speakerUserId` de l'AAD est bien l'identité LiveKit de l'émetteur ; sinon il
    ignore le message.
- **Phrases définitives** : envoyées par le canal (affichage immédiat) **et** par
  `POST …/:transcriptId/segments` (table temporaire, §4.6), pour les arrivants en cours d'appel et la
  finalisation. L'API impose `speakerUserId = utilisateur authentifié`.
- **Brouillons** : canal de données seulement, **jamais stockés**.
- **Fichiers du dossier** : chiffrement de fichier habituel (DEK par fichier, format v3), DEK emballée par la
  **`ThreadKey` courante** du salon (G11).
  - Le fichier porte **à la fois** `workspaceId` (rangement dans l'espace) et `threadId` (clé). Il faut
    changer la résolution de `fileKeys.ts`/`fileKekOf` : **`threadId` l'emporte quand il est présent**.
    L'API doit renvoyer `threadId` dans les métadonnées du fichier et vérifier que la `keyVersion` est celle
    du salon.
- Vecteurs de test générés depuis le TS : `tests/vectors/call-transcript.json` (dérivation, AAD, brouillon,
  définitif).

### 4.5 Interface (G5, G6)

Composants copiés des voisins (style expressif existant, icônes Bootstrap) ; aucune fenêtre native.

- **Bandeau** en haut de la scène : point rouge animé, « Transcription en cours — démarrée par X », bouton
  « Arrêter » pour qui en a le droit.
- **Carte d'accord** (§4.2), au-dessus de la scène, impossible à ignorer.
- **Tuiles** : pastille « transcrit » (accepté et appareil capable), « refusé », « en attente », « non
  transcrit (appareil) ».
- **Panneau latéral droit** (`CallTranscriptPanel.vue`), repliable, ouvert par défaut quand la transcription
  démarre ; sur mobile, feuille qui monte du bas.
  - Onglet **Direct** : fil chronologique (avatar, nom, heure, texte). Le brouillon d'une personne s'affiche
    en gris et en italique, à sa place, puis est remplacé par la phrase définitive. Défilement automatique,
    suspendu si l'utilisateur remonte (bouton « Revenir au direct »).
  - Les arrivants chargent l'historique par `GET …/segments` (paginé par 500), puis suivent le direct.
  - Mention « Y n'a pas souhaité être transcrit », « Z : voix non transcrite (appareil) ».
  - Onglet **Précédentes** : liste des dossiers de transcription de ce salon auxquels l'utilisateur a droit
    (ouvre le dossier dans les fichiers).
  - Bouton « Résumer et extraire les tâches » sur une transcription terminée (§4.10).
- Contrôles d'appel : bouton « Transcrire l'appel » (§4.1) et bouton d'ouverture du panneau.

### 4.6 Données côté API (L19a)

Modèles Prisma (`prisma db push`, lancé par l'utilisateur) :

- `CallTranscript` : `id`, `orgId`, `threadId`, `livekitRoom`, `startedBy`, `startedAt`, `endedAt?`,
  `status` (`active` | `finalizing` | `done`), `folderId?`, `finalizerUserId?`, `finalizerLeaseUntil?`,
  `segmentCount`.
- `CallTranscriptParticipant` : `transcriptId`, `userId`, `firstJoinedAt`, `lastLeftAt?`,
  `consent` (`pending` | `accepted` | `refused`), `deviceUnable` (bool). Unicité `(transcriptId, userId)`.
  Au plus 200 par transcription. Alimenté par la route du jeton LiveKit (présence pendant une transcription
  active) et par les signaux du client (arrivée, départ).
- `CallTranscriptSegment` (temporaire) : `transcriptId`, `seq`, `speakerUserId`, `keyVersion`,
  `ciphertext` (≤ 6 Kio), `createdAt` ; unicité `(transcriptId, speakerUserId, seq)` ; au plus 20 000 par
  transcription. Lecture : participants seulement.
- Aucune ligne par membre de l'org ; tout est borné par appel.

### 4.7 Fin d'appel et dossier (G7 à G10)

**Finalisation.**
- À l'arrêt, l'API passe la transcription en `finalizing` et confie un **bail de finalisation** (5 min,
  renouvelable) à un appareil participant encore connecté : l'auteur du démarrage s'il est là, sinon le
  dernier participant présent ayant la `ThreadKey`. Si personne n'est connecté, le bail revient au premier
  participant qui rouvre le salon.
- Le finaliseur relit tous les segments (`GET …/segments`), les déchiffre avec `TrK`, puis :
  1. crée (si besoin) `Transcriptions d'appels` puis `<salon>` dans les fichiers de l'espace du salon ;
  2. crée le dossier de l'appel, nommé
     `Transcription de l'appel — <salon> — 15-12-2026, 10h42 → 11h17 (35 min)` (l'API refuse `/` et `:` dans un
     nom de dossier ; le nom du salon est nettoyé de même) ;
  3. y dépose, chiffrés sous la `ThreadKey` :
     - `Informations de l'appel.md`
     - `Transcription complète.md`
     - `Transcription — <Nom>.md`, un par personne transcrite ;
  4. appelle `POST …/:transcriptId/finalize { folderId }`.
- L'API vérifie que le dossier contient bien ces fichiers, pose les droits (ci-dessous), passe la
  transcription en `done`, puis **supprime les segments temporaires**.
- Segments jamais finalisés (aucun participant ne revient) : purge des segments après **30 jours**, avec un
  marqueur « transcription perdue » dans l'onglet Précédentes. *(Validé par l'utilisateur le 2026-12-16.)*

**Droits du dossier (G10).**
- `FolderPermission` posée **par l'API**, pas par le client : pour chaque `CallTranscriptParticipant`,
  `userId` + lecture et écriture `ALLOW` ; pour tous les rôles de l'espace, `DENY`. Clés exactes du
  `PERMISSION_REGISTRY` à vérifier dans `filesService.ts` en L19a.
- Participants = **toutes les personnes présentes pendant la transcription**, qu'elles aient accepté,
  refusé ou pas répondu.
- Un membre du salon qui n'était pas dans l'appel ne voit pas le dossier (droits), et un serveur qui
  tricherait ne le donnerait qu'aux membres du salon (clé, G11). Un non-membre du salon ne peut rien
  déchiffrer.
- Le nom du dossier est un champ `@encrypted` côté serveur (comme tous les noms de dossier), pas E2EE :
  le serveur voit le nom du salon et les horaires. Les fichiers, eux, sont E2EE.
- Les dossiers parents `Transcriptions d'appels` et `<salon>` gardent les droits ordinaires de l'espace.

**Fichiers Markdown (G9).** Chacun commence par un en-tête YAML que l'app relit pour un affichage riche
(`synco: call-transcript`, `v: 1`, `transcriptId`, `kind: info | merged | speaker`).

`Informations de l'appel.md` :
- salon, espace, date ; début, fin, durée ;
- démarrée par ; arrêtée par (ou « fin de l'appel ») ;
- participants : nom, arrivée, départ, statut (transcrit / a refusé / pas de réponse / appareil incapable) ;
- langues, moteur et modèle utilisés par chacun (ex. « Whisper base, WASM ») ;
- nombre de répliques ; trous éventuels (rotation, coupure).

`Transcription complète.md` : `**[10:42:13] Marie Dupont** : On valide le budget ?`, une réplique par
paragraphe, ordre chronologique (`startMs`, puis orateur, puis `seq`).

`Transcription — Marie Dupont.md` : mêmes lignes, filtrées sur l'orateur.

### 4.8 Durée et effacement (G12, G13)

- **Aucune expiration automatique** du dossier. Il reste jusqu'à suppression par un participant (droit
  d'écriture), ou suppression du salon (§4.9).
- Supprimer son fichier personnel **ne touche pas** la transcription fusionnée (G13). L'interface le dit au
  moment de la suppression : « Vos répliques restent dans la transcription complète. »
- Un participant peut supprimer le dossier entier.
- Départ de l'org : règle des fichiers (C2).
- **Point RGPD à signaler** : pas de durée de conservation bornée. La durée est « jusqu'à suppression par
  un participant ou du salon » ; c'est à inscrire tel quel au registre (C2) et dans la politique de
  confidentialité.

### 4.9 Rotation, suppression du salon, cas particuliers

- **Rotation (L21)** : démarrer, écrire un segment, finaliser sont des écritures gardées
  (`guardThreadWrite`, `409 key_rotation_required` / `key_rotated`).
  - Retrait d'un membre en cours d'appel : il est sorti de la salle (PC120). Les appareils restants
    renouvellent la clé (bail PC113) et chiffrent les segments suivants sous `TrK_{n+1}`. Pendant le
    renouvellement, les segments attendent en mémoire (5 min au plus), puis un marqueur « trou » est inséré.
  - Le membre retiré reste dans la liste des participants pour ce qui précède son départ, mais il ne
    peut plus déchiffrer les fichiers (écrits sous la version courante, après rotation). Il perd aussi le
    droit sur le dossier (l'API retire sa `FolderPermission`).
  - Les fichiers déjà écrits suivent la chaîne des versions de la `ThreadKey` comme les autres fichiers de
    salon.
- **Suppression du salon** : sans `ThreadKey`, les fichiers deviennent illisibles. Le dossier de
  transcription est supprimé avec le salon (et l'interface de suppression du salon le signale).
- **Salons sans `ThreadKey`** : pas de transcription.
- **Invités** : n'entrent que dans un salon sans clé, donc jamais dans un appel transcrit.
- **Réunions privées** (pas d'audio) et **appels de MP** : hors périmètre.
- **Salle de réunion avec un seul micro** : une seule étiquette d'orateur (limite documentée).
- **Écho sans casque** : doublon possible (voix de B captée par le micro de A), à mesurer en recette.

### 4.10 Lien avec Synco AI

- `Transcription complète.md` est un fichier de salon ordinaire : il s'attache comme **ressource** à une
  conversation (« Joindre », `@`), avec les droits actuels de l'utilisateur (le dossier n'est visible que
  des participants).
- Bouton **« Résumer et extraire les tâches »** (panneau, onglet Précédentes, et carte du fichier) : ouvre
  une conversation avec le fichier attaché et une consigne prête. Les tâches passent par les outils
  existants avec la carte de plan habituelle : aucune création silencieuse.
- Le type de ressource réservé `call_transcript` (15 §3.1) n'est plus nécessaire : c'est un fichier.
  À vérifier en L19b : un fichier de salon placé dans un dossier d'espace est bien lisible par le chemin
  des ressources (local, `server`, et runtime avec la `ThreadKey` déléguée).

### 4.11 Politique et réglages

- Politique **`call_transcription`** (`all` / `none` / `list`, défaut `all`) dans `ACTIVE_FEATURES` et
  `SECURITY_SCREEN_FEATURES` ; réglable par Synco AI dans la conversation (PC147) avec validation (PC149).
- `runtime_transcription` reste réservée et sans usage (option B abandonnée).
- Pas de réglage de moteur ni de durée côté org.
- Réglage personnel : « Langue de ma voix ».

## 5. Option B (abandonnée)

Le bot du runtime qui rejoint l'appel n'est pas retenu (G1). La conception de L18 (processus `call-worker`,
profil réseau dédié, SDK LiveKit Rust) reste dans l'historique git de ce fichier (commit `b1a8f03`).

## 6. Risques et limites

- **Qualité sous Firefox Linux (WASM, `whisper-base`)** : sans repli cloud, elle peut être médiocre. C'est
  le navigateur de l'utilisateur principal : mesurer en premier.
- **Fuite mémoire GPU de Whisper en WebGPU** (#1739) : à neutraliser avant toute recette WebGPU.
- **Brouillons coûteux** : retranscrire toutes les 2 s multiplie le calcul ; bascule automatique en phrases
  seules sur appareil lent.
- Batterie et chaleur sur mobile.
- Dépendance à la qualité de la VAD.
- Finalisation dépendante d'un appareil : si personne ne revient, segments perdus après 30 jours.
- Nom du dossier visible du serveur (champ chiffré au repos, pas E2EE).
- Pas de durée de conservation bornée (§4.8).
- Clé média d'un appel en cours non renouvelée à la rotation (limite héritée de L21).

## 7. Recette manuelle (L19)

Firefox Linux (WASM), Chromium (WebGPU), Android, iOS 26, Tauri Linux. Cas :

- appel à 3 personnes : une accepte, une refuse, une ne répond pas ;
- brouillons puis phrases définitives visibles en direct chez tous ;
- arrivée en cours d'appel (historique chargé, puis direct) ;
- appareil incapable (marqué « non transcrit ») ;
- retrait d'un membre en cours d'appel (rotation, segments sous `v+1`, droits du dossier retirés) ;
- fin de l'appel : dossier créé, nom complet, 3 types de fichiers, droits limités aux participants ;
- un membre du salon absent de l'appel ne voit pas le dossier ;
- finaliseur parti brutalement : reprise par un autre participant ;
- suppression de son fichier personnel (la fusionnée reste) ;
- « Résumer et extraire les tâches » ;
- facteur temps réel mesuré par appareil ; mémoire GPU stable sur un appel de 30 min.

## 8. Découpage de L19

Deux lots Sonnet en parallèle (le contrat du §4 suffit), chacun dans son worktree, sur
`feat/call-transcription`, puis une revue Opus.

| Lot | Dépôt | Contenu | Arrêt |
|---|---|---|---|
| **L19a** | `synco_api` | Modèles `CallTranscript`, `CallTranscriptParticipant`, `CallTranscriptSegment` ; routes démarrer, arrêter, consentement, segments (écrire, lire paginé), bail et finalisation ; gardes `guardThreadWrite`, `speakerUserId` = appelant, `consent_required` ; état dans la réponse `LiveKit` et socket `voc:transcription` ; présence des participants ; droits du dossier (`FolderPermission` ALLOW participants, DENY rôles) ; `threadId` dans les métadonnées de fichier pour un fichier de salon rangé dans un dossier d'espace ; purge des segments (finalisation, 30 jours) ; suppression avec le salon ; politique `call_transcription` ; entrées du catalogue RGPD ; tests (dont un qui échoue sans chaque garde) | avant `db push` (utilisateur) |
| **L19b** | `synco_app` | `@huggingface/transformers` v4 (épinglée, ≥ 7 j) et `@ricky0123/vad-web`, suppression de `STTService` ; worker de transcription (WebGPU sinon WASM dans un nouveau worker, VAD, brouillons, test de capacité, contournement de #1739) ; dérivation `TrK`, AAD, vecteurs ; canal `synco-transcript` ; `fileKeys.ts` : `threadId` prioritaire ; bandeau, carte d'accord, pastilles, `CallTranscriptPanel.vue` (Direct, Précédentes, mobile) ; finaliseur (dossier, 3 fichiers Markdown) ; bouton « Résumer et extraire les tâches » ; politique dans l'écran Sécurité ; checklist de recette | — |
| **Revue** | les deux | Opus : dérivation et AAD, vérification de l'orateur sur le canal, consentement (appareil et API), gardes de rotation, droits du dossier et KEK des fichiers, finalisation (bail, purge), absence d'audio et de clair côté serveur | — |

## 9. Points encore ouverts

- Migration de l'option LiveKit `e2ee` → `encryption` (chiffrement des données par LiveKit) : lot séparé,
  non requis ici.

## 10. Sources

Consultées le 2026-12-15 :

- [W1] Transformers.js, releases (v4.0.0 : nouveau runtime WebGPU ; v4.3 : WebGPU Safari 26+, correctifs
  Whisper). https://github.com/huggingface/transformers.js/releases
- [W3] WebGPU, état des navigateurs (novembre 2026) : Firefox Linux = Nightly, pas activé par défaut en
  stable. https://threejsresources.com/webgpu/browser-support ·
  https://www.kishan.design/read/webgpu-browser-support-2026
- [W7] transformers.js #1739 : fuite de ≈ 650 Mo de mémoire GPU par morceau de 30 s (Whisper, WebGPU, 4.2.0).
  https://github.com/huggingface/transformers.js/issues/1739 ; browser-whisper (^4.3.1, 2026-10-10) :
  `whisper-tiny` OK en WebGPU sous Chrome et en WASM sous Firefox ; « une session WebGPU refusée empoisonne
  le worker ». https://github.com/tanpreetjolly/browser-whisper/pull/21
- [L6] LiveKit, « Encryption overview » / « Get started » : les données (texte, flux) ne sont chiffrées
  qu'avec l'option `encryption` ; `e2ee` est dépréciée. https://docs.livekit.io/transport/encryption/ ·
  https://docs.livekit.io/transport/encryption/start/
- [V1] `@ricky0123/vad-web` (Silero VAD, ONNX Runtime Web), guide navigateur.
  https://github.com/ricky0123/vad/blob/master/docs/user-guide/browser.md ·
  https://micdrop.dev/blog/voice-activity-detection-browser

Consultées le 2026-12-08 (L18) :

- [W2] Retours de 2026 sur Whisper dans le navigateur (WebGPU pas toujours plus rapide ;
  `powerPreference: 'high-performance'`). https://dev.to/luizpixthru/running-whisper-in-the-browser-what-broke-and-how-i-fixed-it-j90
- [W6] whisper.cpp : temps réel par morceaux, VAD recommandée contre les hallucinations.
  https://github.com/ggml-org/whisper.cpp
- [M3] NVIDIA `parakeet-tdt-0.6b-v3` (piste d'amélioration si Whisper est trop faible en français).
  https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3
- [M4] Open ASR Leaderboard, français. https://paperswithcode.co/benchmark/open-asr-leaderboard-french
