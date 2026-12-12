/**
 * Garde de fuite et provenance des outils web, côté APPAREIL (recherche web par l'API, sans runtime). Portage de
 * `guard.rs` et `precheck` du worker (synco_ai_runtime/crates/worker/src/tools/web/guard.rs, web.rs ;
 * docs/plan/10 §4.4, PC93), rejoué sur les mêmes vecteurs (`vectors/web-guard.json`).
 *
 * Avant tout appel à `POST /ai/web/*`, l'appareil compare la requête (ou le chemin de l'URL) aux textes lus par
 * les outils de la conversation, à leurs jetons rares et aux noms des membres. Rien n'est bloqué ni réécrit : un
 * motif demande à l'utilisateur de confirmer, avec le texte exact qui partirait.
 *
 * Différence assumée avec le worker : les empreintes de passages sont un hachage 53 bits non cryptographique (le
 * texte clair est déjà dans la mémoire de l'appareil ; une collision ne fait que demander une confirmation de trop).
 */

export const G5_MAX = 500_000;
export const NAMES_MAX = 10_000;
const PASSAGE = 5;

export const E2EE_PASSAGE = 'e2ee_passage';
export const E2EE_TOKEN = 'e2ee_token';
export const MEMBER_NAME = 'member_name';
export const GUARD_SATURATED = 'guard_saturated';
export const URL_PROVENANCE = 'url_provenance';
export type LocalGuardReason = typeof E2EE_PASSAGE | typeof E2EE_TOKEN | typeof MEMBER_NAME | typeof GUARD_SATURATED | typeof URL_PROVENANCE;

export interface Word { text: string; start: number; end: number }
export interface Token { value: string; start: number; end: number }
export interface Report { reasons: LocalGuardReason[]; spans: Array<[number, number]> }

const MARK = /\p{Mn}/u;
const ALNUM = /[\p{Alphabetic}\p{N}]/u;

/** Première lettre de la minuscule (comme `char::to_lowercase().next()` du worker). */
const lower = (c: string): string => [...c.toLowerCase()][0] ?? c;

/** Mots de `N(t)` (NFKC, NFD sans marques combinantes, minuscules) avec leurs positions UTF-16 dans `t`. */
export function wordsWithSpans(t: string): Word[] {
    const out: Word[] = [];
    let cur = '';
    let start = 0;
    let end = 0;
    let pos = 0;
    for (const c of t) {
        const width = c.length;
        for (const n of c.normalize('NFKC').normalize('NFD')) {
            if (MARK.test(n)) continue;
            if (ALNUM.test(n)) {
                if (!cur) start = pos;
                cur += lower(n);
                end = pos + width;
            } else if (cur) {
                out.push({ text: cur, start, end });
                cur = '';
            }
        }
        pos += width;
    }
    if (cur) out.push({ text: cur, start, end });
    return out;
}

export const words = (t: string): string[] => wordsWithSpans(t).map((w) => w.text);

// ---------------------------------------------------------------------------
// Jetons rares : e-mails, suites de chiffres, identifiants (UUID, CUID), URL réduites à hôte + chemin
// ---------------------------------------------------------------------------

const isAsciiAlnum = (c: string | undefined): boolean => !!c && /^[A-Za-z0-9]$/.test(c);
const isAsciiAlpha = (c: string | undefined): boolean => !!c && /^[A-Za-z]$/.test(c);
const isDigit = (c: string | undefined): boolean => !!c && c >= '0' && c <= '9';
const emailLocal = (c: string | undefined): boolean => isAsciiAlnum(c) || c === '.' || c === '_' || c === '%' || c === '+' || c === '-';
const emailDomain = (c: string | undefined): boolean => isAsciiAlnum(c) || c === '.' || c === '-';

/** Longueur du plus long préfixe de `d` qui se termine par `.` + au moins 2 lettres. */
function emailDomainLen(d: string): number | null {
    for (let k = d.length; k > 0; k--) {
        let letters = 0;
        while (letters < k && isAsciiAlpha(d[k - 1 - letters])) letters++;
        const dot = k - letters - 1;
        if (letters >= 2 && dot > 0 && d[dot] === '.') return k;
    }
    return null;
}

