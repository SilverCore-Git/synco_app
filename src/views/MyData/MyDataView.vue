<template>

    <div class="h-full flex flex-col overflow-hidden bg-(--bg2) text-(--text)">

        <nav class="shrink-0 bg-(--bg)/80 backdrop-blur-xl border-b border-(--text)/5 px-4 sm:px-6 py-4">
            <div class="max-w-4xl mx-auto flex items-center gap-4">
                <router-link to="/" class="p-2 hover:bg-(--text)/5 rounded-xl transition-colors" aria-label="Retour">
                    <i class="bi bi-arrow-left text-xl" />
                </router-link>
                <h1 class="text-lg sm:text-xl font-black uppercase tracking-wider">Mes données</h1>
            </div>
        </nav>

        <main class="flex-1 min-h-0 overflow-y-auto">
            <div class="max-w-4xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-10">

                <header class="flex flex-col gap-4">
                    <p class="text-2xl sm:text-3xl font-black leading-tight max-w-2xl">
                        Synco garde le moins possible, et le supprime dès que ce n'est plus utile.
                    </p>
                    <p v-if="isBanned" class="notice warn" role="status">
                        <i class="bi bi-slash-circle-fill" aria-hidden="true" />
                        <span>Votre compte est banni. Vous gardez ici le droit de consulter, d'exporter et de faire effacer vos données personnelles : rien d'autre n'est accessible.</span>
                    </p>
                    <div class="flex flex-wrap gap-2">
                        <button type="button" class="jump" @click="jumpTo('md-export')"><i class="bi bi-download" aria-hidden="true" />Télécharger mes données</button>
                        <button type="button" class="jump" @click="jumpTo('md-delete')"><i class="bi bi-trash" aria-hidden="true" />{{ isBanned ? 'Faire effacer mes données' : 'Supprimer mon compte' }}</button>
                    </div>
                    <ul class="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <li class="legend e2ee">
                            <i class="bi bi-lock-fill" aria-hidden="true" />
                            <span class="legend-body">
                                <strong class="legend-count">{{ levelCount('e2ee') }}</strong>
                                <span><strong>Illisible pour Synco</strong> : vos messages, fichiers et conversations Synco AI du runtime.</span>
                            </span>
                        </li>
                        <li class="legend server">
                            <i class="bi bi-key-fill" aria-hidden="true" />
                            <span class="legend-body">
                                <strong class="legend-count">{{ levelCount('server') }}</strong>
                                <span><strong>Chiffré au repos</strong> : profil, tâches, agenda, notifications. Synco peut les lire pour faire fonctionner le service.</span>
                            </span>
                        </li>
                        <li class="legend clear">
                            <i class="bi bi-eye-fill" aria-hidden="true" />
                            <span class="legend-body">
                                <strong class="legend-count">{{ levelCount('clear') }}</strong>
                                <span><strong>Lisible par Synco</strong> : identifiants techniques et dates, sans contenu.</span>
                            </span>
                        </li>
                    </ul>
                </header>

                <section aria-labelledby="md-inventory" class="flex flex-col gap-4">
                    <h2 id="md-inventory" class="text-xl font-black">Ce que Synco garde sur vous</h2>

                    <div v-if="inventory === null && !inventoryFailed" class="flex justify-center py-10"><SpinLoader /></div>
                    <p v-else-if="inventoryFailed" class="notice bad" role="alert">
                        <i class="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                        <span>Impossible de charger l'inventaire. <button type="button" class="link" @click="loadInventory">Réessayer</button></span>
                    </p>

                    <template v-else>
                        <details v-for="group in groups" :key="group.id" class="group-card" :open="group.id !== 'outside'">
                            <summary class="group-summary">
                                <i :class="group.icon" class="group-icon" aria-hidden="true" />
                                <span class="flex-1 min-w-0 font-bold">{{ group.title }}</span>
                                <span class="text-xs text-(--text2)">{{ group.items.length }} type{{ group.items.length > 1 ? 's' : '' }}</span>
                                <i class="bi bi-chevron-down chevron" aria-hidden="true" />
                            </summary>
                            <ul class="data-list">
                                <li v-for="entry in group.items" :key="entry.dataTypeId" class="data-row">
                                    <div class="data-main">
                                        <p class="font-bold text-sm">{{ entry.label }}</p>
                                        <p class="text-xs text-(--text2) mt-0.5 leading-relaxed">{{ entry.purpose }}</p>
                                    </div>
                                    <span v-if="!entry.outside" class="chip" :class="protectionLabel(entry.protection).tone">
                                        <i :class="protectionLabel(entry.protection).icon" aria-hidden="true" />
                                        {{ protectionLabel(entry.protection).text }}
                                    </span>
                                    <p class="data-meta text-xs text-(--text2) leading-relaxed">
                                        <template v-if="entry.count !== null && !entry.outside"><strong class="text-(--text)">{{ entry.count }}</strong> · </template>
                                        {{ entry.retention }}
                                        <template v-if="entry.nextDeletionAt"> · prochaine suppression le {{ dateText(entry.nextDeletionAt) }}</template>
                                    </p>
                                </li>
                            </ul>
                        </details>
                    </template>
                </section>

                <MyMemorySection v-if="!isBanned" />

                <section aria-labelledby="md-access" class="flex flex-col gap-3">
                    <h2 id="md-access" class="text-xl font-black">Accès à mes données par l'équipe Synco</h2>
                    <p v-if="accessLog === null && !accessFailed" class="text-sm text-(--text2)">Chargement…</p>
                    <p v-else-if="accessFailed" class="notice bad" role="alert">
                        <i class="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                        <span>Impossible de charger l'historique. <button type="button" class="link" @click="loadAccess">Réessayer</button></span>
                    </p>
                    <p v-else-if="accessLog && accessLog.length === 0" class="card text-sm">
                        <i class="bi bi-check-circle-fill text-(--primary) mr-2" aria-hidden="true" />Aucun : l'équipe n'a jamais ouvert votre fiche.
                    </p>
                    <ul v-else class="group-card access-list">
                        <li v-for="(log, index) in accessLog" :key="index" class="access-row text-sm">
                            <div class="flex items-baseline gap-2 flex-wrap">
                                <span class="font-bold">{{ accessActionText(log.action) }}</span>
                                <span class="text-xs text-(--text2)">{{ dateTimeText(log.at) }} · demande {{ log.request }}</span>
                            </div>
                            <p v-if="log.reason" class="text-xs text-(--text2) mt-1 break-words">Motif : {{ log.reason }}</p>
                        </li>
                    </ul>
                </section>

                <section aria-labelledby="md-export" class="flex flex-col gap-3">
                    <h2 id="md-export" class="text-xl font-black">Télécharger mes données</h2>
                    <div class="card flex flex-col gap-4">
                        <p class="text-sm leading-relaxed">
                            Synco prépare une archive de vos données, que vous téléchargez ici même. Elle est valable 7 jours après sa préparation,
                            et elle est effacée 24 h après son premier téléchargement.
                        </p>
                        <p class="notice info">
                            <i class="bi bi-info-circle-fill" aria-hidden="true" />
                            <span>Vos messages et fichiers chiffrés de bout en bout sont exportés <strong>chiffrés</strong> : seuls vos appareils peuvent les lire. Les messages des autres personnes n'en font pas partie.</span>
                        </p>

                        <div v-if="pending && pollTimedOut" class="flex items-center gap-3 flex-wrap text-sm" role="status">
                            <span>Toujours en préparation : revenez un peu plus tard.</span>
                            <button type="button" class="primary text-sm" @click="refreshExports">
                                <i class="bi bi-arrow-clockwise mr-2" aria-hidden="true" />Actualiser
                            </button>
                        </div>

                        <div v-else-if="pending" class="flex items-center gap-3 text-sm" role="status">
                            <i class="bi bi-arrow-repeat animate-spin text-(--primary)" aria-hidden="true" />
                            Préparation en cours… vous pouvez rester sur cette page.
                        </div>

                        <div v-else-if="ready" class="flex items-center gap-3 flex-wrap">
                            <button type="button" class="primary flex items-center gap-2 text-sm w-full sm:w-auto" :disabled="downloading" @click="download(ready.id)">
                                <i :class="downloading ? 'bi bi-arrow-repeat animate-spin' : 'bi bi-download'" aria-hidden="true" />
                                Télécharger mon export<template v-if="ready.sizeBytes !== null"> ({{ sizeText(ready.sizeBytes) }})</template>
                            </button>
                            <p class="text-xs text-(--text2)">
                                Prêt, valable jusqu'au {{ dateText(ready.expiresAt) }} ({{ remainingText(ready.expiresAt, nowMs) ?? 'bientôt' }}) ; effacé 24 h après le premier téléchargement.
                            </p>
                        </div>

                        <div v-else-if="tooLarge" class="flex flex-col gap-3">
                            <p class="notice bad" role="alert">
                                <i class="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                                <span>Votre export dépasse 40 Mo : le relancer échouerait de nouveau. Faites plutôt une demande d'accès : l'équipe Synco vous répondra avant l'échéance indiquée.</span>
                            </p>
                            <div>
                                <button type="button" class="primary flex items-center gap-2 text-sm w-full sm:w-auto" :disabled="requestingAccess" @click="askAccess">
                                    <i :class="requestingAccess ? 'bi bi-arrow-repeat animate-spin' : 'bi bi-envelope-paper'" aria-hidden="true" />
                                    Faire une demande d'accès
                                </button>
                            </div>
                        </div>

                        <div v-else class="flex items-center gap-3 flex-wrap">
                            <button type="button" class="primary flex items-center gap-2 text-sm w-full sm:w-auto" :disabled="starting" @click="prepare">
                                <i :class="starting ? 'bi bi-arrow-repeat animate-spin' : 'bi bi-box-seam'" aria-hidden="true" />
                                Préparer mon export
                            </button>
                            <p v-if="failedExport" class="text-xs text-red-500">Le dernier export a échoué : relancez-le.</p>
                        </div>

                        <p v-if="exportMessage" class="notice" :class="exportMessage.tone" role="status">
                            <i class="bi bi-info-circle-fill" aria-hidden="true" />
                            <span>{{ exportMessage.text }}</span>
                        </p>
                    </div>
                </section>

                <section v-if="requests && requests.length > 0" aria-labelledby="md-requests" class="flex flex-col gap-3">
                    <h2 id="md-requests" class="text-xl font-black">Mes demandes</h2>
                    <ul class="flex flex-col gap-2">
                        <li v-for="request in requests" :key="request.id" class="card text-sm flex flex-col sm:flex-row sm:items-center gap-3">
                            <div class="flex-1 min-w-0">
                                <p class="font-bold">{{ requestTypeText(request.type) }} <span class="text-xs font-mono text-(--text2)">{{ request.number }}</span></p>
                                <p class="text-xs text-(--text2) mt-0.5">
                                    {{ REQUEST_STATUS_TEXT[request.status] ?? request.status }} · reçue le {{ dateText(request.receivedAt) }}
                                    <template v-if="!request.closedAt"> · réponse avant le {{ dateText(request.extendedDueAt ?? request.dueAt) }}</template>
                                </p>
                            </div>
                            <button v-if="request.needsConfirmation" type="button" class="primary text-sm w-full sm:w-auto" @click="confirmIdentity(request.id)">Confirmer que c'est moi</button>
                        </li>
                    </ul>
                </section>

                <section aria-labelledby="md-elsewhere" class="flex flex-col gap-2">
                    <h2 id="md-elsewhere" class="text-xl font-black">Données gardées ailleurs</h2>
                    <p class="text-sm text-(--text2) leading-relaxed max-w-2xl">
                        Certaines données ne sont pas sur les serveurs Synco : le runtime Synco AI de vos organisations (géré par chaque organisation),
                        votre agenda Google si vous l'avez connecté, ou le fournisseur d'IA choisi pour une conversation. Le détail figure dans la rubrique « Gardé ailleurs » ci-dessus.
                    </p>
                </section>

                <section aria-labelledby="md-delete" class="flex flex-col gap-3 pb-10">
                    <h2 id="md-delete" class="text-xl font-black text-red-500">{{ isBanned ? 'Faire effacer mes données' : 'Supprimer mon compte' }}</h2>
                    <div class="danger-card flex flex-col sm:flex-row sm:items-center gap-4">
                        <p class="flex-1 text-sm leading-relaxed">
                            <template v-if="isBanned">
                                Votre compte étant banni, l'effacement passe par une demande : l'équipe Synco la traite avant l'échéance indiquée dans « Mes demandes ».
                                Une fois exécuté, il est définitif et <strong>vos messages sont effacés pour tout le monde</strong>, y compris dans les salons partagés.
                            </template>
                            <template v-else>
                                Définitif : votre compte, votre profil et vos données personnelles sont supprimés de Synco et de l'annuaire d'authentification.
                                <strong>Vos messages sont effacés pour tout le monde</strong>, y compris dans les salons partagés.
                            </template>
                        </p>
                        <button type="button" class="danger flex items-center justify-center gap-2 whitespace-nowrap text-sm" @click="showDelete = true">
                            <i class="bi bi-trash-fill" aria-hidden="true" />
                            {{ isBanned ? 'Demander l’effacement…' : 'Supprimer mon compte…' }}
                        </button>
                    </div>
                    <p v-if="deleteMessage" class="notice bad" role="alert">
                        <i class="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                        <span>{{ deleteMessage }}</span>
                    </p>
                </section>

            </div>
        </main>

        <ConfirmDelete
            :show="showDelete"
            :itemName="deleteItemName"
            itemType="votre compte"
            :title="isBanned ? 'Demander l’effacement de vos données ?' : 'Supprimer votre compte ?'"
            :message="deleteMessageBody"
            :buttonText="isBanned ? 'Envoyer la demande' : 'Supprimer mon compte'"
            :checkbox="true"
            :checkboxLabel="isBanned ? 'Je demande l’effacement de mon compte et de mes données. Je comprends que mes messages seront effacés pour tout le monde, définitivement.' : 'Je comprends que mon compte et mes messages seront effacés pour tout le monde, définitivement.'"
            :loading="deleting"
            :extraWarning="deleteWarning"
            @confirm="confirmDelete"
            @cancel="showDelete = false"
        />

    </div>

