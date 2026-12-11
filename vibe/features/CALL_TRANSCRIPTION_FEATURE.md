# Transcription des appels — conception (L18, D9)

> Lot L18 de la refonte Synco AI, 2026-12-08. Document de conception uniquement : aucun code.
> Il prépare la **porte G** (décision D9) et découpe **L19**.
> Sources : code de `synco_app`, `synco_api` et `synco_ai_runtime` lu le 2026-12-08 ; recherches web du
> 2026-12-08, citées au §9 avec leur date.

## 0. Résumé

- Les appels de salon sont chiffrés de bout en bout (E2EE) avec une **clé partagée unique**, dérivée de la
  clé du salon. Le serveur LiveKit n'entend rien : pour transcrire, il faut détenir cette clé.
- On compare trois options : **A** (chaque appareil transcrit son propre micro), **B** (un worker du runtime
  rejoint l'appel comme participant) et **C** (A par défaut, B en option).
- **Recommandation : C comme cible, mais seulement A dans L19.** B demande un nouveau type de processus
  dans le runtime : réseau WebRTC vers le serveur LiveKit, profil de bac à sable dédié, SDK LiveKit Rust
  dont l'E2EE a encore des bogues ouverts en novembre 2026. C'est trop lourd pour un L19 en mode économie
  de tokens (PC162). La conception de B reste ici (§5) pour un lot ultérieur.
- A respecte le consentement par construction : **chaque voix est transcrite par l'appareil de la personne
  qui parle, ou pas du tout**. La diarisation est exacte (un micro = une personne). Aucune clé ne quitte les
  appareils humains.
- Point faible de A : le matériel. Firefox sous Linux n'a toujours pas WebGPU par défaut (le navigateur de
  l'utilisateur), donc on retombe sur WASM avec un petit modèle. D'où un repli **fermé par défaut** : un
  membre peut envoyer **sa propre voix** au fournisseur cloud choisi par l'org, ou au sien (PC138, PC143), par
  le régime `server`.

## 1. État actuel (vérifié dans le code)

| Élément | Constat | Où |
|---|---|---|
| Clé média des appels de salon | `HKDF-SHA256(ThreadKey_v, sel 0³², info "synco-livekit-media-v1:<threadId>")`, **une clé partagée** posée par `ExternalE2EEKeyProvider.setKey` ; échec fermé si la clé manque | `synco_app/src/composables/useLiveKit.ts` (`deriveMediaKey`, `unwrapRoomKey`, `connectToRoom`) |
| Clé servie avec le jeton | `e2eeKey`, `e2eeKeyVersion`, enveloppe FC4 (`creatorId`, `commitment`, `signature`) ; `e2eeRequired` dès qu'un membre a une `ThreadKey` | `synco_api/src/routes/LiveKit.ts` |
| Rotation (L21) | Ouvrir un appel chiffré est une **écriture** : `guardThreadWrite` refuse pendant une rotation exigée. Un appel en cours garde sa clé jusqu'à la fin (limite connue), et le membre retiré est sorti de la salle (PC120) | `routes/LiveKit.ts` ; `synco_ai_runtime/docs/plan/14-rotation-des-cles.md` §4.2 |
| Appels invités | L'invité n'a pas de `ThreadKey`. Un salon chiffré le refuse ; un salon sans clé se rejoint **en clair au niveau applicatif** (DTLS-SRTP seulement, badge jaune) | `synco_app/src/views/GuestVoiceView.vue` |
| Réunions privées | P2P PeerJS, **texte et fichiers seulement** (aucun `getUserMedia`) : rien à transcrire | `usePrivatMeet.ts`, `views/OrgSpace/views/PrivateMeetView.vue` |
| Appels de MP | WebRTC P2P séparé (`useSecurePeer.ts`), hors LiveKit | — |
| Reconnaissance vocale existante | `STTService.ts` + `workers/stt.worker.ts` : `@xenova/transformers` 2.x, `whisper-tiny`, français. **Branché nulle part** (code mort) | `synco_app/src/services/STTService.ts` |
| Politique d'org | `runtime_transcription` **réservée** (PC42) : défaut `none`, `PUT` → `409 feature_reserved` | `synco_api/src/services/aiRuntime/featurePolicyContract.ts`, `featurePolicy.ts` |
| Worker du runtime | **Aucun réseau IP** (espace de noms sans interface, seccomp `AF_UNIX`), 512 Mio, 1 CPU ; seul accès sortant : le mandataire LLM et les proxys `web` et `cdn` du superviseur | `synco_ai_runtime/docs/plan/10-bac-a-sable.md` §1, §4 |
| Superviseur | Seul détenteur de la clé privée ; transmet au worker, par pipe, les clés de **sa** conversation | `docs/plan/06-superviseur-worker.md` §2, §6 |
| Régime `server` | `synco_api` appelle lui-même OpenAI, Mistral, Gemini et Anthropic avec les clés de l'org ou les clés personnelles : le contenu transite en clair par l'API le temps de l'appel | `services/ai/orgAiConfig.ts` (`SERVER_ORCHESTRATED_PROVIDERS`), `aiTurnRunner.ts` |
| Ressources (L16) | Le type `call_transcript` est déjà réservé, « dépend de D9 » | `docs/plan/15-agentique.md` §3.1 |

Conséquence directe : la clé média étant **partagée** (pas une clé par participant), un bot LiveKit peut
déchiffrer l'audio avec le mode « clé partagée » documenté par LiveKit (§9, [L1]). Aucun obstacle de
principe à B. Les obstacles sont dans le runtime (§5).

## 2. Contraintes reprises

1. **E2EE** : celui qui transcrit détient la clé du salon. Ni le serveur LiveKit ni `synco_api` ne
   l'obtiennent, sauf le régime `server` de repli, explicite et fermé par défaut (§4.4).
2. **Rotation (L21, PC113, PC114, PC120)** : toute écriture d'une transcription est gardée comme un
   message. Le serveur IA ne renouvelle jamais lui-même une clé.
3. **RGPD** : minimisation (jamais d'audio stocké, rien d'indexé côté serveur en v1), durée bornée,
   effacement par la personne qui parle, catalogue C2.
4. **Orgs de 1 000 membres et plus** : aucune ligne par membre de l'org. Tout est borné par appel (nombre
   de participants, nombre de segments).
