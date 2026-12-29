<template>

    <div class="flex flex-col h-full w-full overflow-hidden bg-(--bg3) text-(--text)">

        <main class="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10">

            <div class="mx-auto max-w-5xl">

                <div>
                    <h1 class="text-2xl font-bold text-(--text)">Modules</h1>
                    <p class="mt-2 text-sm text-(--text2)">{{ headline }}</p>
                </div>

                <div class="mt-6">

                    <!-- Dans le forfait : l'état se lit à l'interrupteur ; enregistré par la barre « Modifications non enregistrées ». -->
                    <section data-setting="general-modules" class="md-sec">
                        <div>
                            <h2 class="md-title">Dans le forfait</h2>
                            <p class="md-desc">Désactivé, un module disparaît pour les membres et garde ses données.</p>
                        </div>
                        <div class="md-list">
                            <p v-if="!included.length" class="px-5 py-6 text-sm text-(--text2)">Aucun module dans le forfait.</p>
                            <div v-for="m in included" :key="m.key" :data-setting="`general-module-${m.key}`" class="md-row">
                                <i class="bi md-icon" :class="m.icon" />
                                <div class="min-w-0">
                                    <p :id="`module-${m.key}-name`" class="flex items-center gap-2 text-sm font-semibold text-(--text)">{{ m.name }}<span v-if="m.beta" class="md-beta" :title="BETA_NOTICE">Bêta</span><DevId :id="m.key" full /></p>
                                    <p class="mt-0.5 text-[13px] text-(--text2) truncate tabular-nums">{{ blockedBy(m) ? `Nécessite le module ${blockedBy(m)}` : (contentOf(m.key) ?? m.short) }}</p>
                                </div>
                                <ToggleSwitch v-model="draft[m.key]" :disabled="!!blockedBy(m)" :aria-labelledby="`module-${m.key}-name`" />
                                <DropDown align="right" content-iner-t-w="min-w-[220px]">
                                    <template #trigger>
                                        <button type="button" class="md-kebab" :aria-label="`Actions pour ${m.name}`"><i class="bi bi-three-dots" /></button>
                                    </template>
                                    <template #content>
                                        <RouterLink v-if="m.link && canSeeRoute(m.link.route)" :to="{ name: m.link.route }" class="dropdown-item-style gap-2.5">
                                            <i class="bi bi-arrow-right-circle text-(--text2)" />{{ m.link.label }}
                                        </RouterLink>
                                        <RouterLink v-if="m.stats && canSeeRoute(m.stats)" :to="{ name: m.stats }" class="dropdown-item-style gap-2.5">
                                            <i class="bi bi-bar-chart-line text-(--text2)" />Statistiques
                                        </RouterLink>
                                        <!-- Le parcours de la configuration guidée de ce module, s'il en a un. -->
                                        <RouterLink v-if="parcoursOf(m.key) && canSeeRoute('OrgSettingsSetup')" :to="{ name: 'OrgSettingsSetup', query: { p: m.key } }" class="dropdown-item-style gap-2.5">
                                            <i class="bi bi-signpost-2 text-(--text2)" />Configurer…
                                        </RouterLink>
                                        <div v-if="(m.link && canSeeRoute(m.link.route)) || (m.stats && canSeeRoute(m.stats)) || (parcoursOf(m.key) && canSeeRoute('OrgSettingsSetup'))" class="h-px bg-(--border-color) my-1 mx-1" />
                                        <button
                                            type="button"
                                            class="dropdown-item-style gap-2.5"
                                            :class="isOwner ? 'text-red-500!' : 'text-(--text2)! cursor-not-allowed!'"
                                            :disabled="!isOwner"
                                            :title="isOwner ? undefined : ownerOnlyTitle"
                                            @click="isOwner && (removing = m)"
                                        >
                                            <i class="bi" :class="isOwner ? 'bi-trash3' : 'bi-lock-fill'" />Retirer du forfait…
                                        </button>
                                    </template>
                                </DropDown>
                            </div>
                        </div>
                    </section>

                    <!-- À ajouter : réservé au propriétaire (l'offre de l'organisation le concerne seul). Toujours affichée :
                         sans module manquant, elle le dit. -->
                    <section data-setting="modules-add" class="md-sec">
                        <div>
                            <h2 class="md-title">À ajouter</h2>
                            <p class="md-desc">Ajouté au forfait, un module s'active pour tous les membres.</p>
                        </div>
                        <div class="md-list">
                            <p v-if="!missing.length" class="md-row md-row-all">
                                <i class="bi bi-check2-circle md-icon" />
                                <span class="text-sm text-(--text2)">Tous les modules sont déjà dans le forfait.</span>
                            </p>
                            <div v-for="m in missing" :key="m.key" :data-setting="`general-module-${m.key}`" class="md-row md-row-add">
                                <i class="bi md-icon" :class="m.icon" />
                                <div class="min-w-0">
                                    <p class="flex items-center gap-2 text-sm font-semibold text-(--text)">{{ m.name }}<span v-if="m.beta" class="md-beta" :title="BETA_NOTICE">Bêta</span><DevId :id="m.key" full /></p>
                                    <p class="mt-0.5 text-[13px] text-(--text2) truncate">{{ m.short }}</p>
                                </div>
                                <button v-if="isOwner" type="button" class="default md-add" @click="adding = m">
                                    <i class="bi bi-plus-lg" />Ajouter
                                </button>
                                <span v-else class="md-lock" :title="ownerOnlyTitle"><i class="bi bi-lock-fill" />Propriétaire</span>
                            </div>
                        </div>
                    </section>

                </div>
            </div>
        </main>

        <SaveUpdateOverlay teleport :show="hasChanges" :saving="saving" :attention="unsaved.attention.value" @close="resetDraft" @save="save" />

        <!-- Retrait du forfait : le nom du module à taper. La route d'API manque encore : la confirmation l'annonce. -->
        <ConfirmDelete
            :show="!!removing"
            :item-name="removing?.name ?? ''"
            :title="removing ? `Retirer ${removing.name} du forfait ?` : ''"
            :message="removing ? `Il disparaît pour les ${fmt(memberCount)} membres et n'est plus facturé. ${removing.purge ? `Seront supprimés : ${removing.purge}.` : 'Aucune donnée n\'est supprimée.'}` : ''"
            button-text="Retirer"
            checktext
            @cancel="removing = null"
            @confirm="confirmRemove"
        />

        <Popup :is-open="!!adding" @close="adding = null">
            <template #title>Ajouter {{ adding?.name }} au forfait</template>
            <p class="text-sm text-(--text) leading-relaxed">
                {{ adding?.desc }} Il s'active pour les {{ fmt(memberCount) }} membres de l'organisation, et s'ajoute à son forfait.
            </p>
            <template #footer>
                <button type="button" class="default" @click="adding = null">Annuler</button>
                <button type="button" class="primary" @click="confirmAdd">Ajouter au forfait</button>
            </template>
        </Popup>
    </div>

