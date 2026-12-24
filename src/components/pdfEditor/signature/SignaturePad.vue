<template>
    <div class="sig-pad relative w-full select-none">
        <canvas
            ref="canvas"
            class="block w-full h-full touch-none cursor-crosshair rounded-lg"
            role="img"
            aria-label="Zone de dessin de la signature"
            @pointerdown="onDown"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="onUp"
            @pointerleave="onUp"
        />
        <div class="sig-pad-line pointer-events-none absolute left-6 right-6 bottom-8" aria-hidden="true" />
        <p v-if="empty" class="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-(--text2)">
            Signez ici avec la souris, le doigt ou un stylet
        </p>
        <button
            v-if="!empty"
            type="button"
            class="absolute top-2 right-2 h-7 px-2.5 rounded-md text-xs text-(--text2) hover:text-(--text) sig-pad-clear"
            @click="clear"
        >
            Effacer
        </button>
    </div>
</template>

<script setup lang="ts">
/**
 * Pad de signature : tracé lissé (courbes entre les milieux des points), épaisseur légèrement
 * variable avec la vitesse. Rien ne quitte la mémoire : `toPng()` rend un PNG transparent recadré,
 * posé tel quel dans la zone de signature du PDF.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';

const INK = '#1b2a5e';
const MIN_WIDTH = 1.4;
const MAX_WIDTH = 3.2;
/** Résolution du PNG : nette une fois imprimée. */
const EXPORT_SCALE = 3;

type Point = { x: number; y: number; t: number };

const canvas = ref<HTMLCanvasElement | null>(null);
const empty = ref(true);
const emit = defineEmits<{ change: [empty: boolean] }>();

let strokes: Point[][] = [];
let current: Point[] | null = null;
let resizeObserver: ResizeObserver | null = null;

function context(): CanvasRenderingContext2D | null {
    return canvas.value?.getContext('2d') ?? null;
}

function fit(): void {
    const el = canvas.value;
    if (!el) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.round(el.clientWidth * ratio);
    el.height = Math.round(el.clientHeight * ratio);
    redraw();
}

const widthAt = (a: Point, b: Point) => {
    const speed = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.t - a.t);
    return Math.max(MIN_WIDTH, MAX_WIDTH - speed * 1.2);
};

function drawStroke(ctx: CanvasRenderingContext2D, points: Point[], scale: number, dx = 0, dy = 0): void {
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const X = (p: Point) => (p.x - dx) * scale;
    const Y = (p: Point) => (p.y - dy) * scale;
    if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(X(points[0]!), Y(points[0]!), (MAX_WIDTH / 2) * scale, 0, Math.PI * 2);
        ctx.fill();
        return;
    }
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const before = points[i - 2] ?? a;
        ctx.lineWidth = widthAt(a, b) * scale;
        ctx.beginPath();
        ctx.moveTo((X(before) + X(a)) / 2, (Y(before) + Y(a)) / 2);
        ctx.quadraticCurveTo(X(a), Y(a), (X(a) + X(b)) / 2, (Y(a) + Y(b)) / 2);
        ctx.stroke();
    }
}

function redraw(): void {
    const el = canvas.value;
    const ctx = context();
    if (!el || !ctx) return;
    ctx.clearRect(0, 0, el.width, el.height);
    const ratio = el.width / Math.max(1, el.clientWidth);
    for (const stroke of strokes) drawStroke(ctx, stroke, ratio);
    if (current) drawStroke(ctx, current, ratio);
}

function pointOf(e: PointerEvent): Point {
    const rect = canvas.value!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, t: e.timeStamp };
}

function onDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    canvas.value?.setPointerCapture(e.pointerId);
    current = [pointOf(e)];
    redraw();
}

function onMove(e: PointerEvent): void {
    if (!current) return;
    for (const ev of e.getCoalescedEvents?.() ?? [e]) current.push(pointOf(ev));
    redraw();
}

function onUp(): void {
    if (!current) return;
    strokes.push(current);
    current = null;
    if (empty.value) {
        empty.value = false;
        emit('change', false);
    }
    redraw();
}

function clear(): void {
    strokes = [];
    current = null;
    empty.value = true;
    emit('change', true);
    redraw();
}

/** PNG transparent recadré sur le tracé, avec une marge ; `null` sans tracé. */
async function toPng(): Promise<Uint8Array | null> {
    const points = strokes.flat();
    if (!points.length) return null;
    const pad = MAX_WIDTH * 2;
    const minX = Math.min(...points.map((p) => p.x)) - pad;
    const minY = Math.min(...points.map((p) => p.y)) - pad;
    const maxX = Math.max(...points.map((p) => p.x)) + pad;
    const maxY = Math.max(...points.map((p) => p.y)) + pad;
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.ceil((maxX - minX) * EXPORT_SCALE));
    out.height = Math.max(1, Math.ceil((maxY - minY) * EXPORT_SCALE));
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    for (const stroke of strokes) drawStroke(ctx, stroke, EXPORT_SCALE, minX, minY);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

onMounted(() => {
    fit();
    resizeObserver = new ResizeObserver(fit);
    if (canvas.value) resizeObserver.observe(canvas.value);
});
onBeforeUnmount(() => resizeObserver?.disconnect());

defineExpose({ clear, toPng, isEmpty: () => empty.value });
</script>

<style scoped>
.sig-pad {
    height: 11rem;
    border-radius: 0.5rem;
    background: #ffffff;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 14%, transparent);
}
.sig-pad-line {
    height: 1px;
    background: color-mix(in srgb, #1b2a5e 25%, transparent);
}
.sig-pad-clear {
    background: color-mix(in srgb, #ffffff 85%, transparent);
}
.sig-pad-clear:hover { background: #f1f3f5; }
</style>
