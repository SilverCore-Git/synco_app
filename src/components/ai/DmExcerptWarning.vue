<template>
    <section class="rounded-2xl border border-orange-500/45 bg-(--bg2) overflow-hidden" role="alertdialog" aria-labelledby="dm-warning-title" aria-describedby="dm-warning-body">
        <div class="flex items-start gap-3 p-4">
            <div class="w-9 h-9 rounded-xl bg-orange-500/15 text-orange-500 flex items-center justify-center shrink-0">
                <i class="bi bi-envelope-exclamation text-base"></i>
            </div>
            <div class="min-w-0 space-y-2">
                <h4 id="dm-warning-title" class="font-bold text-sm text-(--text) leading-snug">
                    Copier {{ count }} message{{ count > 1 ? 's' : '' }} privé{{ count > 1 ? 's' : '' }} dans cette conversation ?
                </h4>
                <p id="dm-warning-body" class="text-xs text-(--text2) leading-relaxed">
                    Vous allez copier ces messages privés dans une conversation Synco AI. Ils contiennent les mots de
                    <strong class="text-(--text)">{{ peerName }}</strong>, qui ne sera pas prévenu(e).
                    Le serveur IA de votre organisation et le fournisseur
                    <strong class="text-(--text)">{{ providerName }}</strong> les liront pour vous répondre.
                    La copie reste dans cette conversation jusqu'à sa suppression.
                </p>
                <p v-if="trimmed" class="text-xs text-(--text2) leading-relaxed">
                    <i class="bi bi-scissors"></i> Seuls les derniers messages sont copiés (200 messages ou 64 Kio au plus). Les fichiers et images ne sont pas copiés.
                </p>
                <p v-else class="text-xs text-(--text2) leading-relaxed">Les fichiers et images ne sont pas copiés.</p>
            </div>
        </div>

        <label class="flex items-start gap-3 mx-4 mb-3 px-3 py-2.5 rounded-xl bg-(--bg) cursor-pointer text-sm text-(--text)">
            <input v-model="understood" type="checkbox" class="mt-0.5 w-4 h-4 accent-(--primary) shrink-0" />
            <span>J'ai compris</span>
        </label>

        <div class="flex flex-wrap justify-end gap-2 px-4 pb-4">
            <button type="button" class="wbtn" @click="emit('cancel')">Annuler</button>
            <button type="button" class="wbtn is-primary" :disabled="!understood" @click="emit('confirm')">
                <i class="bi bi-clipboard2-plus"></i> Copier dans la conversation
            </button>
        </div>
    </section>
</template>

<script lang="ts" setup>
import { ref } from 'vue';

/**
 * Avertissement à CHAQUE jointure d'un extrait de MP (15 §3.6, PC137) : case non précochée, aucun raccourci
 * « ne plus demander ». Le parent n'appelle `buildDmExcerpt` qu'après `confirm`, avec `warningAccepted: true`.
 */
defineProps<{ peerName: string; providerName: string; count: number; trimmed: boolean }>();
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>();

const understood = ref(false);
</script>

<style scoped>
.wbtn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.5rem 0.9rem; border-radius: 0.8rem; font-size: 0.8rem; font-weight: 600; color: var(--text); background: color-mix(in srgb, var(--text) 7%, transparent); transition: background-color 0.15s, filter 0.15s; }
.wbtn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 13%, transparent); }
.wbtn.is-primary { color: #fff; background: var(--primary); }
.wbtn.is-primary:hover:not(:disabled) { background: var(--primary); filter: brightness(1.1); }
.wbtn:disabled { opacity: 0.4; cursor: not-allowed; }
:is(button, input):focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
</style>