</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { user } from '@/assets/var';
import { logoutEverywhere } from '@/assets/keycloak';
import { pinRecoveryActors, pinRecoveryConfigured } from '@/assets/e2eeV4/pinRecoveryApi';
import { saveBlob } from '@/assets/utils/downloadFile';
import sfetch from '@/assets/utils/sfetch';
import ConfirmDelete from '@/components/common/ConfirmDelete.vue';
import SpinLoader from '@/components/SpinLoader.vue';
import MyMemorySection from './MyMemorySection.vue';
import { banned as isBanned } from '@/composables/useBanStatus';
import { disconnectSocket } from '@/composables/useWSocket';
import { deleteMyAccount } from '@/services/accountDeletion';
import {
    accessActionText, confirmRequest, downloadExport, errorText, fetchAccessLog, fetchExports, fetchInventory, fetchRequests,
    groupByTheme, MyDataError, pendingExport, protectionLabel, readyExport, remainingText, REQUEST_STATUS_TEXT,
    requestAccess, requestErasure, sizeText, startExport,
    type AccessLogEntry, type ExportView, type InventoryItem, type OwnRequest,
} from '@/services/myData';

const inventory = ref<InventoryItem[] | null>(null);
const inventoryFailed = ref(false);
const accessLog = ref<AccessLogEntry[] | null>(null);
const accessFailed = ref(false);
const exports = ref<ExportView[]>([]);
const requests = ref<OwnRequest[] | null>(null);
const nowMs = ref(Date.now());

