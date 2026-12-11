# Recette manuelle de la refonte Synco AI

Checklist consolidée, à dérouler **à la main**, dans Firefox, avec un **vrai runtime** appairé à une API de test. Elle réunit :

- la recette cumulée du suivi de la refonte (`reprise_session.md`, section « Recette manuelle ») ;
- la recette de L17 (`synco_ai_runtime/docs/recette-l17.md`) ;
- le scénario de bout en bout de L20 (appairage, bascule, fermeture de l'application, tâche longue, retour, fil créé par un autre membre pendant l'absence, synchro des clés, confirmation à distance, révocation, désappairage).

Les doublons sont fusionnés. Chaque ligne : ce qu'on fait, puis **→** ce qu'on doit voir. Cocher, et noter tout écart à côté.

Installation du runtime et premières vérifications (Podman, appairage, mot de passe du tableau de bord, désappairage, sauvegarde) : `synco_ai_runtime/docs/recette-porte-c.md`. Ce document-ci part d'un runtime déjà installé.

La transcription des appels est **prévue plus tard**, hors de cette refonte : elle n'est pas couverte ici.

Date : ______  Runtime (commit) : ______  API : ______  App : ______  Fournisseurs testés : ______

## 0. Préparation

- [ ] Org de test avec un administrateur **A** et un membre **B** (sans la permission **Synco IA**). Un second appareil ou navigateur pour A.
- [ ] Une instance de test où l'interrupteur de rotation des clés est activé (pour la section 15).
- [ ] Une org de plus de 1 000 membres (ou un jeu de données équivalent) pour les écrans qui listent des membres.
- [ ] Runtime démarré, avec deux fournisseurs d'IA de l'org configurés dans le runtime (par exemple OpenAI et Mistral).
- [ ] Dans **Paramètres de l'organisation › Synco AI › Fournisseurs**, sous le fournisseur principal, renseigner **Modèle économique** et **Modèle puissant**. → Enregistré ; à la relecture, les deux champs sont là.
- [ ] Second onglet sur le journal du runtime : `podman logs -f synco-ai-runtime 2>&1 | grep -E 'compacted|compaction_failed|child_|model_forbidden'`.

## 1. Appairage et désappairage

- [ ] A ouvre **Synco AI › Runtime**, saisit l'adresse et le code d'appairage, clique sur **Vérifier le runtime**. → L'empreinte s'affiche ; elle est **identique** à celle du terminal (comparer caractère par caractère).
- [ ] Code faux ou empreinte différente. → Refus, rien n'est enregistré.
- [ ] **Appairer ce runtime**. → Le runtime apparaît « en ligne ». `podman logs` ne contient ni clé, ni ticket, ni contenu.
- [ ] Première vue par un autre appareil de A. → L'empreinte est présentée et à reconnaître (**Je reconnais cette empreinte**).
- [ ] **Clé changée** (réinitialiser les clés du runtime : `reset-keys --yes`, puis nouvel appairage). → Les appareils refusent et affichent l'alerte « empreinte présentée maintenant » ; aucune délégation silencieuse. **J'ai vérifié, accepter la nouvelle clé** n'apparaît qu'après vérification.
- [ ] Un non-administrateur (B) ne peut pas appairer ni désappairer.
- [ ] Désappairage (voir aussi section 20). → Confirmation demandée ; le runtime est « désappairé », les conversations repassent en local, les workers s'arrêtent.
- [ ] Réappairage. → Possible avec le même identifiant ; avec de nouvelles clés, un nouvel appairage est exigé.

## 2. Délégation, synchro des clés et révocation

