<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl">

                <!-- L'organisation est le titre de la page (Taste Design, editorial greeting). -->
                <header class="flex items-center gap-5">
                    <span class="pr-logo w-[72px] h-[72px] rounded-2xl">
                        <img v-if="savedLogo" :src="savedLogo" alt="" class="w-full h-full object-cover" />
                        <span v-else class="text-2xl font-black text-(--primary)">{{ savedInitials }}</span>
                    </span>
                    <div class="min-w-0">
                        <h1 class="text-[28px] font-bold tracking-tight text-(--text) truncate">{{ openedOrg?.name || 'Organisation' }}</h1>
                        <p class="mt-1.5 text-sm text-(--text2)">
                            <b class="font-medium text-(--text)">{{ fmt(memberCount) }} membre{{ memberCount > 1 ? 's' : '' }}</b> dans
                            <b class="font-medium text-(--text)">{{ fmt(spaceCount) }} espace{{ spaceCount > 1 ? 's' : '' }}</b>
                            · créée le {{ createdLabel }}<template v-if="owner"> par {{ $p(owner.name) }}</template>
                        </p>
                    </div>
                </header>

                <div class="mt-6">

                    <!-- Nom et logo : enregistrés par la barre « Modifications non enregistrées ». -->
                    <section class="pr-sec">
                        <div>
                            <h2 class="pr-title">Nom et logo</h2>
                            <p class="pr-desc">Ce que chacun voit de l'organisation.</p>
                            <!-- Vérifié dans le code : OrgBtn (liste des organisations), inviteView, e-mail d'orgInvites (nom seul). -->
                            <ul class="pr-where">
                                <li><i class="bi bi-grid" />Liste des organisations</li>
                                <li><i class="bi bi-door-open" />Page d'invitation</li>
                                <li><i class="bi bi-envelope" />E-mail d'invitation (nom seul)</li>
                            </ul>
                        </div>
                        <div class="pr-panel">
                            <div data-setting="general-logo" class="flex flex-col sm:flex-row sm:items-center gap-5">
                                <button type="button" class="pr-logo-edit group" aria-label="Changer le logo" @click="pickLogo">
                                    <span class="pr-logo w-[88px] h-[88px] rounded-[18px]">
                                        <img v-if="hasLogo" :src="orgData.logo" alt="" class="w-full h-full object-cover" />
                                        <span v-else class="text-3xl font-black text-(--primary)">{{ initials }}</span>
                                    </span>
                                    <span class="pr-cam"><i class="bi bi-camera" /></span>
                                </button>
                                <div class="flex flex-col gap-2 min-w-0">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <button type="button" class="default pr-btn" @click="pickLogo"><i class="bi bi-image" />Changer le logo</button>
                                        <button v-if="hasLogo" type="button" class="pr-btn pr-btn-ghost" @click="removeLogo">Retirer</button>
                                        <span v-if="logoChanged" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-(--primary)/15 text-(--primary)">Nouveau</span>
                                    </div>
                                    <p id="logo-hint" class="text-xs text-(--text2)">Image carrée, {{ LOGO_MAX_MB }} Mo au plus, recadrée au centre.</p>
                                </div>
                            </div>

                            <div class="h-px bg-(--border-color) my-5" />

                            <div data-setting="general-name">
                                <div class="flex items-baseline justify-between">
                                    <label for="org-name" class="text-sm font-semibold text-(--text)">Nom de l'organisation</label>
                                    <span class="text-xs tabular-nums" :class="nameError ? 'text-red-500' : 'text-(--text2)'">{{ orgData.name.length }} / {{ NAME_MAX }}</span>
                                </div>
                                <input
                                    id="org-name"
                                    v-model="orgData.name"
                                    type="text"
                                    :maxlength="NAME_MAX"
                                    autocomplete="organization"
                                    :aria-invalid="!!nameError"
                                    :aria-describedby="nameError ? 'org-name-error' : undefined"
                                    class="mt-2 w-full h-11 bg-(--bg) border rounded-xl px-3.5 text-sm text-(--text) focus:outline-none focus:ring-1 transition-colors"
                                    :class="nameError ? 'border-red-500 focus:ring-red-500' : 'border-(--border-color) focus:border-(--primary) focus:ring-(--primary)'"
                                />
                                <p v-if="nameError" id="org-name-error" class="mt-2 text-xs text-red-500">{{ nameError }}</p>
                            </div>
                        </div>
                    </section>

                    <!-- En chiffres : ce qui compose l'organisation ; un chiffre mène à sa page quand le membre peut l'ouvrir. -->
                    <section class="pr-sec">
                        <div>
                            <h2 class="pr-title">En chiffres</h2>
                            <p class="pr-desc">Ce qui compose l'organisation.</p>
                        </div>
                        <div class="pr-panel pr-figs">
                            <component :is="canSeeRoute('OrgSettingsMembers') ? RouterLink : 'div'" :to="{ name: 'OrgSettingsMembers' }" class="pr-fig">
                                <span class="text-[13px] text-(--text2)">Membres</span>
                                <span class="pr-fig-v">{{ fmt(memberCount) }}<small v-if="memberLimit">/ {{ fmt(memberLimit) }}</small></span>
                                <span class="text-xs text-(--text2)">{{ pendingInvites === null ? '—' : `${fmt(pendingInvites)} invitation${pendingInvites > 1 ? 's' : ''} en attente` }}</span>
                                <i v-if="canSeeRoute('OrgSettingsMembers')" class="bi bi-chevron-right pr-fig-go" />
                            </component>
                            <div class="pr-fig">
                                <span class="text-[13px] text-(--text2)">Espaces</span>
                                <span class="pr-fig-v">{{ fmt(spaceCount) }}</span>
                                <span class="text-xs text-(--text2)">{{ channelCount ? `${fmt(channelCount)} salon${channelCount > 1 ? 's' : ''}` : '—' }}</span>
                            </div>
                            <component :is="canSeeRoute('OrgSettingsModules') ? RouterLink : 'div'" :to="{ name: 'OrgSettingsModules' }" class="pr-fig">
                                <span class="text-[13px] text-(--text2)">Modules</span>
                                <span class="pr-fig-v">{{ activeModules.length }}<small>{{ activeModules.length > 1 ? 'actifs' : 'actif' }}</small></span>
                                <span class="text-xs text-(--text2) truncate" :title="activeModules.join(', ')">{{ modulesLabel }}</span>
                                <i v-if="canSeeRoute('OrgSettingsModules')" class="bi bi-chevron-right pr-fig-go" />
                            </component>
                        </div>
                    </section>

                    <section class="pr-sec">
                        <div>
                            <h2 class="pr-title">Propriétaire</h2>
                            <p class="pr-desc">Le seul à pouvoir supprimer l'organisation.</p>
                        </div>
                        <div class="pr-panel flex items-center gap-3.5">
                            <template v-if="owner">
                                <img :src="owner.avatarUrl || defaultAvatar($p(owner.name))" alt="" class="w-10 h-10 rounded-full object-cover shrink-0" />
                                <div class="min-w-0">
                                    <p class="text-sm font-semibold text-(--text) truncate">{{ $p(owner.name) }}<span v-if="isOwner" class="ml-1.5 font-normal text-(--text2)">(vous)</span></p>
                                    <p class="text-xs text-(--text2)">Propriétaire depuis la création</p>
                                </div>
                            </template>
                            <span v-else class="text-sm text-(--text2)">—</span>
                        </div>
                    </section>

                    <section v-if="devMode" class="pr-sec">
                        <div>
                            <h2 class="pr-title">Identifiant</h2>
                            <p class="pr-desc">Mode développeur.</p>
                        </div>
                        <div class="pr-panel flex items-center gap-2.5 min-w-0">
                            <code class="font-mono text-[13px] truncate">{{ openedOrg?.id }}</code>
                            <button type="button" class="text-(--text2) hover:text-(--text) p-1 shrink-0 cursor-pointer" aria-label="Copier l'identifiant" title="Copier l'identifiant" @click="copyId">
                                <i class="bi bi-copy" />
                            </button>
                        </div>
                    </section>

                    <!-- Suppression : l'API la réserve au propriétaire réel (Organization.ownerId). -->
                    <section data-setting="general-delete" class="pr-sec">
                        <div>
                            <h2 class="pr-title text-red-500">Supprimer l'organisation</h2>
                            <p class="pr-desc">Efface définitivement {{ spaceCount > 1 ? `les ${fmt(spaceCount)} espaces` : 'les espaces' }}, leurs messages et leurs fichiers.</p>
                        </div>
                        <div class="pr-panel flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <p class="text-[13px] text-(--text2)">
                                <template v-if="isOwner">Il faudra taper le nom de l'organisation pour confirmer.</template>
                                <template v-else>Seul {{ owner ? $p(owner.name) : 'le propriétaire' }} peut le faire, en tapant le nom de l'organisation.</template>
                            </p>
                            <button v-if="isOwner" type="button" class="pr-btn pr-btn-danger shrink-0" @click="showDeleteOrg = true">
                                <i class="bi bi-trash3" />Supprimer
                            </button>
                            <span v-else class="pr-lock shrink-0"><i class="bi bi-lock-fill" />Réservé au propriétaire</span>
                        </div>
                    </section>

                </div>
            </div>
        </main>

        <!-- Modifications non enregistrées : Annuler ou Enregistrer, et pas de sortie de la page avant. -->
        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :attention="unsaved.attention.value" @close="resetChanges" @save="saveSettings" />

    <ConfirmDelete
        :show="showDeleteOrg"
        item-type="l'organisation"
        :item-name="openedOrg?.name ?? ''"
        checkbox
        checktext
        @cancel="showDeleteOrg = false"
        @confirm="deleteOrg"
    />

    <!-- Racine unique (Popup/ConfirmDelete sont téléportés dans body) : les <Transition> de changement de vue n'animent qu'un élément. -->
    </div>
