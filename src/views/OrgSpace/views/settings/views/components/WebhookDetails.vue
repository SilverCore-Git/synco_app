<template>
    <div class="wh-panel">
        <div class="min-w-0">
            <!-- Seul le créateur peut modifier (updateWebhookCore, deleteWebhookCore, regenerateWebhookToken). -->
            <p v-if="!isCreator" class="wh-lock">
                <i class="bi bi-lock-fill" />
                <span>Seul{{ creatorName ? ` ${creatorName}, qui l'a créé,` : ' son créateur' }} peut modifier ce webhook. Vous pouvez envoyer un test.</span>
            </p>

            <!-- Qui est le webhook -->
            <div v-if="isCreator" class="wh-kv">
                <label class="wh-k" :for="`wh-name-${webhook.id}`">Nom</label>
                <input :id="`wh-name-${webhook.id}`" v-model="form.name" type="text" maxlength="100" class="wh-input" placeholder="Ex. Alertes Grafana" />
            </div>
            <div v-if="isCreator" class="wh-kv wh-kv-top">
                <span class="wh-k">Photo</span>
                <WebhookAvatarInput v-model="form.avatarUrl" :name="form.name" :size="44" />
            </div>
            <div v-if="isCreator || webhook.description" class="wh-kv" :class="{ 'wh-kv-top': isCreator }">
                <label class="wh-k" :for="`wh-note-${webhook.id}`">Note</label>
                <textarea v-if="isCreator" :id="`wh-note-${webhook.id}`" v-model="form.description" rows="2" maxlength="500" class="wh-input wh-textarea" placeholder="À quoi sert ce webhook ? Visible par l'équipe." />
                <p v-else class="text-[13px] text-(--text)">{{ webhook.description }}</p>
            </div>

            <!-- Où il poste, et quoi -->
            <div class="wh-kv">
                <span class="wh-k">Poste dans</span>
                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                    <SelectMenu
                        v-if="isCreator"
                        v-model="form.targetChannelId"
                        :options="channelOptions"
                        placeholder="Choisir un salon"
                        aria-label="Salon de destination"
                    />
                    <span v-else class="text-[13px] font-medium text-(--text)">{{ channelLabel || 'Aucun salon' }}</span>
                    <span v-if="spaceName" class="text-xs text-(--text2)">espace {{ $p(spaceName) }}</span>
                </div>
            </div>
            <div class="wh-kv">
                <span class="wh-k">Peut poster</span>
                <div class="wh-seg" role="group" aria-label="Ce que le webhook peut poster">
                    <button
                        v-for="c in CONTENTS"
                        :key="c.permission"
                        type="button"
                        :class="{ 'wh-seg-on': form.permissions.includes(c.permission) }"
                        :aria-pressed="form.permissions.includes(c.permission)"
                        :disabled="!isCreator"
                        @click="togglePermission(c.permission)"
                    >
                        <i v-if="form.permissions.includes(c.permission)" class="bi bi-check2" />{{ c.label }}
                    </button>
                </div>
            </div>

            <!-- Accès : l'adresse et le secret côte à côte, et ce qui les remplace au même endroit. -->
            <div class="wh-kv">
                <span class="wh-k">Adresse d'envoi</span>
                <div class="wh-join">
                    <code class="wh-code">{{ maskedUrl }}</code>
                    <button type="button" class="wh-join-btn" :disabled="!webhook.url" :title="webhook.url ? undefined : 'Seul le créateur du webhook peut copier son adresse'" @click="copyUrl">
                        <i class="bi" :class="webhook.url ? 'bi-copy' : 'bi-lock-fill'" />Copier
                    </button>
                </div>
            </div>
            <div v-if="isCreator" class="wh-kv wh-kv-top">
                <span class="wh-k flex items-center gap-2 pt-2">Secret<span v-if="isFresh" class="wh-new-tag">Nouveau</span></span>
                <!-- Juste après la création ou un remplacement : le seul moment où l'API rend le secret. -->
                <div v-if="isFresh" class="flex flex-col gap-2.5 min-w-0" role="status">
                    <div class="wh-join">
                        <code class="wh-code wh-code-on">{{ secretShown ? freshSecret : '•'.repeat(24) }}</code>
                        <button type="button" class="wh-join-btn wh-join-mid" :aria-label="secretShown ? 'Masquer le secret' : 'Afficher le secret'" :title="secretShown ? 'Masquer' : 'Afficher'" @click="secretShown = !secretShown">
                            <i class="bi" :class="secretShown ? 'bi-eye-slash' : 'bi-eye'" />
                        </button>
                        <button type="button" class="wh-join-btn" @click="copySecret"><i class="bi bi-copy" />Copier</button>
                    </div>
                    <p class="wh-fresh-note"><i class="bi bi-exclamation-circle" />Copiez-le maintenant : Synco ne l'affichera plus.</p>
                    <!-- La librairie synco_wh lit ces deux variables par défaut (SyncoWebhook sans option). -->
                    <button
                        v-if="webhook.url"
                        type="button"
                        class="default wh-act wh-act-sm self-start"
                        title="Copie l'adresse et le secret en variables SYNCO_WEBHOOK_URL et SYNCO_WEBHOOK_SECRET"
                        @click="copyEnv"
                    >
                        <i class="bi bi-file-earmark-code" />Copier pour synco_wh
                    </button>
                </div>
                <div v-else class="flex flex-col gap-2.5 min-w-0">
                    <p class="wh-hint pt-2">Affiché une seule fois, à la création. Perdu, ou l'adresse a fuité ? Remplacez les deux : les anciens cessent aussitôt de fonctionner.</p>
                    <button type="button" class="default wh-act wh-act-sm self-start" @click="emit('regenerate')">
                        <i class="bi bi-arrow-repeat" />Remplacer l'adresse et le secret…
                    </button>
                </div>
            </div>
            <div class="wh-kv wh-kv-top">
                <span class="wh-k">Signature</span>
                <div class="flex items-start gap-3 min-w-0">
                    <ToggleSwitch v-model="form.requireSignature" :disabled="!isCreator" aria-label="Exiger une signature" />
                    <p class="wh-hint">
                        <b class="font-medium text-(--text)">{{ form.requireSignature ? 'Exigée.' : 'Non exigée.' }}</b>
                        {{ form.requireSignature
                            ? 'Chaque envoi doit être signé avec le secret ; la librairie synco_wh le fait pour vous. GitHub, Grafana et la plupart des outils ne signent pas.'
                            : 'Quiconque a l\'adresse peut poster. À exiger quand c\'est votre propre code qui envoie, avec le secret.' }}
                    </p>
                </div>
            </div>
            <div v-if="isCreator || webhook.e2eeEnabled" class="wh-kv wh-kv-top">
                <span class="wh-k">Chiffrement</span>
                <div class="flex flex-col gap-2 min-w-0">
                    <div class="flex items-start gap-3">
                        <ToggleSwitch v-model="form.e2eeEnabled" :disabled="!isCreator" aria-label="Chiffrement de bout en bout" />
                        <p class="wh-hint">
                            <b class="font-medium text-(--text)">{{ form.e2eeEnabled ? 'De bout en bout.' : 'Coupé.' }}</b>
                            À n'activer que si l'outil chiffre ses envois avec la clé publique du webhook.
                        </p>
                    </div>
                    <div v-if="webhook.e2eeEnabled && webhook.publicKey" class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <button type="button" class="default wh-act wh-act-sm" @click="copyPublicKey"><i class="bi bi-key" />Copier la clé publique</button>
                        <span class="wh-hint">variable SYNCO_WEBHOOK_PUBLIC_KEY pour synco_wh</span>
                    </div>
                </div>
            </div>

            <!-- Ce qui s'applique au webhook entier ; la suppression en dernier. -->
            <div class="wh-actions">
                <button type="button" class="default wh-act" :class="{ loader: testing }" :disabled="testing" title="Poste un vrai message dans le salon" @click="sendTest">
                    <i class="bi bi-send" />Envoyer un test
                </button>
                <template v-if="isCreator">
                    <button type="button" class="default wh-act" :class="{ loader: toggling }" :disabled="toggling" @click="toggleActive">
                        <i class="bi" :class="webhook.isActive ? 'bi-pause-fill' : 'bi-play-fill'" />{{ webhook.isActive ? 'Mettre en pause' : 'Réactiver' }}
                    </button>
                    <button type="button" class="default wh-act wh-act-danger" @click="emit('delete')">
                        <i class="bi bi-trash3" />Supprimer
                    </button>
                </template>
            </div>
        </div>

        </div>

        <div class="wh-side">
            <!-- Ce que le réglage produit : le message tel qu'il arrive dans le salon (même en-tête que ThreadMessage). -->
            <div class="wh-prev">
                <p class="text-xs text-(--text2) mb-2.5 flex items-center gap-1.5"><i class="bi bi-eye" />{{ channelLabel ? `Dans ${channelLabel}` : 'Dans le salon' }}</p>
                <div class="flex gap-3">
                    <WebhookAvatar :avatar-url="form.avatarUrl" :name="form.name" :size="36" />
                    <div class="min-w-0">
                        <p class="flex items-center gap-1.5 min-w-0">
                            <span class="text-(--text) font-bold text-xs tracking-tighter truncate">{{ form.name || 'Webhook' }}</span>
                            <span class="bg-(--primary) text-white text-[9px] px-1.5 py-0.5 rounded uppercase font-bold tracking-wider inline-flex items-center shrink-0"><i class="bi bi-robot mr-1 text-[8px]" /> BOT</span>
                        </p>
                        <p class="mt-1 text-sm text-(--text)">{{ TEST_CONTENT }}</p>
                    </div>
                </div>
            </div>

            <div class="wh-stats">
                <div>
                    <p class="text-xs text-(--text2)">Reçus sur {{ stats?.window?.processedDays ?? 7 }} jours</p>
                    <p class="wh-stat" :class="{ 'wh-stat-zero': !stats?.successCount }">{{ stats ? fmt(stats.successCount ?? 0) : '—' }}</p>
                </div>
                <div>
                    <template v-if="refusalWindowDays">
                        <p class="text-xs text-(--text2)">Refusés sur {{ refusalWindowDays }} jours</p>
                        <p class="wh-stat" :class="refusedCount ? 'wh-stat-ko' : 'wh-stat-zero'">{{ fmt(refusedCount) }}</p>
                    </template>
                    <template v-else>
                        <p class="text-xs text-(--text2)">Échecs sur {{ stats?.window?.failedDays ?? 30 }} jours</p>
                        <p class="wh-stat" :class="stats?.errorCount ? 'wh-stat-ko' : 'wh-stat-zero'">{{ stats ? fmt(stats.errorCount) : '—' }}</p>
                    </template>
                </div>
            </div>
            <p class="text-xs text-(--text2)">
                Créé {{ createdLabel }}<template v-if="webhook.usageCount"> · {{ fmt(webhook.usageCount) }} message{{ webhook.usageCount > 1 ? 's' : '' }} depuis</template>.
            </p>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import ToggleSwitch from '@/components/common/ToggleSwitch.vue';
