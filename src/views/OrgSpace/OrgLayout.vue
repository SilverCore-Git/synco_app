<script setup lang="ts">

import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue';
import ThreadsBar from './components/layouts/ThreadsBar.vue';
import SpaceBar from './components/layouts/SpaceBar.vue';
import UserCard from './components/layouts/UserCard.vue';
import UsersBar from './components/layouts/UsersBar.vue';
import VoiceCallPanel from '@/components/voice/VoiceCallPanel.vue';
import CallTranscriptDoneModal from '@/components/voice/CallTranscriptDoneModal.vue';
import { isLittleScreen, isWhiteboardModuleOn, openedOrg, organizations, user } from '@/assets/var';
import useWhiteboardLauncher from '@/composables/useWhiteboardLauncher';
import sfetch from '@/assets/utils/sfetch';
import useWSocket from '@/composables/useWSocket';
import useSecurePeer from '@/composables/useSecurePeer';
import usePrivateMeet from '@/composables/usePrivatMeet';
import type { Category, DMMessage, Message, OrgMember } from '@/types/types';
import { useRoute, useRouter } from 'vue-router';
import { useUsersBar } from '@/composables/useUsersBar';
import { useStaggerReveal } from '@/composables/useStaggerReveal';
import { keycloak } from '@/assets/keycloak';
import useNotifications from '@/composables/useNotifications';
import { useNotification } from '@/composables/useNotification';
import { useRecentDMs } from '@/composables/useRecentDMs';
import { isMeeting, registerIncomingMeetSecret, takeExpectedMeetAutoAccept, markMeetSignalsReady } from '@/composables/usePrivatMeet';
import { navDirection } from '@/assets/navDirection';

import isDesktopApp from '@/assets/isDesktopApp';
import { useToast } from '@/composables/useToast';
import { privateKey, E2EEUnloked, encryptThreadKeyForMember } from '@/assets/utils/crypto';
import { openServedThreadKey } from '@/assets/utils/threadKeys';
import { requireTrustedKey } from '@/assets/utils/keyTrust';
import { currentMemberKey, isFirstSeen, isShownMember, noteAccessGrants } from '@/assets/utils/keyRecipients';
import { signKeyEnvelope } from '@/assets/utils/keyEnvelope';
import { SearchSyncService } from '@/services/SearchSyncService';
import { usePermissions } from '@/composables/usePermissions';
import KeyTrustAlerts from '@/components/security/KeyTrustAlerts.vue';
import VoiceKeyRenewal from '@/components/security/VoiceKeyRenewal.vue';
import OrgBannedScreen from '@/components/OrgBannedScreen.vue';
import { isOrgBanned, getOrgBanInfo } from '@/composables/useOrgBanStatus';
import { rotationQueue, scheduleBackgroundRotations } from '@/services/keyRotationRunner';
import { forgetOrgMemory } from '@/services/aiMemory/memoryRuntimeKey';


const props = defineProps<{
    orgId: string;
}>();


const { showUsersBar, setUsersBarHiddenByRoute } = useUsersBar();
const { initPeer } = useSecurePeer();
const { initPeer: initPrivateMeetPeer, startRingtone: startPrivateMeetRingtone, acceptIncomingMeet } = usePrivateMeet();
const { notify, notifications } = useNotifications();
const { init: initNotifications } = useNotification();
const { fetchRecentDMs, recordDMInteraction } = useRecentDMs();
const route = useRoute();
const router = useRouter();

// Vues pleine largeur sans liste de salons (ThreadsBar).
const showThreadsBar = computed(() => !['TasksGlobal', 'TasksGlobalArchived', 'AgendaGlobal', 'OrgHome'].includes(route.name as string));
const toast = useToast();
const { closeWhiteboardsOf } = useWhiteboardLauncher();
const { fetchPermissions, invalidateCache } = usePermissions(computed(() => props.orgId));

// Un rôle ou les permissions d'un space ont changé : on relit les droits de
// l'organisation et du space ouvert. invalidateCache() garde les anciennes
// valeurs lisibles pendant le rechargement (pas de vue qui disparaît).
const refreshPermissions = () => {
    invalidateCache();
    fetchPermissions();
    if (route.params.spaceId) fetchPermissions(String(route.params.spaceId));
};

const mediaQuery = window.matchMedia('(max-width: 1024px)');
const showRouterView = computed(() => !isLittleScreen.value || route.query.showView !== '0');

// Clé de la vue de contenu : la route de PREMIER niveau sous l'organisation, pas la route feuille. Avec
// route.name, passer d'un onglet des paramètres à un autre recréait tout SettingsLayout (son en-tête
// disparaissait et réapparaissait) ; les sous-pages s'animent dans leur propre layout.
const viewKey = computed(() => String(route.matched[1]?.name ?? route.name ?? ''));

