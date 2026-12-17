<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto" :class="part === 'profile' ? 'max-w-3xl space-y-6' : 'max-w-5xl space-y-12'">

                <div v-if="part === 'profile'">
                    <h1 class="text-2xl font-bold text-(--text)">Profil</h1>
                    <p class="mt-2 text-sm text-(--text2)">Le nom et le logo de l'organisation, tels que les membres et les invités les voient.</p>
                </div>
                <div v-else class="mb-8">
                    <h3 class="text-2xl font-black text-(--text) mb-2">Modules</h3>
                    <p class="text-sm text-(--text2)">Activez les fonctionnalités dont votre organisation se sert.</p>
                </div>

                <!-- Identité : logo et nom, enregistrés par la barre « Modifications non enregistrées ». -->
                <section v-if="part === 'profile'" class="profile-card">
                    <header class="profile-card-header">Identité</header>
                    <div class="p-5">

                        <div data-setting="general-logo" class="flex flex-col sm:flex-row sm:items-center gap-5">
                            <button
                                type="button"
                                class="relative shrink-0 w-[104px] h-[104px] rounded-[20px] overflow-hidden border border-(--text)/10 bg-(--bg) group cursor-pointer"
                                aria-label="Changer le logo"
                                @click="pickLogo"
                            >
                                <img v-if="hasLogo" :src="orgData.logo" alt="" class="w-full h-full object-cover" />
                                <span v-else class="w-full h-full flex items-center justify-center text-4xl font-black text-(--primary)">{{ initials }}</span>
                                <span class="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                                    <i class="bi bi-camera-fill text-2xl text-white" />
                                </span>
                            </button>
                            <span v-if="logoChanged" class="sr-only">Nouveau logo, pas encore enregistré.</span>

                            <div class="flex flex-col gap-2.5 min-w-0">
                                <div class="flex items-center gap-2">
                                    <button type="button" class="logo-btn border border-(--border-color) bg-(--text)/5 hover:bg-(--text)/10" @click="pickLogo">
                                        <i class="bi bi-image" />
                                        Changer le logo
                                    </button>
                                    <button v-if="hasLogo" type="button" class="logo-btn text-(--text2) hover:text-(--text) hover:bg-(--text)/5" @click="removeLogo">
                                        Retirer
                                    </button>
                                    <span v-if="logoChanged" class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-(--primary) text-white">Nouveau</span>
                                </div>
                                <p id="logo-hint" class="text-xs text-(--text2) leading-relaxed">
                                    Image carrée, PNG, JPG, WebP ou SVG, {{ LOGO_MAX_MB }} Mo au plus.<br>
                                    Recadrée au centre si elle ne l'est pas.
                                </p>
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

                <!-- Informations : en lecture seule. -->
                <section v-if="part === 'profile'" class="profile-card">
                    <header class="profile-card-header">Informations</header>
                    <dl>
                        <div class="profile-row">
                            <dt>Propriétaire</dt>
                            <dd class="flex items-center gap-2.5 min-w-0">
                                <template v-if="owner">
                                    <img :src="owner.avatarUrl || defaultAvatar($p(owner.name))" alt="" class="w-6 h-6 rounded-full object-cover shrink-0" />
                                    <span class="truncate">{{ $p(owner.name) }}</span>
                                    <span v-if="isOwner" class="text-xs text-(--text2) shrink-0">(vous)</span>
                                </template>
                                <span v-else class="text-(--text2)">—</span>
                            </dd>
                        </div>
                        <div class="profile-row">
                            <dt>Créée le</dt>
                            <dd>{{ createdLabel }}</dd>
                        </div>
                        <div v-if="devMode" class="profile-row">
                            <dt>Identifiant</dt>
                            <dd class="flex items-center gap-2.5 min-w-0">
                                <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-(--text)/5 border border-(--border-color) text-(--text2) shrink-0">mode développeur</span>
                                <code class="font-mono text-[13px] truncate">{{ openedOrg?.id }}</code>
                                <button type="button" class="text-(--text2) hover:text-(--text) p-1 shrink-0 cursor-pointer" aria-label="Copier l'identifiant" title="Copier l'identifiant" @click="copyId">
                                    <i class="bi bi-copy" />
                                </button>
                            </dd>
                        </div>
                    </dl>
                </section>

                <section v-if="part === 'modules'" data-setting="general-modules" class="space-y-6">
                    <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2) mb-4">Modules & Fonctionnalités</h4>
                    
                    <div class="grid grid-cols-1 gap-6">
                        
                        <!-- Module Tâches -->
                        <div data-setting="general-module-todo" 
                            @click="toggleModule('todo')"
                            class="bg-(--bg2) border rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden transition-all duration-300"
                            :class="[
                                !openedOrg?.features?.includes('todo') ? 'border-(--border-color) opacity-60 grayscale cursor-not-allowed' : 
                                orgData.todoEnabled ? 'border-(--primary) shadow-sm hover:shadow-md cursor-pointer' : 'border-(--border-color) hover:border-(--text)/20 cursor-pointer'
                            ]"
                        >
                            <div v-if="!openedOrg?.features?.includes('todo')" class="absolute top-3 right-3">
                                <i class="bi bi-lock-fill text-(--text2)" title="Non inclus"></i>
                            </div>
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl flex items-center justify-center text-xl transition-colors"
                                    :class="orgData.todoEnabled ? 'bg-(--primary)/10 text-(--primary)' : 'bg-(--bg) text-(--text2)'">
                                    <i class="bi bi-list-check"></i>
                                </div>
                                <div class="flex-1 pointer-events-none">
                                    <h4 class="font-bold text-sm text-(--text)">Tâches</h4>
                                </div>
                                <label class="relative inline-flex items-center pointer-events-none" :class="{'cursor-not-allowed': !openedOrg?.features?.includes('todo'), 'cursor-pointer': openedOrg?.features?.includes('todo')}">
                                    <input type="checkbox" v-model="orgData.todoEnabled" :disabled="!openedOrg?.features?.includes('todo')" class="sr-only peer">
                                    <div class="w-11 h-6 bg-black/20 border border-(--border-color) peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) peer-checked:border-(--primary)"></div>
                                </label>
                            </div>
                            <p class="text-xs text-(--text2) mt-2 pointer-events-none">Gestion des tâches globales et par espace de travail.</p>
                        </div>

                        <!-- Module Fichiers -->
                        <div data-setting="general-module-files" 
                            @click="toggleModule('files')"
                            class="bg-(--bg2) border rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden transition-all duration-300"
                            :class="[
                                !openedOrg?.features?.includes('files') ? 'border-(--border-color) opacity-60 grayscale cursor-not-allowed' : 
                                orgData.filesEnabled ? 'border-(--primary) shadow-sm hover:shadow-md cursor-pointer' : 'border-(--border-color) hover:border-(--text)/20 cursor-pointer'
                            ]"
                        >
                            <div v-if="!openedOrg?.features?.includes('files')" class="absolute top-3 right-3">
                                <i class="bi bi-lock-fill text-(--text2)" title="Non inclus"></i>
                            </div>
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl flex items-center justify-center text-xl transition-colors"
                                    :class="orgData.filesEnabled ? 'bg-(--primary)/10 text-(--primary)' : 'bg-(--bg) text-(--text2)'">
                                    <i class="bi bi-file-earmark"></i>
                                </div>
                                <div class="flex-1 pointer-events-none">
                                    <h4 class="font-bold text-sm text-(--text)">Fichiers</h4>
                                </div>
                                <label class="relative inline-flex items-center pointer-events-none" :class="{'cursor-not-allowed': !openedOrg?.features?.includes('files'), 'cursor-pointer': openedOrg?.features?.includes('files')}">
                                    <input type="checkbox" v-model="orgData.filesEnabled" :disabled="!openedOrg?.features?.includes('files')" class="sr-only peer">
                                    <div class="w-11 h-6 bg-black/20 border border-(--border-color) peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) peer-checked:border-(--primary)"></div>
                                </label>
                            </div>
                            <p class="text-xs text-(--text2) mt-2 pointer-events-none">Système de stockage de fichiers par espace de travail.</p>
                        </div>

                        <!-- Module AI -->
                        <div data-setting="general-module-ai" 
                            @click="toggleModule('ai')"
                            class="bg-(--bg2) border rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden transition-all duration-300"
                            :class="[
                                !openedOrg?.features?.includes('ai') ? 'border-(--border-color) opacity-60 grayscale cursor-not-allowed' : 
                                orgData.aiEnabled ? 'border-(--primary) shadow-sm hover:shadow-md cursor-pointer' : 'border-(--border-color) hover:border-(--text)/20 cursor-pointer'
                            ]"
                        >
                            <div v-if="!openedOrg?.features?.includes('ai')" class="absolute top-3 right-3">
                                <i class="bi bi-lock-fill text-(--text2)" title="Non inclus"></i>
                            </div>
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl flex items-center justify-center text-xl transition-colors"
                                    :class="orgData.aiEnabled ? 'bg-(--primary)/10 text-(--primary)' : 'bg-(--bg) text-(--text2)'">
                                    <i class="bi bi-robot"></i>
                                </div>
                                <div class="flex-1 pointer-events-none">
                                    <h4 class="font-bold text-sm text-(--text)">Synco AI</h4>
                                </div>
                                <label class="relative inline-flex items-center pointer-events-none" :class="{'cursor-not-allowed': !openedOrg?.features?.includes('ai'), 'cursor-pointer': openedOrg?.features?.includes('ai')}">
                                    <input type="checkbox" v-model="orgData.aiEnabled" :disabled="!openedOrg?.features?.includes('ai')" class="sr-only peer">
                                    <div class="w-11 h-6 bg-black/20 border border-(--border-color) peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) peer-checked:border-(--primary)"></div>
                                </label>
                            </div>
                            <p class="text-xs text-(--text2) mt-2 pointer-events-none">Assistant IA local (WebGPU) ou Cloud externe.</p>
                        </div>
                        
                        <!-- Module Agenda -->
                        <div data-setting="general-module-agenda"
                            @click="toggleModule('agenda')"
                            class="bg-(--bg2) border rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden transition-all duration-300"
                            :class="[
                                !openedOrg?.features?.includes('agenda') ? 'border-(--border-color) opacity-60 grayscale cursor-not-allowed' :
                                orgData.agendaEnabled ? 'border-(--primary) shadow-sm hover:shadow-md cursor-pointer' : 'border-(--border-color) hover:border-(--text)/20 cursor-pointer'
                            ]"
                        >
                            <div v-if="!openedOrg?.features?.includes('agenda')" class="absolute top-3 right-3">
                                <i class="bi bi-lock-fill text-(--text2)" title="Non inclus"></i>
                            </div>
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl flex items-center justify-center text-xl transition-colors"
                                    :class="orgData.agendaEnabled ? 'bg-(--primary)/10 text-(--primary)' : 'bg-(--bg) text-(--text2)'">
                                    <i class="bi bi-calendar3"></i>
                                </div>
                                <div class="flex-1 pointer-events-none">
                                    <h4 class="font-bold text-sm text-(--text)">Agenda</h4>
                                </div>
                                <label class="relative inline-flex items-center pointer-events-none" :class="{'cursor-not-allowed': !openedOrg?.features?.includes('agenda'), 'cursor-pointer': openedOrg?.features?.includes('agenda')}">
                                    <input type="checkbox" v-model="orgData.agendaEnabled" :disabled="!openedOrg?.features?.includes('agenda')" class="sr-only peer">
                                    <div class="w-11 h-6 bg-black/20 border border-(--border-color) peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) peer-checked:border-(--primary)"></div>
                                </label>
                            </div>
                            <p class="text-xs text-(--text2) mt-2 pointer-events-none">Calendrier personnel et collaboratif avec invités, RSVP et rappels.</p>
                        </div>
                        <!-- Module Tableau blanc -->
                        <div data-setting="general-module-whiteboard"
                            @click="toggleModule('whiteboard')"
                            class="bg-(--bg2) border rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden transition-all duration-300"
                            :class="[
                                !openedOrg?.features?.includes('whiteboard') ? 'border-(--border-color) opacity-60 grayscale cursor-not-allowed' :
                                orgData.whiteboardEnabled ? 'border-(--primary) shadow-sm hover:shadow-md cursor-pointer' : 'border-(--border-color) hover:border-(--text)/20 cursor-pointer'
                            ]"
                        >
                            <div v-if="!openedOrg?.features?.includes('whiteboard')" class="absolute top-3 right-3">
                                <i class="bi bi-lock-fill text-(--text2)" title="Non inclus"></i>
                            </div>
                            <div class="flex items-center gap-4">
                                <div class="w-12 h-12 rounded-xl flex items-center justify-center text-xl transition-colors"
                                    :class="orgData.whiteboardEnabled ? 'bg-(--primary)/10 text-(--primary)' : 'bg-(--bg) text-(--text2)'">
                                    <i class="bi bi-easel"></i>
                                </div>
                                <div class="flex-1 pointer-events-none">
                                    <h4 class="font-bold text-sm text-(--text)">Tableau blanc</h4>
                                </div>
                                <label class="relative inline-flex items-center pointer-events-none" :class="{'cursor-not-allowed': !openedOrg?.features?.includes('whiteboard'), 'cursor-pointer': openedOrg?.features?.includes('whiteboard')}">
                                    <input type="checkbox" v-model="orgData.whiteboardEnabled" :disabled="!openedOrg?.features?.includes('whiteboard')" class="sr-only peer">
                                    <div class="w-11 h-6 bg-black/20 border border-(--border-color) peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-(--primary) peer-checked:border-(--primary)"></div>
                                </label>
                            </div>
                            <p class="text-xs text-(--text2) mt-2 pointer-events-none">Tableaux blancs personnels chiffrés, ouverts depuis l'accueil, la barre Maj ou Ctrl+Maj+B.</p>
                        </div>
                    </div>
                </section>

                <!-- Suppression : l'API la réserve au propriétaire réel (Organization.ownerId). -->
                <section v-if="part === 'profile'" data-setting="general-delete" class="rounded-2xl border border-red-500/25 bg-red-500/5 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                    <div>
                        <h2 class="text-sm font-bold text-red-500">Supprimer l'organisation</h2>
                        <p class="mt-1.5 text-[13px] text-(--text2) leading-relaxed">
                            Efface définitivement les espaces, les messages et les fichiers.
                            <template v-if="isOwner">Pour confirmer, il faudra taper le nom de l'organisation.</template>
                            <template v-else-if="owner">Seul {{ $p(owner.name) }}, propriétaire, peut le faire.</template>
                            <template v-else>Seul le propriétaire peut le faire.</template>
                        </p>
                    </div>
                    <button v-if="isOwner" class="danger flex items-center justify-center gap-2 whitespace-nowrap" @click="showDeleteOrg = true">
                        <i class="bi bi-trash-fill" />
                        Supprimer
                    </button>
                    <button v-else class="danger flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed" disabled>
                        <i class="bi bi-lock-fill" />
                        Réservé au propriétaire
                    </button>
                </section>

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
import { useRouter } from 'vue-router';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';
import useSettingsItem from '@/composables/useSettingsItem';