const groups = computed(() => groupByTheme(inventory.value ?? []));
// Nombre de types par niveau de protection (hors « gardé ailleurs »), même règle que la pastille de chaque ligne.
const levelCount = (tone: 'e2ee' | 'server' | 'clear'): string => {
    if (inventory.value === null) return '–';
    return String(inventory.value.filter((entry) => !entry.outside && protectionLabel(entry.protection).tone === tone).length);
};
const jumpTo = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
const pending = computed(() => pendingExport(exports.value));
const ready = computed(() => readyExport(exports.value));
const failedExport = computed(() => exports.value[0]?.status === 'FAILED');
// Plus de 40 Mo : une relance échouerait de la même façon, on propose une demande d'accès à la place.
const tooLarge = computed(() => exports.value[0]?.status === 'FAILED' && exports.value[0].errorCode === 'too_large');
const requestingAccess = ref(false);

const starting = ref(false);
const downloading = ref(false);
const exportMessage = ref<{ text: string; tone: 'info' | 'bad' } | null>(null);

const showDelete = ref(false);
const deleting = ref(false);
const deleteMessage = ref('');

const REQUEST_TYPE_TEXT: Readonly<Record<string, string>> = {
    ACCESS: 'Accès', PORTABILITY: 'Portabilité', ERASURE: 'Effacement', RECTIFICATION: 'Rectification', OPPOSITION: 'Opposition', RESTRICTION: 'Limitation',
};
const requestTypeText = (type: string): string => REQUEST_TYPE_TEXT[type] ?? type;

