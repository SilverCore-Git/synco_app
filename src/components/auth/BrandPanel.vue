<template>
    <aside ref="panel" class="brand" :class="{ 'brand--light': theme === 'light' }" aria-hidden="true">
        <canvas ref="canvas" class="brand-field" />
        <SyncoWordmark class="brand-logo" />
    </aside>
</template>

<script setup lang="ts">
/**
 * Moitié gauche de l'écran de connexion : portage de BrandPanel.tsx (synco_kc_theme), la page où le navigateur
 * mène ensuite. Garder les deux identiques : constantes, couleurs (--brand-* de synco.css) et comportement.
 *
 * Un champ de points sur le vert profond, le point du mot-symbole répété. De temps en temps une onde part d'un
 * point au hasard et allume en vert les points qu'elle traverse, puis s'éteint. Les points proches du curseur
 * s'allument et s'en écartent un peu, un déplacement laisse de petites ondes, un clic en lance une grande.
 *
 * Seule différence : le thème est celui de l'application, pas celui du système.
 * Décoratif : masqué aux lecteurs d'écran. Mouvement réduit : pas d'ondes, seul le halo suit la souris.
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import useTheme from '@/composables/useTheme';
import SyncoWordmark from './SyncoWordmark.vue';

const GAP = 30; // écart entre les points, en px CSS
const DOT = 1.4; // rayon au repos
const DOT_LIT = 2.8; // rayon allumé
const SPEED = 0.11; // px/ms
const EVERY_MS = 2600; // une onde spontanée

/** Halo autour du curseur : rayon, poussée maximale (px), suivi (0–1 par image). */
const HALO = 120;
const PUSH = 7;
const FOLLOW = 0.2;
/** Une petite onde tous les TRAIL px parcourus par la souris. */
const TRAIL = 70;

type Rgb = [number, number, number];
type Wave = { x: number; y: number; t0: number; life: number; band: number; power: number };
const ambient = (x: number, y: number, t0: number): Wave => ({ x, y, t0, life: 7000, band: 46, power: 1 });
const trail = (x: number, y: number, t0: number): Wave => ({ x, y, t0, life: 1800, band: 26, power: 0.7 });
const burst = (x: number, y: number, t0: number): Wave => ({ x, y, t0, life: 5000, band: 60, power: 1 });

const { resolvedTheme: theme } = useTheme();
const panel = ref<HTMLElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
let stop: (() => void) | undefined;