// Petit écran : le panneau de contenu recouvre les barres (mobile-view-slide). Dans ce panneau, la transition
// entre deux pages dépend de ce que fait le panneau pendant la navigation (style.css, « Pages mobiles ») :
// - il reste ouvert : la nouvelle page arrive de la droite par-dessus (en avant) ou la page courante repart vers
//   la droite (en arrière) ;
// - il se ferme : la page affichée reste en place le temps qu'il glisse, au lieu d'être remplacée sous les yeux ;
// - il s'ouvre : rien à animer à l'intérieur, c'est le panneau entier qui arrive.
// Watch par défaut (avant le rendu) : router.afterEach a déjà posé navDirection.
const mobilePageTransition = ref('');
let panelWasOpen = showRouterView.value;
watch(() => route.fullPath, () => {
    const open = showRouterView.value;
    mobilePageTransition.value = panelWasOpen && open ? `mobile-page-${navDirection.value}`
        : panelWasOpen && !open ? 'mobile-page-hold'
        : '';
    panelWasOpen = open;
});
// Les paramètres ont leur propre RouterView (un onglet par sous-route) : même règle sur petit écran.
provide('mobilePageTransition', mobilePageTransition);

const orgReady = computed(() => openedOrg.value?.id === props.orgId);
// Ouverture de l'organisation : apparition échelonnée des zones et de leurs éléments (style.css).
const revealing = useStaggerReveal();
const orgBanned = computed(() => isOrgBanned(props.orgId));
const orgBanInfo = computed(() => getOrgBanInfo(props.orgId));

// Le panneau de contenu utilise v-show (pas v-if) pour la bascule liste/contenu
// sur mobile — un cycle display:none -> visible relance une animation CSS.
// Sans ce flag, la révélation (animate-app-reveal) rejouerait à chaque tap de
// navigation sur mobile au lieu de ne jouer qu'une fois après le chargement.
const orgContentRevealed = ref(false);

import { watch, toRaw } from 'vue';

// Dans Tâches/Fichiers, la barre des membres se masque par défaut, sans
// toucher à la préférence enregistrée : on la restaure dès qu'on revient
// sur un salon ou toute autre page (ex: ThreadLayout, OrgAI, Settings).
const USERSBAR_AUTOHIDE_ROUTES = new Set(['TasksSpace', 'TasksGlobal', 'TasksSpaceArchived', 'TasksGlobalArchived', 'SpaceFiles', 'AgendaGlobal']);

watch(() => route.name, (name) => {
    setUsersBarHiddenByRoute(USERSBAR_AUTOHIDE_ROUTES.has(name as string));
}, { immediate: true });

watch(() => route.params.spaceId, async (newSpaceId, oldSpaceId) => {
    if (newSpaceId && newSpaceId !== oldSpaceId && E2EEUnloked.value) {
        const spaceId = newSpaceId as string;
        // Build the entire workspace search index in the background using E2EE keys (v5 : clés pq1 ouvertes par le Worker)
        await SearchSyncService.restoreWorkspaceIndexes(spaceId, privateKey.value ? toRaw(privateKey.value) : null);
    }
}, { immediate: true });

let lastIndexedSpaceId = '';