const dateText = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};
const dateTimeText = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// Un compte banni n'a pas de profil chargé : le nom affiché reste générique.
const deleteItemName = computed(() => user.value?.email || user.value?.name || 'votre compte');
const deleteMessageBody = computed(() => isBanned.value
    ? 'Une demande d’effacement sera enregistrée à votre nom. Une fois exécutée, votre compte sera supprimé et vos messages seront effacés pour tout le monde, y compris dans les salons partagés avec d’autres personnes. Vous serez prévenu de son avancement dans cette page et par e-mail.'
    : 'Votre compte sera supprimé définitivement. Vos messages seront effacés pour tout le monde, y compris dans les salons partagés avec d’autres personnes.');
const deleteWarning = computed(() => isBanned.value
    ? 'Les journaux de sécurité gardent des identifiants pendant leur durée légale, et la demande elle-même est conservée comme preuve.'
    : 'Restent seulement : les identifiants dans les journaux de sécurité jusqu’à leur durée de conservation, et la demande d’effacement comme preuve. Un propriétaire d’organisation doit d’abord transférer ou supprimer son organisation.');

const loadInventory = async () => {
    inventoryFailed.value = false;
    try { inventory.value = await fetchInventory(); } catch { inventoryFailed.value = true; }
};
const loadAccess = async () => {
    accessFailed.value = false;
    try { accessLog.value = await fetchAccessLog(); } catch { accessFailed.value = true; }
};
const loadExports = async () => {
    try { exports.value = await fetchExports(); } catch { /* l'état précédent reste affiché */ }
    nowMs.value = Date.now();
};
const loadRequests = async () => {
    try { requests.value = await fetchRequests(); } catch { requests.value = []; }
};

