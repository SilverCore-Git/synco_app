# 14 — Le runtime Synco AI : modèle de sécurité

| | |
|---|---|
| **Date** | 2026-12-08 |
| **Public** | Administrateurs d'organisation et personnes chargées de la sécurité |
| **Sources** | Spécification du runtime (`synco_ai_runtime/docs/plan/`, en particulier 00, 03, 10, 12, 14, 15), `docs/donnees-du-runtime.md`, résumés produit de `synco_api/vibe/features/SYNCOAI_*.md` |
| **Statut** | Décrit la refonte Synco AI telle que spécifiée et livrée. La recette manuelle ([recette-syncoai-refonte.md](../recette-syncoai-refonte.md)) valide ce qui ne peut être vérifié qu'à la main. |

> **Fraîcheur.** Ce document décrit un état daté. Avant de l'utiliser comme référence contractuelle, rejouez la
> vérification sur la spécification du runtime, qui fait foi en cas d'écart.

Ce chapitre complète [10 — Assistant IA et recherche sémantique](./10-assistant-ia-et-recherche.md), qui décrit les
régimes d'avant la refonte (navigateur, passerelle, serveur). Il traite le **mode runtime** et les fonctions
agentiques ajoutées avec lui. Le vocabulaire est expliqué dans [06 — Assistant IA](../06-assistant-ia.md).

---

## 1. Ce qui est protégé

- Le **contenu** des conversations avec Synco AI et le contenu chiffré de bout en bout de l'organisation (messages, fichiers, documents).
- Les **clés** : la clé personnelle et les clés d'identité de chaque utilisateur ne quittent jamais ses appareils ; les clés de l'organisation confiées au runtime ; la clé privée du runtime.
- L'**autorité** : seules les actions permises à l'utilisateur sont exécutées en son nom.

## 2. Le modèle en bref

Une organisation héberge elle-même un **runtime**. Il se comporte comme un **appareil temporaire de l'utilisateur, limité à l'organisation**. Il n'est pas un appareil de l'utilisateur : il ne reçoit jamais sa clé personnelle ni ses clés d'identité.

```
Appareil (navigateur, mobile, bureau)
  détient la clé personnelle et les clés d'identité ; signe les certificats, mandats et enveloppes
  │
  ├── HTTPS ──▶ API Synco : droits, registre des runtimes, tickets, délégations (opaques),
  │             conversations chiffrées, outils « serveur », notifications
  │                     ▲
  │                     │ canal interne : requêtes signées par le runtime
  │
  └── WSS direct + ticket ──▶ Runtime (chez l'organisation)
                              superviseur : seule clé privée du runtime, ouvre les délégations
                                 │ tube : les clés d'UNE conversation seulement
                                 ▼
                              worker : un processus isolé par conversation active
```

### 2.1 Les huit mesures obligatoires

1. **Certificat du runtime** : sa clé publique, son adresse et l'organisation sont signées par un administrateur avec sa clé d'identité à l'appairage.
2. **Preuve de possession** : avant toute délégation, l'appareil se connecte directement au runtime et lui fait signer un défi aléatoire.
3. **Épinglage à la première vue** : chaque appareil retient la première clé du runtime d'une organisation. Un changement est refusé et affiché comme alerte. Aucune délégation silencieuse vers une nouvelle clé.
4. **Empreinte vérifiable** : le runtime affiche son empreinte dans son tableau de bord, Synco l'affiche à l'utilisateur, qui peut comparer.
5. **Délégation liée à son contexte** : chaque enveloppe de délégation contient l'utilisateur, l'organisation, l'identifiant du runtime, le périmètre et l'expiration. Une enveloppe copiée vers un autre runtime, une autre organisation ou un autre utilisateur ne s'ouvre pas.
6. **Expiration à double verrou** : dans l'enveloppe et dans l'autorisation côté API. L'API ne sert aucun contenu chiffré hors autorisation valide.
7. **Séparation superviseur et workers** : seul le superviseur détient la clé privée du runtime. Un worker ne reçoit que les clés de sa conversation, par un tube, jamais sur disque.
8. **Clé privée du runtime chiffrée au repos** (`systemd-creds` ou TPM quand disponible, sinon phrase de passe au démarrage).

### 2.2 Le bac à sable des workers

Chaque worker n'a pas de système de fichiers (racine vide en lecture seule), pas de réseau IP, ne voit pas les autres processus, ne peut pas lancer de programme et n'a aucun privilège. Il atteint trois choses seulement, par des relais du superviseur :

- le fournisseur d'IA **de sa propre conversation** (le superviseur ajoute la clé ; le worker ne la voit pas) ;
- l'API Synco, par des requêtes signées par le superviseur et des chemins en liste fermée ;
- le web, seulement si l'accès est ouvert, et le CDN pour lire un fichier d'espace.