5. **Politiques nouvelles fermées par défaut (PC146).**
6. **Fournisseurs** : l'org choisit ses fournisseurs. Les fournisseurs personnels sont permis seulement en
   local et dans le régime `server`, jamais par le runtime en v1 (PC138, PC143).
7. **Mode économie de tokens (PC162)** : L19 en un ou deux lots Sonnet, une seule revue Opus.

## 3. Options comparées

| Critère | **A. Appareil de chaque participant** | **B. Runtime de l'org (bot)** | **C. Hybride** |
|---|---|---|---|
| Qui détient la clé | Les participants seulement (rien de nouveau) | Le runtime, par délégation de la `ThreadKey` du salon (P5) | Selon le mode actif |
| Qualité en français | Dépend de l'appareil : Whisper `base`/`small` en WASM (faible) à Parakeet v3 en WebGPU (WER FLEURS fr 5,15 %, [M3]). Repli cloud : Voxtral Mini Transcribe V2, `gpt-4o-mini-transcribe`… | La meilleure possible : gros modèle sur GPU (Voxtral Small 24B, WER fr ≈ 3,9 ; Canary-1B-v2 ≈ 4,8 ; Parakeet v3 ≈ 5,3 [M4]) | A, ou B quand B est actif |
| Coût | 0 € en local ; repli cloud 0,003 à 0,006 $/min de parole [M1][M5] | Serveur GPU de l'org, un flux par participant qui parle | Les deux |
| Matériel | Chaque appareil télécharge un modèle de 120 à 500 Mo une fois. WebGPU absent par défaut sur Firefox Linux [W3], incertain dans les WebView Android et Tauri Linux | Un GPU côté client ; nouveau processus réseau dans le runtime | Les deux |
| Confidentialité | Meilleure : chaque voix reste sur l'appareil de la personne qui parle. Repli cloud : seulement sa propre voix, chez un fournisseur autorisé | Un runtime compromis entend tous les appels où il est invité (risque déjà assumé en 03 §2 pour le texte) | — |
| Consentement | **Par construction** : un refus = l'appareil ne transcrit pas, rien à faire respecter par un tiers | Le bot doit ignorer les pistes des personnes qui refusent : on fait confiance au runtime | — |
| Diarisation | Exacte (un micro = une personne). Limite : une salle de réunion avec un seul micro donne une seule étiquette | Bonne (une piste LiveKit par participant) ; même limite | — |
| Robustesse | Un appareil faible ou qui quitte l'appel laisse un trou pour sa voix (marqué « non transcrit ») | Un seul point de panne ; marche même si les appareils sont faibles | — |
| Complexité | App : moteur, VAD, chiffrement des segments, UI. API : tables, routes, politique, relais cloud. **Tient en 2 lots Sonnet** | Runtime : processus WebRTC, profil réseau, SDK LiveKit Rust, route STT du mandataire, nouveau type de délégation, jeton LiveKit de bot. API et app en plus. **3 lots et plus, plusieurs revues Opus** | Somme des deux |
| Dépend de | — | L05/L06 (superviseur, bac à sable) | — |

