// App de bureau Linux : WebRTC vient du shim de tauri-plugin-webrtc (WebKitGTK n'en a pas, cf. linux_webrtc.rs).
// Pour envoyer une piste vidéo (caméra, partage d'écran), le shim la lit dans une <video> cachée, muette, posée
// hors de la zone visible (#__tauri_webrtc_media), puis encode chaque image avec WebCodecs. WebKitGTK suspend la
// lecture des vidéos muettes qu'il juge hors zone visible : aucune image n'est jamais encodée et les autres
// participants ne reçoivent rien (vérifié sur WebKitGTK 2.54.3). Ces pistes sont purement vidéo : rendre la
// <video> non muette ne produit aucun son et lève la suspension.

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

/** À appeler au démarrage : sans effet hors du shim (web, macOS, Windows, mobile). */
export function installTauriWebrtcShimFixes(): void
{
    if (!hasTauriWebrtcShim()) return;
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