- [ ] **Politique du runtime** : choisir **7 jours**, enregistrer. → Enregistré. Choisir **1 heure**. → Enregistré ; noter si une délégation existante plus longue est raccourcie ou court jusqu'à son expiration.
- [ ] A et B ouvrent **Votre agent** et confient leurs clés (**Renouveler la délégation** si besoin). → **Vos clés confiées au runtime** s'affiche avec le nombre de clés ; la délégation se renouvelle à chaque ouverture.
- [ ] B **sans** autorisation de mode runtime. → Message « Votre organisation ne vous autorise pas à utiliser le runtime » ; pas de délégation possible.
- [ ] **Synchro des clés** : A crée un nouveau salon privé et y invite B. → Le runtime reçoit la clé du nouveau salon pour les membres délégants concernés ; l'agent de B peut le lire, pas celui d'un membre non invité.
- [ ] **Fil créé par un autre membre pendant l'absence** : A est absent (application fermée, runtime actif). B crée un fil. → Au retour de A, la clé du fil est synchronisée et l'agent peut le lire sans action de A ; sinon l'état « en attente de clé » est affiché.
- [ ] A **révoque** sa délégation. → Le runtime n'a plus accès aux clés de A ; une conversation de A en cours s'arrête ou passe « en attente de clé ». L'agent ne peut plus lire les salons de A.
- [ ] Un administrateur révoque la délégation de B. → Même effet pour B.
- [ ] Retirer B d'un salon déjà délégué. → L'entrée de clé de ce salon disparaît ; l'agent de B ne peut plus le lire (lecture refusée, aucun contenu inventé).
- [ ] Départ de B de l'org. → Sa délégation est révoquée ; sa mémoire de cette org est effacée.
- [ ] Bannir un compte (si possible en test). → Ses délégations sont révoquées ; ses requêtes via le runtime sont refusées.

## 3. Bascule, fermeture de l'application, tâche longue, retour

- [ ] Dans une conversation Synco AI, **basculer en mode runtime**. → L'état passe à « en cours » ; le suivi en direct s'affiche (console : aucune erreur de contenu mixte ni de CORS).
- [ ] Envoyer une consigne longue (plusieurs étapes d'outils), puis **fermer l'onglet ou l'application**. → `podman logs` montre un worker lancé ; un cgroup par worker (512 Mio au plus).
- [ ] **Tâche longue** : laisser tourner plusieurs minutes, application fermée. → Le worker continue ; une notification arrive à la fin (sans texte de conversation).
- [ ] **Revenir** dans un nouvel onglet. → L'historique contient le travail fait hors ligne ; le suivi reprend en direct sans trou ni doublon.
- [ ] **Retour en local**. → La conversation peut être rebasculée en local ; elle continue sur l'appareil.
- [ ] **Bascule et retour** d'une conversation locale existante. → Aucune perte de messages.
- [ ] Mode dégradé : couper le mandataire ou le nom DNS du runtime, ouvrir la conversation. → Message clair (historique lisible, suivi indisponible) ; au rétablissement le suivi reprend.
- [ ] Runtime hors ligne : **Votre agent**. → « Hors ligne : votre délégation reste en place et reprend dès son retour. »
- [ ] Redémarrer le runtime. → Même identifiant, même empreinte, toujours appairé ; l'historique du tableau de bord est conservé.
- [ ] Mobile (si prévu) : depuis un téléphone sur le réseau, puis hors du réseau (4G, sans VPN). → Noter le comportement.

## 4. Confirmation à distance et notifications

- [ ] Demander à l'agent une action qui exige une confirmation (outil réglé sur **Demander**), puis fermer l'application. → La conversation passe « en attente de confirmation » ; une notification arrive, **sans contenu**.
- [ ] Rouvrir et répondre. → L'agent reprend. Sans réponse, l'attente finit par échouer (7 jours par défaut, 1 heure au minimum).
- [ ] Notifications push. → Android : initiales à la place de la photo ; iOS : icône de l'application. Aucun texte de conversation.
- [ ] E-mails (Gmail, Outlook). → Pastille d'initiales, pas d'image externe.

## 5. Plan d'action

- [ ] Demander un petit plan depuis le dock. → Carte de plan dans le dock ; rien n'est exécuté avant le clic.
- [ ] Accepter en partie. → Seules les actions cochées sont exécutées ; les dépendantes d'une action refusée sont sautées.
- [ ] Ouvrir le **graphe** du plan. → Les dépendances sont lisibles ; les actions prêtes s'exécutent en parallèle.
- [ ] Plan de **100 actions**. → Accepté ; groupes repliés au-delà de 30 actions ; au-delà de 100 l'agent découpe (`plan_too_large`).
- [ ] **Reprise après rechargement** de la page pendant un plan. → Le plan reprend là où il en était.
- [ ] **Reprise depuis un autre appareil**. → Le plan est visible et reprenable.
- [ ] Une action d'appareil, application fermée. → Le plan attend ; il reprend à l'ouverture.
- [ ] **Arrêter** un plan. → Plus aucune nouvelle action ; celles en cours vont à leur terme ; un bilan est donné.
- [ ] Une action en échec. → Seules ses dépendantes passent « sautée ».

## 6. Mode autonome

- [ ] Autoriser le mode autonome à A dans **Sécurité**, puis l'activer dans **Votre agent** (case **J'ai compris**). → Badge **Autonome** ; sans autorisation de l'admin, le réglage n'est pas disponible.
- [ ] Demander à l'agent de créer un salon et d'y poster. → Le salon est créé sans demande ; le message est signé comme venant de l'agent.
- [ ] **Message de l'agent autonome avec mentions** (membres, `@`). → Les mentions s'affichent et notifient.
- [ ] **Ajout de membres par l'agent** dans un salon créé par le runtime. → Les membres sont ajoutés ; ils reçoivent la clé du salon.
- [ ] Faire modifier la configuration en mode autonome (« active le module Agenda »). → Carte de plan **validée par clic** malgré le mode autonome.
- [ ] L'admin retire A de la politique du mode autonome. → La délégation autonome est révoquée ; la conversation reste en pause, puis reprend en mode plan au prochain dépôt d'une délégation.

