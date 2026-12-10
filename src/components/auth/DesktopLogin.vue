<template>

    <div class="login" :data-state="state">

        <!-- Moitié gauche : un champ de marque, rien à lire. Le mot-symbole en rangées ton sur ton qui
             défilent lentement, une sur deux dans l'autre sens ; un seul point allumé en vert vif.
             Même panneau que le thème Keycloak (synco_kc_theme), où le navigateur mène ensuite. -->
        <aside class="brand" aria-hidden="true">
            <div class="wall">
                <div v-for="row in WALL_ROWS" :key="row" class="wall-row" :class="{ 'wall-row--rev': row % 2 === 0 }">
                    <!-- Deux copies de la rangée pour un défilement sans couture (translateX -50 %). -->
                    <SyncoWordmark
                        v-for="i in WALL_PER_ROW * 2"
                        :key="i"
                        class="wordmark"
                        :class="{ 'wordmark--lit': row === WALL_LIT.row && (i - 1) % WALL_PER_ROW === WALL_LIT.col }"
                    />
                </div>
            </div>
        </aside>

        <!-- Moitié droite : une question, une action -->
        <main class="panel">
            <div class="panel-inner">
                <img :src="theme === 'light' ? '/assets/logo/synco/light_banner_synco.svg' : '/banner.svg'" alt="Synco" class="panel-logo" />

                <div class="greeting">
                    <span v-if="known" class="avatar avatar-lg" :style="{ '--h': 152 }" aria-hidden="true">{{ known[0] }}</span>
                    <h1>{{ known ? `Bon retour, ${known}` : 'Bienvenue sur Synco' }}</h1>
                    <p>{{ known ? 'Vos espaces de travail vous attendent.' : 'Connectez-vous pour retrouver vos espaces de travail.' }}</p>
                </div>

                <button class="primary w-full cta" :class="{ loader: loading }" :disabled="loading" @click="emit('login')">
                    <span class="font-bold">{{ loading ? 'En attente du navigateur…' : error ? 'Réessayer' : 'Continuer dans le navigateur' }}</span>
                    <i class="bi bi-box-arrow-up-right" aria-hidden="true" />
                </button>

                <button v-if="loading" class="cancel" @click="emit('cancel')">Annuler</button>

                <p v-if="error" class="error" role="alert">
                    <i class="bi bi-exclamation-circle" aria-hidden="true" />
                    La connexion n'a pas abouti. Le navigateur a peut-être été fermé avant la fin.
                </p>

                <!-- Le relais navigateur ↔ application : un mode d'emploi au repos, un suivi en direct pendant l'attente -->
                <ol class="relay" aria-label="Étapes de connexion" aria-live="polite">
                    <li v-for="(s, i) in STEPS" :key="s" :class="stepClass(i)" :aria-current="stepClass(i) === 'is-current' ? 'step' : undefined">
                        <span class="relay-mark" aria-hidden="true">
                            <i v-if="stepClass(i) === 'is-done'" class="bi bi-check-lg" />
                            <span v-else-if="stepClass(i) === 'is-current'" class="relay-spin" />
                            <template v-else>{{ i + 1 }}</template>
                        </span>
                        <span>{{ i === 1 && loading ? 'Connectez-vous dans l\'onglet qui vient de s\'ouvrir' : s }}</span>
                    </li>
                </ol>

                <p class="trust"><i class="bi bi-shield-lock" aria-hidden="true" /> Votre mot de passe ne passe jamais par l'application.</p>

                <button v-if="known && !loading" class="switch" @click="forget">Ce n'est pas vous ? Utiliser un autre compte</button>
            </div>
        </main>

    </div>

</template>

<script setup lang="ts">
/**
 * Écran de connexion de l'application de bureau (Tauri). La connexion se fait dans le navigateur système
 * (Keycloak, PKCE, retour par fr.silvercore.synco://callback) : l'écran le montre comme un relais en trois
 * étapes, suivies en direct pendant l'attente. S'il connaît le prénom du dernier compte ouvert sur cet
 * ordinateur (rememberDesktopAccount), il l'accueille par son nom ; rien d'autre n'est gardé.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import useTheme from '@/composables/useTheme';
import { forgetDesktopAccount, lastDesktopAccount } from '@/assets/desktopAccount';
import SyncoWordmark from './SyncoWordmark.vue';

const props = defineProps<{ loading: boolean; error: boolean }>();
const emit = defineEmits<{ login: []; cancel: [] }>();

// Échap annule l'attente, comme le lien « Annuler ».
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && props.loading) emit('cancel'); };
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

const { resolvedTheme: theme } = useTheme();

const known = ref(lastDesktopAccount());
function forget() {
    forgetDesktopAccount();
    known.value = null;
}

const STEPS = ['Votre navigateur s\'ouvre', 'Vous vous connectez', 'Synco s\'ouvre ici'];
const state = computed(() => props.loading ? 'waiting' : props.error ? 'error' : 'idle');
/** En attente : l'étape 1 est faite, la 2 est en cours. */
const stepClass = (i: number) => !props.loading ? '' : i === 0 ? 'is-done' : i === 1 ? 'is-current' : '';

