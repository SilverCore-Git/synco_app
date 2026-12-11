# Plan de la documentation Synco

Découpage de la documentation par domaine, ordre de rédaction et état d'avancement.
Ce dossier (`doc/_meta/`) n'est pas servi à Synco AI ni publié sur le site.

## Ordre de rédaction

| Étape | Domaine | Dossier | État |
|---|---|---|---|
| 1 | Socle de l'app (sans les modules) | `01-prise-en-main/`, `02-communication/` | à faire |
| 2 | Synco AI (refonte : fournisseurs, passerelle, runtime) | `03-synco-ai/` | à faire |
| 3 | Modules : Fichiers, Tâches, Agenda | `04-fichiers/`, `05-taches/`, `06-agenda/` | à faire |
| 4 | Intégrations : Webhooks, Synco Extension | `07-webhooks/`, `08-extension/` | à faire |
| 5 | Administration (org, SAV, instance) | `09-administration/` | à faire |
| 6 | Passe transverse : accueil, glossaire, FAQ, liens croisés, relecture sécurité | `index.md`, `glossaire.md`, `faq.md`, `securite/` | à faire |

## Arborescence cible

Les identifiants (`chemin/sans/extension`) sont ceux que Synco AI utilise avec `read_documentation`.

```
doc/
  index.md                          Accueil du centre d'aide
  glossaire.md                      Organisation, espace, catégorie, salon, DM, module, PIN…
  faq.md                            Questions fréquentes, renvoyant vers les chapitres

  01-prise-en-main/                 ÉTAPE 1 : socle
    index.md
    presentation.md                 Ce qu'est Synco, concepts, modules activables
    compte-et-connexion.md          Connexion, connexion desktop, déconnexion, suppression de compte
    chiffrement-premiere-config.md  PIN, Synco Extension comme coffre, clé de récupération, passage en v4
    organisations.md                Choisir, créer, rejoindre par invitation, quitter ; Spacebar
    interface.md                    Barres (Spacebar, salons, membres), barre du haut, onglets, menu contextuel, raccourcis
    accueil-organisation.md         Cartes de l'accueil : notifications, tâches, prochains événements, espaces actifs
    notifications.md                Centre de notifications, sourdine, push, réglages
    profil-et-reglages.md           Fenêtre Réglages : Mon profil, Apparence, Notifications, Rapports
    appareils-et-securite.md        Réglages › Appareils et Sécurité, alertes de changement de clé
    mes-donnees.md                  Export et contrôle de ses données (RGPD)
    applications.md                 Web, bureau (Tauri), mobile (Android/iOS), PWA, mises à jour
    support.md                      Ouvrir et suivre un ticket SAV (côté membre)
    depannage.md                    Bannières (connexion, version minimale, limite de débit), bannissement, erreurs

  02-communication/                 ÉTAPE 1 : socle (non désactivable)
    index.md
    espaces-et-categories.md        Créer, réglages d'espace (Général, Membres, Permissions), recherche
    salons.md                       Salons texte et vocaux, création, réglages, sourdine
    messages.md                     Markdown, mentions, réactions, réponses, transfert, pièces jointes, aperçus de liens
    messages-prives.md              Conversations privées (DM)
    salons-vocaux.md                Rejoindre, micro, caméra, partage d'écran, réduction de bruit, badge E2EE
    appels-prives.md                Appels P2P 1-à-1, appel entrant, empreinte de vérification
    invites-vocaux.md               Lien d'invitation vocal pour une personne extérieure
    sessions-ephemeres.md           Conversations sans persistance

  03-synco-ai/                      ÉTAPE 2
    index.md
    presentation.md                 Ce que fait Synco AI, où il tourne, ce qu'il voit
    premiers-pas.md                 Ouvrir l'assistant, première conversation, « Demander à Synco »
    conversations.md                Historique, titres, régimes de conversation, changement de fournisseur
    fournisseurs-et-modeles.md      Local (WebGPU), personnalisé, passerelle, OpenAI, Mistral, Gemini ; effort de raisonnement
    modeles-locaux.md               Modèles dans le navigateur : matériel, téléchargement, préchargement
    outils.md                       Ce que l'agent peut lire et faire, par module ; recherche partout ; documentation
    actions-et-validation.md        Actions en attente, validation, auto-acceptation, autonomie, accès web
    mode-runtime.md                 Basculer une conversation en arrière-plan, plans, artefacts, notifications
    dock-agent.md                   Fenêtres d'agent, colonne du dock
    reglages-utilisateur.md         Fenêtre Réglages IA : Agent, Statistiques, Modèles locaux, Débogage
    recherche-semantique.md         Index local chiffré, vectorisation
    confidentialite.md              Ce qui part où, selon le fournisseur (résumé, renvoie vers securite/10)
    administration.md               Paramètres org › IA : activer les fournisseurs, défauts, politiques par fonction, sécurité IA
    passerelle.md                   Installer et connecter Synco AI Gateway (devant Ollama)
    runtime.md                      Installer, appairer et superviser Synco AI Runtime
    depannage.md

  04-fichiers/                      ÉTAPE 3 (module « files »)
    index.md, parcourir-et-organiser.md, envoyer-et-telecharger.md, apercu-et-edition.md,
    permissions-et-partage.md, filigrane.md, transferts.md, quotas.md

  05-taches/                        ÉTAPE 3 (module « todo »)
    index.md, kanban.md, creer-une-tache.md, detail-d-une-tache.md, tags-et-filtres.md,
    vue-globale-et-espace.md, archives.md, statistiques.md

  06-agenda/                        ÉTAPE 3 (module « agenda »)
    index.md, vues.md, evenements.md, calendriers-externes.md, partage-et-acces.md

  07-webhooks/                      ÉTAPE 4
    index.md, creer-un-webhook.md (utilisateur), api.md (développeur, signature HMAC, E2EE),
    librairie-synco-wh.md, depannage.md

  08-extension/                     ÉTAPE 4
    index.md, installation.md, coffre-de-cles.md, actions-de-page.md

  09-administration/                ÉTAPE 5
    index.md, general.md, membres-et-invitations.md, roles-et-permissions.md, modules.md,
    stockage.md, statistiques.md, sav-moderateurs.md, administration-instance.md

  securite/                         Existant (rapport du 28/09/2026), conservé ; relu en étape 6
```

