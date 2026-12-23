/** Un seul message vocal joue à la fois dans toute l'app : démarrer un lecteur met les autres en pause. */
let current: HTMLAudioElement | null = null;

export function claimVoicePlayback(el: HTMLAudioElement): void {
    if (current && current !== el) current.pause();
    current = el;
}

export function releaseVoicePlayback(el: HTMLAudioElement): void {
    if (current === el) {
        el.pause();
        current = null;
    }
}
