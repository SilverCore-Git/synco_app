---
title: Paramètres d'organisation
description: Panneau de configuration de l'organisation, dont les réglages de Synco AI (fournisseurs, runtime, politiques de sécurité, fournisseurs privés), les webhooks et le panneau d'administration global.
order: 7
audience: [admin-org, admin-instance]
module: socle
keywords: [paramètres, rôles, permissions, Synco AI, runtime, appairage, politiques, fournisseurs privés, webhooks]
updated: 2026-12-08
---

# 7. Paramètres d'Organisation

Les gestionnaires et administrateurs d'une organisation ont accès à un panneau de configuration central pour administrer leur espace de travail.

## Panneau de Configuration de l'Organisation

Accessible via l'icône de paramètres de l'organisation, il est divisé en plusieurs catégories clés :
- **Paramètres généraux** : Pour gérer les informations de base de l'organisation (nom, logo) et sa visibilité.
- **Gestion des Membres** : Pour visualiser la liste des membres, inviter de nouveaux collaborateurs et ajuster leurs rôles et permissions respectifs.
- **Rôles & Permissions** : Pour définir ce que chaque rôle a le droit de faire dans l'organisation.
- **Webhooks** : Pour connecter des outils extérieurs à vos salons (voir le chapitre dédié).
- **Stockage** : Pour avoir une vue d'ensemble sur l'espace de stockage utilisé par les fichiers de l'organisation et gérer l'allocation.
- **Synco AI** : Pour configurer l'assistant (fournisseurs, runtime, sécurité). Voir la section suivante.
- **Statistiques** : Pour suivre l'activité de l'organisation.

## Synco AI

Cette section est réservée aux membres ayant la permission **Synco IA**. Elle se trouve dans **Paramètres de l'organisation › Synco AI** et comporte quatre onglets : **Fournisseurs**, **Fournisseurs privés**, **Runtime** et **Sécurité**.

Si le module Synco AI n'est pas inclus dans l'abonnement, les réglages sont grisés.

### Fournisseurs

Activez les fournisseurs que les membres peuvent utiliser (local ou auto-hébergé, OpenAI, Mistral, Gemini, serveur compatible), puis choisissez celui proposé par défaut. Chaque membre peut ensuite en choisir un autre dans l'assistant.