</template>

<script lang="ts" setup>

import { ref, computed, watch } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { openedOrg, organizations, user } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import useWSocket from '@/composables/useWSocket';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { RouterLink, useRouter } from 'vue-router';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import useSettingsItem from '@/composables/useSettingsItem';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { agendaEnabled, aiEnabled, filesEnabled, todoEnabled, whiteboardEnabled } from '@/assets/var';
import { ORG_MODULES, type OrgModuleKey } from '../orgModules';

/** Page Profil : nom, logo, informations et suppression de l'organisation. */

const { Item: devMode } = useSettingsItem('devMode', false);


const toast = useToast();
const router = useRouter();


// Logo : carré, recadré au centre et réduit à LOGO_SIZE px avant l'envoi (il est stocké chiffré dans l'organisation).
const LOGO_MAX_MB = 2;
const LOGO_SIZE = 256;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'image/gif'];

const loadImage = (file: File) => new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image illisible')); };
    img.src = url;
});

const squareLogo = async (file: File): Promise<string> => {
    const img = await loadImage(file);
    const w = img.naturalWidth || LOGO_SIZE;
    const h = img.naturalHeight || LOGO_SIZE;
    const side = Math.min(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = LOGO_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas indisponible');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, LOGO_SIZE, LOGO_SIZE);
    return canvas.toDataURL('image/png');
};

const pickLogo = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = LOGO_TYPES.join(',');
    input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        if (!LOGO_TYPES.includes(file.type)) return toast.show('Choisissez une image PNG, JPG, WebP ou SVG.', 'error');
        if (file.size > LOGO_MAX_MB * 1024 * 1024) return toast.show(`L'image dépasse ${LOGO_MAX_MB} Mo.`, 'error');
        try {
            orgData.value.logo = await squareLogo(file);
        } catch {
            toast.show("Cette image n'a pas pu être lue.", 'error');
        }
    };
    input.click();
};

