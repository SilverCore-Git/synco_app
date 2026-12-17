<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">
        
        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="max-w-5xl mx-auto space-y-12">

                <div class="mb-8">
                    <h3 class="text-2xl font-black text-(--text) mb-2">{{ part === 'modules' ? 'Modules' : 'Profil' }}</h3>
                    <p class="text-sm text-(--text2)">{{ part === 'modules'
                        ? 'Activez les fonctionnalités dont votre organisation se sert.'
                        : 'Le nom et le logo de votre organisation.' }}</p>
                </div>

                <section v-if="part === 'profile'" class="space-y-6">
                    <h4 class="text-xs font-bold uppercase tracking-widest text-(--text2) mb-4">Informations</h4>
                    
                    <div data-setting="general-logo" class="w-full relative rounded-2xl bg-(--bg2) border border-(--border-color) shadow-sm hover:shadow-md transition-all p-6 sm:p-8">
                        
                        <div class="relative flex flex-col sm:flex-row justify-between sm:items-center gap-6">
                            <div class="p-1.5 bg-(--bg) border border-(--border-color) rounded-2xl shadow-sm shrink-0 w-fit">
                                <div class="relative w-[80px] h-[80px] sm:w-[110px] sm:h-[110px] rounded-2xl overflow-hidden bg-(--bg3) cursor-pointer group" @click="triggerFileInput">
                                    <img 
                                        v-if="orgData.logo && orgData.logo.startsWith('data:')" 
                                        :src="orgData.logo" 
                                        class="w-full h-full object-cover" 
                                    />
                                    <div v-else class="w-full h-full bg-(--bg3) flex items-center justify-center">
                                        <span class="text-3xl sm:text-4xl font-black text-(--primary)">{{ orgData.name ? orgData.name.substring(0, 2).toUpperCase() : '...' }}</span>
                                    </div>
                                    <div class="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm">
                                        <i class="bi bi-camera text-xl sm:text-2xl text-white"></i>
                                    </div>
                                </div>
                            </div>

                            <button 
                                type="button"
                                @click="triggerFileInput" 
                                class="bg-(--bg3) hover:bg-(--bg) border border-(--border-color) text-(--text) flex items-center justify-center gap-2 text-sm px-4 py-2 rounded-xl transition-colors font-medium shadow-sm w-full sm:w-auto"
                            >
                                <i class="bi bi-camera-fill text-(--text2)"></i>
                                Modifier le logo
                            </button>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div data-setting="general-name" class="space-y-2">
                            <label class="text-xs font-semibold text-(--text)">Nom de l'organisation</label>
                            <div class="relative group">
                                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-(--text2) group-focus-within:text-(--primary) transition-colors">
                                    <i class="bi bi-building"></i>
                                </div>
                                <input 
                                    v-model="orgData.name"
                                    type="text"
                                    class="w-full bg-(--bg) border border-(--border-color) rounded-xl pl-11 pr-4 py-3 text-sm text-(--text) focus:outline-none focus:border-(--primary) focus:ring-1 focus:ring-(--primary) transition-all shadow-inner"
                                    placeholder="Ex: SilverCore Team"
                                />
                            </div>
                        </div>

                        <div class="space-y-2" v-if="devMode">
                            <label class="text-xs font-semibold text-(--text)">ID Unique (Permanent)</label>
                            <div class="relative">
                                <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-(--text2)">
                                    <i class="bi bi-hash"></i>
                                </div>
                                <input 
                                    disabled
                                    type="text"
                                    :value="openedOrg?.id"
                                    class="w-full bg-black/10 border border-(--border-color) rounded-xl pl-11 pr-4 py-3 text-sm text-(--text2) font-mono shadow-inner cursor-not-allowed"
                                />
                            </div>
                        </div>
                    </div>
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

                <section v-if="part === 'profile'" data-setting="general-delete" class="space-y-6">
                    <h4 class="text-xs font-bold uppercase tracking-widest text-red-500 mb-4">Zone de Danger</h4>

                    <div class="p-6 rounded-2xl bg-red-500/5 border border-red-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                        <div>
                            <h4 class="font-bold text-red-500 text-sm mb-1">Supprimer l'organisation</h4>
                            <p class="text-xs text-red-500/70">
                                La suppression est irréversible. Toutes les données, messages et fichiers seront définitivement effacés.
                            </p>
                        </div>
                        <button class="danger flex items-center justify-center gap-2 text-sm px-6 py-2.5 rounded-xl whitespace-nowrap" @click="showDeleteOrg = !showDeleteOrg">
                            <i class="bi bi-trash-fill"></i>
                            Supprimer
                        </button>
                    </div>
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
import { openedOrg, organizations } from '@/assets/var';
import { useToast } from '@/composables/useToast';
import sfetch from '@/assets/utils/sfetch';
import useWSocket from '@/composables/useWSocket';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { useRouter } from 'vue-router';
import { getAverageColor } from '@/assets/utils/getAverageColor';
import useSettingsItem from '@/composables/useSettingsItem';

/** Page Profil (nom, logo, suppression) ou page Modules : deux pages du registre, un seul formulaire. */
withDefaults(defineProps<{ part?: 'profile' | 'modules' }>(), { part: 'profile' });

const { Item: devMode } = useSettingsItem('devMode', false);


const toast = useToast();
const router = useRouter();


const triggerFileInput = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (ev) => {
                orgData.value.logo = ev.target?.result as string;
            };
            reader.readAsDataURL(file);
        }
    };
    input.click();
};
const saving = ref<boolean>(false);
const showDeleteOrg = ref<boolean>(false);
const bannerColor = ref<string>('var(--primary)');
    
const orgData = ref({
    name: openedOrg.value?.name || '',
    logo: openedOrg.value?.logo || '',
    todoEnabled: openedOrg.value?.features?.includes('todo') ? (openedOrg.value?.activeModules?.todo || false) : false,
    filesEnabled: openedOrg.value?.features?.includes('files') ? (openedOrg.value?.activeModules?.files !== false) : false,
    aiEnabled: openedOrg.value?.features?.includes('ai') ? (openedOrg.value?.activeModules?.ai === true) : false,
    agendaEnabled: openedOrg.value?.features?.includes('agenda') ? (openedOrg.value?.activeModules?.agenda || false) : false,
    whiteboardEnabled: openedOrg.value?.features?.includes('whiteboard') ? (openedOrg.value?.activeModules?.whiteboard || false) : false
});

watch(() => orgData.value.logo, async (newLogo) => {
    if (newLogo && newLogo.startsWith('data:')) {
        bannerColor.value = await getAverageColor(newLogo);
    } else {
        bannerColor.value = 'var(--primary)';
    }
}, { immediate: true });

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