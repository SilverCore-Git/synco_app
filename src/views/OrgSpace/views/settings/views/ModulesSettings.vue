<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-3xl space-y-6">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Modules</h1>
                    <p class="mt-2 text-sm text-(--text2)">Désactivé, un module garde ses données. Retiré, il n'est plus facturé et ses données sont supprimées.</p>
                </div>

                <!-- Interrupteurs : enregistrés ensemble par la barre « Modifications non enregistrées ». -->
                <section data-setting="general-modules" class="modules-card">
                    <header class="modules-card-header">
                        Modules
                        <span class="text-xs font-normal text-(--text2) tabular-nums">{{ countLabel }}</span>
                    </header>

                    <div
                        v-for="m in rows"
                        :key="m.key"
                        :data-setting="`general-module-${m.key}`"
                        class="module-row"
                    >
                        <span
                            class="w-10 h-10 rounded-xl border flex items-center justify-center text-lg shrink-0 transition-colors"
                            :class="m.on ? 'bg-(--primary)/10 text-(--primary) border-(--primary)/20' : 'bg-(--bg) text-(--text2) border-(--border-color)'"
                        >
                            <i class="bi" :class="m.icon" />
                        </span>

                        <div class="flex-1 min-w-0">
                            <div class="flex items-center gap-2.5 flex-wrap">
                                <h2 :id="`module-${m.key}-name`" class="text-sm font-semibold text-(--text)">{{ m.name }}</h2>
                                <span v-if="m.changed" class="pending">{{ m.draft ? 'sera activé' : 'sera désactivé' }}</span>
                            </div>
                            <p class="mt-1 text-[13px] text-(--text2) leading-relaxed" :class="{ 'opacity-75': !m.included }">{{ m.desc }}</p>

                            <div class="mt-2 flex items-center gap-x-3.5 gap-y-1 flex-wrap text-xs text-(--text2)">
                                <template v-if="m.included">
                                    <span v-for="w in m.where" :key="w.label" class="inline-flex items-center gap-1.5">
                                        <i class="bi" :class="w.icon" />{{ w.label }}
                                    </span>
                                    <RouterLink
                                        v-if="m.link && canSeeRoute(m.link.route)"
                                        :to="{ name: m.link.route }"
                                        class="inline-flex items-center gap-1 font-medium hover:text-(--text) transition-colors"
                                    >
                                        {{ m.link.label }}<i class="bi bi-arrow-right text-[11px]" />
                                    </RouterLink>
                                </template>
                                <span v-else>Pas encore dans l'offre de l'organisation.</span>
                            </div>
                        </div>

                        <button
                            v-if="m.included"
                            type="button"
                            role="switch"
                            :aria-checked="m.draft"
                            :aria-labelledby="`module-${m.key}-name`"
                            class="switch"
                            :class="{ on: m.draft }"
                            @click="draft[m.key] = !draft[m.key]"
                        />
                        <!-- Ajout à l'offre : pas encore de facturation ni de route d'API, le bouton le dit. -->
                        <button
                            v-else-if="isOwner"
                            type="button"
                            class="default flex items-center gap-2 px-3 h-8 rounded-xl text-[13px] font-medium whitespace-nowrap"
                            title="Bientôt disponible"
                            @click="addModule(m)"
                        >
                            <i class="bi bi-plus-lg" />
                            Ajouter
                        </button>
                        <span v-else class="lock" :title="ownerOnlyTitle">
                            <i class="bi bi-lock-fill" />
                            Non inclus
                        </span>
                    </div>
                </section>

                <!-- Rendre un module : plus facturé, données supprimées. Réservé au propriétaire ; l'API manque encore. -->
                <section v-if="removable.length" data-setting="modules-remove" class="rounded-2xl border border-red-500/25 bg-red-500/5 p-5">
                    <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
                        <div>
                            <h2 class="text-sm font-bold text-red-500">Retirer un module de l'organisation</h2>
                            <p class="mt-1.5 text-[13px] text-(--text2) leading-relaxed">
                                Il ne sera plus facturé et toutes ses données seront supprimées pour tous les membres.
                                <template v-if="isOwner">Pour confirmer, il faudra taper le nom du module.</template>
                                <template v-else-if="owner">Seul {{ $p(owner.name) }}, propriétaire, peut le faire.</template>
                                <template v-else>Seul le propriétaire peut le faire.</template>
                            </p>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <label for="module-remove" class="sr-only">Module à retirer</label>
                            <select
                                id="module-remove"
                                v-model="toRemove"
                                class="h-9 rounded-xl border border-(--border-color) bg-(--bg) px-3 text-[13px] font-medium text-(--text) focus:outline-none focus:border-(--primary)"
                            >
                                <option v-for="m in removable" :key="m.key" :value="m.key">{{ m.name }}</option>
                            </select>
                            <button
                                type="button"
                                class="danger flex items-center gap-2 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                                disabled
                                :title="isOwner ? 'Bientôt disponible' : ownerOnlyTitle"
                            >
                                <i class="bi" :class="isOwner ? 'bi-trash3' : 'bi-lock-fill'" />
                                {{ isOwner ? 'Retirer' : 'Réservé au propriétaire' }}
                            </button>
                        </div>
                    </div>
                    <p v-if="removeTarget" class="mt-4 pt-4 border-t border-red-500/20 flex items-start gap-2 text-[13px] text-(--text)">
                        <i class="bi bi-exclamation-triangle text-red-500 mt-px" />
                        Seront supprimés : {{ removeTarget.purge }}.
                    </p>
                </section>

            </div>
        </main>

        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :attention="unsaved.attention.value" @close="resetDraft" @save="save" />

    </div>
</template>

