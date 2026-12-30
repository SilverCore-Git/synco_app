/** Aides de test de l'échange `kx2` : canal dans l'ordre entre deux côtés, et intermédiaire facultatif. */

export const sdpOf = (fp: string, repeat = 1) => 'v=0\r\n' + `m=audio\r\na=fingerprint:sha-256 ${fp}\r\n`.repeat(repeat);

export type Msg = { type: string; [k: string]: any };
interface Agreement<R> { start(): Promise<void>; handle(m: any): Promise<R | null> }

/** Modifie un base64 sans changer sa longueur (premier octet). */
export const flip = (b64: string) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    bytes[0]! ^= 1;
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
};

/**
 * Relie deux échanges. `make` reçoit la fonction d'envoi du côté ; `tamper` voit chaque message et
 * peut le remplacer, le retenir (`[]`) ou en ajouter. Rend le dernier résultat de chaque côté.
 */
export async function runPair<R>(
    make: (side: 'a' | 'b', send: (m: any) => void) => Agreement<R>,
    { order = ['a', 'b'], tamper = (m: Msg) => [m] }: { order?: ('a' | 'b')[]; tamper?: (m: Msg, from: 'a' | 'b') => Msg[] } = {},
) {
    const queue: { to: 'a' | 'b'; m: Msg }[] = [];
    const seen: Msg[] = [];
    const send = (from: 'a' | 'b') => (m: Msg) => {
        seen.push(m);
        for (const out of tamper(m, from)) queue.push({ to: from === 'a' ? 'b' : 'a', m: out });
    };
    const sides = { a: make('a', send('a')), b: make('b', send('b')) };
    const results: { a: R | null; b: R | null } = { a: null, b: null };
    const errors: Error[] = [];
    for (const side of order) await sides[side].start();
    while (queue.length) {
        const { to, m } = queue.shift()!;
        try {
            results[to] = (await sides[to].handle(m)) ?? results[to];
        } catch (e) {
            errors.push(e as Error);
        }
    }
    return { ...results, errors, seen, sides };
}