## 7. Onglet Sécurité et politiques

- [ ] **Politiques fermées par défaut** : Paramètres › Synco AI › **Sécurité**. → « Fournisseurs IA privés », « Sous-agents », « Mémoire de l'agent », « Mode autonome » et « Accès au web » sont sur **Personne**.
- [ ] Sans rien ouvrir, demander à l'agent d'une conversation de fond « lance une sous-tâche pour résumer #général ». → L'agent ne lance rien et le dit sans erreur.
- [ ] Org de **plus de 1 000 membres** : onglet Sécurité. → Pas de liste complète des membres ; recherche de membres par un sélecteur ; nombre de membres concernés affiché.
- [ ] **Recherche de membres** dans l'onglet Sécurité. → Résultats cherchables et paginés.
- [ ] Changer un mode, **Enregistrer**. → L'écran annonce combien de personnes perdent quoi ; une ligne apparaît dans **Voir le journal**.
- [ ] **Accès au web** ouvert puis activé par B. → Avertissement avec le nom du service ; badge **Web** dans la conversation.
- [ ] Sous-tâche web avec un nom de salon dans la tâche. → Refus « fais cette recherche toi-même » ; sans donnée de l'org, la recherche passe.

## 8. Étapes et compactage

- [ ] Demander un travail en plusieurs étapes (« lis 3 salons, croise avec les tâches en retard, propose un plan »). → Carte **Étapes** en tête du tour, mise à jour en place ; le dock affiche « étape n/m ».
- [ ] Prolonger la conversation jusqu'au compactage (environ 30 000 mots collés). → Journal : `compacted`. La conversation continue ; l'agent se souvient de la demande initiale ; aucun résumé n'apparaît comme une réponse.
- [ ] Après compactage : « quelles actions as-tu déjà faites ? ». → Seulement des actions réellement faites.
- [ ] Recharger la page. → Même contexte, pas de nouveau compactage tout de suite.
- [ ] Effort de raisonnement **bas** puis **haut**. → Style différent (court, raisonné). Aucune phrase « données 100 % locales ».

## 9. Ressources et messages privés

- [ ] **Joindre** un salon, un fichier texte, une tâche. → Trois puces ; l'agent répond sur leur contenu.
- [ ] Joindre un salon dont B n'est pas membre, depuis B. → Impossible à choisir, ou lecture refusée et dite comme telle ; rien n'est inventé.
- [ ] Retirer l'accès de B à un salon déjà joint. → Lecture refusée.
- [ ] 20 ressources, puis une 21e. → Refus « 20 au plus », même après rechargement.
- [ ] **Joindre › Messages privés**, choisir une plage. → Avertissement avec case non cochée, qui nomme l'autre personne et le fournisseur ; sans la case, rien ne part.
- [ ] « Résume cet échange ». → Réponse correcte ; l'agent ne prétend pas connaître le reste du message privé.
- [ ] **Compactage avec pièces jointes** : joindre 3 ressources tôt, forcer un compactage, redemander la première. → Elle est retrouvée. Noter si elle est oubliée.
- [ ] **Lecture d'un fichier d'espace par le runtime** via un vrai CDN (`[cdn] base_url` configuré). → Le fichier est lu et résumé.

