// Avatar par défaut généré localement, en initiales sur fond de couleur. Les
// 57 appels directs à ui-avatars.com envoyaient le nom complet de chaque
// membre/webhook affiché, avec l'IP et l'empreinte navigateur de
// l'utilisateur, à ce service tiers à chaque affichage d'une liste de
// membres — fuite passive de métadonnées (annuaire des organisations
// clientes) vers un sous-traitant non déclaré (audit FX8).
const cache = new Map<string, string>();
const colorCache = new Map<string, string>();

// Contraste WCAG AA minimal entre le fond et les initiales blanches.
const MIN_CONTRAST = 4.5;

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    s /= 100; l /= 100;
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
}

function contrastWithWhite([r, g, b]: [number, number, number]): number {
    const lin = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    return 1.05 / (lum + 0.05);
}

/**
 * Couleur de fond déterministe calculée à partir du nom affiché (« Prénom Nom »).
 * Même nom → même couleur sur tous les écrans et tous les postes. La teinte
 * vient d'un hachage FNV-1a du nom normalisé ; la luminosité est abaissée
 * jusqu'à garantir un contraste ≥ 4.5:1 avec le texte blanc des initiales.
 */
export function avatarColor(name: string | null | undefined): string {
    const key = (name ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
    const hit = colorCache.get(key);
    if (hit) return hit;

    let h = 0x811c9dc5;
    for (const ch of key) {
        h ^= ch.codePointAt(0)!;
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    const hue = h % 360;
    const sat = 55 + ((h >>> 9) % 20);   // 55–74 %
    let light = 48;
    let rgb = hslToRgb(hue, sat, light);
    while (contrastWithWhite(rgb) < MIN_CONTRAST && light > 15) {
        light -= 1;
        rgb = hslToRgb(hue, sat, light);
    }
    const hex = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
    colorCache.set(key, hex);
    return hex;
}

export function defaultAvatar(name: string | null | undefined, bg?: string): string {
    const label = (name ?? '?').trim();
    const fill = bg ?? avatarColor(label);
    const key = `${label}|${fill}`;
    const hit = cache.get(key);
    if (hit) return hit;

    const initials = label.split(/\s+/).filter(Boolean).slice(0, 2)
        .map((w) => [...w][0]!.toUpperCase()).join('') || '?';
    // Échappé : un nom contenant & < > " ' ne doit jamais casser le SVG
    // (ou pire, y injecter du balisage — même si un <img> n'exécute rien).
    const esc = initials.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">`
        + `<rect width="64" height="64" fill="${fill}"/>`
        + `<text x="50%" y="50%" dy=".35em" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#fff">${esc}</text></svg>`;
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    cache.set(key, url);
    return url;
}
