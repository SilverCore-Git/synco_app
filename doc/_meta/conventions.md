# Conventions de rédaction

La même source Markdown sert à deux lecteurs : **Synco AI** (outils `list_documentation`, `read_documentation`,
`search_documentation`) et le **site de documentation** (générateur statique type VitePress). Ces règles servent les deux.

## Fichiers

- Un fichier = un sujet qu'on peut chercher seul (« comment inviter quelqu'un »), entre 60 et 250 lignes.
  Au-delà, on découpe.
- Noms en minuscules, sans accents, mots séparés par des tirets : `compte-et-connexion.md`.
- Chaque dossier a un `index.md` qui présente le domaine et liste ses chapitres avec une phrase chacun.
- L'ordre d'affichage vient du champ `order`, pas d'un préfixe numérique dans le nom (les dossiers de premier niveau
  gardent leur préfixe `01-`, `02-`…).

## En-tête (frontmatter) obligatoire

```yaml
---
title: Rejoindre une organisation
description: Accepter un lien d'invitation, choisir son organisation et passer de l'une à l'autre.
order: 4
audience: [membre]            # membre | admin-org | admin-instance | developpeur
module: socle                 # socle | ai | files | todo | agenda | webhooks | extension | admin
keywords: [invitation, lien, code, rejoindre, changer d'organisation, Spacebar]
updated: 2026-12-01
---
```

- `description` : une ou deux phrases, factuelles. C'est ce que l'IA lit dans l'index pour choisir le chapitre,
  et ce que le site met en balise `meta description`.
- `keywords` : les mots qu'un utilisateur emploierait et qui ne figurent pas forcément dans le texte (synonymes,
  anciens noms, termes anglais). Ils alimentent la recherche.

## Structure d'une page

1. `# Titre` identique à `title`.
2. Un paragraphe d'introduction de 2 à 4 lignes : à quoi sert la fonction, qui y a accès.
3. Des sections `##` formulées comme la question ou la tâche de l'utilisateur
   (« Inviter un membre », « Que se passe-t-il si j'oublie mon PIN ? »).
4. Chaque section commence par la réponse, puis les étapes numérotées, puis les cas particuliers.
5. En fin de page, `## Voir aussi` avec des liens relatifs.

## Règles pour que l'IA trouve et cite juste

- Chaque section `##` se comprend seule : pas de « comme vu plus haut », on répète le nom de la fonction.
- Libellés d'interface exacts, en gras : **Paramètres de l'organisation › IA**. Le chemin de navigation est
  toujours donné en entier avec `›`.
- Droits requis indiqués explicitement : « Réservé aux membres ayant la permission **Gérer l'IA** ».
- Les limites et chiffres (tailles, quotas, délais) sont écrits en clair, avec leur valeur par défaut.
- Ce que Synco ne fait **pas** est dit aussi : c'est souvent la question posée à l'assistant.
- Pas d'émoji dans les titres (ancres stables, recherche propre).
- Les blocs d'avertissement utilisent la syntaxe `> **Attention :** …` (rendue partout, sans plugin).

## Liens

- Relatifs, avec l'extension : `[Organisations](../01-prise-en-main/organisations.md)`.
- Ancres en minuscules générées depuis le titre de section ; éviter de lier des ancres qui changent souvent.

## Ton

- Français, vouvoiement, phrases courtes. On décrit ce que fait l'interface, pas son implémentation.
- Le détail technique (algorithmes, formats) va dans `securite/` ou dans les pages `audience: [developpeur]`.
- Ne rien promettre que le code ne fait pas : chaque affirmation est vérifiée dans le code au moment de l'écriture.