## 10. Mémoire

- [ ] **Réglages IA › Mémoire**, ajouter « Réponds-moi en tableaux ». → Souvenir listé avec sa date d'expiration (dans 1 an).
- [ ] Nouvelle conversation de fond, demander une comparaison. → Réponse en tableau ; mention « 1 souvenir utilisé ».
- [ ] « Retiens que mon équipe est #ops ». → Carte **Retenir** ; cliquer écrit le souvenir, ne pas cliquer n'écrit rien. Mémoire éteinte ou politique fermée : l'agent ne propose rien.
- [ ] Éteindre **Utiliser ma mémoire**, attendre 1 minute, nouvelle conversation de fond. → Plus de tableau imposé, aucune mention de souvenir.
- [ ] Conversation **non** de fond (OpenAI, Mistral ou Gemini). → Réponse en tableau ; le bloc de mémoire n'apparaît nulle part dans l'historique rechargé.
- [ ] **Tout effacer** (depuis un autre appareil aussi). → Liste vide ; la conversation suivante n'utilise plus rien.
- [ ] B quitte puis revient dans l'org. → Sa mémoire est vide ; il peut en créer une nouvelle.
- [ ] Fermer la politique Mémoire par la conversation. → L'onglet le dit ; le runtime n'injecte plus rien.
- [ ] **Mes données › Ma mémoire Synco AI**. → Export déchiffré lisible.

## 11. Sous-agents

- [ ] « Résume #général et #projet en parallèle avec des sous-tâches ». → Deux cartes **Sous-tâche** (profil, modèle, état, durée, tokens), flux en direct dépliable ; journal `child_started` ×2.
- [ ] Pendant qu'elles tournent, ouvrir le tableau de bord du runtime. → Sous-sessions visibles (processeur, mémoire, durée), sans contenu.
- [ ] Une sous-tâche propose une modification (« prépare les tâches de rattrapage »). → Les actions apparaissent dans la carte du plan du parent ; rien n'est créé avant validation.
- [ ] **Arrêter** pendant une sous-tâche. → Tout s'arrête ; la carte passe « annulée ».
- [ ] Tuer le runtime (`podman kill`) pendant une sous-tâche, puis redémarrer. → Sous-tâche « résultat inconnu », jamais relancée seule.
- [ ] Demander 10 sous-tâches dans un tour. → Au plus 8 ; l'agent continue seul pour le reste.
- [ ] Sous-agents fermés (politique **Personne**). → Aucune carte ; l'outil n'existe pas pour l'agent.

## 12. Modèles, autre fournisseur et fournisseurs personnels