import WebhookAvatar from './WebhookAvatar.vue';
import WebhookAvatarInput from './WebhookAvatarInput.vue';
import { useWebhooks } from '@/composables/useWebhooks';
import { useToast } from '@/composables/useToast';
import type { UpdateWebhookDTO, Webhook, WebhookPermission, WebhookStats, WebhookTargetChannel } from '@/types/webhooks';

const props = defineProps<{
    webhook: Webhook;
    channels: WebhookTargetChannel[];
    isCreator: boolean;
    /** Nom affiché du créateur (déjà passé par le mode confidentialité). */
    creatorName: string;
    /** Espace du webhook, seulement quand la page en couvre plusieurs. */
    spaceName?: string;
    /** Secret rendu par la création ou une nouvelle adresse, montré une fois. */
    freshSecret?: string | null;
    /** Fenêtre des refus quand l'API les fournit (liste avec `summary`), sinon 0. */
    refusalWindowDays: number;
}>();

const emit = defineEmits<{ regenerate: []; delete: [] }>();

const { updateWebhook, getWebhookStats, testWebhook, toggleWebhookActive, copyWebhookUrl } = useWebhooks();
const toast = useToast();
const fmt = (n: number) => n.toLocaleString('fr-FR');

/** Les deux contenus qu'un webhook poste vraiment (les pièces jointes ne sont pas enregistrées par l'API). */
const CONTENTS: Array<{ permission: WebhookPermission; label: string }> = [
    { permission: 'send_messages', label: 'Du texte' },
    { permission: 'send_embeds', label: 'Des cartes' },
];
const TEST_CONTENT = 'Message de test envoyé depuis Synco.';