</template>

<script lang="ts" setup>
import DevId from '@/components/common/DevId.vue';

import { ref, computed, watch } from 'vue';
import SaveUpdateOverlay from '@/components/overlay/SaveUpdateOverlay.vue';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import DropDown from '@/components/DropDown.vue';
import Popup from '@/components/Popup.vue';
import { useUnsavedChanges } from '@/composables/useUnsavedChanges';
import { useSettingsNav } from '@/composables/useSettingsAccess';
import { useToast } from '@/composables/useToast';
import { openedOrg, organizations, user } from '@/assets/var';
import sfetch from '@/assets/utils/sfetch';
import type { Org } from '@/types/types';
import { formatBytes } from '../../../components/SpaceStats/statsFormat';
import { parcoursOf } from '../setup/setupModel';
import { ORG_MODULES as MODULES, BETA_NOTICE, type OrgModuleDef as ModuleDef, type OrgModuleKey as ModuleKey } from '../orgModules';

const toast = useToast();
const { canSeeRoute, statsScopes, refreshStatsScopes } = useSettingsNav(computed(() => openedOrg.value?.id));
refreshStatsScopes();
const fmt = (n: number) => n.toLocaleString('fr-FR');

const isIncluded = (org: Org | null | undefined, key: ModuleKey) => !!org?.features?.includes(key);

