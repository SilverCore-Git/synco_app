# Fournisseurs de transcription — conception

> Réflexion du 2026-12-24. Document de conception : aucun code.
> Branches : `feat/transcription-providers` dans `synco_app` et `synco_api` (worktrees
> `synco_app-transcription/` et `synco_api-transcription/` à côté des dépôts).
> Prolonge `CALL_TRANSCRIPTION_FEATURE.md` et **revient sur sa décision G2** (« aucun repli cloud »).
> Sources web au §12, avec leur date.

## 0. Objectif

Aujourd'hui la transcription (appels et messages vocaux) utilise **un moteur unique, codé en dur** :
Whisper `small` en WebGPU, sinon Whisper `base` en WASM (`src/services/callTranscript/enginePolicy.ts`,
`planFor`). Ni l'org ni le membre ne peuvent rien choisir.

Cible : la rendre **au moins aussi paramétrable que la recherche web**, et plus proche des **fournisseurs
Synco AI** (`aiProviders.ts`) :

- plusieurs fournisseurs activables par l'org, un par défaut, le membre choisit parmi les activés ;
- trois familles : **local** (WebGPU/WASM sur le PC), **serveur de l'org** (auto-hébergé), **cloud** ;
- **choix des modèles** par fournisseur (liste autorisée par l'admin, défaut, choix du membre).

## 1. Existant (lu le 2026-12-24)

| Élément | Constat | Où |
|---|---|---|
| Moteur | `TranscriptionEngine` : worker transformers.js, WebGPU → repli WASM dans un worker neuf, relève #1739, test de capacité (RTF sur 10 s, gardé **par modèle et par appareil**) | `services/callTranscript/transcriptionEngine.ts`, `enginePolicy.ts`, `workers/transcription.worker.ts` |
| Contrat du moteur | Le pipeline n'en connaît qu'**une fonction** : `transcribe(audio: Float32Array 16 kHz, lang) → texte`. Brouillons désactivables (`draftsEnabled`) | `services/callTranscript/pipeline.ts` |
| Usages | 1) **appel** : chacun transcrit **sa** voix, brouillons + phrases définitives, chiffrés sous `TrK` ; 2) **vocal** : le **destinataire** transcrit à la demande, texte gardé en mémoire de l'onglet | `composables/useCallTranscription.ts`, `services/voice/voiceTranscription.ts` |
| Étiquette du moteur | `engineLabel` (« Whisper base, WASM ») joint aux phrases définitives et au fichier d'informations | `types.ts`, `crypto.ts` |
| Fournisseurs Synco AI | `aiConfig.providers` (`local`, `custom`, `gateway`, cloud à clé), `modelId` + `models[]` + paliers, `acceptedCloud`, préférences membre `ai_provider_<org>` / `ai_model_<org>`, fournisseurs personnels | `services/aiProviders.ts` ↔ `synco_api/src/services/ai/orgAiConfig.ts`, `personalProviders.ts` |
| Recherche web | `aiConfig.webSearch = { provider, hasApiKey }`, clés dans une colonne chiffrée dédiée (`webSearchKeys`), **URL fixe par service** (anti-SSRF), test de clé, état du compte, quotas Synco par heure | `services/orgWebSearch.ts` ↔ `synco_api/src/services/ai/web/*` |
| Matériel local | Profil WebGPU (débit mémoire, f16, stockage) et recommandation de modèle pour le LLM local | `services/localLLM/hardwareProfile.ts`, `catalog.ts` |
| Passerelle | `Synco_AI_Gateway` (Rust) : `/health`, `/models`, `/chat` seulement | `Synco_AI_Gateway/src/main.rs` |
| Politiques | `call_transcription` (ouverte par défaut), `voice_note_transcription` | `services/aiFeaturePolicies.ts` |

Bonne nouvelle : le contrat `transcribe(audio, lang)` est déjà le bon point de coupure. Le reste du pipeline
(VAD, consentement, chiffrement, canal, finaliseur) ne change pas.

## 2. Ce qui change dans les principes

La spec d'origine posait : *« ni LiveKit ni `synco_api` n'obtiennent jamais l'audio »* et *« pas de repli
cloud »*. Ces deux garanties restent **vraies par défaut** (seul `local` est activé tant que l'admin n'a rien
fait), mais deviennent **un choix de l'org** :

