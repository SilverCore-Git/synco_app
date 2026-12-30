<template>
    <!-- Une personne et le code à comparer avec elle, en seize groupes : quatre lignes faciles à lire au téléphone. -->
    <div class="flex flex-col items-center gap-4 text-center">
        <div class="flex flex-col items-center gap-2">
            <img :src="avatarUrl || defaultAvatar($p(name))" alt="" class="w-14 h-14 rounded-full object-cover" />
            <div>
                <p class="font-semibold text-(--text)">{{ $p(name) }}</p>
                <p v-if="state !== 'idle'" class="text-xs text-(--text2)">
                    <i v-if="state === 'verified'" class="bi bi-check-lg text-(--primary) mr-1" aria-hidden="true" />{{ state === 'verified' ? 'Code vérifié sur cet appareil' : 'A changé de clé' }}
                </p>
            </div>
        </div>
        <p v-if="code === '—'" class="py-4 text-sm text-(--text2)">Le code n'a pas pu être calculé. Rechargez Synco.</p>
        <div v-else class="w-full grid grid-cols-4 gap-y-2 px-3 py-4 rounded-xl bg-(--bg2) font-mono text-sm text-(--text) select-text" :aria-busy="!code">
            <span v-for="(g, i) in groups" :key="i">{{ g }}</span>
        </div>
        <p class="text-sm text-(--text2) leading-relaxed">
            Comparez ce code de vive voix. S'il est différent, ne validez pas.
            <a :href="HELP" target="_blank" rel="noopener noreferrer" class="whitespace-nowrap text-(--primary) underline underline-offset-2 hover:text-(--text)">En savoir plus</a>
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { openedOrg } from '@/assets/var';
import { defaultAvatar } from '@/assets/utils/defaultAvatar';

const props = defineProps<{ userId: string; name: string; code: string; state: 'idle' | 'verified' | 'changed' }>();

const HELP = 'https://docs.synco.one/02-communication/messages-prives#verifier-le-code-de-securite-d-une-conversation';
const avatarUrl = computed(() => openedOrg.value?.members?.find((m) => m.userId === props.userId)?.user?.avatarUrl);
/** Pas encore calculé : seize places vides, la fenêtre ne change pas de taille. */
const groups = computed(() => props.code ? props.code.split(' ') : Array<string>(16).fill('····'));
</script>