/** État enregistré, avec les mêmes règles que var.ts (Fichiers actif par défaut, Synco AI et Office seulement si `true`). */
const savedOf = (org: Org | null | undefined, key: ModuleKey): boolean => {
    if (!isIncluded(org, key)) return false;
    const v = org?.activeModules?.[key];
    if (key === 'files') return v !== false;
    if (key === 'ai' || key === 'office') return v === true;
    return !!v;
};
const savedState = (org: Org | null | undefined) =>
    Object.fromEntries(MODULES.map(m => [m.key, savedOf(org, m.key)])) as Record<ModuleKey, boolean>;

const draft = ref(savedState(openedOrg.value));

// Un autre admin a enregistré, ou l'offre a changé : on reprend le nouvel état, sauf pour un interrupteur déjà
// touché ici et pas encore enregistré.
watch(() => savedState(openedOrg.value), (next, prev) => {
    for (const m of MODULES) {
        if (draft.value[m.key] === prev[m.key]) draft.value[m.key] = next[m.key];
    }
});

const included = computed(() => MODULES.filter(m => isIncluded(openedOrg.value, m.key)));

/** Nom du module requis par `m` s'il est éteint (ou retiré) dans le brouillon, sinon null. */
const blockedBy = (m: ModuleDef): string | null => {
    if (!m.requires || draft.value[m.requires]) return null;
    return MODULES.find(r => r.key === m.requires)?.name ?? m.requires;
};
// Éteindre un module requis éteint ceux qui en dépendent (le serveur les force aussi à false).
watch(draft, (d) => {
    for (const m of MODULES) if (m.requires && !d[m.requires] && d[m.key]) d[m.key] = false;
}, { deep: true });
const missing = computed(() => MODULES.filter(m => !isIncluded(openedOrg.value, m.key)));
const memberCount = computed(() => openedOrg.value?.stats?.memberCount ?? openedOrg.value?.members?.length ?? 0);

const headline = computed(() => {
    const n = included.value.length;
    const org = openedOrg.value?.name ?? "l'organisation";
    return `${n} module${n > 1 ? 's' : ''} dans le forfait de ${org}.`;
});

// Propriétaire réel (Organization.ownerId) : l'offre de l'organisation le concerne seul.
const isOwner = computed(() => !!user.value?.id && user.value.id === openedOrg.value?.ownerId);
const ownerOnlyTitle = 'Réservé au propriétaire';

// ---------- Ce que chaque module contient (routes de statistiques, ORG_STATS) ----------

const contents = ref<Partial<Record<ModuleKey, string>>>({});
const contentOf = (key: ModuleKey) => contents.value[key] ?? null;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const plural = (n: number, one: string, many: string) => `${fmt(n)} ${n > 1 ? many : one}`;
const READ: Partial<Record<ModuleKey, { endpoint: string; text: (d: any) => string }>> = {
    todo: { endpoint: 'tasks', text: d => plural(d.kpis.todo + d.kpis.inProgress, 'tâche ouverte', 'tâches ouvertes') },
    files: { endpoint: 'files', text: d => `${plural(d.kpis.files, 'fichier', 'fichiers')} · ${formatBytes(d.kpis.bytes)}` },
    agenda: { endpoint: 'agenda', text: d => `${plural(d.kpis.events, 'événement', 'événements')} sur 30 jours` },
    ai: { endpoint: 'ai', text: d => `${plural(d.kpis.requests, 'requête', 'requêtes')} en ${MONTHS[Number(String(d.usageMonths?.at(-1) ?? '').split('-')[1]) - 1] ?? 'ce mois'}` },
    whiteboard: { endpoint: 'whiteboards', text: d => plural(d.kpis.boards, 'tableau blanc', 'tableaux blancs') },
};