watch(() => [openedOrg.value, route.params.spaceId] as const, ([newOrg, spaceIdParam]) => {
    if (newOrg && spaceIdParam) {
        const spaceId = spaceIdParam as string;
        if (lastIndexedSpaceId === spaceId) return;
        lastIndexedSpaceId = spaceId;
        
        // Add thread names to the search index for exact BM25 matching (fast, no vector generation needed)
        import('@/services/LocalSearchVectorDB').then(({ localSearchDB }) => {
            const currentSpace = newOrg.spaces?.find((s: any) => s.id === spaceId);
            if (currentSpace && currentSpace.threads) {
                const dummyVector = Array(384).fill(0);
                for (const thread of currentSpace.threads) {
                    localSearchDB.insertDocument({
                        id: thread.id,
                        workspaceId: spaceId,
                        type: 'THREAD',
                        textContent: thread.name,
                        vector: dummyVector
                    });
                }

                import('@/assets/utils/sfetch').then(({ default: sfetch }) => {
                    // Fetch files
                    sfetch(`/api/spaces/${spaceId}/files`).then(res => res.json()).then(data => {
                        if (data && data.files) {
                            
                            const getFileKeywords = (filename: string) => {
                                const ext = filename.split('.').pop()?.toLowerCase();
                                const keywords: Record<string, string> = {
                                    // Images
                                    'png': 'image photo',
                                    'jpg': 'image photo',
                                    'jpeg': 'image photo',
                                    'gif': 'image animée',
                                    'svg': 'image vecteur',
                                    'webp': 'image photo',
                                    'heic': 'image photo',
                                    // Documents
                                    'pdf': 'pdf document texte',
                                    'doc': 'word document texte',
                                    'docx': 'word document texte',
                                    'txt': 'texte document',
                                    'md': 'texte markdown',
                                    'rtf': 'texte document',
                                    // Tableurs
                                    'xls': 'excel tableur tableau',
                                    'xlsx': 'excel tableur tableau',
                                    'csv': 'excel tableur donnees',
                                    // Presentations
                                    'ppt': 'powerpoint presentation diaporama',
                                    'pptx': 'powerpoint presentation diaporama',
                                    // Vidéos
                                    'mp4': 'video vidéo film',
                                    'mov': 'video vidéo film',
                                    'avi': 'video vidéo film',
                                    'mkv': 'video vidéo film',
                                    'webm': 'video vidéo film',
                                    // Audios
                                    'mp3': 'audio son musique',
                                    'wav': 'audio son musique',
                                    'ogg': 'audio son musique',
                                    'm4a': 'audio son musique',
                                    // Archives
                                    'zip': 'archive compressé zip',
                                    'rar': 'archive compressé rar',
                                    '7z': 'archive compressé',
                                    'tar': 'archive compressé',
                                    'gz': 'archive compressé',
                                    // Code
                                    'js': 'code script javascript',
                                    'ts': 'code script typescript',
                                    'html': 'code web',
                                    'css': 'code style',
                                    'json': 'code donnees json',
                                    'py': 'code script python'
                                };
                                return ext && keywords[ext] ? ` (${keywords[ext]} ${ext})` : ` (${ext})`;
                            };

                            for (const file of data.files) {
                                localSearchDB.insertDocument({
                                    id: file.id,
                                    workspaceId: spaceId,
                                    type: 'FILE',
                                    textContent: file.originalName + getFileKeywords(file.originalName),
                                    vector: dummyVector,
                                    metadata: { 
                                        folderId: file.folderId || 'root', 
                                        fileUrl: file.url,
                                        originalName: file.originalName
                                    }
                                });
                            }
                        }
                    }).catch(err => console.error("Failed to fetch space files for indexing:", err));

                    // Fetch tasks
                    sfetch(`/api/tasks/${newOrg.id}/spaces/${spaceId}/lists`).then(res => res.json()).then(data => {
                        if (data) {
                            const allTasks = [];
                            if (data.lists) {
                                data.lists.forEach((list: any) => {
                                    if (list.tasks) allTasks.push(...list.tasks);
                                });
                            }
                            if (data.unlistedTasks) {
                                allTasks.push(...data.unlistedTasks);
                            }
                            for (const task of allTasks) {
                                localSearchDB.insertDocument({
                                    id: task.id,
                                    workspaceId: spaceId,
                                    type: 'TODO',
                                    textContent: task.title + (task.description ? ' ' + task.description : ''),
                                    vector: dummyVector,
                                    metadata: { 
                                        listId: task.todoListId,
                                        status: task.status,
                                        dueDate: task.dueDate,
                                        assignees: task.assignees,
                                        subtasks: task.subtasks,
                                        parentTask: task.parentTask
                                    }
                                });
                            }
                        }
                    }).catch(err => console.error("Failed to fetch space tasks for indexing:", err));
                });
            }
        });
    }
}, { immediate: true });