// ---------- Formulaire ----------

interface WebhookForm {
    name: string;
    description: string;
    avatarUrl: string | null;
    targetChannelId: string;
    permissions: WebhookPermission[];
    requireSignature: boolean;
    e2eeEnabled: boolean;
}

const buildForm = (w: Webhook): WebhookForm => ({
    name: w.name || '',
    description: w.description || '',
    avatarUrl: w.avatarUrl || null,
    targetChannelId: w.targetChannelId || w.defaultThreadId || '',
    permissions: [...(w.permissions || [])],
    requireSignature: w.requireSignature ?? true,
    e2eeEnabled: !!w.e2eeEnabled,
});

const form = ref<WebhookForm>(buildForm(props.webhook));
const initial = computed(() => buildForm(props.webhook));

const samePermissions = (a: string[], b: string[]) => a.length === b.length && a.every(p => b.includes(p));

const dirty = computed(() => {
    const f = form.value, i = initial.value;
    return f.name !== i.name || f.description !== i.description || f.avatarUrl !== i.avatarUrl
        || f.targetChannelId !== i.targetChannelId || f.requireSignature !== i.requireSignature
        || f.e2eeEnabled !== i.e2eeEnabled || !samePermissions(f.permissions, i.permissions);
});

/** Ce qui empêche d'enregistrer, en clair (affiché dans la barre d'enregistrement). */
const problem = computed<string | null>(() => {
    if (!form.value.name.trim()) return 'Donnez un nom au webhook';
    if (!form.value.targetChannelId) return 'Choisissez un salon';
    if (!CONTENTS.some(c => form.value.permissions.includes(c.permission))) return 'Choisissez au moins un contenu à poster';
    return null;
});