**Recommandation : C comme cible, A seul dans L19, B dans un lot ultérieur après recette de A.**
Pourquoi : A ne touche à aucune clé nouvelle et respecte le consentement par construction ; il tient dans
le budget de PC162. B apporte surtout la qualité sur matériel faible, et le repli cloud de A couvre déjà
ce besoin pour les orgs qui l'acceptent.

## 4. Conception retenue pour L19 (option A)

### 4.1 Vue d'ensemble

```
appareil de chaque participant (micro local, avant chiffrement LiveKit)
  VAD (détection de parole) → morceaux de 5 à 30 s
     ├─ moteur local (Worker : transformers.js v4, WebGPU sinon WASM)
     └─ repli cloud, si autorisé : POST synco_api /api/ai/call-transcription/chunk → fournisseur
  texte du segment → chiffré sous TrK (dérivée de la ThreadKey) → POST segment (gardé comme un message)
lecture : tout membre du salon qui détient la ThreadKey → recompose par horodatage
```

- Le moteur lit la **piste micro locale**, déjà disponible en clair sur l'appareil (`MediaStreamTrack` du
  `localParticipant`). L'audio ne repasse jamais par le réseau pour la transcription locale.
- Aucun audio n'est **stocké**, ni sur l'appareil ni sur le serveur. Le relais cloud le traite en mémoire.

### 4.2 Moteur local

Choix technique proposé (sans question à la porte G, à confirmer par la recette) :

- **`@huggingface/transformers` v4** (successeur de `@xenova/transformers`, déjà dans le dépôt en 2.x
  pour le code mort `STTService`) avec Whisper : `device: 'webgpu'` si l'adaptateur existe (en
  `powerPreference: 'high-performance'`), sinon WASM [W1][W2].
  - WebGPU : `whisper-small` (ou `large-v3-turbo` quantifié si l'appareil le tient, à mesurer).
  - WASM : `whisper-base`. C'est le cas de Firefox sous Linux, où WebGPU n'est activé par défaut que dans
    Nightly [W3].
  - Pourquoi Whisper plutôt que Parakeet : une seule bibliothèque officielle couvre WebGPU **et** WASM,
    donc Firefox Linux. `parakeet.js` est un projet communautaire, WebGPU seulement en pratique, et
    certaines quantifications échouent en WebGPU [W4][W5]. Parakeet v3 (CC-BY-4.0, meilleur en français)
    reste la piste d'amélioration si la recette juge Whisper trop faible.
  - Version épinglée, publiée depuis au moins 7 jours (règle maison). Le code mort `STTService.ts` et
    `stt.worker.ts` est remplacé, pas conservé à côté.
- **VAD** obligatoire : sans parole, on n'envoie rien au modèle. C'est le principal remède aux
  hallucinations de Whisper sur le silence [W6].
- Langue : réglage « Langue de ma voix » par participant (défaut : langue de l'app, sinon détection
  automatique). Chaque appareil transcrit sa propre langue : un appel bilingue marche sans réglage commun.
- Test de capacité au premier usage : on mesure le facteur temps réel sur 10 s d'audio. Sous 1,5×, on
  propose le repli cloud s'il est autorisé, sinon « Votre appareil ne peut pas transcrire votre voix ».
- Mobile (Capacitor) et desktop (Tauri) : même moteur dans la WebView en v1. Le support WebGPU des WebView
  Android et WebKitGTK n'est pas documenté par la source de référence [W3] : **à vérifier en recette**. Un
  moteur natif (whisper.cpp tourne sur iOS et Android [N1]) est hors L19.

### 4.3 Clés et format des segments

- **Clé de transcription** dérivée, comme la clé média :
  `TrK_v = HKDF-SHA256(ThreadKey_v, sel 0³², info "synco-call-transcript-v1:<threadId>:<transcriptId>")`.
  Elle est déterministe : tout détenteur de `ThreadKey_v` l'obtient sans échange. C'est une clé
  **distincte** de la clé de messages et de la clé média (pas de réutilisation entre protocoles, audit FC3 §4).
- Segment : AES-256-GCM, IV aléatoire de 12 octets, format `gcm1` comme les souvenirs.
  AAD = `synco-call-transcript-v1:<orgId>:<threadId>:<transcriptId>:<seq>:<speakerUserId>:<keyVersion>`.
  Le serveur ne peut donc ni réattribuer un segment à un autre orateur, ni le déplacer vers un autre appel,
  ni le rejouer à une autre position.
- Texte clair, en JCS : `{ v: 1, text, lang, startMs, endMs, engine: "local" | "cloud:<providerId>" }`,
  plafonné à 4 Kio. `startMs` et `endMs` sont relatifs au début de la transcription.
- L'API impose `speakerUserId = utilisateur authentifié` : un membre ne peut écrire que sa propre voix.
- Vecteurs de test générés depuis le TS (`tests/vectors/call-transcript.json`). Ils serviront tels quels
  au runtime le jour de B.

### 4.4 Repli cloud (régime `server`, fermé par défaut)

- Route `POST /api/ai/call-transcription/:transcriptId/chunk` : audio Opus/WebM de **sa propre voix**,
  30 s au plus et 1 Mio au plus, avec `providerId`. L'API vérifie que l'appelant est dans l'appel, que la
  transcription est active, que la politique et la liste des moteurs l'autorisent, et qu'il n'a pas refusé.
  Elle appelle alors l'API de transcription du fournisseur et renvoie le texte. Rien n'est stocké ni
  journalisé (ni audio, ni texte, ni taille fine).
- Fournisseurs : ceux de l'org qui ont une API de transcription (OpenAI, Mistral ; Gemini si son adaptateur
  le permet ; pas Anthropic, dont l'adaptateur Messages ne traite pas l'audio). S'y ajoutent les
  fournisseurs personnels du membre si `personal_ai_providers` est ouvert (PC138). Jamais via le runtime (PC143).
