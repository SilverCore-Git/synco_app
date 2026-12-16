# Transcription des appels : checklist de recette (L19b)

Complète le §7 de `CALL_TRANSCRIPTION_FEATURE.md`. Navigateurs et appareils : Firefox Linux (WASM), Chromium (WebGPU),
Android, iOS 26, Tauri Linux. Prérequis : l'API L19a déployée, `prisma db push` fait, politique `call_transcription`
ouverte (Paramètres > Synco AI > Sécurité), salon vocal chiffré, trois comptes.

## Moteur et consentement

- [ ] Rien n'est téléchargé au lancement de l'app ni en rejoignant l'appel ; le modèle ne l'est qu'après « Accepter » (progression visible).
- [ ] Sans réponse à la carte : aucune transcription, aucune activité du moteur (onglet Réseau : pas de téléchargement du modèle).
- [ ] « Refuser » : pastille « refusé » chez les autres, mention « n'a pas souhaité être transcrit » dans le panneau.
- [ ] « Arrêter de transcrire ma voix » puis « Reprendre » en cours d'appel.
- [ ] Micro coupé : aucune phrase. Silence : aucune phrase (pas d'hallucination).
- [ ] Appareil incapable (simuler en forçant un verdict `unable`) : message sur l'appareil, pastille « non transcrit (appareil) » chez les autres.
- [ ] Firefox Linux : le moteur choisit WASM (`Whisper base, WASM`), qualité de la transcription française à noter.
- [ ] Chromium : WebGPU (`Whisper small, WebGPU`) ; si l'adaptateur est refusé, repli WASM dans un worker neuf.
- [ ] **#1739** : appel de 30 min en WebGPU, mémoire GPU stable (chrome://gpu ou gestionnaire de tâches) ; le worker est recyclé tous les 6 calculs ou 120 s d'audio, sans phrase perdue.
- [ ] Facteur temps réel mesuré par appareil ; bascule automatique en « phrases seules » sur appareil lent.

## Direct

- [ ] Brouillon en gris et italique toutes les ~2 s, remplacé à sa place par la phrase définitive, chez tous.
- [ ] Un membre n'écrit pas au nom d'un autre (le canal ignore un orateur différent de l'identité LiveKit de l'émetteur).
- [ ] Arrivée en cours d'appel : bandeau et carte visibles avant la capture du micro, historique chargé puis direct.
- [ ] Défilement automatique suspendu en remontant, bouton « Revenir au direct ».
- [ ] Mobile : le panneau est une feuille qui monte du bas.
- [ ] Écho sans casque : doublon éventuel de la voix d'un autre (à mesurer).

## Rotation des clés

- [ ] Retrait d'un membre en cours d'appel : il est sorti de la salle ; les phrases suivantes partent sous TrK v+1 (aucun `409` répété).
- [ ] Au-delà de 5 min de renouvellement : marqueur « trou » dans la transcription complète.

## Fin d'appel et dossier

- [ ] Dernier départ ou « Arrêter » : « Enregistrement de la transcription dans les fichiers », puis dossier `Transcriptions d'appels / <salon> / Transcription de l'appel — <salon> — 15-12-2026, 10h42 → 11h17 (35 min)`.
- [ ] Trois types de fichiers : informations, complète, un par personne transcrite (pas pour qui a refusé).
- [ ] Les fichiers sont emballés sous la ThreadKey du salon (pas la clé d'espace) : un membre de l'espace non présent à l'appel ne voit pas le dossier.
- [ ] Finaliseur parti brutalement : un autre participant reprend après l'expiration du bail (5 min).
- [ ] Supprimer son fichier personnel : la fusionnée reste.
- [ ] Onglet Précédentes : dossier ouvrable ; transcription jamais finalisée marquée « transcription perdue ».
- [ ] « Résumer et extraire les tâches » : conversation Synco AI avec la transcription complète jointe ; les tâches passent par la carte de plan.
- [ ] Un fichier de salon rangé dans un dossier d'espace se lit par le chemin des ressources de Synco AI (local, `server`, runtime avec la ThreadKey déléguée) : à vérifier.