- [ ] Sous-tâche de difficulté évidente (« résume ce court texte »). → Carte avec le **modèle économique**.
- [ ] Analyse longue et difficile. → Le **modèle puissant** (ou le principal si aucun n'est posé).
- [ ] Le tour principal. → Garde toujours le modèle choisi par l'utilisateur.
- [ ] « Fais cette sous-tâche avec Mistral, modèle <un modèle de la liste> ». → Carte d'accord avec 4 choix.
- [ ] **Autoriser une fois**. → La sous-tâche tourne sur Mistral ; une 2e demande identique redemande l'accord.
- [ ] **Refuser**. → La sous-tâche tourne sur le fournisseur de la conversation ; le résultat le dit.
- [ ] **Toujours autoriser**, puis **Réglages IA** : retirer l'accord. → Une nouvelle demande rouvre la carte.
- [ ] Modèle hors de la liste de l'admin. → Refus immédiat, pas de carte.
- [ ] Fournisseur **personnel** demandé pour une sous-tâche. → Refus, pas de carte.
- [ ] Ouvrir **Fournisseurs IA privés** à B ; B ajoute sa clé OpenAI dans **Mes fournisseurs**. → Avertissement à cocher ; la clé n'est jamais réaffichée.
- [ ] B l'utilise dans une conversation non de fond, puis bascule en arrière-plan. → Message « En arrière-plan, Synco AI utilise <fournisseur de l'org> ».
- [ ] A bloque la ligne de B (**Fournisseurs privés**). → B voit « Fournisseur interdit par l'administrateur… » ; la clé est effacée (débloquer redemande la clé). A ne voit jamais la clé.
- [ ] Org de 1 000 membres : liste des fournisseurs privés. → Paginée, filtrable par membre et par type.

## 13. Configuration par la conversation

- [ ] « Active le module Agenda ». → Plan validé par clic, exécuté par l'application, même en mode autonome avec « toujours accepter ».
- [ ] « Ouvre les sous-agents et la mémoire à tous les membres ». → Carte avec une **section rouge** « Ceci augmente ce que Synco AI peut faire » ; rien n'est fait avant le clic ; après validation la politique est ouverte (vérifier dans le journal des politiques).
- [ ] Coller une clé `sk-…` dans le chat. → Message bloqué, zone masquée, proposition de la carte sécurisée.
- [ ] « Ajoute Mistral avec une clé ». → Carte de saisie sécurisée ; la clé ne figure ni dans la conversation, ni dans le plan, ni dans les journaux.
- [ ] Depuis B (sans la permission **Synco IA**) : « ajoute Mistral ». → Refus `permission_required` ; rien ne change.

## 14. Fichiers de l'agent, dock, statistiques

- [ ] **Fichiers de l'agent** : demander un fichier texte. → Il apparaît dans la conversation ; l'enregistrer dans un espace ; aucun HTML interprété.
- [ ] **Dock** : **Ctrl+J**, bulle, version mobile. → Ouverture seulement sur le geste ; **Ctrl+J** referme ; jamais d'ouverture automatique ; la bulle reprend la conversation en attente.
- [ ] **Statistiques** (réglages IA) : après les sous-tâches. → Bloc **Sous-tâches** par palier et par modèle ; pas de contenu.
- [ ] **Suppression de compte** d'un membre de test. → Délégations, autorisations, mémoire, fournisseurs personnels et accords effacés ; les données du runtime ne contiennent plus ses identifiants après `forget-user`.

## 14 bis. Conversation complète dans le dock (L23)

- [ ] **Accueil** : cliquer **Demander à l'IA**. → Le dock s'ouvre sur une nouvelle conversation ; l'URL et la page d'accueil ne changent pas.
- [ ] **Depuis un outil** (tâches, agenda, fichiers, salon) : **Ctrl+J** sans conversation en attente. → Le dock propose **Nouvelle conversation** ou la liste des conversations récentes ; l'outil reste affiché. **Voir plus** charge 8 conversations de plus ; la recherche trouve un titre sans tenir compte des accents ; un titre non déchiffrable n'est jamais trouvé.
- [ ] **Demander à Synco AI** sur une tâche, un message, un évènement. → Nouvelle conversation avec la puce de contexte ; **Ajouter à une conversation existante** ouvre la liste, la conversation choisie reçoit le contexte avec le prochain message (une ligne trombone sous la bulle).
- [ ] **Parité, trois régimes** (local WebGPU, fournisseur serveur, runtime) : envoyer, suivre le flux, reprendre une conversation de l'historique. → Même rendu que la page : étapes, sous-tâches, carte de plan, `ask_question`, accord de modèle, clé collée masquée, carte de clé sécurisée, « Retenir », souvenirs utilisés, fichiers et références cliquables, modèle et effort, bascule vers le runtime, ressources jointes.
- [ ] **Garde web dans le dock** : faire retenir un `web_fetch` par la garde. → Même carte que la page ; **Envoyer** bloqué tant que l'attente n'est pas vérifiée ; décision `confirm` chiffrée acceptée par le runtime.
- [ ] **Page et dock ensemble** : ouvrir une conversation qui attend une décision dans le dock, puis la page complète. → Le dock affiche « Synco AI est ouvert dans la page complète » ; seule la page décide ; un double clic ne produit qu'une décision (journal du runtime : une seule `confirm`).
- [ ] **Garde web relancée** : refuser puis laisser l'agent reposer la même lecture web (ou couper le réseau pendant l'attente, puis revenir). → La carte revient et se décide à nouveau, une seule fois.
- [ ] **Brouillon puis page** : **Demander à Synco AI** sur une tâche, ouvrir la page complète sur une autre conversation, revenir au dock. → Le dock montre toujours une nouvelle conversation avec la puce de la tâche ; rien n'est envoyé dans la conversation de la page.
- [ ] **Réponse et reconnexion** : répondre à un `ask_question`, couper le réseau avant le résultat, revenir. → La question réapparaît sans pouvoir être répondue une seconde fois ; un outil client (créer un dossier) n'est jamais exécuté deux fois.
- [ ] **Changer de conversation pendant un tour local** (liste de la page) : → le tour s'arrête ; la conversation ouverte n'est ni modifiée ni renvoyée au modèle.
- [ ] **Tour local dans le dock, puis page** : lancer une demande en local ou chez un fournisseur serveur dans le dock, ouvrir la page pendant le tour. → Le tour se termine (outils de lecture compris), la page le montre en cours et peut l'annuler.
- [ ] **Changer de fournisseur dans le dock** vers une autre famille. → L'entrée devient une nouvelle conversation (reprise de l'historique si le fournisseur est piloté par l'appareil).
- [ ] **Passage page ⇄ dock** : **Détacher dans le dock**, puis **Agrandir** › **Ouvrir la page complète**. → La même conversation à chaque fois, le texte en cours suit.
- [ ] **Rechargement** : recharger avec deux conversations dans le dock. → Barres réduites seulement ; aucun contenu de conversation dans le `localStorage` (clé `synco:agentDock:v1` : identifiants et titres).
- [ ] **Mobile** : même parcours sur téléphone. → Feuille plein écran, liste et conversation lisibles, clavier non ouvert d'office.