// Sondage en setTimeout chaîné : jamais deux requêtes superposées, jamais de reprise après le démontage.
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let unmounted = false;
const POLL_MS = 3000;
const POLL_MAX = 100;
let polls = 0;
const pollTimedOut = ref(false);
const stopPolling = () => { if (pollTimer !== null) { clearTimeout(pollTimer); pollTimer = null; } };
const scheduleTick = () => {
    if (unmounted || pollTimer !== null) return;
    pollTimer = setTimeout(async () => {
        pollTimer = null;
        if (unmounted) return;
        polls += 1;
        await loadExports();
        if (unmounted || !pending.value) return;
        if (polls >= POLL_MAX) { pollTimedOut.value = true; return; }
        scheduleTick();
    }, POLL_MS);
};
const startPolling = () => {
    if (unmounted || pollTimer !== null) return;
    polls = 0;
    pollTimedOut.value = false;
    scheduleTick();
};
const refreshExports = async () => {
    await loadExports();
    if (pending.value) startPolling(); else pollTimedOut.value = false;
};

const prepare = async () => {
    starting.value = true;
    exportMessage.value = null;
    try {
        await startExport();
        await loadExports();
        startPolling();
    } catch (e) {
        const code = e instanceof MyDataError ? e.code : undefined;
        exportMessage.value = { text: errorText(code, 'Impossible de lancer l’export pour le moment.'), tone: 'bad' };
        if (code === 'already_running') { await loadExports(); startPolling(); }
    } finally {
        starting.value = false;
    }
};