// Un rafraîchissement de la liste ne doit pas écraser une saisie : on ne repart du serveur que sans modification.
watch(() => props.webhook, w => { if (!dirty.value) form.value = buildForm(w); });

const reset = () => { form.value = buildForm(props.webhook); };

/** Les autres permissions déjà posées (fichiers, gestion, statistiques) sont gardées telles quelles. */
const togglePermission = (permission: WebhookPermission) => {
    const list = form.value.permissions;
    const i = list.indexOf(permission);
    if (i === -1) list.push(permission);
    else list.splice(i, 1);
};

const save = async (): Promise<boolean> => {
    if (problem.value) {
        toast.show(problem.value, 'warning');
        return false;
    }
    const f = form.value;
    const dto: UpdateWebhookDTO = {
        name: f.name.trim(),
        description: f.description.trim(),
        targetChannelId: f.targetChannelId,
        permissions: f.permissions,
        requireSignature: f.requireSignature,
        e2eeEnabled: f.e2eeEnabled,
    };
    // La photo ne repart que si elle a changé (une data URL pèse des dizaines de Ko) ; `null` la retire.
    if (f.avatarUrl !== (props.webhook.avatarUrl || null)) dto.avatarUrl = f.avatarUrl;
    const result = await updateWebhook(props.webhook.id, dto);
    if (!result?.success) return false;
    form.value = buildForm(result.webhook);
    return true;
};