## 15. Rotation des clés (interrupteur activé sur l'instance de test)

- [ ] Retirer un membre d'un salon pendant une rotation. → Le retrait aboutit ; la clé du salon est renouvelée ; l'ex-membre ne lit pas le contenu écrit après.
- [ ] **Appel vocal** (LiveKit) après rotation. → L'appel fonctionne.
- [ ] Ligne « ancienne clé » dans l'interface. → Visible pour le contenu antérieur.
- [ ] Org de 1 000 membres. → La rotation se termine sans blocage.

## 16. Tableau de bord du runtime

- [ ] Connexion avec le mot de passe ; mauvais mot de passe refusé ; 6e essai → message de patience.
- [ ] Vue d'ensemble. → Empreinte identique à Synco et à `pair` ; « API Synco connectée ».
- [ ] Sessions. → La conversation de la section 3 apparaît avec tokens, coût estimé, processeur et mémoire non nuls ; état final « Terminé ».
- [ ] Détail d'une session. → Chronologie **sans aucun contenu** (ni consigne, ni arguments, ni résultats).
- [ ] Derrière le mandataire. → Cookie avec `Secure` ; un `Host` inconnu donne 403 ; console : aucune violation de CSP.

## 17. RGPD et « Mes données »

- [ ] Panel d'administration, section RGPD, après la création du client d'authentification : connexion depuis `/privacy/requests`. → Retour sur la même page, sans boucle, sans `code` ni `state` dans l'historique.
- [ ] Affichage selon le compte (simple admin, référent, super-admin). → Les droits correspondent.
- [ ] Purge avec aperçu, durées, demandes, fiche de 48 h, effacement avec phrase. → Chaque étape est cohérente ; rien n'est effacé sans la phrase.
- [ ] Cadre du panel sur mobile. → Lisible. Noter l'écart (barre latérale fixe, cadre non responsive).
- [ ] Compte banni sur `/mes-donnees`. → Page accessible ; toute autre adresse bloquée ; demande d'effacement possible.
- [ ] **Export réel** : préparation, téléchargement, expiration, 4e export du jour. → Le quatrième est refusé.
- [ ] Carte **Mes données** dans Paramètres et depuis Synco AI. → Ouvre la page ; les rubriques IA (mémoire, fournisseurs personnels, accords de fournisseur) sont listées.
- [ ] Supprimer un message, puis vérifier en base que son entrée d'index de recherche a disparu. → Disparue ; un message modifié = une seule entrée.
- [ ] E-mails RGPD réels. → Stylisés, aucun texte brut.
- [ ] Étude de taille sur une vraie base. → Noter les durées.
- [ ] Reprise d'un export après redémarrage. → L'export reprend.
- [ ] `synco-ai-runtime privacy forget-user <userId>` avec un vrai `keys.sealed`. → Effacement ; refus pendant qu'un `run` tourne ; un second `run` est refusé sur le même répertoire.

