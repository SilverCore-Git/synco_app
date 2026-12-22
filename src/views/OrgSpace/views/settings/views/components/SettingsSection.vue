<template>
    <!-- Une section des paramètres en deux colonnes (gabarit du Profil et des Modules) : titre et une phrase à gauche,
         le réglage à droite. Les sections voisines sont séparées par un trait. -->
    <section class="set-sec">
        <div class="min-w-0">
            <h2 class="set-title" :class="{ 'set-title-danger': danger }">{{ title }}</h2>
            <p v-if="desc || $slots.desc" class="set-desc"><slot name="desc">{{ desc }}</slot></p>
        </div>
        <div class="min-w-0"><slot /></div>
    </section>
</template>

<script setup lang="ts">
/** `danger` : zone de danger, en dernier sur la page (titre en rouge). */
defineProps<{ title: string; desc?: string; danger?: boolean }>();
</script>

<style>
/* Styles globaux, préfixés `set-` : ils servent aussi au contenu passé dans le créneau (panneau, liste, rangée), que
   des styles scoped ne pourraient pas atteindre. */
.set-sec { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; padding: 1.75rem 0; }
.set-sec:first-child { padding-top: 0.5rem; }
.set-sec + .set-sec { border-top: 1px solid var(--border-color); }
@media (min-width: 900px) { .set-sec { grid-template-columns: 17.5rem minmax(0, 1fr); gap: 2rem; } }
.set-title { margin-top: 0.375rem; font-size: 1rem; font-weight: 600; color: var(--text); }
.set-title-danger { color: #ef4444; }
.set-desc { margin-top: 0.375rem; font-size: 0.8125rem; line-height: 1.5; color: var(--text2); }

/* Panneau à remplir librement, ou liste de rangées séparées par un trait. Pas d'overflow: hidden (menus). */
.set-panel { min-width: 0; padding: 1.25rem; border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.set-list { min-width: 0; border-radius: 1rem; border: 1px solid var(--border-color); background: var(--bg2); }
.set-list > * + * { border-top: 1px solid var(--border-color); }
.set-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem 1.5rem; min-height: 4rem; padding: 0.75rem 1.25rem; }
.set-row-label { font-size: 0.875rem; font-weight: 500; color: var(--text); }
.set-sub { margin-top: 0.125rem; font-size: 0.8125rem; color: var(--text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }

/* Bouton d'action de 40 px, et bouton ⋯ d'un menu de rangée. */
.set-btn { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; height: 2.5rem; padding: 0 1rem; border-radius: 0.75rem; font-size: 0.875rem; font-weight: 500; white-space: nowrap; cursor: pointer; color: var(--text); border: 1px solid var(--border-color); background: color-mix(in srgb, var(--text) 5%, transparent); transition: background-color 150ms; }
.set-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 10%, transparent); }
.set-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.set-btn .bi { color: var(--text2); }
.set-kebab { width: 2rem; height: 2rem; border-radius: 0.625rem; display: grid; place-items: center; color: var(--text2); cursor: pointer; transition: color 150ms, background-color 150ms; }
.set-kebab:hover { color: var(--text); background: color-mix(in srgb, var(--text) 8%, transparent); }

/* Choix en boutons groupés (Tout le monde / Personne / Personne sauf…, Légère / Moyenne / Poussée…). */
.set-seg { display: inline-flex; flex-wrap: wrap; gap: 0.125rem; padding: 0.125rem; border-radius: 0.75rem; border: 1px solid var(--border-color); background: var(--bg); }
.set-seg > * { position: relative; height: 1.875rem; padding: 0 0.875rem; display: inline-flex; align-items: center; border-radius: 0.625rem; font-size: 0.8125rem; font-weight: 500; color: var(--text2); white-space: nowrap; cursor: pointer; }
.set-seg > *:hover { color: var(--text); }
.set-seg > .set-seg-on { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.set-seg > *:has(input:focus-visible), .set-seg > button:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }

.set-pill { flex: none; font-size: 0.6875rem; font-weight: 600; padding: 0.125rem 0.5rem; border-radius: 999px; white-space: nowrap; color: var(--primary); background: color-mix(in srgb, var(--primary) 12%, transparent); }
.set-pill-red { color: #ef4444; background: rgb(239 68 68 / 0.12); }
.set-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8125rem; }
</style>