function hexToRgb(value: string): Rgb | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (!m) return null;
    const n = parseInt(m[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

onMounted(() => {
    const root = panel.value;
    const cv = canvas.value;
    const ctx = cv?.getContext('2d');
    if (!root || !cv || !ctx) return;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let waves: Wave[] = [];
    let lastSpawn = -Infinity;
    let raf = 0;

    // Couleurs des points : --brand-field et --brand-field-lit, relues au changement de thème.
    let quiet: Rgb = [15, 77, 53];
    let lit: Rgb = [29, 215, 150];
    const readColors = () => {
        const css = getComputedStyle(root);
        quiet = hexToRgb(css.getPropertyValue('--brand-field')) ?? quiet;
        lit = hexToRgb(css.getPropertyValue('--brand-field-lit')) ?? lit;
    };
    readColors();

    // Curseur : position visée, position suivie (lissée), présence (0–1, s'estompe en sortant).
    const mouse = { x: 0, y: 0, sx: 0, sy: 0, on: false, presence: 0, lastTrailX: 0, lastTrailY: 0 };

    const draw = (now: number) => {
        ctx.clearRect(0, 0, w, h);
        const ox = ((w % GAP) + GAP) / 2;
        const oy = ((h % GAP) + GAP) / 2;
        for (let y = oy; y < h; y += GAP) {
            for (let x = ox; x < w; x += GAP) {
                // Intensité : la plus forte des ondes qui passent sur ce point.
                let k = 0;
                for (const wv of waves) {
                    const age = now - wv.t0;
                    const d = Math.abs(Math.hypot(x - wv.x, y - wv.y) - age * SPEED);
                    if (d < wv.band) k = Math.max(k, (1 - d / wv.band) * (1 - age / wv.life) * wv.power);
                }

                // Halo : allume et écarte les points autour du curseur.
                let px = x;
                let py = y;
                if (mouse.presence > 0) {
                    const dx = x - mouse.sx;
                    const dy = y - mouse.sy;
                    const d = Math.hypot(dx, dy);
                    if (d < HALO) {
                        const f = (1 - d / HALO) ** 2 * mouse.presence;
                        k = Math.max(k, f);
                        if (d > 0.01) {
                            px += (dx / d) * PUSH * f;
                            py += (dy / d) * PUSH * f;
                        }
                    }
                }

                const c = (i: 0 | 1 | 2) => Math.round(quiet[i] + (lit[i] - quiet[i]) * k);
                ctx.fillStyle = `rgb(${c(0)}, ${c(1)}, ${c(2)})`;
                ctx.beginPath();
                ctx.arc(px, py, DOT + (DOT_LIT - DOT) * k, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    };

    const resize = () => {
        const dpr = window.devicePixelRatio || 1;
        w = cv.clientWidth;
        h = cv.clientHeight;
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (reduce) draw(0);
    };

    const frame = (now: number) => {
        if (now - lastSpawn > EVERY_MS) {
            lastSpawn = now;
            waves.push(ambient(Math.random() * w, Math.random() * h, now));
        }
        waves = waves.filter((wv) => now - wv.t0 < wv.life);

        mouse.sx += (mouse.x - mouse.sx) * FOLLOW;
        mouse.sy += (mouse.y - mouse.sy) * FOLLOW;
        mouse.presence += ((mouse.on ? 1 : 0) - mouse.presence) * 0.08;

        draw(now);
        raf = requestAnimationFrame(frame);
    };

    const local = (e: PointerEvent) => {
        const r = cv.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const onMove = (e: PointerEvent) => {
        const p = local(e);
        if (!mouse.on) {
            // Entrée : le halo part de là, pas du dernier point de sortie.
            mouse.sx = mouse.lastTrailX = p.x;
            mouse.sy = mouse.lastTrailY = p.y;
        }
        mouse.x = p.x;
        mouse.y = p.y;
        mouse.on = true;
        if (reduce) {
            mouse.sx = p.x;
            mouse.sy = p.y;
            mouse.presence = 1;
            draw(0);
            return;
        }
        if (Math.hypot(p.x - mouse.lastTrailX, p.y - mouse.lastTrailY) > TRAIL) {
            mouse.lastTrailX = p.x;
            mouse.lastTrailY = p.y;
            waves.push(trail(p.x, p.y, performance.now()));
        }
    };

    const onLeave = () => {
        mouse.on = false;
        if (reduce) {
            mouse.presence = 0;
            draw(0);
        }
    };

    const onDown = (e: PointerEvent) => {
        if (reduce) return;
        const p = local(e);
        waves.push(burst(p.x, p.y, performance.now()));
    };

    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('pointerdown', onDown);
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    resize();
    if (!reduce) raf = requestAnimationFrame(frame);
    // `post` : la classe du thème est déjà posée quand les couleurs sont relues.
    const unwatch = watch(theme, () => {
        readColors();
        if (reduce) draw(0);
    }, { flush: 'post' });

    stop = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        unwatch();
        root.removeEventListener('pointermove', onMove);
        root.removeEventListener('pointerleave', onLeave);
        root.removeEventListener('pointerdown', onDown);
    };
});

onBeforeUnmount(() => stop?.());
</script>

<style scoped>
.brand {
    --brand-bg: #062d1f;
    --brand-ink: #eafff5;
    --brand-dot: #1dd796;
    --brand-field: #0f4d35;
    --brand-field-lit: #1dd796;
    position: relative; overflow: hidden; background: var(--brand-bg);
}
.brand--light {
    --brand-bg: #e1ede6;
    --brand-ink: #0f1b15;
    --brand-dot: #16ac77;
    --brand-field: #b4cec0;
    --brand-field-lit: #0b7a53;
}
.brand-field { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.brand-logo { position: relative; display: block; height: 2rem; width: auto; margin: 2.5rem 3rem; color: var(--brand-ink); }
.brand-logo :deep(.wordmark-dot) { fill: var(--brand-dot); }
</style>