function emails(t: string, out: Token[]): void {
    let from = 0;
    for (let at = t.indexOf('@'); at >= 0; at = t.indexOf('@', at + 1)) {
        if (at < from) continue;
        let local = 0;
        while (at - 1 - local >= 0 && emailLocal(t[at - 1 - local])) local++;
        let run = 0;
        while (emailDomain(t[at + 1 + run])) run++;
        if (!local) continue;
        const len = emailDomainLen(t.slice(at + 1, at + 1 + run));
        if (len === null) continue;
        const start = at - local;
        const end = at + 1 + len;
        out.push({ value: t.slice(start, end).toLowerCase(), start, end });
        from = end;
    }
}

function digits(t: string, out: Token[]): void {
    let i = 0;
    while (i < t.length) {
        if (!isDigit(t[i]) || (i > 0 && isDigit(t[i - 1]))) {
            i++;
            continue;
        }
        const start = i;
        let value = '';
        let j = i;
        let end = i;
        for (;;) {
            const c = t[j];
            if (isDigit(c)) {
                value += c;
                j++;
                end = j;
            } else if ((c === ' ' || c === '.' || c === '-') && isDigit(t[j + 1])) {
                j++;
            } else {
                break;
            }
        }
        if (value.length >= 6) out.push({ value, start, end });
        i = Math.max(end, start + 1);
    }
}

const isUuid = (s: string): boolean => {
    const parts = s.split('-');
    return parts.length === 5 && parts.every((p, k) => p.length === [8, 4, 4, 4, 12][k] && /^[0-9A-Fa-f]+$/.test(p));
};

function identifiers(t: string, out: Token[]): void {
    const ok = (c: string | undefined) => isAsciiAlnum(c) || c === '-';
    let i = 0;
    while (i < t.length) {
        if (!ok(t[i])) {
            i++;
            continue;
        }
        const start = i;
        while (ok(t[i])) i++;
        const run = t.slice(start, i);
        if (isUuid(run)) {
            out.push({ value: run.toLowerCase(), start, end: i });
            continue;
        }
        let off = start;
        for (const piece of run.split('-')) {
            if (piece.length >= 25 && piece.startsWith('c') && /^[a-z0-9]+$/.test(piece)) out.push({ value: piece, start: off, end: off + piece.length });
            off += piece.length + 1;
        }
    }
}

const URL_TRAIL = new Set(['.', ',', ';', ':', '!', '?', ')', ']', '}', "'", '»', '…']);

/** Longueur d'une URL écrite : jusqu'à un blanc ou `< > " \``, ponctuation finale retirée. */
function urlExtent(rest: string): number {
    const m = /[\s<>"`]/u.exec(rest);
    let head = m ? rest.slice(0, m.index) : rest;
    while (head && URL_TRAIL.has(head[head.length - 1]!)) head = head.slice(0, -1);
    return head.length;
}

/** Positions des URL `http(s)://` écrites dans `t`. */
export function urlsIn(t: string): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    const low = t.toLowerCase();
    let from = 0;
    for (;;) {
        const start = low.indexOf('http', from);
        if (start < 0) break;
        const tail = low.slice(start);
        const scheme = tail.startsWith('https://') ? 8 : tail.startsWith('http://') ? 7 : 0;
        if (!scheme) {
            from = start + 4;
            continue;
        }
        const len = urlExtent(t.slice(start));
        if (len > scheme) out.push([start, start + len]);
        from = start + Math.max(len, 4);
    }
    return out;
}

function urlTokens(t: string, out: Token[]): void {
    for (const [a, b] of urlsIn(t)) {
        try {
            const u = new URL(t.slice(a, b));
            if (!u.hostname) continue;
            out.push({ value: `${u.hostname.toLowerCase()}${u.pathname}`, start: a, end: b });
        } catch {
            /* URL illisible : ignorée */
        }
    }
}