const removeLogo = () => { orgData.value.logo = ''; };

const saving = ref<boolean>(false);
const showDeleteOrg = ref<boolean>(false);

    
const orgData = ref({
    name: openedOrg.value?.name || '',
    logo: openedOrg.value?.logo || '',
});

const hasLogo = computed(() => orgData.value.logo.startsWith('data:'));
const logoChanged = computed(() => orgData.value.logo !== (openedOrg.value?.logo || ''));
const initials = computed(() => orgData.value.name.trim().substring(0, 2).toUpperCase() || '…');

// En-tête : l'organisation telle qu'enregistrée (pas la saisie en cours).
const savedLogo = computed(() => (openedOrg.value?.logo?.startsWith('data:') ? openedOrg.value.logo : ''));
const savedInitials = computed(() => (openedOrg.value?.name ?? '').trim().substring(0, 2).toUpperCase() || '…');

// ---------- En chiffres ----------

const fmt = (n: number) => n.toLocaleString('fr-FR');
const { canSeeRoute } = useSettingsNav(computed(() => openedOrg.value?.id));
const memberCount = computed(() => openedOrg.value?.stats?.memberCount ?? openedOrg.value?.members?.length ?? 0);
const memberLimit = computed(() => openedOrg.value?.config?.memberLimit ?? openedOrg.value?.maxUsers ?? 0);
/** null : le serveur ne le dit qu'au propriétaire et aux porteurs d'ORG_MEMBERS. */
const pendingInvites = computed<number | null>(() => openedOrg.value?.stats?.pendingInviteCount ?? null);
const spaceCount = computed(() => openedOrg.value?.spaces?.length ?? 0);
const channelCount = computed(() => (openedOrg.value?.spaces ?? []).reduce((n, s) => n + (s.threads?.length ?? 0), 0));
const MODULE_ON: Record<OrgModuleKey, () => boolean> = {
    todo: () => todoEnabled.value, files: () => filesEnabled.value, agenda: () => agendaEnabled.value,
    ai: () => aiEnabled.value, whiteboard: () => whiteboardEnabled.value,
};
const activeModules = computed(() => ORG_MODULES.filter(m => MODULE_ON[m.key]()).map(m => m.name));
const modulesLabel = computed(() => {
    const names = activeModules.value;
    if (!names.length) return 'aucun';
    return names.length > 3 ? `${names.slice(0, 3).join(', ')}…` : names.join(', ');
});

