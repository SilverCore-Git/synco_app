/**
 * Transports du protocole (protocol.ts) : évènements Tauri ciblés entre fenêtres de l'app de bureau, postMessage entre
 * fenêtres du navigateur de même origine. Chaque côté vérifie d'où vient un message (libellé de fenêtre Tauri, ou
 * `source` + `origin` du navigateur) et le relit défensivement.
 */
import { EV_TO_MAIN, EV_TO_POPUP, MAIN_LABEL, WB_CHANNEL, readToMain, type ToMain, type ToPopup, type WbPort } from './protocol';

type Envelope<T> = { channel: typeof WB_CHANNEL; msg: T };
const isEnvelope = (v: unknown): v is Envelope<unknown> =>
    typeof v === 'object' && v !== null && (v as { channel?: unknown }).channel === WB_CHANNEL;

// --- navigateur -----------------------------------------------------------------------------------------------------

/** Côté principal : la fenêtre ouverte par window.open. */
export function mainPortBrowser(popup: Window): WbPort<ToMain, ToPopup> {
    return {
        send(msg) {
            if (!popup.closed) popup.postMessage({ channel: WB_CHANNEL, msg } satisfies Envelope<ToPopup>, location.origin);
        },
        listen(cb) {
            const h = (e: MessageEvent) => {
                if (e.source !== popup || e.origin !== location.origin || !isEnvelope(e.data)) return;
                const msg = readToMain(e.data.msg);
                if (msg) cb(msg);
            };
            window.addEventListener('message', h);
            return () => window.removeEventListener('message', h);
        },
    };
}

/** Côté fenêtre détachée : `window.opener`, de même origine. */
export function popupPortBrowser(opener: Window): WbPort<ToPopup, ToMain> {
    return {
        send(msg) {
            if (!opener.closed) opener.postMessage({ channel: WB_CHANNEL, msg } satisfies Envelope<ToMain>, location.origin);
        },
        listen(cb) {
            const h = (e: MessageEvent) => {
                if (e.source !== opener || e.origin !== location.origin || !isEnvelope(e.data)) return;
                cb(e.data.msg as ToPopup);
            };
            window.addEventListener('message', h);
            return () => window.removeEventListener('message', h);
        },
    };
}

// --- Tauri ----------------------------------------------------------------------------------------------------------

type TauriEnvelope = { label: string; msg: unknown };

/** Côté principal : évènements de la fenêtre `label` seulement. L'écoute est en place quand la promesse se résout. */
export async function mainPortTauri(label: string): Promise<WbPort<ToMain, ToPopup> & { close(): void }> {
    const { emitTo } = await import('@tauri-apps/api/event');
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const listeners = new Set<(m: ToMain) => void>();
    const unlisten = await getCurrentWebviewWindow().listen<TauriEnvelope>(EV_TO_MAIN, ({ payload }) => {
        if (payload?.label !== label) return;
        const msg = readToMain(payload.msg);
        if (msg) for (const l of listeners) l(msg);
    });
    return {
        send(msg) { void emitTo(label, EV_TO_POPUP, msg).catch(() => undefined); },
        listen(cb) { listeners.add(cb); return () => listeners.delete(cb); },
        close() { unlisten(); listeners.clear(); },
    };
}

/** Côté fenêtre détachée Tauri. */
export async function popupPortTauri(): Promise<WbPort<ToPopup, ToMain>> {
    const { emitTo } = await import('@tauri-apps/api/event');
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const me = getCurrentWebviewWindow();
    const listeners = new Set<(m: ToPopup) => void>();
    await me.listen<ToPopup>(EV_TO_POPUP, ({ payload }) => { for (const l of listeners) l(payload); });
    return {
        send(msg) { void emitTo(MAIN_LABEL, EV_TO_MAIN, { label: me.label, msg } satisfies TauriEnvelope).catch(() => undefined); },
        listen(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    };
}