| Famille | L'audio quitte l'appareil ? | Qui le voit en clair |
|---|---|---|
| `local` | Non | Personne |
| `custom` (serveur de l'org) | Oui, vers le serveur de l'org | L'org seulement |
| `gateway` (Synco AI Gateway de l'org) | Oui, vers la passerelle de l'org | L'org seulement |
| cloud à clé | Oui | Le fournisseur **et** `synco_api` (relais, voir §5) |

Conséquence : **le consentement doit nommer le fournisseur** (§7). Accepter « Transcrire ma voix » avec un
moteur local et l'accepter avec Mistral ne sont pas le même accord.

## 3. Modèle de fournisseurs

Miroir de `aiProviders.ts`, dans un module à part (`transcriptionProviders.ts` côté app,
`services/ai/transcription/` côté API) : la transcription n'a pas les mêmes fournisseurs ni les mêmes modèles
que le chat, et un fournisseur de chat activé n'active pas la transcription.

```ts
type SttProviderId = 'local' | 'custom' | 'gateway' | 'mistral' | 'scaleway' | 'ovhcloud';

interface SttProviderEntry {
  enabled: boolean;
  modelId?: string;            // modèle par défaut
  models?: string[];           // modèles que les membres peuvent choisir (contient modelId)
  endpointUrl?: string;        // custom
  gatewayUrl?: string;         // gateway
  hasApiKey?: boolean;         // cloud (jamais la clé)
  acceptedCloud?: boolean;     // case « J'accepte… » de l'admin
  uses?: { calls: boolean; voiceNotes: boolean };  // où ce fournisseur est permis (défaut : les deux)
}

// activeModules.aiConfig.transcription
interface SttConfig {
  defaultProvider: SttProviderId;          // 'local' si rien n'est configuré
  providers: Partial<Record<SttProviderId, SttProviderEntry>>;
  allowMemberChoice: boolean;              // false : tout le monde utilise le défaut
}
```

- **Absent ou illisible = comportement actuel** : `local`, modèle choisi automatiquement (§4.2). Aucune
  migration de données.
- Normalisation identique des deux côtés (même discipline que `normalizeAiConfig` / `cleanEntry`), avec
  tests miroirs.
- Préférences du membre : `stt_provider_<orgId>` et `stt_model_<orgId>` (JSON `{ choix: modèle }`), même
  lecture tolérante que `parseModelPrefs` ; un choix qui n'est plus autorisé retombe sur le défaut de l'org.

### 3.1 `local` — WebGPU / WASM sur le PC

- **Catalogue fermé** de modèles transformers.js, chacun **épinglé sur un commit** (règle actuelle de
  `enginePolicy.ts`, gardée telle quelle : un dépôt Hugging Face réécrit n'atteint pas les appareils).
  Candidats à mesurer :

  | Modèle | Taille indicative | Langues | Usage visé |
  |---|---|---|---|
  | `whisper-tiny` | ~40 Mo | multilingue | appareils faibles, mobiles |
  | `whisper-base` (q8) | ~75 Mo | multilingue | WASM (actuel) |
  | `whisper-small` | ~250 Mo | multilingue | WebGPU (actuel) |
  | `whisper-large-v3-turbo` (q4) | ~760 Mo | multilingue | GPU correct, meilleure qualité |
  | `moonshine-tiny/base` | 6 à 60 Mo | **anglais seul** | à proposer seulement si la langue de la voix est `en` |

- L'admin coche les modèles autorisés ; le membre choisit, ou laisse **« Automatique »** (défaut).
- « Automatique » = recommandation par le profil matériel (réutiliser `getHardwareProfile`, en ajoutant une
  estimation STT à côté de celle du LLM), **puis confirmée par le test de capacité existant**, qui est déjà
  gardé par modèle : on descend d'un cran tant que le verdict est `unable`.
- Le repli WebGPU → WASM devient : modèle choisi en WebGPU → **même modèle** en WASM s'il est raisonnable
  (≤ `small`), sinon le meilleur modèle WASM autorisé.
- Pas de dépôt Hugging Face libre en v1. Option possible plus tard : l'admin saisit un dépôt **et** un commit
  de 40 hexa obligatoire.

### 3.2 `custom` — serveur de l'org (API compatible OpenAI)

- `POST <endpointUrl>/v1/audio/transcriptions` (multipart `file`, `model`, `language`). C'est l'API exposée
  par speaches / faster-whisper-server, le serveur de whisper.cpp, vLLM, LocalAI : un seul adaptateur.
- **Appelé par le navigateur**, jamais par l'API (même règle anti-SSRF que `custom` dans Synco AI).
  Conséquences : CORS à configurer sur le serveur de l'org (à documenter dans la carte de réglage), et pas de
  clé distribuée aux membres (le serveur est sur le réseau de l'org, ou derrière son propre contrôle d'accès).
- Modèles : liste saisie par l'admin, avec un bouton « Lire la liste » (`GET <endpointUrl>/v1/models`) comme
  pour `custom` dans Synco AI.

### 3.3 `gateway` — Synco AI Gateway auto-hébergée

- Nouvelle route dans la passerelle : `POST /audio/transcriptions`, même accès par **ticket court** que
  `/chat`, qui relaie vers un moteur Whisper déclaré dans la configuration de la passerelle
  (`config.rs`). Le navigateur n'a aucune clé à connaître.
- Intérêt par rapport à `custom` : le contrôle d'accès est déjà fait (tickets), CORS aussi.
- Demande un lot dans `Synco_AI_Gateway` (§10, L5).

### 3.4 Cloud — fournisseurs européens à clé

Règle du projet : tout tiers appelé doit être **européen**. Les candidats vérifiés le 2026-12-24 :

| Fournisseur | Pays, nature | Fichier (REST) | Temps réel (flux) | Modèles |
|---|---|---|---|---|
| **Mistral AI** | France, entreprise | `POST https://api.mistral.ai/v1/audio/transcriptions` | **Oui**, WebSocket `…/audio/transcriptions/realtime`, PCM 16 kHz, deltas de texte | `voxtral-mini-transcribe-*`, `voxtral-mini-transcribe-realtime-*` |
| **Scaleway** (Generative APIs) | France, entreprise | `POST https://api.scaleway.ai/v1/audio/transcriptions` (compatible OpenAI, **bêta**) | Non (sortie en flux seulement) | `whisper-large-v3`, `voxtral-small` |
| **OVHcloud** (AI Endpoints) | France, entreprise | `POST https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/audio/transcriptions` (compatible OpenAI) | Non | `whisper-large-v3`, `whisper-large-v3-turbo` |

- **URL de base fixe par fournisseur**, jamais saisie (même règle que `ORG_WEB_BASE_URLS`).
- Clés dans une **colonne chiffrée dédiée** `Organization.transcriptionKeys` (JSON `{ fournisseur: clé }`),
  comme `webSearchKeys`. Option : « Utiliser la clé Mistral de Synco AI » si Mistral y est déjà relié, pour
  ne pas la ressaisir.
- Aucun fournisseur public ou associatif trouvé pour la transcription : tous les candidats sont commerciaux.
- Écartés (hors Europe) : OpenAI, Deepgram, AssemblyAI, Google, Groq. Gladia (France) est à évaluer.

## 4. Côté app : un contrat de moteur

### 4.1 Interface

```ts
interface SpeechEngine {
  readonly label: string;            // « Whisper small, WebGPU » · « Voxtral Mini (Mistral, cloud) »
  readonly location: 'device' | 'org' | 'cloud';
  readonly streaming: boolean;       // vrai : brouillons par deltas (§6)
  load(): Promise<void>;
  transcribe(audio: Float32Array, lang: string): Promise<string>;
  capability(lang: string): Promise<{ verdict: CapabilityVerdict; rtf: number }>;
  dispose(): void;
}
```

Implémentations :

| Moteur | Fournisseurs | Notes |
|---|---|---|
| `LocalWhisperEngine` | `local` | l'actuel `TranscriptionEngine`, avec le modèle en paramètre au lieu de `planFor` |
| `HttpSttEngine` | `custom`, `gateway` | encode la fenêtre en WAV PCM 16 bits (32 Ko/s, ≤ 1 Mo pour 30 s), multipart |
| `RelaySttEngine` | cloud (fichier) | `POST /api/orgs/:orgId/ai/transcription/transcribe` (§5) |
| `StreamingSttEngine` | Mistral temps réel | phase 2 (§6) |

- Une fabrique `createSpeechEngine(choix)` remplace les `new TranscriptionEngine()` de
  `useCallTranscription.ts` et `voiceTranscription.ts`.
- Le **test de capacité** reste pour `local`. Pour les autres, il est remplacé par une mesure de latence
  sur les premières phrases (`onRealtimeFactor` existe déjà) : trop lent → phrases définitives seules.
- **Repli** : si le fournisseur distant échoue (réseau, quota, clé), on **ne bascule pas** silencieusement
  sur un autre fournisseur, ni du local vers le cloud. On affiche l'erreur ; on peut proposer « Passer en
  local » si `local` est activé (c'est un retour vers plus de confidentialité, sans nouvel accord à
  demander).

### 4.2 Choix effectif

`resolveSttChoice(config, prefs, usage: 'calls' | 'voiceNotes')` : choix du membre s'il est activé, permis
pour cet usage et `allowMemberChoice` ; sinon le défaut de l'org s'il est permis pour cet usage ; sinon
`local`. Pur, testé comme `resolveEffectiveChoice`.

## 5. Chemin réseau du cloud — le point à trancher

Les clés cloud sont celles de l'org : on ne peut pas les donner aux navigateurs. Trois façons :

| | Chemin | `synco_api` voit l'audio | Clé exposée | Disponible |
|---|---|---|---|---|
| **A. Relais par l'API** | app → `synco_api` → fournisseur | **Oui** (en transit, rien de stocké) | Non | Tous |
| **B. Jeton éphémère** | l'API obtient un jeton court du fournisseur, l'app appelle le fournisseur | Non | Jeton court seulement | Selon le fournisseur : **à vérifier** (non trouvé pour Mistral, Scaleway, OVH) |
| **C. Par la passerelle de l'org** | app → passerelle → fournisseur, la passerelle tient la clé | Non | Non | Orgs qui ont une passerelle |

**Recommandation : A en v1, C en option, B si un fournisseur le permet un jour.**
Argument : avec un fournisseur cloud, l'audio sort de toute façon du chiffrement de bout en bout ; c'est
déjà le régime `server` des conversations Synco AI (l'API voit les messages en clair pour OpenAI, Mistral…).
Le relais ajoute Synco à la liste de qui voit l'audio, ce que la carte d'accord doit dire (§7).

Garde-fous du relais (`POST /api/orgs/:orgId/ai/transcription/transcribe`) :

- corps borné (une fenêtre ≤ 30 s, ≤ 1,5 Mo, WAV 16 kHz mono seulement), aucune écriture disque, aucun
  journal du contenu ni du texte rendu ;
- pour un **appel** : `transcriptId` obligatoire, l'appelant est participant **et** a accepté
  (`consent_required` comme pour les segments), fournisseur permis pour `calls` ;
- pour un **vocal** : `fileId` obligatoire, droit de lecture du fichier vérifié, fournisseur permis pour
  `voiceNotes`, politique `voice_note_transcription` ;
- quotas par org et par heure (minutes d'audio), sur le modèle de `webQuota.ts`, plus un plafond par
  personne ; état du compte et consommation dans la carte de réglage (comme `provider-status`).

## 6. Temps réel et brouillons

- Les API **fichier** (REST) ne connaissent qu'une fenêtre entière. Les brouillons actuels retranscrivent la
  fenêtre en cours toutes les ~1 à 2 s : en cloud, cela **multiplie la facture** (une phrase de 10 s coûte
  ~5 fois son audio). Donc, par défaut, **phrases définitives seules** pour `custom`, `gateway` et le cloud
  fichier (`draftsEnabled: false`, déjà géré par le pipeline). Brouillons activables pour `custom`/`gateway`
  (le coût est à l'org, pas à un tiers).
- **Phase 2** : `StreamingSttEngine` sur le WebSocket temps réel de Mistral (PCM 16 kHz, deltas
  `transcription.text.delta`, détection de fin de tour). Les deltas deviennent les brouillons, `done` la
  phrase définitive : brouillons sans surcoût. Le relais devient un pont WebSocket dans l'API (A) ou la
  passerelle (C). La VAD locale reste la porte d'entrée : rien n'est envoyé hors parole.

## 7. Consentement et transparence

- **Carte d'accord d'un appel** : elle nomme le moteur et l'endroit.
  - local : « Votre voix sera transcrite sur votre appareil. Rien ne quitte votre ordinateur. »
  - org : « Votre voix sera envoyée au serveur de transcription de votre organisation. »
  - cloud : « Votre voix sera envoyée à **Mistral AI (France)** via le serveur de Synco pour être transcrite.
    Elle n'est pas conservée par Synco. »
- Si le membre a le choix, la carte propose aussi de changer de moteur avant d'accepter.
- **Pastille sur la tuile** et ligne du fichier d'informations : déjà `engine` ; on y ajoute l'endroit
  (« sur l'appareil », « serveur de l'org », « cloud : Mistral AI »). Les autres participants voient donc
  quelle voix est partie vers un tiers.
- **Vocaux** : c'est le **destinataire** qui transcrit la voix **de quelqu'un d'autre**. Envoyer cette voix à
  un cloud est un traitement de la donnée d'un tiers qui n'a rien accepté. Proposition : le cloud n'est
  permis pour les vocaux que si l'admin coche explicitement `uses.voiceNotes` (décoché par défaut pour le
  cloud), avec un avertissement dans la carte de réglage. Voir question Q3.
- Nouvelle politique **`cloud_transcription`** (tous / personne / liste), **fermée par défaut** (PC146) :
  même avec un fournisseur cloud activé, seuls les membres autorisés peuvent l'utiliser. Les fournisseurs
  `custom` et `gateway` restent sous `call_transcription` / `voice_note_transcription`.

## 8. Interface de réglage

- Paramètres de l'org → Synco AI : nouvelle section **« Transcription »**, entre les fournisseurs et la
  recherche web. Même composition que les fournisseurs IA :
  - liste des fournisseurs (local, serveur, passerelle, puis cloud), interrupteur, fournisseur par défaut ;
  - carte par fournisseur : modèles autorisés + défaut, URL (`custom`/`gateway`), clé + « Tester la clé »
    (une vraie transcription d'un court fichier embarqué), case « J'accepte… », usages (appels / vocaux),
    consommation du mois et quotas Synco (comme `WebSearchServiceCard.vue`) ;
  - « Les membres peuvent choisir leur moteur » (`allowMemberChoice`).
- Réglages personnels → Voix (là où se trouve « Langue de ma voix », `voicePrefs.ts`) : « Moteur de
  transcription » et « Modèle » (dont « Automatique » en local), avec, pour le local, la taille à
  télécharger, l'estimation de l'appareil et « Supprimer les modèles téléchargés » (comme `AiSettings.vue`
  pour le LLM local).
- Entrées dans `settingsSearch.ts` ; réglage par Synco AI en conversation (`orgConfigKind`) avec la carte de
  plan habituelle.
- Assistant de mise en route (`setup/`) : une étape facultative « Transcription ».

## 9. Sécurité

- Pas de SSRF : l'API n'appelle que les URL fixes du cloud ; `custom` et `gateway` sont appelés par le
  navigateur.
- Clés : colonne chiffrée, jamais renvoyées, effacées quand le fournisseur est retiré ; même traitement
  qu'au §5 de `orgWebSearch.ts`.
- Relais : authentification, gardes du §5, limitation de débit, corps borné, aucun journal du contenu.
- Modèles locaux : commit épinglé obligatoire, hôte Hugging Face inchangé, ONNX Runtime servi par notre
  origine (`speechAssets.ts`).
- Fournisseurs personnels (clé d'un membre) : **écartés** (décision du 2026-12-24) ; seule l'org
  définit les fournisseurs de transcription.
- Tests qui échouent sans chaque garde du relais (consentement, participant, droit sur le fichier, usage,
  politique, taille).

## 10. Découpage proposé

| Lot | Dépôt | Contenu |
|---|---|---|
| **L1** | app | `SpeechEngine` + fabrique ; `LocalWhisperEngine` paramétré par modèle ; catalogue local épinglé ; « Automatique » (profil + test de capacité) ; réglage personnel du modèle local. Aucun changement d'API. |
| **L2** | api + app | `aiConfig.transcription` (normalisation miroir, tests), écriture par ORG_AI, préférences membre, `resolveSttChoice`, section « Transcription » des paramètres (local seulement au début). |
| **L3** | app | `HttpSttEngine`, fournisseur `custom` (lecture des modèles, test, CORS documenté). |
| **L4** | api + app | Cloud fichier : `transcriptionKeys`, relais avec ses gardes, Mistral puis Scaleway et OVHcloud, test de clé, quotas, consommation ; politique `cloud_transcription` ; carte d'accord nommant le fournisseur. |
| **L5** | gateway + app | Route `/audio/transcriptions` de la passerelle, fournisseur `gateway`. |
| **L6** | api + app | Temps réel Mistral (pont WebSocket), brouillons par deltas. |

L1 apporte déjà le « choix du modèle » sans toucher au modèle de confiance actuel.

## 11. Questions ouvertes (à trancher)

- **Q1. Chemin du cloud** : relais par l'API (A, recommandé) acceptable ? Ou cloud seulement via la passerelle
  de l'org (C), pour que `synco_api` ne voie jamais l'audio ?
- **Q2. Fournisseurs cloud** : Mistral, Scaleway, OVHcloud en v1 ? On garde l'exclusion stricte des
  fournisseurs non européens (OpenAI, etc.), y compris pour les orgs qui ont déjà une clé OpenAI dans Synco AI ?
- **Q3. Vocaux en cloud** : interdits, permis par l'admin (proposé, décoché par défaut), ou soumis aussi à un
  accord de l'expéditeur (par exemple un drapeau « ne pas transcrire en cloud » sur le vocal) ?
- **Q4. Choix du membre** : un membre peut-il choisir un moteur **moins** confidentiel que le défaut de l'org
  (local par défaut, cloud choisi par le membre) ? Proposition : oui, si `cloud_transcription` l'autorise.
- **Q5. Brouillons en cloud fichier** : désactivés (proposé) ou activables par l'admin malgré le surcoût ?
- **Q6. Dépôt Hugging Face libre** pour le local (dépôt + commit saisis par l'admin) : en v1 ou plus tard ?

## 12. Sources (consultées le 2026-12-24)

- Mistral, transcription temps réel : https://docs.mistral.ai/studio/audio/speech_to_text/realtime_transcription
- Mistral, vue d'ensemble audio : https://docs.mistral.ai/studio/audio/overview
- Mistral, Voxtral Transcribe 2 : https://mistral.ai/news/voxtral-transcribe-2/ ; Voxtral 3 : https://mistral.ai/news/voxtral-3/
- Scaleway, API audio compatible OpenAI : https://www.scaleway.com/en/developers/api/generative-apis/audio
- Scaleway, compatibilité OpenAI : https://www.scaleway.com/en/docs/generative-apis/reference-content/openai-compatibility/
- OVHcloud, AI Endpoints Speech to Text : https://docs.ovhcloud.com/en/guides/public-cloud/ai-machine-learning/ai-endpoints-audio-models
- OVHcloud, catalogue whisper-large-v3-turbo : https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog/whisper-large-v3-turbo/
- transformers.js, whisper-large-v3-turbo ONNX : https://huggingface.co/onnx-community/whisper-large-v3-turbo

À vérifier avant L4 : identifiants exacts des modèles Voxtral en vigueur, jetons éphémères chez chaque
fournisseur (option B), limites de taille et de durée par requête, prix.

## 13. État de réalisation (2026-12-24)

Branche `feat/transcription-providers` dans `synco_app-transcription` et `synco_api-transcription`.
Choix retenus pour les questions ouvertes : cloud relayé par l'API Synco (option A), cloud coupé par
défaut pour les notes vocales, brouillons coupés pour les moteurs distants.

Fait :
- L1 moteur local choisi par modèle (tiny, base, small, large-v3-turbo en WebGPU seul), « auto » qui
  descend au modèle que l'appareil tient en temps réel ;
- L2 configuration d'org (`aiConfig.transcription`, clés dans `Organization.transcriptionKeys`
  chiffré), page d'admin Réglages › IA › Transcription, politique `cloud_transcription` ;
- L3 serveur de l'org (navigateur → URL OpenAI-compatible) et passerelle Synco (ticket sgt1
  `purpose: transcription`) côté app et API ;
- L4 relais cloud `POST /ai/transcription/transcribe` (Mistral, Scaleway, OVHcloud), contrôle WAV,
  quota en secondes par personne et par org, test de clé, usage ;
- L5 choix de la personne dans la carte d'accord et « Ma voix », moteur annoncé avant l'accord.

Ajouté ensuite : OpenAI (`/audio/transcriptions`) et Gemini (chat avec l'audio en `input_audio`, faute de route de
transcription), hors UE, permis comme pour Synco AI avec un avertissement à l'admin et dans la carte d'accord.

Écarté : fournisseurs personnels de transcription, seule l'org en définit.

Reste :
- passerelle Rust : route `/v1/audio/transcriptions` et vérification des tickets sgt1 (absentes de
  `Synco_AI_Gateway` main, y compris pour le chat) ;
- `prisma db push` pour la colonne `transcriptionKeys` ;
- L6 temps réel Mistral (WebSocket) avec brouillons distants ;
- build Vite complet et essai manuel sur recipe.