// Nom : l'API accepte 1 à 255 caractères ; la page en demande 2 à 64, vérifiés seulement si le nom change
// (un nom plus long, enregistré avant, reste valide tant qu'on n'y touche pas).
const NAME_MIN = 2;
const NAME_MAX = 64;
const nameError = computed(() => {
    if (orgData.value.name === (openedOrg.value?.name || '')) return '';
    const n = orgData.value.name.trim().length;
    if (n < NAME_MIN) return `Le nom doit faire au moins ${NAME_MIN} caractères.`;
    if (n > NAME_MAX) return `Le nom ne peut pas dépasser ${NAME_MAX} caractères.`;
    return '';
});

// Propriétaire réel (Organization.ownerId) : lui seul peut supprimer l'organisation.
const owner = computed(() => openedOrg.value?.members?.find(m => m.userId === openedOrg.value?.ownerId)?.user ?? null);
const isOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const createdLabel = computed(() => {
    const d = openedOrg.value?.createdAt ? new Date(openedOrg.value.createdAt) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
});

const copyId = async () => {
    try {
        await navigator.clipboard.writeText(openedOrg.value?.id ?? '');
        toast.show('Identifiant copié.', 'success');
    } catch {
        toast.show("L'identifiant n'a pas pu être copié.", 'error');
    }
};

const hasChanges = computed(() => {
    return (
        orgData.value.name !== (openedOrg.value?.name || '')
        || orgData.value.logo !== (openedOrg.value?.logo || '')
    )
});

const resetChanges = () => {
    orgData.value.name = openedOrg.value?.name || '';
    orgData.value.logo = openedOrg.value?.logo || '';
};

