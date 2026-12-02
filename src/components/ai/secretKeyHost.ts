/**
 * Ouverture de la carte de saisie sécurisée (15 §13.4, PC148), hors de tout composant partagé : la carte est montée
 * dans sa propre racine, au-dessus de l'app, puis démontée. Deux usages :
 *   - `requestSecretKey` : action `*.key.set` d'un plan, exécutée par l'appareil ; rend la clé (ou `null` si l'utilisateur
 *     ferme), que l'exécutant envoie aussitôt à l'API ;
 *   - `openPastedSecretNotice` : une clé a été collée dans le chat ; le message n'est pas parti, la carte l'explique et
 *     propose de la saisir ici, pour un fournisseur que l'utilisateur a le droit de régler.
 */
import { createApp, type App } from 'vue';
import { openedOrg } from '@/assets/var';
import SecretKeyCard from './SecretKeyCard.vue';

let mounted: { app: App; el: HTMLElement; cancel: () => void } | null = null;

function close(): void {
    if (!mounted) return;
    const m = mounted;
    mounted = null;
    m.app.unmount();
    m.el.remove();
}

function open(props: Record<string, unknown>, cancel: () => void): void {
    mounted?.cancel();
    close();
    const el = document.createElement('div');
    document.body.appendChild(el);
    const app = createApp(SecretKeyCard, props);
    mounted = { app, el, cancel };
    app.mount(el);
}

export function requestSecretKey(target: { title: string; detail: string }): Promise<string | null> {
    return new Promise(resolve => {
        let done = false;
        const finish = (key: string | null) => { if (done) return; done = true; close(); resolve(key); };
        open({ mode: 'request', title: target.title, detail: target.detail, onSubmit: (key: string) => finish(key), onClose: () => finish(null) }, () => finish(null));
    });
}

export function openPastedSecretNotice(): void {
    open({ mode: 'pasted', orgId: openedOrg.value?.id ?? '', onClose: close }, () => {});
}
