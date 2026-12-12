<template>
    <div class="ctl-row">
        <!-- Menus téléportés dans <body> : au-dessus du dock (colonne 1500, fenêtre 1900, feuille mobile 2000). -->
        <DropDown align="top" contentInerTW="!w-80" :z-index="MENU_Z">
            <template #trigger>
                <button type="button" class="ctl" :disabled="locked" :title="busy ? 'Impossible de changer pendant une réponse' : `Modèle : ${activeName}${activeModelLabel ? ' · ' + activeModelLabel : ''}`" aria-label="Choisir le fournisseur et le modèle">
                    <i class="bi" :class="activeIcon"></i>
                    <span class="ctl-label">{{ activeName }}</span>
                    <span v-if="activeModelLabel && !compact" class="ctl-sub">{{ activeModelLabel }}</span>
                    <i class="bi bi-chevron-down ctl-caret"></i>
                </button>
            </template>
            <template #content>
                <p class="menu-title">Fournisseur et modèle</p>

                <template v-for="id in enabledProviders" :key="id">
                    <button type="button" class="row" :class="activeChoice === id ? 'row-active' : ''" @click="pickProvider(id)">
                        <i class="bi text-base w-5 text-center text-(--text2)" :class="metaOf(id).icon"></i>
                        <span class="flex-1 min-w-0 text-left">
                            <span class="block text-xs font-semibold truncate">{{ metaOf(id).name }}</span>
                            <span class="block text-[11px] text-(--text2) truncate">{{ subtitleOf(id) }}</span>
                        </span>
                        <span v-if="id === defaultProvider" class="badge">Défaut</span>
                        <i v-if="activeChoice === id" class="bi bi-check-lg text-(--primary)"></i>
                    </button>

                    <div v-if="id !== 'local' && modelsOf(id).length > 1" class="ml-5 pl-3 border-l border-(--border-color) mb-1">
                        <button v-for="m in modelsOf(id)" :key="m" type="button" class="row" :class="activeChoice === id && activeModel === m ? 'row-active' : ''" @click="pickModel(id, m)">
                            <span class="flex-1 min-w-0 text-left text-xs font-mono truncate" :title="m">{{ m }}</span>
                            <span v-if="m === defaultModelOf(id)" class="badge">Défaut</span>
                            <i v-if="activeChoice === id && activeModel === m" class="bi bi-check-lg text-(--primary)"></i>
                        </button>
                    </div>

                    <div v-if="id === 'local'" class="ml-5 pl-3 border-l border-(--border-color) mb-1">
                        <button v-for="m in availableModels" :key="m.id" type="button" class="row" :class="activeProvider === 'local' && localLLM.selectedModelId.value === m.id ? 'row-active' : ''" @click="pickLocalModel(m.id)">
                            <span class="flex-1 min-w-0 text-left">
                                <span class="block text-xs font-semibold truncate">{{ m.name }}</span>
                                <span class="block text-[11px] text-(--text2)">Tier {{ m.tier }} · {{ m.params }}</span>
                            </span>
                            <span v-if="localLLM.recommendation.value?.model.id === m.id" class="badge">Recommandé</span>
                            <i v-if="activeProvider === 'local' && localLLM.selectedModelId.value === m.id" class="bi bi-check-lg text-(--primary)"></i>
                        </button>
                    </div>
                </template>

                <!-- Fournisseurs ajoutés par le membre (15 §12.7), séparés de ceux de l'org. -->
                <template v-if="personalProviders.length">
                    <p class="menu-title mt-1 border-t border-(--border-color) pt-2">Mes fournisseurs</p>
                    <template v-for="p in personalProviders" :key="p.id">
                        <button type="button" class="row" :class="activeChoice === personalChoice(p.id) ? 'row-active' : ''" @click="pickProvider(personalChoice(p.id))">
                            <i class="bi text-base w-5 text-center text-(--text2)" :class="PERSONAL_KIND_META[p.kind].icon"></i>
                            <span class="flex-1 min-w-0 text-left">
                                <span class="block text-xs font-semibold truncate">{{ p.label }}</span>
                                <span class="block text-[11px] text-(--text2) truncate">{{ PERSONAL_KIND_META[p.kind].name }} · {{ activeChoice === personalChoice(p.id) ? activeModel : p.modelId }}</span>
                            </span>
                            <i v-if="activeChoice === personalChoice(p.id)" class="bi bi-check-lg text-(--primary)"></i>
                        </button>
                        <div v-if="(p.models?.length ?? 0) > 1" class="ml-5 pl-3 border-l border-(--border-color) mb-1">
                            <button v-for="m in p.models" :key="m" type="button" class="row" :class="activeChoice === personalChoice(p.id) && activeModel === m ? 'row-active' : ''" @click="pickModel(personalChoice(p.id), m)">
                                <span class="flex-1 min-w-0 text-left text-xs font-mono truncate" :title="m">{{ m }}</span>
                                <span v-if="m === p.modelId" class="badge">Défaut</span>
                                <i v-if="activeChoice === personalChoice(p.id) && activeModel === m" class="bi bi-check-lg text-(--primary)"></i>
                            </button>
                        </div>
                    </template>
                </template>
            </template>
        </DropDown>

        <DropDown align="top" contentInerTW="!w-72" :z-index="MENU_Z">
            <template #trigger>
                <button type="button" class="ctl" :disabled="locked" :title="`Profondeur de réflexion : ${currentLevel.name}`" aria-label="Profondeur de réflexion">
                    <i class="bi bi-lightbulb"></i>
                    <span class="ctl-label">{{ currentLevel.name }}</span>
                    <i class="bi bi-chevron-down ctl-caret"></i>
                </button>
            </template>
            <template #content>
                <p class="menu-title">Profondeur de réflexion</p>
                <button v-for="level in levels" :key="level.id" type="button" class="row" :class="effort === level.id ? 'row-active' : ''" @click="setReasoningEffort(level.id)">
                    <span class="flex-1 min-w-0 text-left">
                        <span class="block text-xs font-semibold">{{ level.name }}</span>
                        <span class="block text-[11px] text-(--text2) leading-snug">{{ level.desc }}</span>
                    </span>
                    <i v-if="effort === level.id" class="bi bi-check-lg text-(--primary)"></i>
                </button>
            </template>
        </DropDown>

        <RuntimeSwitchControl :busy="busy" compact />
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import DropDown from '@/components/DropDown.vue';
import RuntimeSwitchControl from './RuntimeSwitchControl.vue';
import { useToast } from '@/composables/useToast';
import { localLLM, availableModels } from '@/services/LocalLLMService';
import {
    aiActiveChoice, aiActiveModel, aiActiveProvider, aiDefaultProvider, aiEffort, aiEnabledProviders, aiPersonalProviders, aiPrefsReady, aiService,
    refreshMyPersonalProviders, setActiveModel, setActiveProvider, setReasoningEffort,
} from '@/services/AIService';
import { getProviderMeta, personalChoice, type AiProviderChoice, type AiProviderId, type ReasoningEffort } from '@/services/aiProviders';
import { PERSONAL_KIND_META } from '@/services/aiPersonalProviders';

