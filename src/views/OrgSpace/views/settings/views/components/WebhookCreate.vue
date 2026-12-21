<template>
    <!-- Création réduite à ce qu'il faut décider maintenant : qui est le webhook (photo, nom), où il poste, et qui
         enverra (ce qui règle la signature). Le reste se règle ensuite dans sa rangée. -->
    <Popup :is-open="true" @close="emit('close')">
        <template #title>Nouveau webhook</template>

        <form id="webhook-create-form" class="flex flex-col gap-5" @submit.prevent="create">
            <p class="text-sm text-(--text2) leading-relaxed -mt-1">
                Vous obtiendrez une adresse à coller dans l'outil. Ce qu'il y envoie s'affiche dans le salon choisi, sous
                ce nom et cette photo.
            </p>

            <WebhookAvatarInput v-model="avatarUrl" :name="name" :size="56" />

            <div class="flex flex-col gap-2">
                <label for="webhook-name" class="text-[13px] font-semibold text-(--text)">Nom</label>
                <input
                    id="webhook-name"
                    ref="nameInput"
                    v-model="name"
                    type="text"
                    maxlength="100"
                    placeholder="Ex. Déploiements, Alertes Grafana"
                    class="w-full h-10 bg-(--bg) border border-(--border-color) rounded-xl px-3.5 text-sm text-(--text) outline-none focus:border-(--primary) placeholder:text-(--text2)"
                />
            </div>

            <div class="flex flex-col gap-2">
                <span class="text-[13px] font-semibold text-(--text)">Poste dans</span>
                <div class="flex flex-wrap items-center gap-2">
                    <SpacePicker
                        v-if="spaces.length > 1"
                        v-model="spaceId"
                        :spaces="spaces"
                        all-label="Choisir un espace"
                        aria-label="Espace du webhook"
                        :z-index="2100"
                    />
                    <SelectMenu
                        v-model="targetChannelId"
                        :options="channelOptions"
                        :placeholder="spaceId ? (channelOptions.length ? 'Choisir un salon' : 'Aucun salon texte') : 'Choisissez d\'abord un espace'"
                        :disabled="!spaceId || !channelOptions.length"
                        aria-label="Salon de destination"
                        :z-index="2100"
                    />
                </div>
            </div>

            <div class="flex flex-col gap-2">
                <span id="webhook-sender" class="text-[13px] font-semibold text-(--text)">Qui enverra les messages ?</span>
                <div class="grid sm:grid-cols-2 gap-2" role="radiogroup" aria-labelledby="webhook-sender">
                    <button
                        v-for="o in SENDERS"
                        :key="o.id"
                        type="button"
                        role="radio"
                        class="wc-opt"
                        :class="{ 'wc-opt-on': sender === o.id }"
                        :aria-checked="sender === o.id"
                        @click="sender = o.id"
                    >
                        <span class="flex items-center gap-2 text-[13px] font-semibold text-(--text)"><i class="bi" :class="o.icon" />{{ o.label }}</span>
                        <span class="block mt-1 text-xs text-(--text2) leading-snug">{{ o.hint }}</span>
                    </button>
                </div>
            </div>
        </form>

        <template #footer>
            <button type="button" class="default" :disabled="busy" @click="emit('close')">Annuler</button>
            <button
                type="submit"
                form="webhook-create-form"
                class="primary"
                :class="{ loader: busy }"
                :disabled="busy || !valid"
                :title="valid ? undefined : 'Donnez un nom et choisissez un salon'"
            >
                Créer le webhook
            </button>
        </template>
    </Popup>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import Popup from '@/components/Popup.vue';
import SelectMenu from '@/components/common/SelectMenu.vue';
import SpacePicker from '@/components/common/SpacePicker.vue';
import WebhookAvatarInput from './WebhookAvatarInput.vue';
import { useWebhooks } from '@/composables/useWebhooks';
import type { Webhook, WebhookScopeSpace, WebhookTargetChannel } from '@/types/webhooks';

const props = defineProps<{
    /** Un seul espace dans la fenêtre d'un espace, tous ceux de l'organisation depuis ses paramètres. */
    spaces: Array<WebhookScopeSpace & { logo?: string | null }>;
    channelsBySpace: Record<string, WebhookTargetChannel[]>;
    /** Espace filtré sur la page, proposé d'emblée. */
    initialSpaceId?: string | null;
}>();

const emit = defineEmits<{ close: []; created: [webhook: Webhook] }>();
const { createWebhook } = useWebhooks();

/** La signature se décide ici : les outils du marché (GitHub, Grafana…) ne signent pas leurs envois. */
const SENDERS = [
    { id: 'tool', icon: 'bi-plug', label: 'Un outil', hint: 'GitHub, Grafana, Zapier… Ils ne signent pas leurs envois : pas de signature exigée.' },
    { id: 'code', icon: 'bi-code-slash', label: 'Notre code', hint: 'Avec la librairie synco_wh ou votre propre code : chaque envoi est signé avec le secret, que vous copierez juste après.' },
] as const;

const name = ref('');
const avatarUrl = ref<string | null>(null);
const spaceId = ref<string | null>(props.initialSpaceId ?? (props.spaces.length === 1 ? props.spaces[0]!.id : null));
const targetChannelId = ref('');
const sender = ref<(typeof SENDERS)[number]['id']>('tool');
const busy = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

const channelOptions = computed(() => (spaceId.value ? props.channelsBySpace[spaceId.value] ?? [] : []).map(c => ({ value: c.id, label: `# ${c.name}` })));
const valid = computed(() => !!name.value.trim() && !!spaceId.value && !!targetChannelId.value);

// Un salon appartient à un espace : changer d'espace oublie le salon (le serveur le refuserait).
watch(spaceId, () => { targetChannelId.value = channelOptions.value.length === 1 ? channelOptions.value[0]!.value : ''; }, { immediate: true });

onMounted(() => nextTick(() => nameInput.value?.focus()));

const create = async () => {
    if (!valid.value || busy.value || !spaceId.value) return;
    busy.value = true;
    try {
        const result = await createWebhook(spaceId.value, {
            name: name.value.trim(),
            avatarUrl: avatarUrl.value || undefined,
            targetChannelId: targetChannelId.value,
            // Texte et cartes ; le chiffrement se règle ensuite, seulement si l'outil sait chiffrer.
            permissions: ['send_messages', 'send_embeds'],
            requireSignature: sender.value === 'code',
            e2eeEnabled: false,
        });
        if (result?.success && result.webhook) emit('created', result.webhook);
    } finally {
        busy.value = false;
    }
};
</script>

<style scoped>
.wc-opt { text-align: left; padding: 0.75rem 0.875rem; border-radius: 0.875rem; border: 1px solid var(--border-color); background: var(--bg); cursor: pointer; }
.wc-opt:hover { border-color: color-mix(in srgb, var(--primary) 40%, var(--border-color)); }
.wc-opt-on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 8%, var(--bg)); }
.wc-opt-on .bi { color: var(--primary); }
</style>