const saveSettings = async () => {

    if (!hasChanges.value) return;
    if (nameError.value) return toast.show(nameError.value, 'error');
    orgData.value.name = orgData.value.name.trim();

    saving.value = true;

    const socket = await useWSocket();

    try {

        const res = await sfetch(`/api/orgs/${openedOrg.value?.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
                name: orgData.value.name,
                logo: orgData.value.logo
            })
        }).then(res => res.json())

        if (res.error)
        {
            toast.show(res.error, 'error');
        }
        else
        {

            if (!openedOrg.value) return toast.show('Organisation non trouvée.', 'error');

            openedOrg.value.name = orgData.value.name;
            openedOrg.value.logo = orgData.value.logo;

            const curentOrg = organizations.value.find(org => org.id === openedOrg.value?.id);

            if (curentOrg)
            {
                curentOrg.name = orgData.value.name;
                curentOrg.logo = orgData.value.logo;
            }

            socket.value?.emit('update-org-data', { 
                orgId: openedOrg.value.id, 
                data: {
                    name: orgData.value.name,
                    logo: orgData.value.logo
                } 
            });

            toast.show('Modifications sauvegardées avec succès.', 'success');

        }

    }
    catch (err) {
        console.log(err);
        toast.show('Une erreur est survenue lors de la sauvegarde des modifications.', 'error');
    }
    finally {
        saving.value = false;
    }

};

const deleteOrg = async () => {

    showDeleteOrg.value = false;

    const res = await sfetch(`/api/orgs/${openedOrg.value?.id}`, {
        method: 'DELETE'
    })

    if (res.ok)
    {
        toast.show('Organisation supprimer avec succès.', 'success');
        router.push('/');
        organizations.value = organizations.value.filter(org => org.id !== openedOrg.value?.id);
        openedOrg.value = null
    }
    else
    {
        const err = ( await res.json() ).error;
        toast.show(err, 'error');
    }

}


watch(() => openedOrg.value, (newOrg) => {
    if (newOrg)
    {
        orgData.value.name = newOrg.name;
        orgData.value.logo = newOrg.logo || '';
    }
}, { deep: true });


const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
/* Sections en deux colonnes : titre et aide à gauche, panneau à droite (editorial greeting). */
.pr-sec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; padding: 1.75rem 0; border-top: 1px solid var(--border-color); }
.pr-sec:first-child { border-top: 0; padding-top: 0.5rem; }
@media (min-width: 900px) { .pr-sec { grid-template-columns: 17.5rem minmax(0, 1fr); gap: 2rem; } }
.pr-title { margin-top: 0.375rem; font-size: 1rem; font-weight: 600; }
.pr-desc { margin-top: 0.375rem; font-size: 0.8125rem; line-height: 1.5; color: var(--text2); }
.pr-where { display: flex; flex-direction: column; gap: 0.5rem; margin-top: 1rem; font-size: 0.8125rem; color: var(--text); }
.pr-where li { display: flex; align-items: center; gap: 0.625rem; }
.pr-where .bi { width: 1rem; color: var(--text2); }
.pr-panel { min-width: 0; padding: 1.25rem; border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.pr-logo { display: grid; place-items: center; overflow: hidden; flex-shrink: 0; border: 1px solid color-mix(in srgb, var(--text) 10%, transparent); background: var(--bg); }
.pr-logo-edit { position: relative; align-self: flex-start; cursor: pointer; border-radius: 18px; }
.pr-logo-edit:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
.pr-cam { position: absolute; right: -6px; bottom: -6px; width: 1.875rem; height: 1.875rem; border-radius: 999px; display: grid; place-items: center; font-size: 0.8125rem; color: var(--text2); background: var(--bg); border: 1px solid var(--border-color); transition: color 0.15s; }
.pr-logo-edit:hover .pr-cam { color: var(--text); }
.pr-btn { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 1rem; border-radius: 0.75rem; font-size: 0.875rem; font-weight: 500; white-space: nowrap; cursor: pointer; }
.pr-btn-ghost { color: var(--text2); }
.pr-btn-ghost:hover { color: var(--text); background: color-mix(in srgb, var(--text) 5%, transparent); }
.pr-btn-danger { color: #ef4444; background: rgb(239 68 68 / 0.1); }
.pr-btn-danger:hover { background: rgb(239 68 68 / 0.18); }
.pr-lock { display: inline-flex; align-items: center; gap: 0.5rem; height: 2.25rem; padding: 0 0.875rem; border-radius: 0.75rem; font-size: 0.8125rem; font-weight: 500; color: var(--text2); background: color-mix(in srgb, var(--text) 5%, transparent); border: 1px solid var(--border-color); }
.pr-figs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding: 0; }
.pr-fig { position: relative; display: flex; flex-direction: column; gap: 0.25rem; padding: 1rem 1.25rem; min-width: 0; }
.pr-fig + .pr-fig { border-left: 1px solid var(--border-color); }
a.pr-fig:hover { background: color-mix(in srgb, var(--text) 3%, transparent); }
.pr-fig-v { font-size: 1.5rem; font-weight: 400; color: var(--text); font-variant-numeric: tabular-nums; }
.pr-fig-v small { margin-left: 0.25rem; font-size: 0.8125rem; color: var(--text2); }
.pr-fig-go { position: absolute; top: 1rem; right: 1rem; font-size: 0.75rem; color: var(--text2); }
@media (max-width: 640px) {
    .pr-figs { grid-template-columns: minmax(0, 1fr); }
    .pr-fig + .pr-fig { border-left: 0; border-top: 1px solid var(--border-color); }
}
</style>