const initSocketListener = async () => {

    const socket = await useWSocket();

    socket.value?.emit('join-org', { orgId: props.orgId });
    
    const space = openedOrg.value?.spaces;
    if (space)
    {
        space.forEach(space => {
            socket.value?.emit('join-space', { orgId: props.orgId, spaceId: space.id });
        })
    } 

    // Removed forced 'online' status update. The backend now restores the user's lastStatus upon connection.

    socket.value?.on('roles:updated', refreshPermissions);
    socket.value?.on('space:permissions-updated', refreshPermissions);

    socket.value?.on('member:new', ({ member }: { member: OrgMember }) => {
        openedOrg.value?.members?.push(member);
    });

    socket.value?.on('member:kicked', ({ memberId }: { memberId: string }) => {

        const me = openedOrg.value?.members?.find(member => member.user?.id == keycloak.userInfo?.sub);

        if (me?.id == memberId)
        {
            // Mémoire de l'agent (15 §4.6) : indice de version et épingles `aimem:` de cette org oubliés sur l'appareil.
            if (openedOrg.value?.id) void forgetOrgMemory(openedOrg.value.id);
            openedOrg.value = null;
            toast.show('Vous avez été éxpulsé de cet organisation.', 'info');
            setTimeout(() => {
                window.location.href = '/';
            }, 2000);
            
        }
        else
        {
            const index = openedOrg.value!.members!.findIndex(m => m.id === memberId);
            if (index !== -1) {
                openedOrg.value!.members!.splice(index, 1);
            }
        }


    });

    socket.value?.on('user-status-changed', ({ status, userId }: { status: string, userId: string }) => {
        const member = openedOrg.value?.members?.find(m => m.userId === userId);            
        if (member && member.user && member.user.data) member.user.data.status = status;
    });

    socket.value?.on('user-data-updated', ({ userId, data }: { userId: string, data: any }) => {
        const member = openedOrg.value?.members?.find(m => m.userId === userId);            
        if (member && member.user) {
            if (data.name !== undefined) member.user.name = data.name;
            if (data.avatarUrl !== undefined) member.user.avatarUrl = data.avatarUrl;
            if (data.job !== undefined) member.user.job = data.job ?? undefined;
            if (data.profile !== undefined) member.user.profile = data.profile;
            if (data.description !== undefined) member.user.description = data.description;
        }
        
        // `job`/`profile` reçus ici sont filtrés pour cette org : ne pas en
        // écraser le profil complet de l'utilisateur courant (cf. GET /me).
        if (user.value && user.value.id === userId) {
            if (data.name !== undefined) user.value.name = data.name;
            if (data.avatarUrl !== undefined) user.value.avatarUrl = data.avatarUrl;
            if (data.description !== undefined) user.value.description = data.description;
        }
    });

    socket.value?.on('key-requested', async ({ threadId, requesterId, publicKey }: { threadId: string, requesterId: string, publicKey?: string }) => {
        if (!E2EEUnloked.value || !requesterId) return;

        // La clé de l'événement sert seulement à voir que la liste en mémoire est en retard (currentMemberKey) :
        // on scelle uniquement pour la clé épinglée de ce membre ; une clé changée n'obtient rien et est
        // signalée à l'utilisateur (audit FC1).
        const announced = await currentMemberKey(requesterId, publicKey);
        let trustedKey: string;
        let unseen = false;
        try {
            // Demandeur désigné par le serveur : il doit être un membre affiché de CE salon, et un inconnu est annoncé.
            if (!announced || !await isShownMember('thread', threadId, requesterId)) return;
            unseen = await isFirstSeen(requesterId, announced);
            trustedKey = await requireTrustedKey(requesterId, announced);
        } catch {
            return;
        }

        // Delay to avoid all users spamming the server at the exact same millisecond
        setTimeout(() => {
            socket.value?.emit("get-thread-access", { threadId, v: 2 }, async (res: any) => {
                if (res.encryptedKey && !res.needsReadd && !res.updateRequired) {
                    try {
                        // Revue L21c (B2) : la clé servie est d'abord VÉRIFIÉE (enveloppe FC4, stricte en version ≥ 2, puis
                        // épingle) avant d'être re-scellée et re-signée — jamais un blanchiment d'une clé injectée par l'API.
                        // Version SERVIE (docs/plan/14 §4.4, PC109), annoncée à l'API qui la compare à la courante.
                        const { key, version } = await openServedThreadKey(threadId, res);
                        const newEncryptedKey = await encryptThreadKeyForMember(key, trustedKey, { ctx: `thread:${threadId}`, version });
                        const envelope = await signKeyEnvelope(key, `thread:${threadId}`, version).catch(() => null);

                        if (unseen) await noteAccessGrants('thread', threadId, [requesterId]);
                        socket.value?.emit("distribute-thread-keys", {
                            threadId,
                            targetUserId: requesterId,
                            encryptedKey: newEncryptedKey,
                            keyVersion: version,
                            ...envelope,
                        });
                    } catch (e) {
                        console.error("[E2EE] Failed to distribute key:", e);
                    }
                }
            });
        }, crypto.getRandomValues(new Uint32Array(1))[0]! % 2000);
    });

    socket.value?.on('todo-added', ({ task }: { task: any }) => {
        toast.show(`Nouvelle tâche : ${task.title}`, 'info');
    });

    socket.value?.on('space:updated', async ({ orgId, spaceId, data }: { orgId: string, spaceId: string, data: { logo: string, name: string, members: string[] } }) => {

        if (orgId !== props.orgId) return;

        const myUserId = keycloak.userInfo?.sub || '';
        const iAmMember = data.members.includes(myUserId);
        const index = openedOrg.value?.spaces?.findIndex(s => s.id === spaceId) ?? -1;

        // Le space ne fait pas encore partie de ma liste : soit on vient tout
        // juste de m'y ajouter (il faut le faire apparaître), soit l'event ne
        // me concerne pas (space auquel je n'ai jamais appartenu) — auquel cas
        // on ignore, sans quoi on relancerait un fetch pour rien à chaque
        // modif d'un space qu'on n'a jamais vu.
        if (index === -1) {

            if (!iAmMember) return;

            socket.value?.emit('join-space', { orgId: props.orgId, spaceId });

            const newSpace = await sfetch(`/api/spaces/${spaceId}`).then(res => res.json());
            openedOrg.value?.spaces?.push(newSpace);

            return;

        }

        const space = openedOrg.value!.spaces![index]!;
        space.logo = data.logo;
        space.name = data.name;
        space.membersId = data.members;

        if (iAmMember)
        {

            socket.value?.emit('join-space', { orgId: props.orgId, spaceId });

            const refreshedSpace = await sfetch(`/api/spaces/${spaceId}`).then(res => res.json());
            if (openedOrg.value?.spaces) openedOrg.value.spaces[index] = refreshedSpace;

        }
        else
        {
            socket.value?.emit('leave-space', { orgId: props.orgId, spaceId });
            openedOrg.value?.spaces?.splice(index, 1);
        }

    });

    socket.value?.on('org-data-updated', ({ orgId, data }: { orgId: string, data: { logo: string, name: string } }) => {

        if (orgId !== props.orgId) return;

        if (!openedOrg.value) return;
        openedOrg.value.logo = data.logo;
        openedOrg.value.name = data.name;

        const curentOrg = organizations.value.find(org => org.id === openedOrg.value?.id);

        if (curentOrg)
        {
            curentOrg.logo = data.logo;
            curentOrg.name = data.name;
        }

    });

    // Modules activés/désactivés dans les réglages, ou fonctionnalités changées depuis le panel admin :
    // SpaceBar, ThreadsBar, OrgHome et les réglages lisent openedOrg, ils suivent d'eux-mêmes.
    socket.value?.on('org:modules-updated', ({ orgId, features, activeModules }: { orgId: string, features: string[], activeModules: Record<string, any> }) => {

        const listed = organizations.value.find(org => org.id === orgId);
        if (listed) {
            listed.features = features;
            listed.activeModules = activeModules;
        }

        // Tableau blanc éteint : ses fenêtres ouvertes pour cette org se ferment (le serveur refuse déjà tout).
        if (!isWhiteboardModuleOn({ features, activeModules }) && closeWhiteboardsOf(orgId)) {
            toast.show('Le module Tableau blanc a été désactivé pour l’organisation.', 'info');
        }

        if (orgId !== props.orgId || !openedOrg.value) return;

        openedOrg.value.features = features;
        openedOrg.value.activeModules = activeModules;

        // Quelqu'un se trouvait sur la page d'un module qui vient de disparaître : retour à l'accueil.
        const routeName = String(route.name ?? '');
        const moduleOfRoute =
            routeName.startsWith('Tasks') ? 'todo'
            : routeName === 'AgendaGlobal' ? 'agenda'
            : routeName === 'OrgAI' ? 'ai'
            : routeName === 'SpaceFiles' || routeName === 'OrgSettingsStorage' ? 'files'
            : null;
        if (!moduleOfRoute) return;

        // Mêmes règles que les computed de var.ts (files est actif par défaut).
        const stillEnabled = features.includes(moduleOfRoute) && (
            moduleOfRoute === 'files' ? activeModules?.files !== false
            : moduleOfRoute === 'ai' ? activeModules?.ai === true
            : !!activeModules?.[moduleOfRoute]
        );
        if (!stillEnabled) {
            toast.show('Ce module a été désactivé pour l’organisation.', 'info');
            router.replace(`/${orgId}?showView=1`);
        }

    });

    socket.value?.on('category-updated', ({ orgId, spaceId, category }: { orgId: string, spaceId: string, category: Category }) => {
        
        if (orgId !== props.orgId) return;

        let targetCategory;
        let threadsArray;

        if (spaceId) {
            const space = openedOrg.value?.spaces?.find(s => s.id === spaceId);
            if (!space) return;
            targetCategory = space.categories.find(cat => cat.id === category.id);
            threadsArray = space.threads;
        } else {
            const home = openedOrg.value?.home;
            if (!home) return;
            targetCategory = home.categories.find(cat => cat.id === category.id);
            threadsArray = home.threads;
        }

        if (targetCategory) 
        {
            
            Object.assign(targetCategory, category);
            
            if (category.threads) 
            {
                category.threads.forEach(updatedThread => {

                    const tIndex = threadsArray.findIndex((t: any) => t.id === updatedThread.id);
                    if (tIndex !== -1) 
                    {
                        threadsArray[tIndex] = updatedThread;
                    }

                    if (spaceId) {
                        import('@/services/LocalSearchVectorDB').then(({ localSearchDB }) => {
                            localSearchDB.insertDocument({
                                id: updatedThread.id,
                                workspaceId: spaceId,
                                type: 'THREAD',
                                textContent: updatedThread.name,
                                vector: Array(384).fill(0)
                            });
                        });
                    }

                });
            }
        }

    });

    socket.value?.on('categories-updated', ({ orgId, spaceId, categories }: { orgId: string, spaceId: string, categories: Category[] }) => {
        if (orgId !== props.orgId) return;

        let categoriesArray;

        if (spaceId) {
            const space = openedOrg.value?.spaces?.find(s => s.id === spaceId);
            if (!space) return;
            categoriesArray = space.categories;
        } else {
            const home = openedOrg.value?.home;
            if (!home) return;
            categoriesArray = home.categories;
        }

        if (categoriesArray && Array.isArray(categoriesArray)) {
            categories.forEach(updatedCategory => {
                const cIndex = categoriesArray!.findIndex(c => c.id === updatedCategory.id);
                if (cIndex !== -1) {
                    const catToUpdate = categoriesArray![cIndex];
                    if (catToUpdate) catToUpdate.index = updatedCategory.index;
                }
            });
            categoriesArray.sort((a, b) => a.index - b.index);
        }
    });

    socket.value?.on('notif:new-message', ({ message, spaceId }: { message: Message, spaceId: string | null }) => {
        
        if (route.params.threadId == message.threadId) return;

        let thread;
        if (spaceId) {
            const space = openedOrg.value?.spaces?.find(s => s.id === spaceId);
            if (space) thread = space.threads?.find(t => t.id === message.threadId);
        } else {
            thread = openedOrg.value?.home?.threads?.find(t => t.id === message.threadId);
        }

        if (thread) {
            thread.hasUnread = true;
        }

    });

    socket.value?.on('notif:dm:new-message', async (newMessage: DMMessage) => {

        const isMeTheSender = newMessage.senderId === user.value?.id;
        const conversationPeerId = isMeTheSender ? newMessage.recipientId : newMessage.senderId;

        // Tient le cache partagé "DM récents" à jour même si ThreadsBar est
        // démonté (Tasks/Agenda/Home) — ce listener est le seul persistant
        // pour toute la durée de vie de l'org.
        recordDMInteraction(conversationPeerId, new Date(newMessage.createdAt).toISOString());

        const peerMemberId = openedOrg.value?.members?.find(m => m.user?.id === conversationPeerId)?.id;
        const isCurrentConversation = (route.name === 'OrgThreadChat' || route.name === 'OrgThreadChatPrivateMeet') && route.params.userId === peerMemberId;

        if (isCurrentConversation) {
            return;
        }

        // La notification n'affiche jamais le contenu du message (en clair ou
        // chiffré E2EE) — seulement qui l'a envoyé et sa photo de profil — donc
        // il n'y a plus besoin de le déchiffrer ici rien que pour un toast qui
        // ne le montrera pas. `content` est explicitement retiré en plus de ne
        // pas être rempli, pour qu'aucun code d'affichage futur ne puisse
        // accidentellement s'en servir.
        const { content: _content, ...msgWithoutContent } = newMessage;
        notify('notif:dmmsg', msgWithoutContent);

    });

    socket.value?.on('privateMeet:incomingCall', async ({ callerId, meetSecret }: { callerId: string, meetSecret?: string }) => {
        // Secret de session de l'invitation (audit FC6), utilisé à l'acceptation.
        registerIncomingMeetSecret(callerId, meetSecret);
        const orgMember = openedOrg.value?.members?.find(m => m.userId === callerId);
        // Invitation renvoyée après « Répondre » sur la notification d'appel native : acceptée d'office.
        if (orgMember && !isMeeting.value && takeExpectedMeetAutoAccept(callerId)) {
            void acceptIncomingMeet(orgMember);
            return;
        }
        if (!isMeeting.value) {
            notify('notif:privateMeet', orgMember, -1);
            // Sonnerie en boucle (même son que les appels DM) tant que
            // l'invitation n'a pas été acceptée/refusée — stoppée dans
            // usePrivatMeet.ts (acceptIncomingMeet/declineIncomingMeet), ou
            // ci-dessous si l'appelant annule avant qu'on ait répondu.
            startPrivateMeetRingtone();
        }
    });

    // L'appelant a raccroché/abandonné avant qu'on ait répondu (cf.
    // notifyMeetCancelledIfUnconnected() dans usePrivatMeet.ts) : la carte
    // "invitation entrante" n'a plus lieu d'être — sans ça, elle restait
    // affichée indéfiniment avec des boutons pointant vers un appel déjà
    // terminé. Filtre directement par expéditeur plutôt que de suivre un id
    // à part : robuste même si le clic sur Répondre/Refuser a déjà retiré la
    // carte entre-temps (filtre alors sur un tableau qui ne la contient
    // déjà plus — sans effet, pas d'erreur). Comme pour un vrai téléphone,
    // un "chat privé manqué" reste derrière une fois la carte retirée.
    socket.value?.on('privateMeet:cancelled', ({ fromUserId }: { fromUserId: string }) => {
        notifications.value = notifications.value.filter(
            n => !(n.type === 'notif:privateMeet' && n.privateMeet?.userId === fromUserId)
        );
        const orgMember = openedOrg.value?.members?.find(m => m.userId === fromUserId);
        notify('notif:missedMeet', orgMember, 8000);
    });
    // Une invitation renvoyée à la demande (privateMeet:ready) peut maintenant être reçue.
    markMeetSignalsReady();
    socket.value?.on('thread:created', ({ orgId, thread }: { orgId: string, thread: any }) => {
        
        if (orgId !== props.orgId) return;

        const org = openedOrg.value;
        if (!org) return;

        // If thread has workspaceId, add it to the corresponding workspace
        if (thread.workspaceId) {
            const space = org.spaces?.find(s => s.id === thread.workspaceId);
            if (space) {
                if (!space.threads) space.threads = [];
                // Check if it already exists
                if (!space.threads.find(t => t.id === thread.id)) {
                    space.threads.push(thread);
                }
            }
        } 
        // Otherwise, it belongs to the organization home
        else if (org.home) {
            if (!org.home.threads) org.home.threads = [];
            // Check if it already exists
            if (!org.home.threads.find(t => t.id === thread.id)) {
                org.home.threads.push(thread);
            }
        }

    });



    socket.value?.on('thread:updated', ({ orgId, thread }: { orgId: string, thread: any }) => {
        
        if (orgId !== props.orgId) return;

        const org = openedOrg.value;
        if (!org) return;

        org.spaces?.forEach(space => {
            const t = space.threads?.find(t => t.id === thread.id);
            if (t) Object.assign(t, thread);
        });

        if (org.home) {
            const t = org.home.threads?.find(t => t.id === thread.id);
            if (t) Object.assign(t, thread);
        }

    });

    socket.value?.on('thread:deleted', ({ orgId, threadId }: { orgId: string, threadId: string }) => {
        
        if (orgId !== props.orgId) return;

        const org = openedOrg.value;
        if (!org) return;

        org.spaces?.forEach(space => {
            if (space.threads) 
            {
                space.threads = space.threads.filter(t => t.id !== threadId);
            }
        });

        if (org.home?.threads) 
        {
            org.home.threads = org.home.threads.filter(t => t.id !== threadId);
        }
        
    });

}