Chaque worker a des plafonds de mémoire (512 Mio, sans espace d'échange), de processeur et de processus. Un worker qui dépasse est tué sans affecter les autres. Les sous-tâches sont des workers enfants isolés de la même façon, sans la clé de la conversation.

### 2.3 Les autorisations

- **Tickets** : l'API signe des tickets courts pour se connecter au runtime et à la passerelle. Leur domaine de signature diffère de celui du CDN : un ticket de l'un n'est pas accepté par l'autre. Un ticket d'une autre organisation ou d'un autre runtime est refusé.
- **Canal interne** : toute requête du runtime à l'API est signée, datée (fenêtre de 60 s) et non rejouable.
- **Autorisation de session** : créée à la bascule d'une conversation. Elle permet au runtime d'agir pour cet utilisateur sur cette conversation seulement, et l'API la contrôle avant toute lecture.
- **Permissions de l'utilisateur** : un outil exécuté par l'agent passe par les mêmes services que la route HTTP correspondante, avec les droits de l'utilisateur.
- **Plan d'action** : l'agent propose, l'appareil de l'utilisateur exécute avec ses clés, après son clic. En mode autonome, le runtime ne crée que des salons, et le texte de ses messages est engagé par une déclaration signée par l'utilisateur.
- **Configuration de l'organisation par la conversation** : toujours exécutée par l'appareil, toujours validée, même en mode autonome. L'agent n'a aucune route d'écriture de ces réglages. Les clés d'API passent par une carte de saisie sécurisée et jamais par le modèle.
- **Fermé par défaut** : mode autonome, accès web, sous-agents, mémoire de l'agent et fournisseurs personnels sont à « Personne » tant qu'un administrateur ne les ouvre pas.

### 2.4 Quand un membre perd l'accès

- Départ de l'organisation ou perte d'un salon ou espace : l'API supprime les entrées de clés correspondantes et refuse de servir ce contenu au runtime.
- Retrait d'un membre : les clés du salon ou de l'espace sont **renouvelées** (rotation) pour que le contenu futur ne soit plus lisible avec l'ancienne clé. La rotation protège le futur, pas le passé.
- Désappairage du runtime : les conversations repassent en local, les workers s'arrêtent.
- Retrait de l'autorisation du mode autonome : la délégation autonome est révoquée.

---

## 3. Ce que voit qui

Le tableau décrit le **mode runtime**. Les autres régimes sont dans [10](./10-assistant-ia-et-recherche.md).

| | Appareil de l'utilisateur | API Synco | Runtime | Fournisseur d'IA |
|---|---|---|---|---|
| **Texte des conversations** | Clair | Chiffré (clé propre à la conversation). Aucune clé de lecture | Clair, le temps du travail, pour les conversations qu'il fait tourner | Clair pour tout ce qui lui est envoyé : consignes, extraits lus par l'agent, résultats d'outils |
| **Clé personnelle, clés d'identité** | Oui | Non | Jamais | Non |
| **Clés de salons et d'espaces** | Oui | Chiffrées pour l'utilisateur ; copie de délégation opaque | Seulement celles que l'utilisateur lui a confiées, en mémoire ; perdues à la révocation ou à l'arrêt | Non |
| **Messages privés** | Oui | Chiffrés | Jamais : leurs clés ne sont jamais déléguées. Seulement un extrait que l'utilisateur joint à une conversation | L'extrait joint, comme le reste de la conversation |
| **Mémoire de l'agent** | Clair | Chiffrée de bout en bout. Le runtime ne peut pas en écrire | Lit les souvenirs de l'utilisateur délégant, en mémoire | Le fournisseur reçoit les souvenirs injectés dans la conversation |
| **Plan d'action** | Clair | Chiffré. Elle voit des métadonnées (état, nombre) et, le temps du plan, quel objet créé correspond à quelle action | Clair | Clair, s'il fait partie du contexte de la conversation |
| **Clés d'API des fournisseurs de l'organisation** | Saisies par l'administrateur, jamais réaffichées | Chiffrées au repos côté serveur. Jamais envoyées au runtime | Dans la configuration du runtime, vues par le superviseur seulement | Les reçoit pour s'authentifier |
| **Clé d'un fournisseur personnel** | Saisie par le membre | Chiffrée au repos côté serveur. Les administrateurs ne la voient jamais | Non (pas de fournisseur personnel en mode runtime) | La reçoit pour s'authentifier |
| **Recherche web** | Montre la requête quand elle semble contenir une information de Synco | Non | Envoie la requête au service de recherche | Non |
| **Notifications** | Affiche l'événement, sans texte de conversation | Envoie la notification (type et métadonnées, pas de contenu) | Ne transmet aucun contenu | Non |

Précisions :

- **Sur le disque du runtime** : seulement des identifiants et des compteurs (historique du tableau de bord, autorisations, empreintes de clés de membres, créations de salons). Jamais de texte de conversation, de fichier, de clé de salon ni de clé privée d'utilisateur. Le détail et les durées sont dans `docs/donnees-du-runtime.md` du dépôt du runtime. L'organisation répond aux demandes d'effacement pour ce qu'il garde (commande `privacy forget-user`).
- **Tableau de bord du runtime** : il montre l'usage (jetons, coût estimé, processeur, mémoire) et la chronologie des sessions. **Jamais** le contenu des conversations. Il est protégé par un mot de passe local propre à l'hôte, indépendant de Synco.
- **Journaux** : le runtime, l'API et la passerelle ne journalisent ni clé, ni ticket, ni contenu, ni argument d'outil.
- **Régime serveur** (OpenAI, Mistral, Gemini via l'API, sans runtime) : les souvenirs injectés et les extraits de messages privés passent **en clair par l'API**, comme le reste de la conversation dans ce régime. Cela est indiqué dans « Mes données ».
- **Sauvegardes et journaux système de l'hôte du runtime** : hors du périmètre de Synco. L'organisation doit les traiter.

---

## 4. Risques assumés en v1

Chaque point ci-dessous est écrit dans la spécification ou dans les décisions du chantier. Les numéros PC renvoient au journal de décisions du chantier.

### 4.1 Le runtime et ses clés

- **Un runtime compromis expose les données des utilisateurs qui lui ont confié leurs clés.** Le bac à sable et la séparation réduisent la portée d'un worker, pas celle de la machine hôte.
- **Ce que le runtime a déjà vu reste vu** après une révocation ou une perte d'accès. La rotation des clés protège le contenu futur, jamais l'historique antérieur. L'ex-membre garde aussi ce qu'il avait déjà.
- **Premier contact (épinglage à la première vue)** : au tout premier contact, la clé d'un utilisateur vient de l'API. Si l'administrateur efface les épingles d'une personne (`forget-user`), un changement de clé survenu entre l'effacement et le contact suivant ne serait pas détecté. La commande l'affiche.
- **L'appartenance aux salons est décidée par l'API.** Un serveur malveillant peut garder un ex-membre dans une liste ou ne jamais exiger la rotation après un départ volontaire. Aucun mécanisme côté appareil ne le corrige.
- **Utilisateur banni** : si la révocation de ses délégations au bannissement échoue, il peut obtenir un ticket de passerelle jusqu'à 15 secondes plus tard. La révocation ou la passe de maintenance (60 s) ferme ensuite l'accès.

### 4.2 Les fournisseurs d'IA

- **Le contenu envoyé à un fournisseur d'IA cloud lui est lisible.** C'est vrai pour les fournisseurs de l'organisation et pour les fournisseurs personnels, ces derniers sans contrat de l'organisation.
- **Passerelle** : un serveur Synco malveillant peut désigner un autre hôte public. Il n'en reçoit que le ticket de passerelle (émis par lui) et le contenu, que le fournisseur voit de toute façon.
- **Worker compromis** : il peut **utiliser** la clé du fournisseur de sa conversation par le relais, dans ses quotas, pour le chat ou la liste des modèles. Il ne peut ni l'exfiltrer, ni joindre un autre hôte, ni appeler une autre route du fournisseur.
- **Extraits de messages privés** : les mots d'une personne qui n'est pas prévenue partent vers le runtime et le fournisseur d'IA. L'autre personne n'est pas informée en v1 (PC142). Atténué par l'avertissement à chaque jointure, un extrait borné et figé, et l'absence de toute clé de message privé.
- **Un fournisseur personnel ne sert pas sur le runtime en v1** (PC143). Ce n'est pas un risque mais une limite : une conversation en arrière-plan utilise les fournisseurs de l'organisation.

### 4.3 L'agent et ses garde-fous

- **Sous-agents aux droits du parent** (PC131) : un message piégé lu par une sous-tâche peut la pousser à exécuter un outil automatique ou à proposer des actions. La quarantaine d'une sous-tâche en lecture seule est perdue. Bornes : rien de sensible sans le plan validé, jamais à la fois les clés et le web, 10 outils automatiques par sous-tâche, aucune relance automatique, plafonds par tour. Le risque est celui de l'agent principal qui lirait le même message.
- **Descriptions d'outils servies par l'API** : elles sont du texte d'instruction contrôlé par le serveur. Un serveur malveillant peut déjà orienter l'agent par là. Un durcissement (manifeste signé, empreinte affichée) est possible plus tard.
- **Configuration par la conversation** : l'agent peut proposer d'élargir ses propres pouvoirs (accès web, mode autonome, sous-agents). Bornes : exécution par l'appareil seulement, validation toujours, section rouge pour toute hausse, permission préalable. Le risque résiduel est un utilisateur qui coche sans lire.
- **Mode autonome (PC57)** : pour la création d'un salon en mode autonome, l'API ne recontrôle pas les références (par exemple l'espace ou la catégorie) venues d'une action précédente. Un runtime fautif pourrait créer le salon dans un autre espace ou une autre catégorie où l'utilisateur a déjà le droit de créer. Les droits de la route et la signature de l'agent s'appliquent, et la création est tracée.
- **Plan d'action** : pendant l'exécution d'un plan, l'API sait quel objet créé correspond à quelle action (métadonnée sans contenu, effacée à la clôture, PC47 et PC56). Le condensat d'une action refusée reste devinable si ses arguments ont peu d'entropie.
- **Autre fournisseur pour une sous-tâche** : la carte de demande interrompt un travail de fond. Atténué par « Toujours autoriser », révocable.

### 4.4 Détails de format et d'exploitation

- **Fichiers d'espace de l'ancien format** : seule l'authenticité des morceaux est prouvée. La substitution par un autre fichier de la même clé d'espace n'est pas détectable ; le résultat porte la mention `legacyFormat`.
- **Fichiers d'espace du format récent** : le manifeste lie le nom et la taille du clair, mais pas l'identifiant d'enregistrement ni l'espace. Un fichier valide de la même clé d'espace présenté sous un autre enregistrement de même nom serait accepté. Borné par le contrôle d'accès de l'API.
- **Tableau de bord** : un attaquant qui dispose de beaucoup d'adresses réelles garde un débit d'environ une tentative toutes les 5 secondes une fois le seuil atteint (environ 700 par heure), contre un mot de passe d'au moins 12 caractères.
- **Régime serveur** : souvenirs et extraits de messages privés en clair par l'API (voir section 3).
- **Capacité** : à 1 000 membres, un runtime au plafond par défaut (8 workers) se sature vite, les sous-tâches consommant des places. Une réserve de moitié protège les conversations.

---

## 5. Ce que le runtime ne fait pas

- Il ne reçoit ni la clé personnelle, ni une clé d'identité, ni une clé de message privé, ni une clé de support.
- Il n'accède à aucune autre organisation.
- Il ne modifie jamais la configuration de l'organisation.
- Il ne relance jamais seul un outil qui modifiait quelque chose quand il a planté : le résultat est marqué « inconnu ».
- La **transcription des appels** n'en fait pas partie. Elle est prévue plus tard, hors de cette refonte.

## 5 bis. RGPD dans le panel admin de l'app

Les écrans RGPD de l'équipe Synco sont dans l'app, sous `/root/privacy`. La garde du routeur n'est qu'un confort d'affichage : le serveur décide de tout (`authMiddleware`, `banMiddleware`, `adminMiddleware`, puis rôle référent pour les actions sensibles). Le jeton est celui de l'app ; il n'y a ni client ni audience dédiés.

Purge, effacement, changement de durée, export et ouverture d'une fiche exigent : aperçu, motif, phrase tapée, puis confirmation de l'appareil (PIN local, passkey, biométrie ou extension) juste avant l'envoi. Cette confirmation est locale et ne prouve rien au serveur. Sur un coffre qui s'ouvre sans interaction (trousseau de l'app de bureau), une reconnexion Keycloak de moins de 5 minutes est exigée et vérifiée par le serveur (`auth_time`). Un compte sans coffre local ne peut pas faire ces actions. Aucune donnée admin n'est gardée sur l'appareil ; l'état est vidé en quittant la section.

## 6. À faire par l'organisation

- Appairer le runtime **après avoir comparé l'empreinte** avec celle du terminal.
- Protéger la machine et ses sauvegardes comme les données qu'elle manipule : un runtime compromis expose les données des membres qui lui ont délégué.
- Choisir une durée de délégation courte (de 1 heure à 30 jours).
- Garder fermées les politiques dont l'organisation n'a pas l'usage.
- Traiter les sauvegardes et les journaux système du runtime dans sa politique de conservation.

## Voir aussi

- [10 — Assistant IA et recherche sémantique](./10-assistant-ia-et-recherche.md)
- [12 — Périmètre, limites et modèle de menace](./12-perimetre-limites-modele-de-menace.md)
- [Recette de la refonte Synco AI](../recette-syncoai-refonte.md)