/** Page Profil (nom, logo, suppression) ou page Modules : deux pages du registre, un seul formulaire. */
withDefaults(defineProps<{ part?: 'profile' | 'modules' }>(), { part: 'profile' });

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
    todoEnabled: openedOrg.value?.features?.includes('todo') ? (openedOrg.value?.activeModules?.todo || false) : false,
    filesEnabled: openedOrg.value?.features?.includes('files') ? (openedOrg.value?.activeModules?.files !== false) : false,
    aiEnabled: openedOrg.value?.features?.includes('ai') ? (openedOrg.value?.activeModules?.ai === true) : false,
    agendaEnabled: openedOrg.value?.features?.includes('agenda') ? (openedOrg.value?.activeModules?.agenda || false) : false,
    whiteboardEnabled: openedOrg.value?.features?.includes('whiteboard') ? (openedOrg.value?.activeModules?.whiteboard || false) : false
});

const hasLogo = computed(() => orgData.value.logo.startsWith('data:'));
const logoChanged = computed(() => orgData.value.logo !== (openedOrg.value?.logo || ''));
const initials = computed(() => orgData.value.name.trim().substring(0, 2).toUpperCase() || '…');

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

const toggleModule = (module: 'todo' | 'files' | 'ai' | 'agenda' | 'whiteboard') => {
    if (!openedOrg.value?.features?.includes(module)) return;
    if (module === 'todo') orgData.value.todoEnabled = !orgData.value.todoEnabled;
    if (module === 'files') orgData.value.filesEnabled = !orgData.value.filesEnabled;
    if (module === 'ai') orgData.value.aiEnabled = !orgData.value.aiEnabled;
    if (module === 'agenda') orgData.value.agendaEnabled = !orgData.value.agendaEnabled;
    if (module === 'whiteboard') orgData.value.whiteboardEnabled = !orgData.value.whiteboardEnabled;
};