- Avertissement à la première activation, comme pour un fournisseur cloud : « Votre voix sera envoyée à
  <fournisseur>, qui pourra l'entendre. » C'est le risque déjà assumé en 03 §2 pour le contenu envoyé à un
  LLM cloud.
- Chiffrement : le **client** reçoit le texte et le chiffre sous `TrK` comme en local. L'API ne le stocke
  pas en clair.

### 4.5 Politique et réglages

- Nouvelle politique active **`call_transcription`** (`all` / `none` / `list`, défaut **`none`**, PC146) :
  qui peut **démarrer** une transcription. Elle passe dans `ACTIVE_FEATURES`. `runtime_transcription` reste
  réservée pour B.
- `aiConfig.transcription` (lecture rétrocompatible : absent = valeurs par défaut) :
  `{ engines: ["local"] | ["local", "provider:<id>", …], retentionDays: 90 }`. Bornes de durée :
  7 à 365 jours (catalogue C2).
- Écran « Sécurité de Synco AI » : la politique s'ajoute à `SECURITY_SCREEN_FEATURES`. Synco AI peut la
  régler par la conversation (PC147), avec validation (PC149) et la hausse de pouvoir affichée en rouge.

### 4.6 Consentement

- **Démarrer** : un participant que la politique autorise clique sur « Transcrire l'appel ». Il faut un salon
  chiffré (avec `ThreadKey`) : voir §4.9.
- **Indicateur visible par tous** : bandeau « Transcription en cours — démarrée par X » et pastille sur la
  tuile de chaque personne transcrite. L'état fait foi côté API ; il est renvoyé avec le jeton LiveKit
  (`transcription: { transcriptId, startedBy } | null`) et diffusé par socket `voc:transcription` aux
  participants de la salle. Ceux qui arrivent en cours d'appel le voient **avant** que leur micro soit capté.
- **Accord individuel explicite (recommandé, Q3)** : chaque participant reçoit une carte « Transcrire ma
  voix ? » avec deux boutons, Accepter et Refuser, sans choix par défaut. Tant qu'il n'a pas répondu, sa
  voix n'est pas transcrite. Il peut changer d'avis à tout moment. Le refus est enregistré dans la
  transcription (liste bornée aux participants) pour être affiché : « Y n'a pas souhaité être transcrit ».
- **Arrêter** : celui qui a démarré, ou un gestionnaire du salon. La transcription s'arrête aussi
  d'elle-même à la fin de l'appel, ou après 4 h.
- Aucune fenêtre native (`confirm()`) : cartes et fenêtres de l'app, style expressif conservé.

### 4.7 Stockage et droits

Modèles Prisma (L19a ; `prisma db push`) :

- `CallTranscript` : `id`, `orgId`, `threadId`, `livekitRoom`, `startedBy`, `startedAt`, `endedAt?`,
  `status` (`active` | `ended`), `expiresAt`, `refusals` (JSON, ≤ 100 identifiants, participants seulement),
  `segmentCount`.
