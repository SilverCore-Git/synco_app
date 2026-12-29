<template>
    <div class="pdf-thread" @keydown.esc.stop @pointerdown.stop>
        <template v-if="thread">
            <div class="pdf-comment">
                <div class="pdf-comment-meta">
                    <span class="truncate font-medium">{{ authorOf(thread.root) }}</span>
                    <span v-if="dateOf(thread.root)" class="shrink-0">{{ dateOf(thread.root) }}</span>
                </div>
                <textarea
                    v-if="canEditRoot"
                    ref="rootInput"
                    v-model="rootDraft"
                    class="pdf-comment-input"
                    rows="3"
                    :placeholder="isNote ? 'Écrire la note…' : 'Ajouter un commentaire…'"
                    aria-label="Texte du commentaire"
                    @blur="saveRoot"
                    @keydown.enter.ctrl.prevent="saveRoot"
                    @keydown.enter.meta.prevent="saveRoot"
                    @keydown.esc.prevent="cancelRoot"
                />
                <p v-else-if="thread.root.contents" class="pdf-comment-text">{{ thread.root.contents }}</p>
                <p v-else class="pdf-comment-text pdf-comment-empty">Aucun texte.</p>
            </div>

            <div v-for="r in thread.replies" :key="keyOf(r)" class="pdf-comment pdf-reply">
                <div class="pdf-comment-meta">
                    <span class="truncate font-medium">{{ authorOf(r) }}</span>
                    <span v-if="dateOf(r)" class="shrink-0">{{ dateOf(r) }}</span>
                    <button
                        v-if="comments.canDelete(r.ref)"
                        type="button"
                        class="pdf-comment-delete"
                        title="Supprimer la réponse"
                        aria-label="Supprimer la réponse"
                        @click="comments.delete(r.ref)"
                    >
                        <i class="bi bi-x-lg" aria-hidden="true" />
                    </button>
                </div>
                <p class="pdf-comment-text">{{ r.contents }}</p>
            </div>

            <form v-if="canReply" class="pdf-reply-form" @submit.prevent="sendReply">
                <input
                    v-model="replyDraft"
                    class="pdf-comment-input"
                    placeholder="Répondre…"
                    aria-label="Répondre au commentaire"
                    @keydown.esc.prevent="replyDraft = ''"
                />
                <button type="submit" class="pdf-reply-send" :disabled="!replyDraft.trim()" title="Envoyer (Entrée)" aria-label="Envoyer la réponse">
                    <i class="bi bi-send" aria-hidden="true" />
                </button>
            </form>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useCommentThread, useComments } from '@embedpdf/vue/annotation';
import { formatRelativeTime } from '@/assets/utils/relativeTime';

type ThreadAnnotation = { ref: unknown; contents?: string | null; author?: string | null; createdAt?: string | null; modifiedAt?: string | null; subtype: string };

const props = defineProps<{
    /** L'annotation sélectionnée : la racine du fil ou une de ses réponses. */
    target: { ref: Parameters<ReturnType<typeof useComments>['getThread']>[0] };
    canWrite: boolean;
    /** Met le curseur dans le texte à l'ouverture (note qu'on vient de poser). */
    autofocus?: boolean;
}>();

const comments = useComments();
const thread = useCommentThread(() => props.target.ref);

const isNote = computed(() => thread.value?.root.subtype === 'text');
const canEditRoot = computed(() => props.canWrite && !!thread.value && comments.canSetText(thread.value.root.ref));
const canReply = computed(() => props.canWrite && !!thread.value && comments.canReply(thread.value.root.ref));

// ── Texte du commentaire ────────────────────────────────────────────────────
const rootInput = ref<HTMLTextAreaElement | null>(null);
const rootDraft = ref('');
const rootText = computed(() => thread.value?.root.contents ?? '');
watch(rootText, (text) => { if (document.activeElement !== rootInput.value) rootDraft.value = text; }, { immediate: true });

const saveRoot = (): Promise<void> => {
    const root = thread.value?.root;
    if (!root || !canEditRoot.value || rootDraft.value === rootText.value) return Promise.resolve();
    return comments.setText(root.ref, rootDraft.value);
};
const cancelRoot = () => {
    rootDraft.value = rootText.value;
    rootInput.value?.blur();
};

// Le champ n'apparaît qu'une fois le fil connu (la note est écrite par le moteur juste après sa pose),
// et la sélection reprend le focus sur la page : on le donne au champ à l'image suivante.
let focused = false;
watch(rootInput, (el) => {
    if (!props.autofocus || focused || !el) return;
    focused = true;
    requestAnimationFrame(() => el.focus());
}, { immediate: true });

// ── Réponses ────────────────────────────────────────────────────────────────
const replyDraft = ref('');
const sendReply = async () => {
    const root = thread.value?.root;
    const text = replyDraft.value.trim();
    if (!root || !text) return;
    await saveRoot();
    replyDraft.value = '';
    await comments.reply(root.ref, text);
};

/** Écrit ce qui est en cours de saisie, avant un enregistrement. */
const flush = async () => {
    await saveRoot();
    if (replyDraft.value.trim()) await sendReply();
};
defineExpose({ flush });

// ── Affichage ───────────────────────────────────────────────────────────────
const authorOf = (a: ThreadAnnotation) => a.author?.trim() || 'Anonyme';
const dateOf = (a: ThreadAnnotation) => {
    const at = a.modifiedAt ?? a.createdAt;
    if (!at) return '';
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? '' : formatRelativeTime(d);
};
const keyOf = (a: ThreadAnnotation) => JSON.stringify(a.ref);
</script>

<style scoped>
.pdf-thread {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 18rem;
    max-height: 22rem;
    overflow-y: auto;
    padding: 0.5rem;
}
.pdf-comment { display: flex; flex-direction: column; gap: 0.25rem; }
.pdf-reply {
    padding-top: 0.5rem;
    border-top: 1px solid var(--border-color);
}
.pdf-comment-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--text2);
}
.pdf-comment-meta > :first-child { color: var(--text); flex: 1; min-width: 0; }
.pdf-comment-text {
    font-size: 0.8125rem;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
.pdf-comment-empty { color: var(--text2); }
.pdf-comment-input {
    width: 100%;
    padding: 0.375rem 0.5rem;
    border-radius: 0.375rem;
    border: 1px solid var(--border-color);
    background: var(--bg2);
    color: var(--text);
    font-size: 0.8125rem;
    resize: vertical;
    transition: border-color 0.15s;
}
.pdf-comment-input:focus { outline: none; border-color: var(--primary); }
.pdf-comment-input::placeholder { color: var(--text2); }
.pdf-comment-delete {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    border-radius: 0.25rem;
    font-size: 0.625rem;
    color: var(--text2);
    transition: background-color 0.15s, color 0.15s;
}
.pdf-comment-delete:hover { color: rgb(239 68 68); background: rgb(239 68 68 / 0.1); }
.pdf-reply-form { display: flex; align-items: center; gap: 0.375rem; }
.pdf-reply-send {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 2rem;
    height: 2rem;
    border-radius: 0.375rem;
    color: var(--primary);
    transition: background-color 0.15s, transform 0.1s;
}
.pdf-reply-send:hover { background: color-mix(in srgb, var(--primary) 15%, transparent); }
.pdf-reply-send:active { transform: scale(0.92); }
.pdf-reply-send:disabled { opacity: 0.4; pointer-events: none; }
.pdf-reply-send:focus-visible, .pdf-comment-delete:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
</style>