// Un autre admin a enregistré (ou le panel admin a changé les fonctionnalités) : on reprend le nouvel état
// des modules, sauf pour un interrupteur que l'utilisateur a déjà touché ici et pas encore enregistré.
const moduleState = (org: typeof openedOrg.value) => ({
    todoEnabled: org?.features?.includes('todo') ? (org?.activeModules?.todo || false) : false,
    filesEnabled: org?.features?.includes('files') ? (org?.activeModules?.files !== false) : false,
    aiEnabled: org?.features?.includes('ai') ? (org?.activeModules?.ai === true) : false,
    agendaEnabled: org?.features?.includes('agenda') ? (org?.activeModules?.agenda || false) : false,
    whiteboardEnabled: org?.features?.includes('whiteboard') ? (org?.activeModules?.whiteboard || false) : false,
});

watch(
    () => moduleState(openedOrg.value),
    (next, prev) => {
        for (const key of Object.keys(next) as (keyof typeof next)[]) {
            if (orgData.value[key] === prev[key]) orgData.value[key] = next[key];
        }
    },
);

const hasChanges = computed(() => {
    return (
        orgData.value.name !== openedOrg.value?.name
        || orgData.value.logo !== openedOrg.value?.logo
        || orgData.value.todoEnabled !== (openedOrg.value?.activeModules?.todo || false)
        || orgData.value.filesEnabled !== (openedOrg.value?.activeModules?.files !== false)
        || orgData.value.aiEnabled !== (openedOrg.value?.activeModules?.ai === true)
        || orgData.value.agendaEnabled !== (openedOrg.value?.activeModules?.agenda || false)
        || orgData.value.whiteboardEnabled !== (openedOrg.value?.activeModules?.whiteboard || false)
    )
});