- Pour un fournisseur cloud, cochez **J'ai compris** : le contenu des conversations part chez ce fournisseur.
- Pour chaque fournisseur, vous pouvez indiquer un modèle **économique**, un modèle **habituel** et un modèle **puissant**. Synco choisit parmi eux pour les sous-tâches. Un modèle absent de la liste est refusé.
- Les clés des fournisseurs ne sont jamais réaffichées après l'enregistrement.
- La **profondeur de réflexion par défaut** règle combien l'IA réfléchit avant de répondre. Chaque membre peut l'ajuster pour lui-même.
- Vous pouvez aussi demander ces réglages à Synco AI en conversation. Vous validez toujours le plan avant qu'il s'applique (voir [Assistant IA](./06-assistant-ia.md#régler-lorganisation-en-parlant-à-synco-ai)).

### Appairer le runtime de l'organisation

Le **runtime** est un service que votre organisation héberge sur sa propre machine. Il fait tourner Synco AI en arrière-plan, même quand l'application est fermée. Une organisation a au plus un runtime.

Pour l'appairer :

1. Installez le runtime et démarrez-le. Il affiche un **code d'appairage** et son **empreinte**.
2. Ouvrez l'onglet **Runtime**, section **Appairer un runtime**.
3. Saisissez l'**adresse** du runtime et le **code d'appairage**, puis cliquez sur **Vérifier le runtime**.
4. Comparez l'empreinte affichée avec celle du runtime. Si elle ne correspond pas, n'allez pas plus loin.
5. Cliquez sur **Appairer ce runtime**.

En appairant, vous **certifiez** ce runtime pour toute l'organisation avec votre clé de signature. Seul un administrateur peut le faire. Si le code ne correspond pas à l'empreinte, rien n'est enregistré.

Chaque appareil retient la première empreinte vue. Si elle change, l'application refuse et demande de vérifier avant d'accepter.

Pour retirer le runtime, utilisez **Désappairer** (une confirmation est demandée). Les conversations qui tournaient sur le runtime repassent en local et les délégations des membres sont révoquées.

### Politique du runtime

Dans l'onglet **Runtime**, section **Politique du runtime** :

- **Autoriser le mode runtime dans l'organisation** : désactivé, aucune conversation ne peut tourner sur le runtime et les délégations sont refusées.
- **Durée maximale d'une délégation** : 1 heure, 1 jour, 7 jours ou 30 jours. Passé ce délai sans ouverture de l'application, le runtime perd l'accès aux clés du membre. Elle se renouvelle à chaque ouverture.
- **Confirmation par outil, en l'absence de l'utilisateur** : pour chaque outil, **Demander** (défaut), **Automatique** ou **Refuser**. Les outils sensibles ne peuvent pas être mis en automatique.

### Politiques de Synco AI

L'onglet **Sécurité** regroupe les réglages « pratiques mais moins sûrs ». Pour chacun, vous choisissez qui peut l'utiliser : **tout le monde**, **personne**, ou **une liste de membres** que vous choisissez par recherche. Chaque personne l'active ensuite elle-même, après un avertissement.

| Réglage | Par défaut | Ce que ça permet |
|---|---|---|
| Mode runtime | Selon la configuration de l'onglet Runtime | Faire tourner ses conversations sur le runtime |
| Mode autonome | Personne | L'agent crée des salons sans demander, en l'absence du membre |
| Accès au web | Personne | L'agent cherche sur internet depuis le runtime |
| Sous-agents | Personne | L'agent lance des sous-tâches |
| Mémoire de l'agent | Personne | Chaque membre peut garder des souvenirs |
| Fournisseurs IA privés | Personne | Chaque membre ajoute son propre fournisseur |
| Acceptation automatique des outils | Tout le monde | Réglage local de chaque membre, jamais pour une action sensible |

Ce qu'il faut savoir :

- **Tout est fermé par défaut**, sauf l'acceptation automatique des outils. Ouvrir un réglage est un choix de l'administrateur.
- Retirer un membre d'une politique a un effet immédiat. Par exemple, retirer le mode autonome révoque sa délégation autonome, et retirer les fournisseurs privés efface ses clés. L'écran vous annonce le nombre de personnes touchées avant l'enregistrement.
- **Voir le journal** liste chaque changement. Il est gardé un an.
- Si vous ouvrez **Accès au web**, vous choisissez de fait le service de recherche déclaré par le runtime. Le nom du service s'affiche dans l'écran.

### Fournisseurs privés

Dans l'onglet **Fournisseurs** : cochez les types de fournisseurs que les membres peuvent brancher (OpenAI, Mistral, Gemini, serveur compatible, passerelle). Cela n'a d'effet que si la politique **Fournisseurs IA privés** de l'onglet Sécurité est ouverte.

L'onglet **Fournisseurs privés** liste ce que les membres ont ajouté : membre, type, libellé, modèle, date, état. Il ne montre **jamais** la clé, ni quand un fournisseur est utilisé. La liste est paginée et se filtre par membre ou par type.

Vous pouvez **bloquer** une ligne. La clé du membre est alors effacée immédiatement. Le membre voit « Fournisseur interdit par l'administrateur de votre organisation » et ne peut pas le débloquer lui-même. Si vous débloquez, il doit ressaisir sa clé.

### Ce qui est fermé par défaut

- Aucun runtime n'existe tant qu'un administrateur n'en appaire pas un.
- Aucun membre ne peut s'en servir tant que le mode runtime n'est pas autorisé pour lui.
- Mode autonome, accès au web, sous-agents, mémoire et fournisseurs privés sont à **Personne**.
- L'agent ne modifie jamais la configuration sans le clic du membre, même en mode autonome.

## Les Webhooks

La section **Webhooks** des paramètres de l'organisation rassemble les webhooks de tous les espaces : des adresses privées que vous donnez à un outil extérieur (intégration continue, supervision, automatisation) pour qu'il poste dans un salon.

Le sujet a son propre chapitre : [Webhooks](./08-webhooks.md).

## Panneau d'Administration Global

Pour les administrateurs systèmes de l'instance entière, le panneau centralisé (**AdminPanel**) permet de gérer l'infrastructure globale de la plateforme, incluant la gestion transverse de l'ensemble des utilisateurs, des configurations de sécurité globales et des ressources serveurs.

## Voir aussi

- [Assistant IA et recherche sémantique](./06-assistant-ia.md)
- [Le runtime Synco AI : modèle de sécurité](./securite/runtime-synco-ai.md)
