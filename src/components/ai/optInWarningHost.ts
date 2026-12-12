/**
 * Ouverture de l'avertissement officiel d'une activation personnelle (12 §11.3, relecture I3), hors de tout composant
 * partagé : monté dans sa propre racine au-dessus de l'app, puis démonté. Rend `true` seulement si l'utilisateur a coché
 * « J'ai compris » puis cliqué « Activer ».
 */
import { createApp, type App } from 'vue';
import OptInWarningDialog from './OptInWarningDialog.vue';

let mounted: { app: App; el: HTMLElement; cancel: () => void } | null = null;

function close(): void {
    if (!mounted) return;
    const m = mounted;
    mounted = null;
    m.app.unmount();
    m.el.remove();
}

export function showOptInWarning(feature: 'web_access' | 'autonomous_mode', providerName: string, via: 'runtime' | 'api' | null = null): Promise<boolean> {
    mounted?.cancel();
    close();
    return new Promise(resolve => {
        let done = false;
        const finish = (ok: boolean) => { if (done) return; done = true; close(); resolve(ok); };
        const el = document.createElement('div');
        document.body.appendChild(el);
        const app = createApp(OptInWarningDialog, { feature, providerName, via, onConfirm: () => finish(true), onCancel: () => finish(false) });
        mounted = { app, el, cancel: () => finish(false) };
        app.mount(el);
    });
}