const resetChanges = () => {
    orgData.value.name = openedOrg.value?.name || '';
    orgData.value.logo = openedOrg.value?.logo || '';
    orgData.value.todoEnabled = openedOrg.value?.features?.includes('todo') ? (openedOrg.value?.activeModules?.todo || false) : false;
    orgData.value.filesEnabled = openedOrg.value?.features?.includes('files') ? (openedOrg.value?.activeModules?.files !== false) : false;
    orgData.value.aiEnabled = openedOrg.value?.features?.includes('ai') ? (openedOrg.value?.activeModules?.ai === true) : false;
    orgData.value.agendaEnabled = openedOrg.value?.features?.includes('agenda') ? (openedOrg.value?.activeModules?.agenda || false) : false;
    orgData.value.whiteboardEnabled = openedOrg.value?.features?.includes('whiteboard') ? (openedOrg.value?.activeModules?.whiteboard || false) : false;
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
                logo: orgData.value.logo,
                activeModules: {
                    ...(openedOrg.value?.activeModules || {}),
                    todo: orgData.value.todoEnabled,
                    files: orgData.value.filesEnabled,
                    ai: orgData.value.aiEnabled,
                    agenda: orgData.value.agendaEnabled,
                    whiteboard: orgData.value.whiteboardEnabled
                }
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
            openedOrg.value.activeModules = {
                ...(openedOrg.value.activeModules || {}),
                todo: orgData.value.todoEnabled,
                files: orgData.value.filesEnabled,
                ai: orgData.value.aiEnabled,
                agenda: orgData.value.agendaEnabled,
                whiteboard: orgData.value.whiteboardEnabled
            };

            const curentOrg = organizations.value.find(org => org.id === openedOrg.value?.id);

            if (curentOrg)
            {
                curentOrg.name = orgData.value.name;
                curentOrg.logo = orgData.value.logo;
                curentOrg.activeModules = openedOrg.value.activeModules;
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
        orgData.value.todoEnabled = newOrg.features?.includes('todo') ? (newOrg.activeModules?.todo || false) : false;
        orgData.value.filesEnabled = newOrg.features?.includes('files') ? (newOrg.activeModules?.files !== false) : false;
        orgData.value.aiEnabled = newOrg.features?.includes('ai') ? (newOrg.activeModules?.ai === true) : false;
        orgData.value.agendaEnabled = newOrg.features?.includes('agenda') ? (newOrg.activeModules?.agenda || false) : false;
    }
}, { deep: true });


const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
/* Cartes du profil : même surface que les cartes de l'accueil (dash-card). */
.profile-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
    overflow: hidden;
}
.profile-card-header {
    min-height: 3rem;
    padding: 0 1.25rem;
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--border-color);
    font-size: 0.875rem;
    font-weight: 600;
}
.profile-row {
    min-height: 3rem;
    padding: 0.5rem 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    font-size: 0.875rem;
}
.profile-row + .profile-row { border-top: 1px solid var(--border-color); }
.profile-row dt { color: var(--text2); flex-shrink: 0; }
.profile-row dd { font-weight: 500; text-align: right; }
.logo-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.25rem;
    padding: 0 1rem;
    border-radius: 0.75rem;
    font-size: 0.875rem;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 0.15s, color 0.15s;
}
.logo-btn:active { transform: scale(0.95); }
</style>