defineExpose({ dirty, problem, save, reset });

// ---------- Adresse, salon ----------

const maskedUrl = computed(() => {
    if (props.webhook.url) return props.webhook.url.replace(/\/[^/]+$/, `/${'•'.repeat(16)}`);
    return props.webhook.urlPreview?.replace(/•{17,}$/, '•'.repeat(16)) || 'Adresse masquée';
});

const copyUrl = () => copyWebhookUrl(props.webhook);

const copyText = async (text: string, done: string) => {
    try {
        await navigator.clipboard.writeText(text);
        toast.show(done, 'success');
    } catch {
        toast.show('Échec de la copie dans le presse-papiers', 'error');
    }
};
/** Les deux variables que synco_wh lit par défaut, prêtes pour un fichier .env ou les secrets d'une CI. */
const copyEnv = () => {
    if (!props.webhook.url || !props.freshSecret) return;
    void copyText(`SYNCO_WEBHOOK_URL=${props.webhook.url}\nSYNCO_WEBHOOK_SECRET=${props.freshSecret}\n`, 'Variables copiées');
};
const isFresh = computed(() => props.isCreator && !!props.freshSecret);
const secretShown = ref(false);
watch(() => props.freshSecret, () => { secretShown.value = false; });
const copySecret = () => { if (props.freshSecret) void copyText(props.freshSecret, 'Secret copié'); };
const copyPublicKey = () => { if (props.webhook.publicKey) void copyText(props.webhook.publicKey, 'Clé publique copiée'); };

const channelOptions = computed(() => props.channels.map(c => ({ value: c.id, label: `# ${c.name}` })));
const channelLabel = computed(() => {
    const c = props.channels.find(x => x.id === form.value.targetChannelId);
    return c ? `#${c.name}` : '';
});

// ---------- Actions immédiates ----------

const testing = ref(false);
const sendTest = async () => {
    if (testing.value) return;
    if (dirty.value) {
        toast.show('Enregistrez vos modifications avant de tester', 'warning');
        return;
    }
    testing.value = true;
    try {
        await testWebhook(props.webhook.id, { content: TEST_CONTENT, username: props.webhook.name, avatar_url: props.webhook.avatarUrl ?? undefined });
    } finally {
        testing.value = false;
    }
};

const toggling = ref(false);
const toggleActive = async () => {
    toggling.value = true;
    try {
        await toggleWebhookActive(props.webhook.id, !props.webhook.isActive);
    } finally {
        toggling.value = false;
    }
};

// ---------- Activité ----------

const stats = ref<WebhookStats | null>(null);
onMounted(async () => {
    const result = await getWebhookStats(props.webhook.id);
    if (result?.success) stats.value = result.stats;
});

const refusedCount = computed(() => props.webhook.refusals?.count ?? 0);
const createdLabel = computed(() => `le ${new Date(props.webhook.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`);
</script>