## Ce qui sort de `doc/`

- `android-dev.md` : documentation de développement, déplacée vers `doc/_meta/dev/` (pas pour les utilisateurs ni l'IA).
- Les anciens chapitres `01-demarrage.md` … `08-webhooks.md` sont remplacés au fil des étapes ; chaque étape supprime ceux qu'elle remplace.

## Sources à recouper par domaine

| Domaine | Code / doc à lire |
|---|---|
| Socle | `src/router.ts`, `src/views/OrgsSelection`, `src/views/OrgSpace/components/layouts`, `src/components/{layout,overlay,settings,windows,e2ee,Notifications,profile}`, `src/views/MyData`, `src/views/Support` |
| Communication | `src/views/OrgSpace/views/{ThreadView,ChatView,VoiceThreadView,PrivateMeetView}.vue`, `components/common`, `components/peer`, `src/views/GuestVoiceView.vue` |
| Synco AI | `src/views/OrgSpace/views/OrgAI.vue`, `components/ai`, `components/agentDock`, `components/windows/AiSettings.vue`, `src/services/{agent,aiRuntime,ai*}`, `settings/views/AI*.vue`, `synco_ai_runtime/docs`, `Synco_AI_Gateway/readme.md` |
| Fichiers | `SpaceFiles.vue`, `components/SpaceFiles`, popups fichiers, `services/transfers`, `synco_cdn/docs` |
| Tâches / Agenda | `Tasks*.vue`, `components/SpaceTasks`, `TaskPanel`, `views/Agenda` |
| Webhooks | `synco_api/doc/webhook/*`, `synco_wh/docs/guide.md`, `doc/08-webhooks.md` |
| Extension | `synco_extension/README.md`, `synco_extension/doc/*` |
| Administration | `settings/views/*.vue`, `src/views/admin`, `SupportPanel*.vue` |
