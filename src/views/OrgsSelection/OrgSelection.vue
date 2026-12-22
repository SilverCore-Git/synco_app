<script setup lang="ts">

import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import { organizations, user } from '@/assets/var';
import OrgBtn from './components/OrgBtn.vue';
import { onMounted, ref, computed, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import sfetch from '@/assets/utils/sfetch';
import CreateOrgDialog from './components/CreateOrgDialog.vue';
import { logoutEverywhere } from '@/assets/keycloak';
import { disconnectSocket } from '@/composables/useWSocket';
import DropDown from '@/components/DropDown.vue';
import UserSettings from '@/components/windows/UserSettings.vue';
import { useSupportRole } from '@/composables/useSupportRole';
import { useNotification } from '@/composables/useNotification';
import { orgNav, orgOrigin, setOrgOriginFrom } from '@/assets/orgOpen';
import { openedOrg } from '@/assets/var';
import type { Org } from '@/types/types';

const { isStaff: isSupportStaff } = useSupportRole();
const { getUnreadCountForSupport, getUnreadCountForSupportStaff } = useNotification();

const router = useRouter();

const showCreateNewOrg = ref<boolean>(false);
const createOrigin = ref<{ x: number; y: number } | null>(null);
const canCreateOrg = ref<boolean | null>(null);
/** Organisations possédées et maximum autorisé (GET /api/users/me/cancreateorg). */
const orgQuota = ref<{ owned: number; max: number } | null>(null);

/** Carte « Créer » : ouverte, éteinte (quota atteint), en chargement, ou absente (création non autorisée). */
const createCard = computed<'open' | 'locked' | 'loading' | null>(() => {
    if (canCreateOrg.value === null) return 'loading';
    if (canCreateOrg.value) return 'open';
    return orgQuota.value && orgQuota.value.max > 0 ? 'locked' : null;
});

const openCreate = (origin: { x: number; y: number }) => {
    createOrigin.value = origin;
    showCreateNewOrg.value = true;
};

// Succès : la carte rejoint la liste, puis l'organisation s'ouvre (zoom habituel depuis sa carte) sur la première
// étape de la configuration guidée, le parcours Général (Paramètres › Configuration).
const onOrgCreated = async (org: Org) => {
    organizations.value.push(org);
    showCreateNewOrg.value = false;
    if (orgQuota.value) {
        orgQuota.value = { ...orgQuota.value, owned: orgQuota.value.owned + 1 };
        canCreateOrg.value = orgQuota.value.owned < orgQuota.value.max;
    }
    searchQuery.value = '';
    await nextTick();
    const card = pageEl.value?.querySelector(`[data-org-id="${CSS.escape(org.id)}"]`);
    if (card && pageEl.value) setOrgOriginFrom(card, pageEl.value);
    void router.push({ name: 'OrgSettingsSetup', params: { orgId: org.id }, query: { p: 'general' } });
};

const searchQuery = ref('');
const isSuperAdmin = ref(false);

const showUserSettings = ref(false);
const userSettingsInitialTab = ref<'account' | 'security'>('account');

const openUserSettings = (tab: 'account' | 'security' = 'account') => {
    userSettingsInitialTab.value = tab;
    showUserSettings.value = true;
}

const filteredOrganizations = computed(() => {
    if (!searchQuery.value.trim()) return organizations.value;
    return organizations.value.filter(org => 
        org.name.toLowerCase().includes(searchQuery.value.toLowerCase())
    );
});

const pageEl = ref<HTMLElement | null>(null);

onMounted(async () => {
    // Retour depuis une organisation : la page revient en se dézoomant depuis la carte de celle-ci. Posé ici,
    // avant la première frame de la transition d'entrée, pour que l'origine soit la bonne dès le départ.
    if (orgNav.value === 'close' && pageEl.value && openedOrg.value) {
        const card = pageEl.value.querySelector(`[data-org-id="${CSS.escape(openedOrg.value.id)}"]`);
        if (card) setOrgOriginFrom(card, pageEl.value);
    }

    const res = await sfetch('/api/users/me/cancreateorg');
    const data = await res.json();
    canCreateOrg.value = data.canCreateOrg;
    if (typeof data.ownedOrgs === 'number' && typeof data.maxOrgs === 'number') {
        orgQuota.value = { owned: data.ownedOrgs, max: data.maxOrgs };
    }
    
    try {
        const adminRes = await sfetch('/api/admin/isAdmin');
        if (adminRes.ok) {
            isSuperAdmin.value = (await adminRes.json()).isAdmin === true;
        }
    } catch(e) {}
})

</script>

<template>

    <div ref="pageEl" class="org-list-page h-full w-full" :style="{ '--org-origin': orgOrigin }">
        <!-- Racine unique : la <Transition> d'App.vue n'anime qu'un élément (Popup et UserSettings sont téléportés
             dans body, les garder ici ne change rien à leur affichage). --org-origin : point vers lequel la page
             zoome en partant vers une organisation, et d'où elle revient (style.css). -->

    <div class="h-full bg-(--bg2) flex flex-col items-center p-6 md:p-12 font-sans overflow-x-hidden overflow-y-auto relative">
        
        <div class="absolute top-6 right-6 md:top-8 md:right-8 z-10 flex items-center gap-3">

            <DropDown align="right" content-iner-t-w="w-64">
                <template #trigger>
                    <button class="w-10 h-10 rounded-full overflow-hidden border-2 border-(--text)/10 hover:border-(--primary)/50 transition-all shadow-sm focus:outline-none">
                        <img
                            :src="user?.avatarUrl || defaultAvatar(user?.name || 'User')"
                            alt="Profile"
                            class="w-full h-full object-cover"
                        />
                    </button>
                </template>
                <template #content>
                    <div class="p-3 border-b border-(--text)/5 bg-(--bg2) rounded-t-xl">
                        <p class="text-sm font-bold text-(--text) truncate">{{ user?.name || 'Utilisateur' }}</p>
                        <p class="text-xs text-(--text2) truncate">{{ user?.email || '' }}</p>
                    </div>
                    <div class="p-1">
                        <button @click="openUserSettings('account')" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-(--text) hover:text-(--text) hover:bg-(--text)/5 rounded-lg transition-colors">
                            <i class="bi bi-person-fill"></i> Mon Profil
                        </button>
                    </div>
                    
                    <template v-if="isSuperAdmin">
                        <div class="h-px bg-(--text)/5 my-1" />
                        <div class="p-1">
                            <router-link to="/root" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-(--primary) hover:bg-(--primary)/20 rounded-lg transition-colors font-bold">
                                <i class="bi bi-shield-lock-fill"></i> Panel admin
                            </router-link>
                        </div>
                    </template>

                    <div class="h-px bg-(--text)/5 my-1" />
                    <div class="p-1">
                        <router-link to="/shared" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-(--text) hover:bg-(--text)/5 rounded-lg transition-colors">
                            <i class="bi bi-inbox"></i> Partagés avec moi
                        </router-link>
                        <router-link to="/support" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-(--text) hover:bg-(--text)/5 rounded-lg transition-colors">
                            <i class="bi bi-life-preserver"></i> Aide &amp; support
                            <div v-if="getUnreadCountForSupport > 0" class="ml-auto w-2 h-2 bg-red-500 animate-pulse rounded-full shadow-[0_0_8px_var(--glow-danger-strong)]" />
                        </router-link>
                        <router-link v-if="isSupportStaff" to="/support-panel" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-(--primary) font-bold hover:bg-(--primary)/20 rounded-lg transition-colors">
                            <i class="bi bi-headset"></i> Panel SAV
                            <div v-if="getUnreadCountForSupportStaff > 0" class="ml-auto w-2 h-2 bg-red-500 animate-pulse rounded-full shadow-[0_0_8px_var(--glow-danger-strong)]" />
                        </router-link>
                    </div>

                    <div class="h-px bg-(--text)/5 my-1" />
                    <div class="p-1">
                        <router-link :to="{ name: 'DeleteMyAccount' }" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-red-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-colors">
                            <i class="bi bi-trash-fill"></i> Supprimer mon compte
                        </router-link>
                    </div>
                    <div class="h-px bg-(--text)/5 my-1" />
                    <div class="p-1">
                        <button @click="disconnectSocket(); logoutEverywhere()" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-red-500 font-bold hover:bg-red-500 hover:text-white rounded-lg transition-colors">
                            <i class="bi bi-box-arrow-right"></i> Déconnexion
                        </button>
                    </div>
                </template>
            </DropDown>
        </div>

        <header class="text-center mt-10 mb-12 space-y-4 w-full max-w-4xl relative z-0">
            <h1 class="uppercase text-3xl md:text-5xl font-bold tracking-tight">
                SÉLECTIONNEZ VOTRE <span class="text-(--primary)">organisation</span>
            </h1>
            
            <!-- Barre de recherche -->
            <div class="relative w-full max-w-md mx-auto mt-8">
                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-(--text2)">
                    <i class="bi bi-search"></i>
                </div>
                <input 
                    v-model="searchQuery"
                    type="text" 
                    placeholder="Rechercher une organisation..."
                    class="w-full bg-(--bg) border border-(--text)/10 rounded-2xl pl-11 pr-4 py-3 text-sm text-(--text) focus:outline-none focus:border-(--primary)/50 focus:ring-1 focus:ring-(--primary)/50 transition-all shadow-lg"
                />
            </div>
        </header>

        <div class="w-full max-w-7xl">
            <div v-if="filteredOrganizations.length > 0 || createCard !== null" class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6 place-items-stretch w-full max-w-6xl mx-auto">
                
                <div 
                    v-for="org in filteredOrganizations" 
                    :key="org.id"
                    class="w-full"
                >
                    <OrgBtn :org="org" />
                </div>

                <div v-if="createCard === 'open'" class="w-full">
                    <OrgBtn
                        :org="{ id: 'create', name: 'Créer une organisation', logo: '', role: '', memberCount: '' }"
                        :isCreate="true"
                        @click="openCreate"
                    />
                </div>

                <div v-else-if="createCard === 'locked' && orgQuota" class="w-full">
                    <OrgBtn
                        :org="{ id: 'create', name: `${orgQuota.owned} organisation${orgQuota.owned > 1 ? 's' : ''} sur ${orgQuota.max}`, logo: '', role: '', memberCount: '' }"
                        :isCreate="true"
                        locked="Le support peut relever cette limite."
                    />
                </div>

                <div v-else-if="createCard === 'loading'" class="w-full h-[180px] rounded-2xl bg-(--text)/5 animate-pulse" />

            </div>
            
            <div v-else class="text-center py-20 flex flex-col items-center gap-4">
                <div class="w-20 h-20 bg-(--text)/5 rounded-full flex items-center justify-center border border-(--text)/10">
                    <i class="bi bi-search text-3xl text-(--text)/30"></i>
                </div>
                <h3 class="text-xl font-bold text-(--text)">Aucune organisation trouvée</h3>
                <p class="text-(--text2) text-sm">Vérifiez l'orthographe ou essayez un autre nom.</p>
            </div>
        </div>

    </div>

    <CreateOrgDialog
        :is-open="showCreateNewOrg"
        :origin-point="createOrigin"
        :quota="orgQuota"
        @close="showCreateNewOrg = false"
        @created="onOrgCreated"
    />

    <UserSettings :is-open="showUserSettings" :initial-tab="userSettingsInitialTab" @close="showUserSettings = false" />

    </div>

</template>
