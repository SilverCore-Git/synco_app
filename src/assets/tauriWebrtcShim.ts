// App de bureau Linux : WebRTC vient du shim de tauri-plugin-webrtc (WebKitGTK n'en a pas, cf. linux_webrtc.rs).
// Pour envoyer une piste vidéo (caméra, partage d'écran), le shim la lit dans une <video> cachée, muette, posée
// hors de la zone visible (#__tauri_webrtc_media), puis encode chaque image avec WebCodecs. WebKitGTK suspend la
// lecture des vidéos muettes qu'il juge hors zone visible : aucune image n'est jamais encodée et les autres
// participants ne reçoivent rien (vérifié sur WebKitGTK 2.54.3). Ces pistes sont purement vidéo : rendre la
// <video> non muette ne produit aucun son et lève la suspension.

import { useToast } from '@/composables/useToast';

const HOST_ID = '__tauri_webrtc_media';

/** Vrai quand les classes WebRTC de la page sont celles du shim (prototype marqué par le plugin). */
export function hasTauriWebrtcShim(): boolean
{
    const proto = typeof RTCPeerConnection === 'undefined'
        ? undefined
        : (RTCPeerConnection.prototype as { __tauriShim?: unknown });
    return !!proto?.__tauriShim;
}

function unmute(node: EventTarget | Node): void
{
    if (!(node instanceof HTMLVideoElement) || !node.muted) return;
    node.muted = false;
    node.play().catch(() => {});
}

function watchHost(host: HTMLElement): void
{
    host.querySelectorAll('video').forEach(unmute);
    new MutationObserver((records) =>
    {
        for (const record of records) record.addedNodes.forEach(unmute);
    }).observe(host, { childList: true });
    // Le shim réutilise sa <video> quand la piste change (srcObject réaffecté) : loadstart revient à chaque fois.
    host.addEventListener('loadstart', (event) => event.target && unmute(event.target), true);
}

/**
 * Vrai dès que la piste livre une image, faux après `timeoutMs` sans image. La <video> d'observation est non muette
 * (piste purement vidéo : aucun son) pour que WebKitGTK ne suspende pas sa lecture alors qu'elle est hors champ.
 */
function deliversFrames(track: MediaStreamTrack, timeoutMs: number): Promise<boolean>
{
    return new Promise((resolve) =>
    {
        const video = document.createElement('video');
        video.muted = false;
        video.autoplay = true;
        video.playsInline = true;
        video.setAttribute('aria-hidden', 'true');
        Object.assign(video.style, { position: 'fixed', left: '-4px', top: '-4px', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none' });
        const finish = (ok: boolean) =>
        {
            clearTimeout(timer);
            video.srcObject = null;
            video.remove();
            resolve(ok);
        };
        const timer = setTimeout(() => finish(false), timeoutMs);
        video.addEventListener('loadeddata', () => video.videoWidth > 0 && finish(true));
        video.addEventListener('resize', () => video.videoWidth > 0 && finish(true));
        track.addEventListener('ended', () => finish(true), { once: true });
        document.body.appendChild(video);
        video.srcObject = new MediaStream([track]);
        video.play().catch(() => {});
    });
}

/**
 * App de bureau Linux : WebKitGTK 2.54 ne demande à PipeWire que des DMA-BUF BGRA linéaires. Sur un bureau qui n'en
 * propose pas (GNOME sous Wayland avec une carte NVIDIA, notamment), la capture démarre mais ne livre aucune image,
 * et les autres participants ne voient que du noir. Corrigé dans WebKit (327752@main, attendu dans WebKitGTK 2.56).
 * Après le démarrage d'un partage d'écran, vérifie qu'une image arrive ; sinon arrête le partage et prévient.
 * Sans effet hors du shim (web, macOS, Windows, mobile).
 */
export async function guardScreenShareFrames(track: MediaStreamTrack | undefined, stop: () => unknown): Promise<void>
{
    if (!track || !hasTauriWebrtcShim()) return;
    if (await deliversFrames(track, 4000)) return;
    // Déjà arrêté par l'utilisateur pendant l'attente : rien à faire.
    if (track.readyState === 'ended') return;
    await stop();
    useToast().show(
        "Votre écran n'envoyait aucune image : le partage a été arrêté. C'est une limite de l'app Linux "
        + "avec certains bureaux (GNOME avec une carte NVIDIA, notamment), qui sera levée par une prochaine "
        + 'version de WebKitGTK. En attendant, partagez votre écran depuis Synco dans le navigateur.',
        'warning',
        12000,
    );
}

/**
 * Port 9 à la place du port 0 pour les sections `a=bundle-only` d'une description SDP reçue (RFC 9143 §6 : ce port 0
 * dit « transportée par le BUNDLE », pas « refusée »). Un port 0 sans `a=bundle-only` (média refusé) reste tel quel.
 */
export function acceptBundleOnlySections(sdp: string): string
{
    return sdp
        .split(/(?=^m=)/m)
        .map((section) => /^a=bundle-only\s*$/m.test(section) ? section.replace(/^(m=\S+ )0(?=[ /])/, (_, m: string) => `${m}9`) : section)
        .join('');
}

let bundlePatched = false;

/**
 * Le moteur WebRTC du plugin prend pour refusée une section `a=bundle-only`. Firefox en envoie une pour chaque média
 * ajouté en cours d'appel : la réponse était `a=inactive` et sa caméra ou son écran n'arrivait jamais dans l'app Linux.
 */
function patchRemoteDescription(): void
{
    if (bundlePatched) return;
    bundlePatched = true;
    const proto = RTCPeerConnection.prototype;
    const native = proto.setRemoteDescription;
    proto.setRemoteDescription = function (this: RTCPeerConnection, description: RTCSessionDescriptionInit, ...rest: unknown[])
    {
        const fixed = description?.sdp
            ? { type: description.type, sdp: acceptBundleOnlySections(description.sdp) }
            : description;
        return (native as (...args: unknown[]) => Promise<void>).call(this, fixed, ...rest);
    } as typeof native;
}

/** À appeler au démarrage : sans effet hors du shim (web, macOS, Windows, mobile). */
export function installTauriWebrtcShimFixes(): void
{
    if (!hasTauriWebrtcShim()) return;
    patchRemoteDescription();
    const existing = document.getElementById(HOST_ID);
    if (existing)
    {
        watchHost(existing);
        return;
    }
    // Le conteneur n'est créé qu'au premier envoi vidéo, comme enfant direct de <body> (mediaHost() du shim) :
    // inutile de suivre tout le DOM.
    const parent = document.body ?? document.documentElement;
    const waiting = new MutationObserver(() =>
    {
        const host = document.getElementById(HOST_ID);
        if (!host) return;
        waiting.disconnect();
        watchHost(host);
    });
    waiting.observe(parent, { childList: true });
}
