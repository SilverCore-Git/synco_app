import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import useWSocket from '@/composables/useWSocket';
import { isAttentive, setAttentive } from '@/composables/attentionState';

// How long the mobile app can sit in the background before we tell the
// server to show the user as "Absent" (idle). A quick app-switch (checking
// a notification, answering a call) shouldn't flip the status.
const BACKGROUND_IDLE_DELAY_MS = 60_000;

// Web/bureau : sans clavier ni souris depuis ce délai, l'écran n'est plus
// considéré comme regardé (fenêtre laissée au premier plan, poste quitté) et
// les pushes reprennent sur le téléphone.
const INACTIVITY_MS = 5 * 60_000;
const INACTIVITY_CHECK_MS = 30_000;

let started = false;
let backgroundTimer: ReturnType<typeof setTimeout> | null = null;
let wentIdle = false;

const clearBackgroundTimer = () => {
    if (backgroundTimer) {
        clearTimeout(backgroundTimer);
        backgroundTimer = null;
    }
};

// Envoie le « regard » au serveur quand il change (cf. attentionState.ts) ;
// useWSocket le renvoie lui-même à chaque (re)connexion.
const updateAttention = async (value: boolean) => {
    if (!setAttentive(value)) return;
    const socket = await useWSocket();
    socket.value?.emit('presence:attention', isAttentive());
};

// Web et bureau (Tauri) : regardé = onglet visible, fenêtre active et une
// action récente de l'utilisateur.
const watchWebAttention = () => {
    let lastInput = Date.now();
    const evaluate = () => updateAttention(
        document.visibilityState === 'visible'
        && document.hasFocus()
        && Date.now() - lastInput < INACTIVITY_MS,
    );
    const onInput = () => {
        lastInput = Date.now();
        if (!isAttentive()) evaluate();
    };
    for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const) {
        window.addEventListener(type, onInput, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', evaluate);
    window.addEventListener('focus', evaluate);
    window.addEventListener('blur', evaluate);
    setInterval(evaluate, INACTIVITY_CHECK_MS);
    evaluate();
};

// Mobile : regardé = appli au premier plan, tout de suite (pas de délai
// comme pour le statut : un push doit repartir dès qu'on quitte l'appli).
const watchNativeAttention = async () => {
    const { isActive } = await App.getState();
    updateAttention(isActive);
};

// Starts listening for the app going to/returning from the background on
// native platforms (Android/iOS), and for the window being looked at on
// web/Tauri. A no-op if called more than once. The live status is only
// driven on native, and only when the user's manual preference is "online" —
// a manual dnd/idle/offline is never overridden (enforced server-side, see
// synco_api services/presence.ts).
const useAppPresence = () => {
    if (started) return;
    started = true;

    if (!Capacitor.isNativePlatform()) {
        watchWebAttention();
        return;
    }

    void watchNativeAttention();

    App.addListener('appStateChange', async ({ isActive }) => {
        updateAttention(isActive);

        if (isActive) {
            clearBackgroundTimer();
            if (wentIdle) {
                wentIdle = false;
                const socket = await useWSocket();
                socket.value?.emit('presence:foreground');
            }
            return;
        }

        clearBackgroundTimer();
        backgroundTimer = setTimeout(async () => {
            backgroundTimer = null;
            wentIdle = true;
            const socket = await useWSocket();
            socket.value?.emit('presence:background');
        }, BACKGROUND_IDLE_DELAY_MS);
    });
};

export default useAppPresence;