<style scoped>
.wh-panel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; padding: 0.25rem 1.25rem 1.25rem; background: color-mix(in srgb, var(--text) 3%, transparent); }
@container wh (min-width: 760px) {
    .wh-panel { grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr); gap: 1.5rem; padding-left: 4.375rem; }
}
.wh-lock { display: flex; align-items: center; gap: 0.5rem; margin: 0.5rem 0; font-size: 0.8125rem; color: var(--text2); }
.wh-new-tag { font-size: 0.6875rem; font-weight: 600; padding: 0.0625rem 0.4375rem; border-radius: 999px; background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); }
.wh-fresh-note { display: flex; align-items: center; gap: 0.375rem; font-size: 0.75rem; font-weight: 500; color: var(--primary); }
.wh-code-on { color: var(--text); border-color: color-mix(in srgb, var(--primary) 45%, var(--border-color)); }
.wh-join-mid { border-radius: 0; border-right: 0; padding: 0 0.625rem; }
.wh-kv { display: grid; grid-template-columns: 7.25rem minmax(0, 1fr); align-items: center; gap: 0.875rem; min-height: 2.75rem; padding: 0.375rem 0; font-size: 0.8125rem; }
.wh-kv + .wh-kv { border-top: 1px solid var(--border-color); }
.wh-kv-top { align-items: start; padding: 0.75rem 0; }
.wh-k { color: var(--text2); }
.wh-input { width: 100%; height: 2.25rem; padding: 0 0.75rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); font-size: 0.8125rem; color: var(--text); outline: none; }
.wh-input:focus { border-color: var(--primary); }
.wh-input::placeholder { color: var(--text2); }
.wh-textarea { height: auto; padding: 0.5rem 0.75rem; resize: none; line-height: 1.45; }
.wh-join { display: flex; min-width: 0; }
.wh-code { flex: 1; min-width: 0; height: 2.125rem; display: flex; align-items: center; padding: 0 0.75rem; border-radius: 0.625rem 0 0 0.625rem; border: 1px solid var(--border-color); border-right: 0; background: var(--bg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.75rem; color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wh-join-btn { display: inline-flex; align-items: center; gap: 0.4375rem; height: 2.125rem; padding: 0 0.75rem; border-radius: 0 0.625rem 0.625rem 0; border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); font-size: 0.8125rem; font-weight: 500; color: var(--text); white-space: nowrap; cursor: pointer; }
.wh-join-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 10%, transparent); }
.wh-join-btn:disabled { color: var(--text2); cursor: not-allowed; }
.wh-seg { display: inline-flex; gap: 0.1875rem; padding: 0.1875rem; border-radius: 0.6875rem; border: 1px solid var(--border-color); background: var(--bg); justify-self: start; }
.wh-seg button { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.75rem; padding: 0 0.6875rem; border-radius: 0.5rem; font-size: 0.78rem; font-weight: 500; color: var(--text2); white-space: nowrap; cursor: pointer; }
.wh-seg button:hover:not(:disabled) { color: var(--text); }
.wh-seg button:disabled { cursor: default; }
.wh-seg .wh-seg-on { background: color-mix(in srgb, var(--primary) 15%, transparent); color: var(--primary); }
.wh-hint { font-size: 0.75rem; line-height: 1.45; color: var(--text2); }
/* Actions du webhook entier : boutons de même taille (40 px de haut), la suppression en dernier. */
.wh-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); gap: 0.5rem; margin-top: 0.25rem; padding-top: 0.875rem; border-top: 1px solid var(--border-color); }
.wh-act { gap: 0.5rem; height: 2.5rem; padding: 0 1rem; border-radius: 0.75rem; font-size: 0.875rem; font-weight: 500; white-space: nowrap; }
.wh-act-sm { height: 2.125rem; padding: 0 0.875rem; font-size: 0.8125rem; }
.wh-act-danger { color: #ef4444; border-color: transparent; background: rgb(239 68 68 / 0.1); }
.wh-act-danger:hover { background: rgb(239 68 68 / 0.18); }
.wh-side { display: flex; flex-direction: column; gap: 0.875rem; padding-top: 0.625rem; min-width: 0; }
.wh-prev { padding: 0.875rem 1rem; border-radius: 0.875rem; border: 1px solid var(--border-color); background: var(--bg); }
.wh-stats { display: grid; grid-template-columns: 1fr 1fr; border-radius: 0.875rem; border: 1px solid var(--border-color); background: var(--bg); }
.wh-stats > div { padding: 0.75rem 1rem; }
.wh-stats > div + div { border-left: 1px solid var(--border-color); }
.wh-stat { margin-top: 0.25rem; font-size: 1.25rem; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
.wh-stat-zero { color: var(--text2); }
.wh-stat-ko { color: #ef4444; }
</style>
