<template>
    <!-- « Où l'IA doit-elle tourner ? » : le local et les services cloud. Un service à activer demande sa clé et l'accord
         d'envoi des conversations ; un fournisseur déjà activé reste activé (on le désactive depuis sa page). -->
    <div class="flex flex-col gap-2">
        <div v-for="meta in providers" :key="meta.id" class="sw-opt" :class="{ 'sw-on': chosen(meta.id) }">
            <label class="sw-head">
                <input type="checkbox" class="w-4 h-4 accent-(--primary) cursor-pointer shrink-0" :checked="chosen(meta.id)" :disabled="enabled(meta.id)" @change="toggle(meta.id)" />
                <i class="bi text-(--text2) text-center" :class="meta.icon" />
                <span class="min-w-0">
                    <span class="block text-sm font-medium text-(--text)">{{ meta.name }}</span>
                    <span class="block text-[13px] text-(--text2)">{{ meta.category === 'local' ? 'Sur l’ordinateur de chaque membre ; rien ne sort.' : 'Service cloud, avec la clé de l’organisation.' }}</span>
                </span>
                <span v-if="enabled(meta.id)" class="set-pill">Déjà activé</span>
            </label>
            <Transition name="sw-reveal" :css="animationsEnabled">
            <div v-if="chosen(meta.id) && !enabled(meta.id) && meta.needsKey" class="sw-body">
                <p v-if="ctx.ai.providers[meta.id]?.hasApiKey" class="text-[13px] text-(--text2)"><i class="bi bi-key mr-1" />La clé déjà enregistrée sera utilisée.</p>
                <ProviderKeyConnect v-else-if="isConnectableKind(meta.id)" :model-value="model.keys[meta.id] ?? ''" :kind="meta.id" :org-id="ctx.org.id"
                    placeholder="Collez votre clé" @update:model-value="v => setKey(meta.id, v)" />
                <label class="flex items-start gap-2.5 cursor-pointer text-[13px] text-(--text)">
                    <input type="checkbox" class="mt-0.5 w-4 h-4 accent-(--primary) cursor-pointer shrink-0" :checked="!!model.consent[meta.id] || !!ctx.ai.providers[meta.id]?.acceptedCloud"
                        :disabled="!!ctx.ai.providers[meta.id]?.acceptedCloud" @change="setConsent(meta.id, ($event.target as HTMLInputElement).checked)" />
                    <span>Les conversations sont envoyées à {{ meta.name }}, hors du chiffrement de bout en bout. J’accepte que ces données y soient traitées.</span>
                </label>
            </div>
            </Transition>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import useMotion from '@/composables/useMotion';
import ProviderKeyConnect from '@/components/windows/aiSettings/ProviderKeyConnect.vue';
import { AI_PROVIDERS, isConnectableKind, type AiProviderId } from '@/services/aiProviders';
import { AI_WHERE_PROVIDERS, type AiWhereAnswer, type SetupContext } from './setupModel';

const props = defineProps<{ ctx: SetupContext }>();
const { animationsEnabled } = useMotion();
const model = defineModel<AiWhereAnswer>({ required: true });

const providers = computed(() => AI_PROVIDERS.filter(p => AI_WHERE_PROVIDERS.includes(p.id)));
const enabled = (id: AiProviderId) => !!props.ctx.ai.providers[id]?.enabled;
const chosen = (id: AiProviderId) => model.value.providers.includes(id);
const toggle = (id: AiProviderId) => {
    const list = chosen(id) ? model.value.providers.filter(x => x !== id) : [...model.value.providers, id];
    model.value = { ...model.value, providers: list };
};
const setKey = (id: AiProviderId, v: string) => { model.value = { ...model.value, keys: { ...model.value.keys, [id]: v } }; };
const setConsent = (id: AiProviderId, v: boolean) => { model.value = { ...model.value, consent: { ...model.value.consent, [id]: v } }; };
</script>

<style scoped>
.sw-opt { border-radius: 0.875rem; border: 1px solid var(--border-color); background: var(--bg); transition: border-color 150ms, background-color 150ms; }
/* La clé et l'accord s'ouvrent sous le fournisseur coché. */
.sw-reveal-enter-active { transition: opacity 200ms ease-out, transform 240ms cubic-bezier(0.22, 1, 0.36, 1); }
.sw-reveal-leave-active { transition: opacity 120ms ease-out; }
.sw-reveal-enter-from { opacity: 0; transform: translateY(-6px); }
.sw-reveal-leave-to { opacity: 0; }
.sw-on { border-color: var(--primary); background: color-mix(in srgb, var(--primary) 6%, var(--bg)); }
.sw-head { display: grid; grid-template-columns: 1rem 1.25rem minmax(0, 1fr) auto; align-items: center; gap: 0.875rem; padding: 0.875rem 1rem; cursor: pointer; }
.sw-body { display: flex; flex-direction: column; gap: 0.75rem; padding: 0 1rem 1rem 3.25rem; }
</style>