const props = defineProps<{ busy?: boolean; /** Panneau étroit (dock) : le modèle sans son sous-titre. */ compact?: boolean }>();
/** Au-dessus du dock (fenêtre agrandie 1900, feuille mobile 2000) et des Popup (2000). */
const MENU_Z = 2100;
// Tant que le choix de l'utilisateur n'est pas lu, un clic serait écrasé par la valeur du compte.
const locked = computed(() => props.busy || !aiPrefsReady.value);

const toast = useToast();

// Pour afficher le modèle local recommandé dans la liste dès son ouverture (le diagnostic matériel est mis en cache).
onMounted(() => {
    if (aiEnabledProviders.value.includes('local')) localLLM.prepare();
    // Un fournisseur ajouté depuis un autre appareil apparaît sans recharger l'app.
    void refreshMyPersonalProviders();
});

const activeProvider = aiActiveProvider;
const activeChoice = aiActiveChoice;
const personalProviders = aiPersonalProviders;
const defaultProvider = aiDefaultProvider;
const enabledProviders = aiEnabledProviders;
const effort = aiEffort;

const metaOf = getProviderMeta;
const activeMeta = computed(() => getProviderMeta(activeProvider.value));
const activePersonal = computed(() => aiService.effective.personal);
const activeName = computed(() => activePersonal.value?.label ?? activeMeta.value.name);
const activeIcon = computed(() => (activePersonal.value ? PERSONAL_KIND_META[activePersonal.value.kind].icon : activeMeta.value.icon));

