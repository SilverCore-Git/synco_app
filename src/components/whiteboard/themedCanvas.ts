// Fond du tableau aux couleurs du thème de Synco, à l'affichage seulement.
//
// Excalidraw peint `viewBackgroundColor` (blanc par défaut) sur tout son canevas de dessin. Cette valeur est
// dans le fichier : la changer selon le thème la modifierait pour tout le monde (collaboration, export).
// On laisse donc le fichier tranquille et on rend ce blanc transparent sur ce seul canevas : la couleur du
// thème, posée en CSS derrière lui (excalidrawTheme.css), apparaît. Un fond choisi par l'utilisateur autre
// que blanc est peint normalement. L'export en image utilise un autre canevas : il n'est pas touché.

const DEFAULT_BACKGROUND = '#ffffff';
const themed = new WeakSet<CanvasRenderingContext2D>();

/** Remplace, sur ce contexte, le remplissage blanc plein cadre par un effacement. */
export function themeCanvasContext(ctx: CanvasRenderingContext2D): void {
    if (themed.has(ctx)) return;
    themed.add(ctx);

    const fillRect = ctx.fillRect.bind(ctx);
    ctx.fillRect = (x, y, w, h) => {
        if (x === 0 && y === 0 && ctx.fillStyle === DEFAULT_BACKGROUND) {
            // Plein cadre seulement : une forme blanche du dessin reste blanche.
            const { a, b, c, d, e, f } = ctx.getTransform();
            const full = b === 0 && c === 0 && e === 0 && f === 0
                && w * a >= ctx.canvas.width - 1 && h * d >= ctx.canvas.height - 1;
            if (full) return ctx.clearRect(x, y, w, h);
        }
        fillRect(x, y, w, h);
    };

    // La pipette lit les pixels du canevas : sur le fond, elle doit trouver le blanc du fichier, pas du vide.
    const getImageData = ctx.getImageData.bind(ctx);
    ctx.getImageData = (...args: Parameters<typeof getImageData>) => {
        const image = getImageData(...args);
        const px = image.data;
        for (let i = 0; i < px.length; i += 4) {
            const alpha = px[i + 3]! / 255;
            if (alpha === 1) continue;
            for (let k = i; k < i + 3; k++) px[k] = Math.round(px[k]! * alpha + 255 * (1 - alpha));
            px[i + 3] = 255;
        }
        return image;
    };
}

/** Applique le fond du thème au canevas de dessin dès qu'Excalidraw l'insère sous `host`. Renvoie l'arrêt. */
export function followThemedCanvas(host: HTMLElement): () => void {
    const apply = () => {
        const ctx = host.querySelector<HTMLCanvasElement>('canvas.excalidraw__canvas.static')?.getContext('2d');
        if (!ctx || themed.has(ctx)) return;
        themeCanvasContext(ctx);
        // Le premier rendu (scène encore vide, chargée ensuite) vient de peindre le blanc : on l'enlève.
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.restore();
    };
    const observer = new MutationObserver(apply);
    observer.observe(host, { childList: true, subtree: true });
    apply();
    return () => observer.disconnect();
}
