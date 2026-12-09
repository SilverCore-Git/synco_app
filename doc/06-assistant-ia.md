---
title: Assistant IA et recherche sémantique
description: Ce que fait Synco AI, où il tourne (navigateur, serveur ou runtime de l'organisation), comment il agit en votre nom (plan d'action, mode autonome, sous-tâches, mémoire) et ce qui est fermé par défaut.
order: 6
audience: [membre, admin-org]
module: ai
keywords: [Synco AI, assistant, runtime, plan d'action, mode autonome, sous-agents, mémoire, fournisseur, délégation, dock]
updated: 2026-12-08
---

# 6. Assistant IA et recherche sémantique

Synco AI est l'assistant de votre organisation. Il répond à vos questions, résume des salons et des fichiers, et prépare des actions dans Synco. Il agit toujours avec **vos** droits, jamais avec plus.

Ce chapitre s'adresse aux membres et aux administrateurs. Les réglages de l'organisation sont décrits dans le chapitre [Paramètres d'organisation](./07-parametres-organisation.md). Le détail de sécurité est dans [Le runtime Synco AI](./securite/runtime-synco-ai.md).

## Recherche sémantique

Vous formulez votre recherche en langage naturel. Synco indexe le texte de vos fichiers (par exemple les PDF) et retrouve le passage le plus proche du sens de votre question.

## Où tourne Synco AI ?

Votre organisation choisit les fournisseurs disponibles. Il existe trois façons de faire tourner une conversation :

- **Dans votre navigateur** : un modèle local, ou un serveur compatible que vous indiquez. La conversation s'arrête quand vous fermez l'onglet.
- **Par le serveur Synco** : OpenAI, Mistral ou Gemini, avec la clé de l'organisation.
- **Sur le runtime de l'organisation** : un service que votre organisation héberge elle-même. L'agent continue de travailler quand vous fermez l'application.

Ce que voit chaque acteur change selon le choix. Si le contenu part chez un fournisseur cloud, ce fournisseur le lit. L'application vous le dit avant le premier usage.

## Le runtime de l'organisation

Le runtime est un service installé par votre organisation, sur sa propre machine. Il fait tourner Synco AI en arrière-plan.

Sur le runtime, l'agent continue pendant que vous êtes absent. À votre retour, vous retrouvez la conversation, ses étapes et ses résultats. Sur votre appareil, l'agent s'arrête avec l'application.

Un administrateur **appaire** le runtime une seule fois (voir [Appairer le runtime](./07-parametres-organisation.md#appairer-le-runtime-de-lorganisation)). Une organisation a au plus un runtime.

### Confier vos clés au runtime (la délégation)

Pour lire les salons chiffrés à votre place, le runtime a besoin de clés. Vous les lui **confiez** vous-même, depuis la fenêtre **Votre agent**.

- Vous ne confiez que les clés des salons et espaces auxquels vous avez accès. Votre clé personnelle ne quitte jamais votre appareil.
- La délégation a une durée limitée. Passé ce délai sans ouverture de l'application, le runtime perd l'accès. Elle se renouvelle à chaque ouverture.
- Vous pouvez la **révoquer** quand vous voulez. Le runtime efface alors les clés de sa mémoire.
- Si vous perdez l'accès à un salon, le runtime perd l'accès à ce salon.
- Ce que le runtime a déjà lu reste connu de lui. La révocation n'efface pas le passé.

Quand l'empreinte du runtime change, l'application refuse de continuer et vous demande de **vérifier** avant d'accepter la nouvelle clé. Comparez l'empreinte avec celle affichée par le runtime.

### Passer en arrière-plan et revenir

Dans une conversation, le sélecteur permet de **basculer** sur le runtime. La conversation continue alors sans l'application. Vous pouvez revenir en local : la conversation revient sur votre appareil.

Le **dock** de Synco AI reste à portée de main. Ouvrez-le avec **Ctrl+J** (**Cmd+J** sur Mac). Il ne s'ouvre jamais tout seul. Il montre les conversations en cours, leur état et l'étape atteinte (« étape 3/7 »). Une notification vous prévient quand l'agent attend une réponse ou a terminé. Elle ne contient jamais le texte de la conversation.

Si le runtime est hors ligne, votre délégation reste en place et reprend à son retour. Une attente de confirmation sans réponse finit par échouer (7 jours par défaut, réglable par l'administrateur, 1 heure au minimum).

## Le plan d'action

Par défaut, l'agent **propose** et vous **décidez**. Quand il veut modifier quelque chose dans Synco (créer des salons, envoyer des messages, créer des tâches), il prépare un **plan d'action** : une liste d'actions sous forme de carte.

- Vous acceptez tout, une partie, ou rien. Chaque action est cochée un par un si elle est sensible.
- Un plan compte au plus 100 actions. Au-delà, l'agent le découpe.
- Les actions s'exécutent en parallèle quand elles ne dépendent pas l'une de l'autre. Le **graphe** du plan montre qui attend qui.
- Si une action échoue, seules celles qui en dépendent sont sautées. Les autres continuent.
- Les actions qui utilisent vos clés s'exécutent **sur votre appareil**. L'application doit donc être ouverte pour ces étapes. Le plan attend votre retour.
- **Arrêter** interrompt le plan : plus aucune nouvelle action ne démarre, celles en cours vont à leur terme.
- Un plan accepté qui expire déclenche un bilan de l'agent.
- Un plan se reprend depuis un autre appareil.

Rien n'est exécuté avant votre clic. Les actions sensibles ne sont jamais acceptées d'avance.

## Le mode autonome

Dans le mode autonome, vous laissez Synco AI **créer des salons sans vous demander** pendant que vous êtes absent. Il est fermé par défaut.

1. Un administrateur doit d'abord l'autoriser pour vous (voir [Politiques de l'organisation](./07-parametres-organisation.md#politiques-de-synco-ai)).
2. Vous l'activez vous-même, dans **Votre agent**, après avoir lu l'avertissement et coché **J'ai compris**.
3. Un badge **Autonome** s'affiche tant qu'il est actif.

Ce que le mode autonome change :

- l'agent crée des salons et y écrit ses messages, signés comme venant de l'agent. Il peut mentionner des membres et en ajouter aux salons qu'il crée ;
- le texte d'un message qu'il envoie est engagé par votre validation : chaque lecteur peut le vérifier.

Ce qu'il ne change pas :

- il ne modifie jamais la configuration de l'organisation sans votre clic ;
- les actions sensibles restent soumises à votre validation.

Si l'administrateur retire l'autorisation, votre délégation autonome est révoquée. Vos conversations restent en pause, puis reprennent en mode plan à votre prochaine ouverture.

## Étapes, sous-tâches et ressources

### Étapes

Pour une demande qui demande plusieurs étapes, l'agent affiche une carte **Étapes**, mise à jour au fil du travail (20 étapes au plus). Elle informe. Elle n'engage rien : seul le plan d'action modifie votre organisation.

### Sous-tâches (sous-agents)

L'agent peut confier une sous-tâche à un assistant secondaire, par exemple « résume ces deux salons en parallèle ». La carte **Sous-tâche** montre le modèle utilisé, l'état, la durée et le nombre de tokens.

- Une sous-tâche a **au plus les droits de l'agent principal**.
- Elle ne modifie votre organisation que par le plan que vous validez (ou les règles du mode autonome).
- Elle ne peut pas utiliser à la fois vos clés de chiffrement et le web.
- L'agent lance 8 sous-tâches au plus par tour. Il continue seul pour le reste.
- **Arrêter** les stoppe toutes. Si le runtime s'arrête brutalement, la sous-tâche est marquée « résultat inconnu » et n'est jamais relancée seule.
- Les sous-tâches ne fonctionnent que sur le runtime.

Synco choisit pour chaque sous-tâche un modèle économique, habituel ou puissant, parmi la liste de l'administrateur. Le tour principal garde le modèle que vous avez choisi.

Si l'agent veut un **autre fournisseur** pour une sous-tâche, une carte vous demande votre accord : **une fois**, **pour cette conversation**, **toujours autoriser** (révocable dans les réglages IA) ou **refuser**. Après un refus, la sous-tâche tourne avec le fournisseur de la conversation.

### Joindre des ressources

Avec **Joindre**, **@** ou **Demander à Synco AI**, vous attachez à la conversation un salon, un fichier, une tâche. 20 ressources au plus.

- L'agent ne reçoit pas une copie : il lit la ressource quand il en a besoin, avec vos droits du moment.
- Si vous perdez l'accès à un salon joint, l'agent ne peut plus le lire.
- **Messages privés** : vous pouvez joindre un extrait d'un message privé (200 messages et 64 Kio au plus). Un avertissement s'affiche à chaque fois : le contenu part vers le runtime et le fournisseur d'IA. L'autre personne n'est pas prévenue. Cochez la case pour confirmer.

### Fichiers de l'agent

L'agent peut vous envoyer un fichier texte dans la conversation. Vous pouvez l'enregistrer dans un espace.

### Accès au web

L'agent peut chercher sur internet et lire des pages publiques, depuis le runtime. L'accès est fermé par défaut : un administrateur l'ouvre, puis chaque membre autorisé l'active lui-même. Une recherche qui semble contenir une information de Synco vous est montrée avant d'être envoyée.

## La mémoire

La mémoire est **explicite**. Rien n'est retenu sans votre clic.

- Quand vous dites « retiens que… », l'agent propose une carte **Retenir**. Cliquez pour enregistrer. Ne cliquez pas, rien n'est écrit.
- Vous ajoutez, modifiez et effacez vos souvenirs dans **Réglages IA › Mémoire** (500 caractères par souvenir, 100 au plus par organisation).
- L'interrupteur **Utiliser ma mémoire** coupe l'usage sans rien effacer. **Tout effacer** vide la liste.
- Un souvenir est effacé un an après sa dernière modification. Le bouton **Garder** prolonge ce délai.
- Si vous quittez l'organisation, votre mémoire de cette organisation est effacée.
- Elle est chiffrée de bout en bout. Une réponse qui s'en sert l'indique (« 1 souvenir utilisé »).
- Elle est fermée par défaut : l'administrateur doit d'abord l'ouvrir.

## Vos fournisseurs personnels

Si l'administrateur l'autorise, vous ajoutez votre propre fournisseur (votre clé OpenAI, Mistral ou Gemini, ou votre serveur) dans **Réglages IA › Mes fournisseurs**.

- Un avertissement à cocher précise que vos conversations partent chez ce fournisseur, sous votre compte, sans contrat de votre organisation.
- La clé n'est jamais réaffichée. Les administrateurs voient que vous avez ajouté un fournisseur. Ils ne voient jamais la clé.
- Ils peuvent **bloquer** votre fournisseur : la clé est alors effacée tout de suite et vous voyez « Fournisseur interdit par l'administrateur de votre organisation ».
- Un fournisseur personnel ne sert **pas** sur le runtime en v1. Une conversation en arrière-plan utilise les fournisseurs de l'organisation, et l'application vous l'indique à la bascule.

## Régler l'organisation en parlant à Synco AI

Vous pouvez demander « active le module Agenda » ou « ajoute Mistral ». L'agent prépare un plan. **Vous validez toujours**, même en mode autonome.

- Il ne propose que ce que vous pourriez faire vous-même à l'écran. Sans la permission, il est refusé.
- Tout ce qui **augmente** ce que Synco AI peut faire apparaît dans une section **rouge** de la carte, avec une phrase par effet.
- Une **clé d'API** ne se tape jamais dans la conversation. L'agent ouvre une carte de saisie sécurisée. Si vous collez une clé dans le chat, le message est bloqué et la zone masquée.

## Ce qui est fermé par défaut

| Fonction | Par défaut | Qui l'ouvre |
|---|---|---|
| Runtime de l'organisation | Aucun runtime | Un administrateur appaire, puis autorise des membres |
| Mode autonome | Personne | L'administrateur autorise, puis chaque membre l'active |
| Accès au web | Personne | L'administrateur ouvre, puis chaque membre l'active |
| Sous-agents | Personne | L'administrateur |
| Mémoire de l'agent | Personne | L'administrateur, puis chaque membre allume son interrupteur |
| Fournisseurs personnels | Personne | L'administrateur |
| Modifier la configuration | Jamais sans votre clic | Personne : toujours validé |

L'accès de l'agent à vos salons n'existe que si vous avez délégué vos clés au runtime. Il se limite à votre périmètre.

## Statistiques

L'onglet **Statistiques** des réglages IA montre votre usage : tokens, durée, sous-tâches par modèle. Il ne montre jamais le contenu des conversations.

## Vos données

**Mes données** (dans vos paramètres) liste ce que Synco AI garde sur vous : conversations, mémoire, fournisseurs personnels, accords de fournisseur. Vous pouvez en demander l'export.

## Ce que Synco AI ne fait pas

- Il n'agit jamais sans votre accord, sauf les créations de salons du mode autonome que vous avez activé.
- Il n'a accès ni à votre clé personnelle ni à vos messages privés, hors extrait que vous joignez.
- Il ne modifie jamais la configuration de l'organisation sans validation.
- La **transcription des appels** est prévue plus tard. Elle n'existe pas aujourd'hui.

## Voir aussi

- [Paramètres d'organisation](./07-parametres-organisation.md)
- [Le runtime Synco AI : modèle de sécurité](./securite/runtime-synco-ai.md)
- [Assistant IA et recherche (sécurité)](./securite/10-assistant-ia-et-recherche.md)