function handleTabletChange(e: any) 
{
    if (e.matches) 
    {
        showUsersBar.value = false;
        isLittleScreen.value = true;
    } 
    else 
    {
        showUsersBar.value = true;
        isLittleScreen.value = false;
    }
}

// E2EE v5 : salons et espaces à passer en clé post-quantique, pris en arrière-plan. Ce composant est recréé quand on
// change d'org (pageKey, App.vue).
onBeforeUnmount(scheduleBackgroundRotations(props.orgId));

onMounted(async () => {

    localStorage.setItem('lastOpenedOrgId', props.orgId);

    if (!openedOrg.value || openedOrg.value.id !== props.orgId) {
        const res = await sfetch(`/api/orgs/${props.orgId}`);
        if (!res.ok) {
            // Organisation bannie : sfetch a déjà enregistré le motif
            // (useOrgBanStatus), orgBanned ci-dessous l'affiche à la place du
            // contenu — pas de redirection, sans quoi le motif ne serait
            // jamais visible.
            if (!isOrgBanned(props.orgId)) {
                window.location.href = '/';
            }
            return;
        }
        openedOrg.value = await res.json();
    }
    // Le peer des sessions éphémères doit être identifié par le même id
    // (OrgMember.id) que PrivateMeetView.vue/ChatView.vue utilisent comme
    // cible de connexion — c'est aussi ce qui permet à quelqu'un de nous
    // appeler alors qu'on n'a encore ouvert aucune conversation.
    const myOrgMemberId = openedOrg.value?.members?.find(m => m.userId === user.value?.id)?.id;

    await Promise.all([
            fetchPermissions(),
            initSocketListener(),
            initPeer(),
            initPrivateMeetPeer(myOrgMemberId),
            initNotifications(),
            fetchRecentDMs()
    ])

    handleTabletChange(mediaQuery);
    mediaQuery.addEventListener('change', handleTabletChange);
    isLittleScreen.value = mediaQuery.matches;

});