const download = async (id: string) => {
    downloading.value = true;
    exportMessage.value = null;
    try {
        saveBlob(await downloadExport(id), 'synco-export.json');
        exportMessage.value = { text: 'Export téléchargé. Il sera effacé de nos serveurs 24 h après le premier téléchargement.', tone: 'info' };
    } catch (e) {
        const code = e instanceof MyDataError ? e.code : undefined;
        exportMessage.value = { text: errorText(code, 'Le téléchargement a échoué : réessayez.'), tone: 'bad' };
        if (code === 'expired' || code === 'not_found') await loadExports();
    } finally {
        downloading.value = false;
    }
};

const askAccess = async () => {
    requestingAccess.value = true;
    exportMessage.value = null;
    try {
        await requestAccess();
        await loadRequests();
        exportMessage.value = { text: 'Votre demande d’accès est enregistrée : suivez-la dans « Mes demandes ».', tone: 'info' };
    } catch (e) {
        const code = e instanceof MyDataError ? e.code : undefined;
        exportMessage.value = { text: code === 'already_open' ? 'Une demande d’accès est déjà en cours.' : 'Impossible d’enregistrer la demande pour le moment.', tone: 'bad' };
    } finally {
        requestingAccess.value = false;
    }
};

const confirmIdentity = async (id: string) => {
    try { await confirmRequest(id); } catch { /* la liste rechargée dit où en est la demande */ }
    await loadRequests();
};

const confirmDelete = async () => {
    deleting.value = true;
    deleteMessage.value = '';
    try {
        if (isBanned.value) {
            // PC123 : un compte banni n'a que /api/me/privacy ; l'effacement passe par une demande.
            await requestErasure();
            await loadRequests();
        } else {
            // Même parcours que « Mon profil » : le compte d'abord, puis le keyguard au mieux.
            const outcome = await deleteMyAccount({
                keyguardConfigured: pinRecoveryConfigured,
                disableKeyguard: () => pinRecoveryActors.guard.disable(),
                async deleteMe() {
                    const response = await sfetch('/api/users/me', { method: 'DELETE' });
                    const err: unknown = response.ok ? {} : await response.json().catch(() => ({}));
                    const error = typeof err === 'object' && err !== null && 'error' in err && typeof (err as { error: unknown }).error === 'string' ? (err as { error: string }).error : undefined;
                    return { ok: response.ok, status: response.status, error };
                },
            });
            if (outcome.ok) {
                disconnectSocket();
                logoutEverywhere();
                return;
            }
            deleteMessage.value = outcome.status === 409
                ? 'Vous êtes propriétaire d’une organisation : transférez-la ou supprimez-la d’abord.'
                : outcome.error || 'Erreur lors de la suppression du compte.';
        }
    } catch (e) {
        const code = e instanceof MyDataError ? e.code : undefined;
        deleteMessage.value = code === 'already_open' ? 'Une demande d’effacement est déjà en cours.' : 'Une erreur est survenue. Réessayez.';
    } finally {
        deleting.value = false;
        showDelete.value = false;
    }
};

onMounted(async () => {
    void loadInventory();
    void loadAccess();
    void loadRequests();
    await loadExports();
    if (pending.value) startPolling();
});
onBeforeUnmount(() => { unmounted = true; stopPolling(); });
</script>

<style scoped>

.card {
    background: var(--bg);
    border: 1px solid var(--border-color);
    border-radius: 1rem;
    padding: 1rem 1.1rem;
}