const activeModel = aiActiveModel;
const defaultModelOf = (id: AiProviderId): string => aiService.orgConfig.providers[id]?.modelId ?? '';
const modelsOf = (id: AiProviderId): string[] => aiService.orgConfig.providers[id]?.models ?? [];

const subtitleOf = (id: AiProviderId): string => {
    if (id === 'local') return localLLM.selectedModel.value?.name || 'Sur votre carte graphique';
    const model = activeChoice.value === id ? activeModel.value : defaultModelOf(id);
    const count = modelsOf(id).length;
    if (model) return count > 1 ? `${model} · ${count} modèles` : model;
    return getProviderMeta(id).category === 'cloud' ? 'Cloud' : 'Auto-hébergé';
};

const activeModelLabel = computed(() => (activeProvider.value === 'local' ? subtitleOf('local') : activeModel.value ?? ''));

const levels: Array<{ id: ReasoningEffort; name: string; desc: string }> = [
    { id: 'low', name: 'Bas', desc: 'Réponses rapides et directes, moins de tokens consommés.' },
    { id: 'medium', name: 'Moyen', desc: 'Bon équilibre entre rapidité et pertinence.' },
    { id: 'high', name: 'Haut', desc: 'Réflexion plus poussée : plus pertinent, mais plus lent et plus coûteux.' },
];
const currentLevel = computed(() => levels.find(l => l.id === effort.value) ?? levels[1]!);

const pickProvider = (id: AiProviderChoice) => {
    if (id === activeChoice.value) return;
    const outcome = setActiveProvider(id);
    if (outcome === 'forked') {
        toast.show('Le texte de la conversation est repris dans une nouvelle session ; l\'ancienne reste dans l\'historique.', 'info', 5000);
    } else if (outcome === 'new') {
        toast.show('Nouvelle conversation : ce fournisseur ne peut pas reprendre la précédente, qui reste dans l\'historique.', 'info', 5000);
    }
};

const pickModel = (choice: AiProviderChoice, modelId: string) => {
    if (choice === activeChoice.value && modelId === activeModel.value) return;
    const outcome = setActiveModel(choice, modelId);
    if (outcome === 'forked') {
        toast.show('Le texte de la conversation est repris dans une nouvelle session ; l\'ancienne reste dans l\'historique.', 'info', 5000);
    } else if (outcome === 'new') {
        toast.show('Nouvelle conversation : ce fournisseur ne peut pas reprendre la précédente, qui reste dans l\'historique.', 'info', 5000);
    }
};

const pickLocalModel = (modelId: string) => {
    pickProvider('local');
    localLLM.select(modelId);
};
</script>

<style scoped>
.ctl-row { display: flex; align-items: center; gap: 0.15rem; min-width: 0; }
/* Contrôle de la barre d'outils du composeur : même gabarit que « Joindre » et la bascule runtime. */
.ctl {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 2rem;
    min-width: 0;
    padding: 0 0.55rem;
    border-radius: 0.6rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text2);
    transition: background-color 0.15s, color 0.15s;
}
.ctl > .bi:first-child { font-size: 0.95rem; }
.ctl:hover:not(:disabled) { color: var(--text); background: color-mix(in srgb, var(--text) 9%, transparent); }
.ctl:disabled { opacity: 0.45; cursor: not-allowed; }
.ctl-label { color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 8rem; }
.ctl-sub { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 10rem; }
.ctl-caret { font-size: 0.6rem; opacity: 0.7; }

.menu-title { padding: 0.4rem 0.6rem 0.3rem; font-size: 0.75rem; font-weight: 600; color: var(--text2); }

.row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.45rem 0.6rem;
    border-radius: 0.6rem;
    color: var(--text);
    transition: background 0.15s;
}
.row:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }
.row-active { background: color-mix(in srgb, var(--primary) 12%, transparent); }

.badge {
    font-size: 0.68rem;
    font-weight: 600;
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 14%, transparent);
}
:is(button):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
