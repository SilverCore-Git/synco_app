<template>
    <section aria-labelledby="md-memory" class="flex flex-col gap-3">
        <h2 id="md-memory" class="text-xl font-black">Ma mémoire Synco AI</h2>

        <p class="text-sm text-(--text2) leading-relaxed max-w-2xl">
            Les souvenirs que vous avez demandé à Synco AI de garder, organisation par organisation. Chiffrés par votre appareil : l'export de vos données ne contient
            que leur version chiffrée, et l'export ci-dessous les déchiffre ici même. Chaque souvenir est effacé un an après sa dernière modification, et au départ de l'organisation.
        </p>

        <p class="notice info">
            <i class="bi bi-cloud-arrow-up-fill" aria-hidden="true" />
            <span>Les souvenirs retenus pour une conversation sont transmis au fournisseur d'IA qui la traite, comme le reste de la conversation : <strong>en clair</strong> avec un fournisseur dans le cloud utilisé depuis votre navigateur (OpenAI, Mistral, Gemini), lus et déchiffrés par le runtime de votre organisation s'il la traite, sur votre appareil avec un modèle local.</span>
        </p>

        <p v-if="usage === null && !failed" class="text-sm text-(--text2)">Chargement…</p>
        <p v-else-if="failed" class="notice bad" role="alert">
            <i class="bi bi-exclamation-triangle-fill" aria-hidden="true" />
            <span>Impossible de charger votre mémoire. <button type="button" class="link" @click="load">Réessayer</button></span>
        </p>

        <p v-else-if="!withMemory.length" class="card text-sm">
            <i class="bi bi-check-circle-fill text-(--primary) mr-2" aria-hidden="true" />Aucun souvenir : Synco AI ne retient rien sur vous.
        </p>

        <template v-else>
            <ul class="group-card list">
                <li v-for="u in withMemory" :key="u.orgId" class="row">
                    <div class="min-w-0 flex-1">
                        <p class="font-bold text-sm truncate">{{ u.orgName }}</p>
                        <p class="text-xs text-(--text2) mt-0.5">
                            {{ summaryText(u.count, u.bytes) }}<template v-if="u.nextExpiry"> · prochain effacement le {{ dateText(u.nextExpiry) }}</template>
                        </p>
                    </div>
                    <button type="button" class="erase" :disabled="busy" @click="toErase = u"><i class="bi bi-trash" aria-hidden="true" />Tout effacer</button>
                </li>
            </ul>

            <div class="flex items-center gap-3 flex-wrap">
                <button type="button" class="primary text-sm px-5 py-2.5 rounded-xl font-medium inline-flex items-center justify-center text-center" :disabled="busy" @click="download">
                    <i class="bi bi-download mr-2" aria-hidden="true" />Télécharger ma mémoire (déchiffrée)
                </button>
                <span v-if="message" class="text-xs" :class="messageBad ? 'text-red-500' : 'text-(--text2)'" role="status">{{ message }}</span>
            </div>
        </template>
    </section>

    <ConfirmDelete
        :show="!!toErase"
        :itemName="toErase?.orgName ?? ''"
        itemType="la mémoire"
        buttonText="Tout effacer"
        :message="`Tous vos souvenirs dans ${toErase?.orgName ?? 'cette organisation'} et leur clé de chiffrement seront effacés définitivement.`"
        @confirm="confirmErase"
        @cancel="toErase = null"
    />
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { organizations } from '@/assets/var';
import { saveBlob } from '@/assets/utils/downloadFile';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import { defaultMemoryDeps } from '@/services/aiMemory/memoryDefaults';
import { exportMemories, memoryUsage, type OrgMemoryUsage } from '@/services/aiMemory/memoryExport';
import { eraseAllMemories } from '@/services/aiMemory/memoryService';
import { summaryText } from '@/services/aiMemory/memoryView';

const deps = defaultMemoryDeps();
const usage = ref<OrgMemoryUsage[] | null>(null);
const failed = ref(false);
const busy = ref(false);
const message = ref('');
const messageBad = ref(false);
const toErase = ref<OrgMemoryUsage | null>(null);

const withMemory = computed(() => (usage.value ?? []).filter(u => u.count > 0));
const dateText = (d: Date): string => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

const load = async () => {
    failed.value = false;
    const orgs = (organizations.value as Array<{ id?: unknown; name?: unknown }>)
        .filter((o): o is { id: string; name: string } => typeof o.id === 'string' && typeof o.name === 'string');
    try {
        const rows = await memoryUsage(deps, orgs);
        // Toutes les requêtes en échec : la page n'a rien à dire de fiable.
        if (rows.length > 0 && rows.every(r => r.failed)) throw new Error('indisponible');
        usage.value = rows;
    } catch {
        failed.value = true;
    }
};

const download = async () => {
    busy.value = true;
    message.value = '';
    messageBad.value = false;
    try {
        const file = await exportMemories(deps, usage.value ?? []);
        const notRead = file.organizations.reduce((n, o) => n + o.unreadable, 0);
        saveBlob(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), 'synco-memoire.json');
        message.value = notRead > 0
            ? `Exporté. ${notRead} souvenir${notRead > 1 ? 's' : ''} illisible${notRead > 1 ? 's' : ''} sur cet appareil (déverrouillez votre sécurité, ou ouvrez l'onglet Mémoire pour les effacer).`
            : 'Mémoire exportée, déchiffrée sur votre appareil.';
        messageBad.value = notRead > 0;
    } catch {
        message.value = 'Export impossible pour le moment : réessayez.';
        messageBad.value = true;
    } finally {
        busy.value = false;
    }
};

const confirmErase = async () => {
    const u = toErase.value;
    toErase.value = null;
    if (!u) return;
    busy.value = true;
    message.value = '';
    try {
        await eraseAllMemories(deps, u.orgId);
        message.value = `Mémoire effacée dans ${u.orgName}.`;
        messageBad.value = false;
        await load();
    } catch {
        message.value = 'Effacement impossible pour le moment : réessayez.';
        messageBad.value = true;
    } finally {
        busy.value = false;
    }
};

onMounted(load);
</script>

<style scoped>
.card { background: var(--bg); border: 1px solid var(--border-color); border-radius: 1rem; padding: 1rem 1.1rem; }
.group-card { background: var(--bg); border: 1px solid var(--border-color); border-radius: 1.1rem; overflow: hidden; }
.list { list-style: none; padding: 0.25rem 0.5rem; }
.row { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.6rem; }
.row + .row { border-top: 1px solid var(--border-color); }
.erase { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.75rem; font-weight: 700; padding: 0.4rem 0.75rem; border-radius: 0.65rem; color: #ef4444; white-space: nowrap; }
.erase:hover:not(:disabled) { background: color-mix(in srgb, #ef4444 10%, transparent); }
.erase:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.notice { display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.7rem 0.9rem; border-radius: 0.85rem; font-size: 0.8rem; line-height: 1.5; }
.notice i { margin-top: 0.15rem; }
.notice.info { background: rgba(var(--primary-rgb), 0.1); }
.notice.info i { color: var(--primary); }
.notice.bad { background: color-mix(in srgb, #ef4444 10%, transparent); }
.notice.bad i { color: #ef4444; }
.link { text-decoration: underline; font-weight: 700; }
</style>
