# Sondages dans les salons et les messages privés

Branche `feat/polls` (synco_app et synco_api), décembre 2026.

## Parcours

Le « + » de la zone de saisie pivote de 45° et ouvre un menu : **Téléverser un fichier**, **Lier un fichier**,
**Lier une tâche** et **Créer un sondage**. Les deux « Lier » insèrent `&` ou `!` au curseur, ce qui ouvre les
suggestions de références habituelles. Une conversation sans sondage ni références (ticket de support) garde l'ancien
comportement : le « + » ouvre directement le sélecteur de fichiers.

« Créer un sondage » ouvre la fenêtre **Nouveau sondage** :

| Réglage | Choix | Défaut |
|---------|-------|--------|
| Question | texte, 500 caractères | — |
| Options | 2 à 20, 200 caractères chacune, sans doublon | 2 champs vides |
| Qui a voté quoi | Visible / Anonyme | Visible |
| Choix par personne | Un seul / Plusieurs | Un seul |
| Fin du sondage | Sans fin / À une date (date + heure) | Sans fin (date proposée : demain, heure pleine suivante) |
| Autoriser « Autre » | interrupteur | coupé |

Le sondage part comme un message. La carte (`PollCard.vue`) montre les options sous forme de barres (part des
votants distincts), le choix de chacun, et, si les votes sont visibles, trois avatars au plus par option, avec la
liste complète dans un menu (orgs de 1000 membres : aucune rangée par membre dans la carte). Un clic vote ; en
choix unique, un autre clic change le vote, un second clic sur le même le retire. « Autre… » ouvre un champ :
l'option est ajoutée pour tous et son auteur vote pour elle. Une proposition qui existe déjà (casse et espaces
ignorés) devient un vote pour l'option existante. L'auteur peut **clore** le sondage avant la date de fin. Un
sondage clos ou échu reste lisible, sans vote possible.

La question d'un sondage ne se modifie pas (les votes portent sur ce qui a été posé). La suppression du message
supprime le sondage.

## Modèle (synco_api)

- `Message.isPoll` (salon) ou `DMMessage.type = 'poll'` (MP) : le contenu chiffré du message est la question.
- `Poll` : `messageId` **ou** `dmMessageId`, `creatorId`, `anonymous`, `multipleChoice`, `allowOther`, `endsAt`,
  `closedAt`.
- `PollOption` : `label` et `iv` chiffrés côté client (et en plus par prisma-field-encryption), `keyVersion`
  (salon ; null = 1), `isOther`, `position`, `authorId`.
- `PollVote` : unique par `(optionId, userId)`.

Base : `prisma db push` (pas de migration dans ce dépôt).

## Chiffrement

Le serveur ne lit aucun texte.

- **Salon** : question chiffrée comme un message (v2 authentifié) ; libellés en AES-GCM avec la clé du salon, à la
  version courante (`keyVersion`). Après une rotation, chaque option se lit avec la clé de sa propre version
  (résolveur du canal). L'ajout d'une option « Autre » passe par la même garde de rotation qu'un message
  (`inGuardedWrite`).
- **MP** : question chiffrée comme un MP (v2, signé). Libellés en AES-GCM avec **la clé AES du message porteur** :
  l'auteur la rouvre depuis `selfEncryptedAesKey`, le destinataire depuis `encryptedAesKey`
  (`openDmMessageKey`). Aucune nouvelle clé, aucun nouvel emballage asymétrique. Un sondage de MP en clair est
  refusé par le serveur. Quand les MP passeront à ML-KEM, `openDmMessageKey` devra suivre le nouvel emballage.
- Les libellés n'ont pas d'AAD : le serveur pourrait permuter deux libellés d'un même sondage, pas en lire un.

## Anonymat

Le serveur connaît les votants (il faut empêcher le double vote) mais ne les transmet jamais pour un sondage
anonyme : ni dans `poll:get`, ni dans `poll:updated`, ni via `poll:voters` (refusé), ni l'auteur d'une option
« Autre » (il vote d'office pour elle). Chacun ne reçoit que ses propres votes (`myVotes`, `poll:my-votes`).

## Sockets

Accusé de réception : état vu par l'émetteur, ou `{ error }`. `kind` vaut `thread` ou `dm`.

| Évènement | Charge | Droits |
|-----------|--------|--------|
| `send-message` / `dm:send-message` + `poll` | `{ options: [{label, iv}], anonymous, multipleChoice, allowOther, endsAt }` | ceux du message |
| `poll:get` | `{ kind, messageId }` | salon : accès + READ ; MP : participant |
| `poll:vote` | `{ kind, messageId, optionIds }` (choix complet, vide = retrait) | idem, sondage ouvert |
| `poll:add-option` | `{ kind, messageId, label, iv, keyVersion? }` | idem + WRITE, `allowOther`, 50 options au plus |
| `poll:close` | `{ kind, messageId }` | auteur |
| `poll:voters` | `{ kind, messageId, optionId }` | non anonyme |

Diffusion : `poll:updated` (état public, salle du salon ou du MP), regroupée par sondage sur 250 ms ;
`poll:my-votes` (salle `user:<id>`). `poll:get` et `poll:voters` sont des évènements « légers » (quota).

## Fichiers

- API : `prisma/schema.prisma`, `src/services/polls/pollLogic.ts` (+ tests), `src/services/polls/pollService.ts`,
  `src/websocket/routes/polls.ts`, `src/services/messagesService.ts`, `src/websocket/routes/dm.ts`.
- App : `src/composables/polls.ts` (+ tests), `src/components/polls/{ComposerPlusMenu,PollCreateDialog,PollCard}.vue`,
  `src/composables/messageChannel.ts`, `ChatTimeline.vue`, `ThreadMessage.vue`, `ChatView.vue`, `ChatMessage.vue`,
  `src/assets/utils/crypto.ts` (`openDmMessageKey`).

## Reste ouvert

- Recette sur une vraie base (salon, salon après rotation de clé, MP, deux appareils du même compte).
- Aperçus hors conversation (assistant IA, épingles chargées hors salle) : la carte affiche la question et invite
  à ouvrir la conversation, ou charge l'état sans suivi en direct.
- Notifications : un sondage notifie comme un message (le texte affiché est la question).