## 17 bis. RGPD dans le panel admin de l'app (`/root/privacy`)

- [ ] Compte non admin qui ouvre `/root/privacy` → renvoyé à l'accueil ; l'API répond 403.
- [ ] Admin non référent → écrans visibles ; purge, effacement, durées, export et fiche refusés avec « réservée au référent ».
- [ ] Purge, effacement, durée, export, fiche 48 h → aperçu, phrase à taper, puis confirmation de l'appareil (PIN, passkey, biométrie ou extension) ; annuler ou un PIN faux → rien ne part.
- [ ] App de bureau (coffre du trousseau système) → une reconnexion Keycloak est demandée avant l'action ; sans elle, l'API répond `reauth_required`.
- [ ] Admin encore en chiffrement v3 (sans coffre local) → action refusée, message vers Paramètres › Appareils.
- [ ] Quitter la section → la fiche 48 h et les listes sont vidées (rien en stockage local).

## 18. Affichage

- [ ] Firefox, 1440 px puis 400 px (Ctrl+Maj+M), thème clair puis sombre : conversation avec carte **Étapes**, deux cartes **Sous-tâche**, carte d'accord, mention de souvenirs, dock ouvert avec « étape n/m ». → Rien ne déborde ; textes lisibles.
- [ ] Comparer aux captures de référence de C3, en clair, en sombre et sur mobile.

## 19. Mesure de la table de routage des modèles

But : vérifier que le choix automatique donne de bons résultats sans coûter trop. Même fournisseur, trois modèles posés.

1. Préparer 6 sous-tâches : 2 faciles (résumer un court message, extraire des dates), 2 moyennes (résumer un salon d'une semaine, croiser deux listes), 2 difficiles (analyser un long document, comparer trois propositions).
2. Pour chacune, noter la difficulté donnée par l'agent (visible dans l'appel `spawn_subagent`), le modèle de la carte, les tokens, la durée et la qualité (1 mauvais, 2 correct, 3 bon).
3. Refaire les 2 faciles en demandant « difficulté moyenne » : comparer qualité et tokens.

| Sous-tâche | Difficulté donnée | Modèle | Tokens | Durée | Qualité |
|---|---|---|---|---|---|
| | | | | | |

Lecture : une note 1 avec le modèle économique indique une table trop optimiste ; des notes 3 partout avec beaucoup de tokens au modèle puissant indiquent une table trop prudente. Ne changer la table qu'avec ces chiffres. Le plafond de tokens du modèle puissant n'est pas appliqué aujourd'hui, et le compactage utilise le modèle principal.

## 20. Fin de recette : désappairage et sauvegarde

- [ ] Sauvegarde du volume d'état du runtime, puis restauration sur un volume neuf. → Même empreinte.
- [ ] Désappairage (`unpair`). → Synco montre le runtime « désappairé » ; les conversations repassent en local ; les workers s'arrêtent.
- [ ] Réappairage avec le même identifiant. → Possible ; `reset-keys --yes` donne une nouvelle empreinte et impose un nouvel appairage.

## Avant la mise en service

- [ ] **Panel d'administration, section RGPD** : les écrans sont dans l'app Synco sous `/root/privacy` (R11). Aucun client Keycloak, aucune variable ni origine dédiés : vérifier seulement que les comptes admin et référents ont une ligne `AdminGrant` (et le rôle référent pour les actions sensibles).
- [ ] Clés de signature de la liste des comptes supprimés générées (`bun run privacy:tombstones-keygen`).
- [ ] Jetons `PRIVACY_TOMBSTONES_TOKEN` et `KEYGUARD_TOMBSTONES_TOKEN` posés.
- [ ] Route interne non exposée.
- [ ] Après le `db push` en production : `bun run privacy:search-index-backfill` (aperçu), puis avec `--apply` (empreintes de l'index de recherche, entrées orphelines supprimées ; fait sur la base de dev le 01/12).
- [ ] À obtenir : DPA et durée de conservation de Staan (sinon Mojeek par défaut, PC91), et relecture juridique de la page RGPD publique.