<script lang="ts" setup>

import { ref, computed, watch } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { useToast } from '@/composables/useToast';
import { openedOrg, organizations, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import type { Org } from '@/types/types';
import { ORG_MODULES as MODULES, type OrgModuleDef as ModuleDef, type OrgModuleKey as ModuleKey } from '../orgModules';

const toast = useToast();
const { canSeeRoute } = useSettingsNav(computed(() => openedOrg.value?.id));

const isIncluded = (org: Org | null | undefined, key: ModuleKey) => !!org?.features?.includes(key);

/** État enregistré, avec les mêmes règles que var.ts (Fichiers actif par défaut, Synco AI seulement si `true`). */
const savedOf = (org: Org | null | undefined, key: ModuleKey): boolean => {
    if (!isIncluded(org, key)) return false;
    const v = org?.activeModules?.[key];
    if (key === 'files') return v !== false;
    if (key === 'ai') return v === true;
    return !!v;
};
const savedState = (org: Org | null | undefined) =>
    Object.fromEntries(MODULES.map(m => [m.key, savedOf(org, m.key)])) as Record<ModuleKey, boolean>;

const draft = ref(savedState(openedOrg.value));

// Un autre admin a enregistré, ou l'administrateur Synco a changé l'offre : on reprend le nouvel état, sauf pour un
// interrupteur déjà touché ici et pas encore enregistré.
watch(() => savedState(openedOrg.value), (next, prev) => {
    for (const m of MODULES) {
        if (draft.value[m.key] === prev[m.key]) draft.value[m.key] = next[m.key];
    }
});

const rows = computed(() => MODULES.map(m => {
    const saved = savedOf(openedOrg.value, m.key);
    const included = isIncluded(openedOrg.value, m.key);
    return { ...m, included, on: saved, draft: draft.value[m.key], changed: included && draft.value[m.key] !== saved };
}));

const countLabel = computed(() => {
    const on = rows.value.filter(r => r.on).length;
    const missing = rows.value.filter(r => !r.included).length;
    return missing ? `${on} activé${on > 1 ? 's' : ''} · ${missing} à ajouter` : `${on} activé${on > 1 ? 's' : ''} sur ${rows.value.length}`;
});

// Propriétaire réel (Organization.ownerId) : l'offre de l'organisation le concerne seul.
const owner = computed(() => openedOrg.value?.members?.find(m => m.userId === openedOrg.value?.ownerId)?.user ?? null);
const isOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const ownerOnlyTitle = 'Réservé au propriétaire';

const addModule = (m: ModuleDef) => {
    toast.show(`L'ajout du module ${m.name} sera bientôt disponible.`, 'info');
};

const removable = computed(() => rows.value.filter(r => r.included));
const toRemove = ref<ModuleKey | ''>('');
watch(removable, list => {
    if (!list.some(m => m.key === toRemove.value)) toRemove.value = list.find(m => !m.on)?.key ?? list[0]?.key ?? '';
}, { immediate: true });
const removeTarget = computed(() => removable.value.find(m => m.key === toRemove.value) ?? null);

const hasChanges = computed(() => rows.value.some(r => r.changed));
const resetDraft = () => { draft.value = savedState(openedOrg.value); };

const saving = ref(false);

const save = async () => {
    const org = openedOrg.value;
    if (!org || !hasChanges.value) return;
    saving.value = true;
    try {
        // Seuls les interrupteurs : l'API garde les autres clés (aiConfig compris, qui exigerait ORG_AI).
        const activeModules = Object.fromEntries(MODULES.map(m => [m.key, draft.value[m.key]]));
        const res = await sfetch(`/api/orgs/${org.id}`, { method: 'PATCH', body: JSON.stringify({ activeModules }) }).then(r => r.json());
        if (res.error) {
            toast.show(res.error, 'error');
            return;
        }
        const saved = res.activeModules ?? { ...(org.activeModules || {}), ...activeModules };
        org.activeModules = saved;
        const listed = organizations.value.find(o => o.id === org.id);
        if (listed) listed.activeModules = saved;
        draft.value = savedState(org);
        toast.show('Modules enregistrés.', 'success');
    } catch (err) {
        console.error(err);
        toast.show("Les modules n'ont pas pu être enregistrés.", 'error');
    } finally {
        saving.value = false;
    }
};

const unsaved = useUnsavedChanges(hasChanges);
</script>

<style scoped>
/* Même surface que les cartes du Profil et de l'accueil (dash-card). */
.modules-card {
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    background: var(--bg2);
    overflow: hidden;
}
.modules-card-header {
    min-height: 3rem;
    padding: 0 1.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid var(--border-color);
    font-size: 0.875rem;
    font-weight: 600;
}
.module-row {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem 1.25rem;
}
.module-row + .module-row { border-top: 1px solid var(--border-color); }
.pending {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--primary);
}
.pending::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--primary);
}
.lock {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 1.625rem;
    padding: 0 0.625rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    white-space: nowrap;
    color: var(--text2);
    border: 1px solid var(--border-color);
    background: color-mix(in srgb, var(--text) 5%, transparent);
}
.switch {
    position: relative;
    width: 2.75rem;
    height: 1.5rem;
    flex-shrink: 0;
    border-radius: 999px;
    border: 1px solid var(--border-color);
    background: rgba(0, 0, 0, 0.2);
    cursor: pointer;
    transition: background-color 0.15s, border-color 0.15s;
}
.switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 1.125rem;
    height: 1.125rem;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s;
}
.switch.on {
    background: var(--primary);
    border-color: var(--primary);
}
.switch.on::after { transform: translateX(1.25rem); }
.switch:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
    .switch, .switch::after { transition: none; }
}
</style>