- `CallTranscriptSegment` : `transcriptId`, `seq`, `speakerUserId`, `keyVersion`, `ciphertext` (≤ 6 Kio),
  `createdAt` ; unicité `(transcriptId, speakerUserId, seq)`. Au plus 20 000 segments par transcription.
  Lecture paginée par 500.
- **Droit de lecture** : les membres du salon qui ont accès au salon (`requireThreadAccess`) et la clé de la
  version du segment, comme pour les messages (recommandé, Q4). Une carte « Transcription de l'appel du … »
  apparaît dans le fil.
- **Effacement** :
  - chaque orateur efface **ses** segments (droit d'effacement sur sa voix) ;
  - celui qui a démarré ou un gestionnaire du salon efface la transcription entière ;
  - la purge à `expiresAt` se fait par lots bornés ;
  - la suppression du salon supprime ses transcriptions ;
  - le départ de l'org suit la règle des messages (C2).
- **Minimisation** : aucune indexation (ni recherche sémantique, ni index serveur) en v1, aucun audio, aucun
  texte en clair côté serveur hors repli cloud transitoire.
- Catalogue RGPD (C2) : deux entrées. Finalité : compte rendu d'appel. Base légale : consentement de chaque
  orateur. Durée : `retentionDays`. Sous-traitants : seulement le fournisseur cloud du repli s'il est utilisé.

### 4.8 Rotation des clés (L21)

- Démarrer une transcription et écrire un segment sont des **écritures sous la clé du salon** : même garde
  `guardThreadWrite` et mêmes codes (`409 key_rotation_required` / `key_rotated`, 14 §4.2).
- Retrait d'un membre en cours d'appel : l'API le sort de la salle (PC120) et la rotation est exigée.
  - Les appareils restants prennent le bail (PC113), renouvellent la clé, puis **rechiffrent les segments
    suivants sous `TrK_{n+1}`** (`keyVersion` du segment). Le membre retiré ne peut pas lire ce qui suit
    son retrait, même s'il récupère les chiffrés.
  - Pendant le renouvellement, les segments restent en mémoire sur l'appareil (au plus 5 min) puis sont
    envoyés. Au-delà, l'appareil insère un marqueur « trou ».
- Limite héritée, inchangée : la **clé média** d'un appel en cours n'est pas renouvelée avant la fin de
  l'appel (14 §4.2). Un ex-membre qui aurait gardé une copie du flux chiffré pourrait encore le déchiffrer.
  Hors périmètre de L19 ; à traiter dans un lot LiveKit (renouvellement de la clé média à la rotation).

### 4.9 Cas particuliers

- **Salons sans `ThreadKey`** (appels en clair) : **pas de transcription en v1**, puisqu'aucune clé ne
  permet de la chiffrer. On ne veut pas d'une transcription en clair côté serveur.
- **Appels invités** (`GuestVoiceView.vue`) : un invité n'entre que dans un salon sans clé, donc jamais
  pendant une transcription en v1. Si un jour un invité entre dans un salon chiffré : il n'a pas la clé, sa
  voix n'est pas transcrite et un libellé « invité non transcrit » l'indique.
- **Réunions privées** : pas d'audio, sans objet. **Appels de MP** (P2P) : hors v1. La clé d'un MP n'est
  jamais déléguée ni partagée (D8-6), et A pourrait s'y appliquer plus tard sans serveur.
- **Salle de réunion avec un seul micro** : une seule étiquette d'orateur (limite documentée).
- **Écho sans casque** : l'annulation d'écho du navigateur reste active sur la piste captée. Le risque d'un
  doublon (la voix de B transcrite aussi par A) est à vérifier en recette.

### 4.10 Lien avec Synco AI

- La transcription devient une **ressource** de type `call_transcript` (15 §3.1), attachable par « Demander à
  Synco AI » depuis la carte de transcription, par `@` ou par « Joindre ». Elle se lit à la demande avec les
  droits **actuels** (15 §3.3 B), par plages et par recherche dans la ressource.
- Après l'appel, la carte propose **« Résumer et extraire les tâches »**. Ce bouton ouvre une conversation
  avec la ressource attachée et une consigne prête. Les tâches passent par les outils existants, avec la
  carte de plan et la validation habituelles : aucune création silencieuse.
- Régimes : en local et en `server`, l'appareil déchiffre et fournit le texte, comme pour les autres
  ressources E2EE (L17-res). En `runtime`, le runtime lit les segments chiffrés avec la `ThreadKey`
  déléguée (périmètre `thread` existant) par une route du canal interne. Cette route est à ajouter avec B,
  ou dans L19a si le coût est faible.

## 5. Option B, conçue pour plus tard (hors L19)

À reprendre dans un lot dédié si la porte G retient C, après la recette de A.

1. **Nouveau processus `call-worker`**, distinct du worker de conversation : l'agent de conversation ne
   reçoit jamais de flux audio. Il obtient du superviseur, par pipe, la seule `ThreadKey` du salon et en
   dérive la clé média et `TrK`. Il ne détient jamais la clé privée du runtime (mesure 7).
2. **Réseau** : WebRTC exige de l'UDP ou du TCP vers le serveur LiveKit et TURN. C'est incompatible avec le
   worker sans interface de 10 §4. Il faut un **profil de bac à sable dédié** : espace de noms réseau avec
   veth et nftables limité aux adresses de `LIVEKIT_HOST`, ou TURN/TLS forcé derrière un relais du
   superviseur. C'est une décision de sécurité à faire revoir par Opus.
3. **SDK** : crate LiveKit Rust, E2EE à clé partagée pris en charge ([L3]). Bogue ouvert le 2026-11-22 sur la
   vidéo E2EE ([L4]) ; on s'abonne seulement à l'audio. Côté LiveKit Agents (Python/Node), des rapports de
   2026 montrent des agents qui ne produisent rien quand la clé E2EE manque ou est mal passée ([L2], [L5]) :
   il faut un test de bout en bout.
4. **Modèle** : hébergé chez le client, joint par une nouvelle route du mandataire (`/audio/transcriptions`
   au format OpenAI) vers un serveur d'inférence de l'org (Voxtral Mini 4B Realtime, Apache 2.0 [M1] ;
   faster-whisper ; Parakeet). Le worker reste à 512 Mio, car l'inférence est externe.
5. **Jeton LiveKit de bot** émis par l'API : `canSubscribe` seulement, pas de publication, identité
   « Synco AI (transcription) » visible dans la liste des participants.
6. **Délégation** : type `thread` existant, avec une expiration égale à la durée maximale de l'appel. Le
   délégant est celui qui démarre. Politique `runtime_transcription` (réservée aujourd'hui) ouverte par
   l'admin, fermée par défaut.
7. **Consentement** : le bot ignore les pistes des personnes qui ont refusé ou pas encore accepté. On fait
   confiance au runtime, ce qui est moins fort que A ; c'est écrit dans l'avertissement.
8. **Rotation** : le bot ne renouvelle jamais (PC114). Ses écritures attendent, le délégant est notifié, et
   au-delà de 5 min de tampon un marqueur « trou » est inséré.

## 6. Risques et limites (v1)

- Qualité en local sur matériel faible et sous Firefox Linux (WASM) : transcription médiocre possible. Le
  repli cloud couvre ce cas s'il est autorisé ; sinon la transcription est marquée « qualité réduite ».
- Taille du modèle (120 à 500 Mo) : téléchargé à la demande, avec une progression visible, jamais au
  lancement de l'app.
- Batterie et chaleur sur mobile : on propose le repli cloud, ou on désactive le moteur sous un seuil de
  batterie (recette).
- Forte dépendance à la qualité de la VAD.
- Le repli cloud fait passer la voix en clair par `synco_api` et le fournisseur : risque assumé, affiché, et
  fermé par défaut.

## 7. Recette manuelle prévue (L19)

Firefox Linux (WASM), Chromium (WebGPU), Android, iOS 26, Tauri Linux. Cas à couvrir :

- appel à 3 personnes, dont une qui refuse ;
- arrivée en cours d'appel ;
- retrait d'un membre en cours d'appel (rotation, segments sous `v+1`) ;
- repli cloud OpenAI et Mistral ;
- effacement de ses segments ;
- purge à l'échéance ;
- résumé par Synco AI dans les trois régimes ;
- facteur temps réel mesuré par appareil.

## 8. Découpage de L19 (PC162 : Sonnet regroupé, une seule revue Opus)

Le contrat d'API du §4 est assez précis pour lancer les deux lots **en parallèle**.

| Lot | Modèle | Dépôts | Contenu | Arrêt |
|---|---|---|---|---|
| **L19a** | Sonnet | `synco_api` | Modèles `CallTranscript` et `CallTranscriptSegment` ; routes : démarrer, arrêter, accepter ou refuser, écrire et lire les segments (paginées), effacer (ses segments ou le tout) ; garde `guardThreadWrite` ; `speakerUserId` = appelant ; politique `call_transcription` (fermée) et `aiConfig.transcription` rétrocompatible ; état ajouté à la réponse `LiveKit` et socket `voc:transcription` ; relais cloud `…/chunk` (fournisseurs d'org et personnels, rien journalisé) ; purge bornée et suppression avec le salon ; entrées du catalogue RGPD ; tests (dont un test qui échoue sans chaque garde) | avant `db push` (utilisateur) |
| **L19b** | Sonnet | `synco_app` | Migration de `@xenova/transformers` 2.x vers `@huggingface/transformers` v4 (date ≥ 7 j, épinglée) et suppression de `STTService` ; worker de transcription (WebGPU sinon WASM, VAD, test de capacité) ; capture de la piste micro locale ; dérivation de `TrK`, segments `gcm1` et AAD, vecteurs `call-transcript.json` ; bandeau, pastilles et carte d'accord ; carte de transcription dans le fil (lecture, effacement) ; réglages (politique, moteurs, durée) ; ressource `call_transcript` et bouton « Résumer et extraire les tâches » ; checklist de recette | — |
| **Revue** | Opus | les deux | Une seule revue de sécurité : AAD et dérivation, gardes de rotation, consentement côté API et côté appareil, relais cloud (ni journal ni stockage, droits), purge, absence d'audio persisté | — |

Si la porte G préfère **un seul agent** : L19 = L19a puis L19b, à la suite, avec le même agent Sonnet (cache
chaud), puis la même revue Opus. Option B : lot séparé ultérieur (`L19-rt`, Sonnet, avec revue Opus du
profil réseau), seulement si C est retenu.

## 9. Sources (consultées le 2026-12-08)

- [L1] LiveKit, « E2EE with agents » — l'agent est un participant, il lui faut la clé partagée ;
  `ctx.connect` avec `E2EEOptions` ; clé par participant ou rotation = fournisseur de clés sur mesure.
  https://docs.livekit.io/transport/encryption/agents/ (page rendue le 2026-12-08)
- [L2] livekit/agents #5231 (2026-03-26) : agent STT sans transcription quand l'E2EE est actif côté client
  (livekit-agents 1.4.4). https://github.com/livekit/agents/issues/5231
- [L3] LiveKit, « Get started with encryption » (exemple Rust à clé partagée) ; livekit-ffi v0.14.0 (règles
  plus strictes sur `SetSharedKey`). https://docs.livekit.io/transport/encryption/start/ ·
  https://github.com/pabloFuente/livekit-server-sdk-dotnet/pull/185
- [L4] livekit/rust-sdks #1716 (2026-11-22) : vidéo E2EE à clé partagée brouillée jusqu'à la prochaine image
  clé ; correctif #1717 en revue. https://github.com/livekit/rust-sdks/issues/1716
- [L5] livekit/livekit #5132 (2026-11-03) : en E2EE, la transcription publiée par un agent au nom d'un
  utilisateur est attribuée à l'agent (serveur 1.13.11) ; livekit/agents #4991 : les pistes de données ne
  sont pas chiffrées. https://github.com/livekit/livekit/issues/5132 ·
  https://github.com/livekit/agents/issues/4991
- [W1] Transformers.js v4 (février 2026) : Whisper via ONNX Runtime Web, WebGPU avec repli WASM.
  https://blog.logrocket.com/voice-ai-agent-browser/ · https://github.com/xenova/whisper-web
- [W2] Retours de 2026 : WebGPU n'est pas toujours plus rapide (iGPU Intel : CPU 3,5× plus rapide) ;
  conseil `powerPreference: 'high-performance'` ; chemin ONNX WebGPU instable sous Firefox.
  https://dev.to/luizpixthru/running-whisper-in-the-browser-what-broke-and-how-i-fixed-it-j90 ·
  https://offlinetts.com/blog/browser-speech-recognition-whisper-comparison/ (août 2026)
- [W3] gpuweb, Implementation Status (édité le 2026-10-02) : Firefox Linux = Nightly seulement ; Firefox
  Windows 141, macOS 145/147 ; Chrome Android 121 ; iOS 26. Issue gpuweb #6331 (2026-07-09) : Firefox 152
  Linux derrière `dom.webgpu.enabled`. https://github.com/gpuweb/gpuweb/wiki/Implementation-Status ·
  https://github.com/gpuweb/gpuweb/issues/6331
- [W4] parakeet.js (ONNX Runtime Web, encodeur WebGPU et décodeur WASM). https://github.com/ysdede/parakeet.js
- [W5] localai.tools, Parakeet TDT 3 dans le navigateur : FP16 WebGPU réussi, INT8 et FP32 WebGPU en échec
  (parakeet.js 1.4.4). https://localai.tools/models/speech-to-text/parakeet-tdt-v3
- [W6] whisper.cpp et ses guides : temps réel par morceaux (2 à 5 s de délai), VAD recommandée contre les
  hallucinations sur le silence. https://github.com/ggml-org/whisper.cpp
- [N1] whisper.cpp : iOS et Android pris en charge, applications d'exemple ; `large-v3-turbo` quantifié de
  536 à 874 Mo. https://github.com/ggml-org/whisper.cpp ·
  https://github.com/handy-computer/transcribe.cpp/blob/main/docs/models/whisper-large-v3-turbo.md
- [M1] Mistral, « Voxtral Transcribe 2 » (2026-02-04) : Mini Transcribe V2 (API, 0,003 $/min,
  diarisation) ; Realtime ≈ 4 B, Apache 2.0, 0,006 $/min, délai réglable sous 200 ms ; 13 langues dont le
  français. https://mistral.ai/news/voxtral-transcribe-2/
- [M3] NVIDIA, carte de `parakeet-tdt-0.6b-v3` (2025-08-14) : CC-BY-4.0, 25 langues européennes ; WER fr
  FLEURS 5,15 %, MLS 4,97 %. https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3
- [M4] Open ASR Leaderboard, classement français (Voxtral Small 24B 3,91 ; Canary-1B-v2 4,79 ; Parakeet
  v3 5,4 ; Voxtral Mini 3B 5,93 ; Whisper large-v3 6,24 ; large-v3-turbo 6,74 ; Voxtral Mini 4B Realtime
  7,8) et article (arXiv 2510.06961 v4, Interspeech 2026).
  https://paperswithcode.co/benchmark/open-asr-leaderboard-french · https://arxiv.org/html/2510.06961v4
- [M5] OpenAI : `gpt-4o-transcribe-diarize` à 0,006 $/min (2026-11-06), seul modèle OpenAI avec
  diarisation, fin prévue le 2027-02-26 ; `gpt-transcribe` 0,0045 $/min sans diarisation ;
  `gpt-4o-mini-transcribe` 0,003 $/min. https://models.litellm.ai/models/gpt-4o-transcribe-diarize ·
  https://costgoat.com/pricing/openai-transcription

Non trouvé : aucun WER français publié pour Whisper `base` ou `small`, ni pour Voxtral Mini Transcribe V2
(chiffres seulement en graphiques). Ces valeurs sont à mesurer en recette.

## 10. Questions pour la porte G

**Q1. Quelle architecture pour la transcription ?**
1. *(recommandé)* C comme cible, A seul dans L19, B plus tard après la recette de A. — A respecte le
   consentement sans clé nouvelle et tient dans le budget de PC162.
2. C complet tout de suite (A et B dans L19). — Meilleure qualité dès la v1, mais 3 lots ou plus et un
   nouveau profil réseau dans le runtime.
3. B seulement (bot du runtime). — Qualité constante, mais rien pour les orgs sans runtime ni GPU.

**Q2. Un appareil qui ne peut pas transcrire en local peut-il envoyer sa propre voix à un fournisseur cloud ?**
1. *(recommandé)* Oui : fournisseurs de l'org et fournisseurs personnels autorisés, chacun fermé par défaut,
   avec un avertissement. — Sans ça, Firefox Linux et les mobiles faibles donnent des trous, et chacun
   n'expose que sa propre voix.
2. Oui, mais fournisseurs de l'org seulement. — Plus simple à auditer ; ignore PC138.
3. Non, local seulement en v1. — Confidentialité maximale, qualité et couverture faibles.

**Q3. Comment recueillir le consentement de chaque participant ?**
1. *(recommandé)* Accord explicite de chacun (carte Accepter ou Refuser, rien tant qu'il n'a pas répondu),
   bandeau visible par tous, démarrage par un membre autorisé. — C'est le choix le plus sûr au regard du
   RGPD, et A le fait respecter sur l'appareil même.
2. Opposition : tout le monde est transcrit sauf ceux qui refusent, après le bandeau. — Transcriptions plus
   complètes, base légale plus fragile.
3. Unanimité : rien ne démarre tant que tous n'ont pas accepté. — Bloque les grands appels.

**Q4. Qui lit la transcription, et combien de temps la garde-t-on ?**
1. *(recommandé)* Les membres du salon (même clé que les messages), 90 jours par défaut, réglable par l'org
   de 7 à 365 jours. — Pas de nouvelle distribution de clés, et une durée bornée (C2).
2. Les participants de l'appel seulement, 90 jours. — Plus minimal, mais il faut une clé scellée par
   participant (lot plus gros).
3. Les membres du salon, aussi longtemps que les messages. — Plus simple, mais aucune minimisation de durée.