/** Sans statistiques de l'organisation (ou avec une API plus ancienne), la ligne garde la description courte. */
async function loadContents() {
    const org = openedOrg.value;
    if (!org || !statsScopes.value?.org) return;
    const to = new Date();
    const params = new URLSearchParams({ from: new Date(to.getTime() - 30 * 86_400_000).toISOString(), to: to.toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
    await Promise.all(included.value.filter(m => savedOf(org, m.key)).map(async m => {
        const read = READ[m.key];
        if (!read) return;
        try {
            const res = await sfetch(`/api/orgs/${org.id}/stats/${read.endpoint}?${params}`);
            if (res.ok) contents.value[m.key] = read.text(await res.json());
        } catch { /* la description courte reste */ }
    }));
}
watch(() => [statsScopes.value?.org, openedOrg.value?.id, included.value.map(m => m.key).join()], loadContents, { immediate: true });

// ---------- Ajouter, retirer (forfait) ----------

const removing = ref<ModuleDef | null>(null);
const adding = ref<ModuleDef | null>(null);

// Pas encore de route d'API ni de facturation : l'action est confirmée, puis annoncée.
const confirmRemove = () => {
    const m = removing.value;
    removing.value = null;
    if (m) toast.show(`Le retrait du module ${m.name} sera bientôt disponible.`, 'info');
};
const confirmAdd = () => {
    const m = adding.value;
    adding.value = null;
    if (m) toast.show(`L'ajout du module ${m.name} sera bientôt disponible.`, 'info');
};

// ---------- Enregistrement des interrupteurs ----------

const hasChanges = computed(() => included.value.some(m => draft.value[m.key] !== savedOf(openedOrg.value, m.key)));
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
        void loadContents();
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
/* Même gabarit que le Profil : titre et aide à gauche, liste à droite. */
.md-sec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; padding: 1.75rem 0; border-top: 1px solid var(--border-color); }
.md-sec:first-child { border-top: 0; padding-top: 0.5rem; }
@media (min-width: 900px) { .md-sec { grid-template-columns: 17.5rem minmax(0, 1fr); gap: 2rem; } }
.md-title { margin-top: 0.375rem; font-size: 1rem; font-weight: 600; }
.md-desc { margin-top: 0.375rem; font-size: 0.8125rem; line-height: 1.5; color: var(--text2); }
.md-list { min-width: 0; border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.md-row { display: grid; grid-template-columns: 1.25rem minmax(0, 1fr) auto 2rem; gap: 0.875rem; align-items: center; min-height: 4rem; padding: 0.625rem 1rem 0.625rem 1.25rem; }
.md-row-add { grid-template-columns: 1.25rem minmax(0, 1fr) auto; }
.md-row-all { grid-template-columns: 1.25rem minmax(0, 1fr); }
.md-row + .md-row { border-top: 1px solid var(--border-color); }
.md-icon { font-size: 1.0625rem; color: var(--text2); text-align: center; }
.md-kebab { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); cursor: pointer; }
.md-kebab:hover { color: var(--text); background: color-mix(in srgb, var(--text) 8%, transparent); }
.md-add { gap: 0.5rem; height: 2.125rem; padding: 0 0.875rem; border-radius: 0.75rem; font-size: 0.8125rem; }
.md-beta { display: inline-flex; align-items: center; height: 1.125rem; padding: 0 0.4375rem; border-radius: 0.375rem; font-size: 0.625rem; font-weight: 700; letter-spacing: 0.02em; text-transform: uppercase; color: var(--primary); background: color-mix(in srgb, var(--primary) 14%, transparent); }
.md-lock { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.875rem; padding: 0 0.75rem; border-radius: 0.75rem; font-size: 0.75rem; font-weight: 500; white-space: nowrap; color: var(--text2); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); }
</style>