onBeforeUnmount(async () => {
    // The socket is an app-wide singleton (see useWSocket.ts) shared with
    // other features (DMs, notifications, calls) — it must stay connected
    // across ordinary in-app navigation. Only the listeners registered by
    // this component in initSocketListener() are torn down here; the
    // connection itself is only ever closed on logout or app close.
    const socket = await useWSocket();
    [
        'member:new',
        'member:kicked',
        'user-status-changed',
        'user-data-updated',
        'key-requested',
        'todo-added',
        'space:updated',
        'org-data-updated',
        'org:modules-updated',
        'category-updated',
        'categories-updated',
        'notif:new-message',
        'notif:dm:new-message',
        'privateMeet:incomingCall',
        'privateMeet:cancelled',
        'thread:created',
        'thread:updated',
        'thread:deleted',
    ].forEach(event => socket.value?.off(event));
    // Handler précis : RolesSettings écoute aussi roles:updated.
    socket.value?.off('roles:updated', refreshPermissions);
    socket.value?.off('space:permissions-updated', refreshPermissions);
})

</script>

<template>

        <div
            class="
                org-layout-page h-full w-full flex flex-row 
                relative bg-(--bg) overflow-hidden
            "
            :class="{ 'stagger-reveal': revealing }"
        >

            <div
                v-if="rotationQueue"
                class="absolute bottom-3 left-3 z-50 flex items-center gap-2 px-3 py-2 rounded-xl bg-(--bg2) border border-(--text)/10 text-xs text-(--text2) shadow-lg"
                role="status"
            >
                <i class="bi bi-arrow-repeat animate-spin" />
                <span>Renouvellement des clés · {{ rotationQueue.done.toLocaleString('fr-FR') }} / {{ rotationQueue.total.toLocaleString('fr-FR') }}</span>
            </div>

            <!-- Organisation bannie : aucun accès à son contenu, ni en
                 lecture ni en écriture — pas de barre d'espaces, de salons,
                 de membres (UserCard) ni de vue de route, juste le motif.
                 position fixed + z-100 (OrgBannedScreen) : passe au-dessus de
                 tout plutôt que de dépendre de l'ordre du DOM. -->
            <OrgBannedScreen
                v-if="orgBanned"
                :reason="orgBanInfo?.reason ?? null"
                :bannedAt="orgBanInfo?.bannedAt ?? null"
            />
            <template v-else>

            <!-- Ouverture : chaque zone arrive à son tour (--r), puis ses éléments un par un (style.css) -->
            <!-- relative z-1 : la liste des salons glisse SOUS la barre des espaces quand elle entre ou sort -->
            <SpaceBar class="h-full relative z-1" data-reveal-region style="--r: 0" />
            <!-- Accueil, tâches, agenda n'ont pas de liste des salons : elle glisse et se replie au lieu
                 d'apparaître ou de disparaître d'un coup (style.css, « Liste des salons »). Pas sur petit
                 écran, où elle occupe toute la largeur. -->
            <!-- Petit écran : quand le panneau s'ouvre sur une page sans liste (accueil, tâches, agenda), la liste reste
                 dessous le temps qu'il la recouvre au lieu de disparaître avant (mobile-bar-hold). -->
            <Transition :name="isLittleScreen ? 'mobile-bar-hold' : 'threads-bar'">
            <ThreadsBar
                v-if="showThreadsBar"
                data-reveal-region
                style="--r: 1"
                class="h-full " 
                :class="[
                    isDesktopApp() ? 'rounded-tl-2xl' : '',
                    isLittleScreen ? 'flex-1 min-w-0' : 'w-60 max-w-60 min-w-60'
                ]" 
            />
            </Transition>

            <div
                v-if="!orgReady"
                key="org-loading"
                data-reveal-region
                style="--r: 2"
                class="flex-1 h-full min-w-0 bg-(--bg3) p-6 flex flex-col gap-5"
                :class="isDesktopApp() ? ['border-t border-(--text)/10', !showThreadsBar && 'rounded-tl-2xl border-l'] : ''"
                aria-busy="true"
                aria-label="Chargement de l'organisation"
            >
                <!-- Même squelette gris pulsé que la barre des espaces et la liste des salons -->
                <div class="flex items-center gap-3">
                    <div class="h-9 w-9 rounded-xl bg-(--text)/6 animate-pulse" />
                    <div class="h-5 w-56 rounded-lg bg-(--text)/6 animate-pulse" />
                </div>
                <div class="grid grid-cols-1 lg:grid-cols-3 gap-5 flex-1 min-h-0">
                    <div class="rounded-2xl bg-(--text)/4 animate-pulse lg:col-span-2" />
                    <div class="flex flex-col gap-5">
                        <div class="flex-1 rounded-2xl bg-(--text)/4 animate-pulse" />
                        <div class="flex-1 rounded-2xl bg-(--text)/4 animate-pulse" />
                    </div>
                </div>
            </div>
            <Transition v-else :name="isLittleScreen && orgContentRevealed ? 'mobile-view-slide' : ''">
                <div
                    key="org-content"
                    data-reveal-region
                    style="--r: 2"
                    v-show="showRouterView"
                    class="overflow-hidden bg-(--bg3)"
                    :class="[
                        isDesktopApp() ? 'border-t border-(--text)/10' : '',
                        // Sans ThreadsBar (accueil, tâches, agenda), c'est le contenu qui
                        // touche la SpaceBar sous la barre de titre : il porte l'arrondi.
                        isDesktopApp() && !showThreadsBar && !isLittleScreen ? 'rounded-tl-2xl border-l' : '',
                        isLittleScreen ? 'fixed top-0 right-0 h-full w-full z-50 bg-(--bg) shadow-lg' : 'relative flex-1 h-full min-w-0',
                        orgContentRevealed ? '' : 'animate-app-reveal'
                    ]"
                    @animationend="orgContentRevealed = true"
                >
                    <!-- La Transition du panneau ci-dessus ne réagit qu'à l'ouverture/
                         fermeture (v-show showRouterView) : elle ne joue pas quand on
                         navigue d'une sous-page à une autre sans que le panneau se
                         cache (ex: tâches -> tâches archivées, qui pousse une route
                         sans toucher showView). Cette seconde Transition, gardée par
                         le nom de route, couvre ce cas — key sur route.name plutôt
                         que route.fullPath pour ignorer les changements de query seuls
                         (sélection d'un item, etc.) qui ne doivent pas rejouer le slide. -->
                    <RouterView v-slot="{ Component }">
                        <Transition :name="!orgContentRevealed ? '' : isLittleScreen ? mobilePageTransition : 'view-swap'">
                            <component :is="Component" :key="viewKey" />
                        </Transition>
                    </RouterView>
                </div>
            </Transition>

            <!-- Barre de l'appel (participants, transcription, Synco AI) : à gauche de la barre des membres, sur toute la hauteur, son en-tête
                 dans le prolongement de celui du salon vocal (il ne s'affiche que dans ce salon). -->
            <VoiceCallPanel />
            <CallTranscriptDoneModal />

            <Transition name="fade">
                <div 
                    v-if="showUsersBar && isLittleScreen" 
                    @click="showUsersBar = false"
                    class="fixed inset-0 bg-black/60 z-40 backdrop-blur-sm"
                ></div>
            </Transition>

            <Transition name="slide-in-right-20">
                <UsersBar 
                    v-if="showUsersBar" 
                    data-reveal-region
                    style="--r: 3"
                    :isLittleScreen="isLittleScreen"
                    class="w-60 max-w-60 min-w-60" 
                    :class="isLittleScreen ? 'fixed top-0 right-0 h-full z-50 bg-(--bg) shadow-lg' : 'relative'"
                />
            </Transition>

            <UserCard :isLittleScreen="isLittleScreen" />

            </template>

            <KeyTrustAlerts />
            <VoiceKeyRenewal />

        </div>

</template>