export function rareTokens(t: string): Token[] {
    const out: Token[] = [];
    emails(t, out);
    digits(t, out);
    identifiers(t, out);
    urlTokens(t, out);
    return out;
}

// ---------------------------------------------------------------------------
// Garde
// ---------------------------------------------------------------------------

/** cyrb53 : hachage 53 bits rapide, graine tirée par garde. */
function hash53(s: string, seed: number): number {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < s.length; i++) {
        const ch = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function merge(spans: Array<[number, number]>): Array<[number, number]> {
    const sorted = [...spans].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out: Array<[number, number]> = [];
    for (const [s, e] of sorted) {
        const last = out[out.length - 1];
        if (last && s <= last[1]) last[1] = Math.max(last[1], e);
        else out.push([s, e]);
    }
    return out;
}

export class LocalWebGuard {
    private readonly seed: number;
    private readonly g5 = new Set<number>();
    private readonly rare = new Set<string>();
    private readonly names: string[][] = [];
    private saturatedFlag = false;
    private readonly cap: number;

    constructor(cap: number = G5_MAX, seed?: number) {
        this.cap = cap;
        this.seed = seed ?? (crypto.getRandomValues(new Uint32Array(1))[0]! >>> 0);
    }

    private fp(win: readonly string[]): number {
        return hash53(win.join(' '), this.seed);
    }

    addText(text: string): void {
        const w = words(text);
        for (let i = 0; i + PASSAGE <= w.length; i++) {
            if (this.g5.size >= this.cap) {
                this.saturatedFlag = true;
                break;
            }
            this.g5.add(this.fp(w.slice(i, i + PASSAGE)));
        }
        if (this.g5.size >= this.cap) this.saturatedFlag = true;
        for (const t of rareTokens(text)) this.rare.add(t.value);
    }

    addNames(names: Iterable<string>): void {
        for (const n of names) {
            if (this.names.length >= NAMES_MAX) break;
            const w = words(n);
            const shortSingle = w.length === 1 && [...w[0]!].length < 4;
            if (!w.length || shortSingle || this.names.some((x) => x.length === w.length && x.every((y, k) => y === w[k]))) continue;
            this.names.push(w);
        }
    }

    get saturated(): boolean {
        return this.saturatedFlag;
    }

    forceSaturated(): void {
        this.saturatedFlag = true;
    }

    check(q: string): Report {
        const reasons: LocalGuardReason[] = [];
        const add = (r: LocalGuardReason) => {
            if (!reasons.includes(r)) reasons.push(r);
        };
        const spans: Array<[number, number]> = [];
        const w = wordsWithSpans(q);
        const texts = w.map((x) => x.text);
        for (let i = 0; i + PASSAGE <= texts.length; i++) {
            if (this.g5.has(this.fp(texts.slice(i, i + PASSAGE)))) {
                add(E2EE_PASSAGE);
                spans.push([w[i]!.start, w[i + PASSAGE - 1]!.end]);
            }
        }
        for (const t of rareTokens(q)) {
            if (this.rare.has(t.value)) {
                add(E2EE_TOKEN);
                spans.push([t.start, t.end]);
            }
        }
        for (const name of this.names) {
            const n = name.length;
            for (let i = 0; i + n <= texts.length; i++) {
                if (name.every((x, k) => texts[i + k] === x)) {
                    add(MEMBER_NAME);
                    spans.push([w[i]!.start, w[i + n - 1]!.end]);
                }
            }
        }
        if (this.saturatedFlag) add(GUARD_SATURATED);
        return { reasons, spans: merge(spans) };
    }
}

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

/** Forme canonique (WHATWG, fragment retiré), `http(s)` seulement. */
export function canonical(u: string): string | null {
    try {
        const url = new URL(u.trim());
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        url.hash = '';
        return url.href;
    } catch {
        return null;
    }
}

export const urlsWritten = (t: string): string[] => urlsIn(t).map(([a, b]) => canonical(t.slice(a, b))).filter((x): x is string => !!x);

/** Décodage pourcent tolérant (séquence invalide gardée telle quelle, UTF-8 invalide remplacé). */
function percentDecodeLossy(s: string): string {
    const bytes: number[] = [];
    for (let i = 0; i < s.length; ) {
        if (s[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
            bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
            i += 3;
        } else {
            const cp = s.codePointAt(i)!;
            const ch = String.fromCodePoint(cp);
            bytes.push(...new TextEncoder().encode(ch));
            i += ch.length;
        }
    }
    return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Texte contrôlé d'une URL lue : chemin et requête, décodés. */
export function fetchGuardText(u: URL): string {
    return percentDecodeLossy(u.pathname + u.search);
}

// ---------------------------------------------------------------------------
// Historique de la conversation et décision avant envoi
// ---------------------------------------------------------------------------

export const SEARCH_PER_TURN = 10;
export const SEARCH_PER_CONVERSATION = 50;
export const FETCH_PER_TURN = 20;
export const FETCH_PER_CONVERSATION = 100;

const WEB_SEARCH = 'web_search';
const WEB_FETCH = 'web_fetch';
const isWebTool = (n: string) => n === WEB_SEARCH || n === WEB_FETCH;
/** Résultats sans donnée de l'org (catalogue d'outils). */
const NO_ORG_DATA = new Set(['find_tools']);

/** Étape de la conversation, du plus ancien au plus récent. */
export type HistoryItem =
    | { role: 'user'; text: string }
    | { role: 'tool'; id: string; name: string; result?: unknown; rejected?: boolean };

export interface WebHistory {
    searchUrls: Set<string>;
    userUrls: Set<string>;
    turnSearches: number;
    turnFetches: number;
    convSearches: number;
    convFetches: number;
}

function stringsOf(v: unknown, out: string[], budget: { n: number }): void {
    if (budget.n <= 0) return;
    if (typeof v === 'string') {
        budget.n--;
        out.push(v);
    } else if (Array.isArray(v)) {
        for (const x of v) stringsOf(x, out, budget);
    } else if (v && typeof v === 'object') {
        for (const x of Object.values(v)) stringsOf(x, out, budget);
    }
}

/** Reconstruit l'historique web et alimente la garde avec les résultats d'outils qui portent des données de l'org. */
export function scanHistory(items: readonly HistoryItem[], currentId: string, g: LocalWebGuard): WebHistory {
    const h: WebHistory = { searchUrls: new Set(), userUrls: new Set(), turnSearches: 0, turnFetches: 0, convSearches: 0, convFetches: 0 };
    let lastUser = -1;
    items.forEach((it, i) => {
        if (it.role === 'user') lastUser = i;
    });
    items.forEach((it, i) => {
        if (it.role === 'user') {
            for (const u of urlsWritten(it.text)) h.userUrls.add(u);
            return;
        }
        const inTurn = i > lastUser;
        if (it.id !== currentId && !it.rejected && isWebTool(it.name)) {
            if (it.name === WEB_SEARCH) {
                h.convSearches++;
                if (inTurn) h.turnSearches++;
            } else {
                h.convFetches++;
                if (inTurn) h.turnFetches++;
            }
        }
        if (it.result === undefined) return;
        if (it.name === WEB_SEARCH) {
            const results = (it.result as { results?: unknown })?.results;
            for (const r of Array.isArray(results) ? results : []) {
                const c = typeof (r as { url?: unknown })?.url === 'string' ? canonical((r as { url: string }).url) : null;
                if (c) h.searchUrls.add(c);
            }
        } else if (!isWebTool(it.name) && !NO_ORG_DATA.has(it.name)) {
            const texts: string[] = [];
            stringsOf(it.result, texts, { n: 10_000 });
            for (const t of texts) g.addText(t);
        }
    });
    return h;
}

export type Precheck =
    | { kind: 'send' }
    | { kind: 'confirm'; display: string; reasons: LocalGuardReason[]; spans: Array<[number, number]> }
    | { kind: 'refuse'; code: string };

export interface SearchArgs { query: string; freshness?: 'day' | 'week' | 'month' | 'year'; lang?: string; count?: number }
export interface FetchArgs { url: URL; maxChars: number }

export const DEFAULT_MAX_CHARS = 20_000;
export const MAX_CHARS = 100_000;

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function searchArgs(args: unknown): SearchArgs | null {
    const a = isRec(args) ? args : {};
    const q = a.query;
    if (typeof q !== 'string') return null;
    const n = [...q].length;
    // eslint-disable-next-line no-control-regex -- refus voulu des caractères de contrôle
    if (n < 2 || n > 200 || /[\u0000-\u001f\u007f-\u009f]/.test(q)) return null;
    const out: SearchArgs = { query: q };
    if (a.freshness !== undefined) {
        if (a.freshness !== 'day' && a.freshness !== 'week' && a.freshness !== 'month' && a.freshness !== 'year') return null;
        out.freshness = a.freshness;
    }
    if (a.lang !== undefined) {
        if (typeof a.lang !== 'string' || !/^[A-Za-z]{2}$/.test(a.lang)) return null;
        out.lang = a.lang.toLowerCase();
    }
    if (a.count !== undefined) {
        if (typeof a.count !== 'number' || !Number.isInteger(a.count) || a.count < 1 || a.count > 10) return null;
        out.count = a.count;
    }
    return out;
}

export function fetchArgs(args: unknown): FetchArgs | null {
    const a = isRec(args) ? args : {};
    if (typeof a.url !== 'string' || a.url.length > 2000) return null;
    let url: URL;
    try {
        url = new URL(a.url);
    } catch {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    let maxChars = DEFAULT_MAX_CHARS;
    if (a.maxChars !== undefined) {
        if (typeof a.maxChars !== 'number' || !Number.isInteger(a.maxChars) || a.maxChars < 1000 || a.maxChars > MAX_CHARS) return null;
        maxChars = a.maxChars;
    }
    return { url, maxChars };
}

/** Garde de fuite, provenance et quotas de l'appareil pour l'appel `name(args)` (même ordre que le worker). */
export function precheck(name: string, args: unknown, h: WebHistory, g: LocalWebGuard): Precheck {
    if (name === WEB_SEARCH) {
        const a = searchArgs(args);
        if (!a) return { kind: 'refuse', code: 'web_bad_request' };
        if (h.turnSearches >= SEARCH_PER_TURN || h.convSearches >= SEARCH_PER_CONVERSATION) return { kind: 'refuse', code: 'web_quota' };
        const r = g.check(a.query);
        return r.reasons.length ? { kind: 'confirm', display: a.query, reasons: r.reasons, spans: r.spans } : { kind: 'send' };
    }
    if (name === WEB_FETCH) {
        const a = fetchArgs(args);
        if (!a) return { kind: 'refuse', code: 'web_url_refused' };
        if (h.turnFetches >= FETCH_PER_TURN || h.convFetches >= FETCH_PER_CONVERSATION) return { kind: 'refuse', code: 'web_quota' };
        const display = a.url.href;
        const canon = canonical(display) ?? '';
        const reasons: LocalGuardReason[] = [];
        const spans: Array<[number, number]> = [];
        // Garde sur le chemin et la requête décodés ; passages soulignés seulement si l'URL n'avait rien d'encodé.
        const r = g.check(fetchGuardText(a.url));
        const off = display.indexOf(a.url.pathname);
        if (off >= 0 && !display.includes('%')) for (const [s, e] of r.spans) spans.push([s + off, e + off]);
        reasons.push(...r.reasons.filter((x) => x !== GUARD_SATURATED));
        if (!h.searchUrls.has(canon) && !h.userUrls.has(canon)) reasons.push(URL_PROVENANCE);
        if (r.reasons.includes(GUARD_SATURATED)) reasons.push(GUARD_SATURATED);
        return reasons.length ? { kind: 'confirm', display, reasons, spans } : { kind: 'send' };
    }
    return { kind: 'refuse', code: 'web_unavailable' };
}