/** Mur du mot-symbole (moitié gauche) : rangées, marques par rangée, et le seul point allumé (rangée 1-indexée). */
const WALL_ROWS = 9;
const WALL_PER_ROW = 4;
const WALL_LIT = { row: 6, col: 1 };
</script>

<style scoped>
.login { display: grid; grid-template-columns: minmax(0, 46fr) minmax(0, 54fr); width: 100%; height: 100%; background: var(--bg2); user-select: none; }

/* ---------- moitié gauche : un mur du mot-symbole ---------- */
.brand { position: relative; overflow: hidden; background: #062d1f; }
.wall { position: absolute; inset: -2rem 0; display: flex; flex-direction: column; justify-content: space-between; }
.wall-row { display: flex; gap: 2.5rem; width: max-content; animation: wall-slide 140s linear infinite; }
/* Une rangée sur deux part décalée d'une demi-marque et défile dans l'autre sens. */
.wall-row--rev { margin-left: -9rem; animation-direction: reverse; }
.wordmark { flex: none; height: 5.5rem; width: auto; color: #0a3826; }
.wordmark :deep(.wordmark-dot) { fill: #0f4d35; }
.wordmark--lit :deep(.wordmark-dot) { fill: #1dd796; }
@keyframes wall-slide { to { transform: translateX(-50%); } }

/* Initiale sur une teinte pâle propre à chaque personne (identité, pas décor). */
.avatar {
    flex: none; display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: 50%;
    font-size: 0.8125rem; font-weight: 700; color: hsl(var(--h) 60% 18%); background: hsl(var(--h) 55% 78%);
}
.avatar-lg { width: 3.25rem; height: 3.25rem; font-size: 1.25rem; margin: 0 auto 1rem; }

/* ---------- moitié droite ---------- */
.panel { display: grid; place-items: center; padding: 2.5rem 2.5rem 4.5rem; background: var(--bg); overflow-y: auto; }
.panel-inner { width: 100%; max-width: 23rem; }
.panel-logo { display: none; height: 2.5rem; margin: 0 auto 2rem; }

.greeting { text-align: center; margin-bottom: 2rem; }
.greeting h1 { font-size: 1.625rem; line-height: 1.2; font-weight: 800; letter-spacing: -0.01em; color: var(--text); }
.greeting p { margin-top: 0.5rem; font-size: 0.9375rem; color: var(--text2); }

.cta { gap: 0.625rem; padding-block: 0.85em; }
.cta i { font-size: 0.875rem; }

.cancel { display: block; margin: 0.875rem auto 0; padding: 0.25rem 0.5rem; font-size: 0.875rem; color: var(--text2); text-underline-offset: 3px; transition: color 0.15s ease; }
.cancel:hover { color: var(--text); text-decoration: underline; }

.error { display: flex; align-items: flex-start; gap: 0.5rem; margin-top: 0.875rem; font-size: 0.8125rem; line-height: 1.45; color: #ef4444; }
.error i { margin-top: 0.1rem; }

.relay { display: grid; gap: 0.75rem; margin-top: 2rem; padding-top: 1.5rem; border-top: 1px solid var(--border-color); }
.relay li { display: flex; align-items: center; gap: 0.75rem; font-size: 0.875rem; color: var(--text2); transition: color 0.2s ease; }
.relay li.is-current, .relay li.is-done { color: var(--text); }
.relay-mark {
    flex: none; display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 50%;
    font-size: 0.75rem; font-weight: 700; font-variant-numeric: tabular-nums;
    border: 1px solid var(--border-color); color: var(--text2); transition: all 0.2s ease;
}
.is-done .relay-mark { border-color: var(--primary); background: var(--primary); color: #fff; }
.is-current .relay-mark { border-color: transparent; }
.relay-spin { width: 1.125rem; height: 1.125rem; border-radius: 50%; border: 2px solid var(--border-color); border-top-color: var(--primary); animation: spin 0.9s linear infinite; }

.trust { display: flex; align-items: center; gap: 0.5rem; margin-top: 1.75rem; font-size: 0.8125rem; color: var(--text2); }
.switch { display: block; margin: 1.25rem auto 0; font-size: 0.8125rem; color: var(--text2); text-underline-offset: 3px; transition: color 0.15s ease; }
.switch:hover { color: var(--text); text-decoration: underline; }

/* Fenêtre étroite : la connexion seule, avec le logo au-dessus. */
@media (max-width: 56rem) {
    .login { grid-template-columns: 1fr; }
    .brand { display: none; }
    .panel-logo { display: block; }
}

@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .relay-spin { animation-duration: 2.5s; } .wall-row { animation: none; } }
</style>
