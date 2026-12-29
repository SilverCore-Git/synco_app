<template>
    <!-- Calque d'une page (coordonnées de la page) : ne capte rien, les outils restent dessous utilisables. -->
    <div ref="layer" class="pdf-cursors absolute inset-0 pointer-events-none" aria-hidden="true">
        <div
            v-for="c in here"
            :key="c.socketId"
            class="pdf-cursor"
            :style="{ '--x': c.x, '--y': c.y, '--cursor-color': c.color }"
        >
            <svg width="16" height="20" viewBox="0 0 16 20" class="block">
                <path d="M1 1 L1 16 L5 12 L8 19 L11 18 L8 11 L14 11 Z" fill="var(--cursor-color)" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" />
            </svg>
            <span class="pdf-cursor-name">{{ c.name }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { usePdfPresence } from './pdfPresence';

const props = defineProps<{ pageIndex: number }>();

const presence = usePdfPresence();
const layer = ref<HTMLElement | null>(null);

/** Curseurs des autres sur cette page. */
const here = computed(() => {
    if (!presence) return [];
    const out: { socketId: string; x: number; y: number; name: string; color: string }[] = [];
    for (const [socketId, cur] of presence.cursors.value) {
        if (!cur || cur.pg !== props.pageIndex) continue;
        const peer = presence.peers.value.get(socketId);
        if (!peer) continue;
        out.push({ socketId, x: cur.x, y: cur.y, name: presence.displayName(peer.userId), color: presence.colorOf(peer.userId) });
    }
    return out;
});

// Notre curseur : écouté sur la page qui porte ce calque (sans rien intercepter), en position relative.
let surface: HTMLElement | null = null;
const onMove = (e: PointerEvent) => {
    const el = layer.value;
    if (!el || !presence || e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    presence.setCursor({ pg: props.pageIndex, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
};
const onLeave = () => presence?.setCursor(null);

onMounted(() => {
    surface = layer.value?.parentElement ?? null;
    if (!presence || !surface) return;
    surface.addEventListener('pointermove', onMove, { passive: true });
    surface.addEventListener('pointerleave', onLeave, { passive: true });
});
onBeforeUnmount(() => {
    surface?.removeEventListener('pointermove', onMove);
    surface?.removeEventListener('pointerleave', onLeave);
});
</script>

<style scoped>
.pdf-cursors { z-index: 30; overflow: visible; container-type: size; }
/* Déplacé par transform (calque composité) et sans filter : sous WebKitGTK (appli desktop Linux),
   un élément filtré déplacé par left/top laisse des traînées, l'ancienne position n'étant pas repeinte. */
.pdf-cursor {
    position: absolute;
    left: 0;
    top: 0;
    display: flex;
    align-items: flex-start;
    gap: 2px;
    transform: translate3d(calc(var(--x) * 100cqw), calc(var(--y) * 100cqh), 0);
    will-change: transform;
    transition: transform 0.08s linear;
}
.pdf-cursor-name {
    margin-top: 14px;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--cursor-color);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
    .pdf-cursor { transition: none; }
}
</style>