.danger-card {
    background: color-mix(in srgb, #ef4444 6%, var(--bg));
    border: 1px solid color-mix(in srgb, #ef4444 28%, transparent);
    border-radius: 1rem;
    padding: 1.1rem 1.25rem;
}

.group-card {
    background: var(--bg);
    border: 1px solid var(--border-color);
    border-radius: 1.1rem;
    overflow: hidden;
}
.group-summary {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.9rem 1.1rem;
    cursor: pointer;
    list-style: none;
}
.group-summary::-webkit-details-marker { display: none; }
.group-icon {
    display: inline-flex;
    width: 2rem;
    height: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.65rem;
    color: var(--primary);
    background: rgba(var(--primary-rgb), 0.12);
}
.chevron { transition: transform 0.2s; color: var(--text2); }
.group-card[open] .chevron { transform: rotate(180deg); }

.data-list { display: flex; flex-direction: column; padding: 0 0.5rem 0.5rem; }
.data-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "main chip" "meta meta";
    align-items: start;
    gap: 0.35rem 0.75rem;
    padding: 0.75rem 0.6rem;
    border-top: 1px solid var(--border-color);
}
.data-main { grid-area: main; min-width: 0; }
.data-row .chip { grid-area: chip; }
.data-meta { grid-area: meta; min-width: 0; }
@media (min-width: 768px) {
    .data-row {
        grid-template-columns: minmax(0, 1fr) minmax(0, 15rem) 9.5rem;
        grid-template-areas: "main meta chip";
        align-items: center;
        gap: 1rem;
    }
    .data-row .chip { justify-self: end; }
    .data-row:not(:has(.chip)) { grid-template-columns: minmax(0, 1fr) minmax(0, 15rem); grid-template-areas: "main meta"; }
}

.access-list { list-style: none; padding: 0.25rem 0.5rem; }
.access-row { padding: 0.7rem 0.6rem; }
.access-row + .access-row { border-top: 1px solid var(--border-color); }

.jump {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.95rem;
    border-radius: 999px;
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--text);
    background: color-mix(in srgb, var(--text) 8%, transparent);
    transition: background 0.15s;
}
.jump:hover { background: color-mix(in srgb, var(--text) 14%, transparent); }

.chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    white-space: nowrap;
}
.chip.e2ee, .legend.e2ee i { color: var(--primary); }
.chip.e2ee { background: rgba(var(--primary-rgb), 0.14); }
.chip.server, .legend.server i { color: #d97706; }
.chip.server { background: color-mix(in srgb, #d97706 14%, transparent); }
.chip.clear, .legend.clear i { color: var(--text2); }
.chip.clear { background: color-mix(in srgb, var(--text) 8%, transparent); }

.legend {
    display: flex;
    gap: 0.7rem;
    align-items: flex-start;
    padding: 0.8rem 0.95rem;
    border-radius: 1rem;
    background: var(--bg);
    font-size: 0.8rem;
    line-height: 1.45;
    color: var(--text2);
}
.legend strong { color: var(--text); }
.legend-body { display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
@media (max-width: 767px) {
    .legend { align-items: center; }
    .legend i { margin-top: 0; }
    .legend-body { flex-direction: row; align-items: center; gap: 0.8rem; }
    .legend .legend-count { min-width: 2.2rem; font-size: 1.6rem; }
}
.legend .legend-count { font-size: 1.9rem; line-height: 1; font-weight: 900; font-variant-numeric: tabular-nums; }
.legend i { font-size: 1.05rem; margin-top: 0.1rem; }

.notice {
    display: flex;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.7rem 0.9rem;
    border-radius: 0.85rem;
    font-size: 0.8rem;
    line-height: 1.5;
}
.notice i { margin-top: 0.15rem; }
.notice.info { background: rgba(var(--primary-rgb), 0.1); }
.notice.info i { color: var(--primary); }
.notice.warn, .notice.bad { background: color-mix(in srgb, #ef4444 10%, transparent); }
.notice.warn i, .notice.bad i { color: #ef4444; }

.link { text-decoration: underline; font-weight: 700; }

</style>
