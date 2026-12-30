<template>
    <!-- Contenu chiffré qui ne peut pas être montré : ce qui se passe, et où trouver de l'aide. -->
    <div class="flex items-start gap-3 max-w-md px-3 py-2.5 rounded-xl bg-(--text)/5 text-(--text2)" role="status" data-crypto-error>
        <i class="bi bi-lock text-base leading-5 shrink-0" aria-hidden="true" />
        <div class="min-w-0 flex-1 text-xs leading-relaxed">
            <p class="text-sm leading-5 font-medium text-(--text)">{{ error.title }}</p>
            <p>{{ error.text }}</p>
            <CryptoErrorFooter :help-url="error.helpUrl" :details="error.details" />
        </div>
    </div>
</template>

<script setup lang="ts">
import CryptoErrorFooter from './CryptoErrorFooter.vue';
import type { CryptoErrorInfo } from '@/types/types';

defineProps<{ error: CryptoErrorInfo }>();
</script>
