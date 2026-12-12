/**
 * HTML → texte d'une page lue par `web_fetch` (recherche web par l'API), portage de `html.rs` du worker : simple
 * balayage des balises, jamais de DOM (aucune ressource chargée, aucun script), jamais l'adresse d'un lien. Le titre
 * est gardé à part ; blocs → saut de ligne ; `script`, `style`, `svg`, `iframe`… ignorés avec leur contenu.
 */

const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'math', 'iframe', 'object', 'head']);
const BLOCK = new Set([
    'p', 'div', 'br', 'li', 'ul', 'ol', 'tr', 'table', 'section', 'article', 'header', 'footer', 'nav', 'aside', 'main',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'hr', 'dd', 'dt', 'dl', 'figcaption', 'form', 'title',
]);

const NAMED: Record<string, string> = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à',
    acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', laquo: '«',
    raquo: '»', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
    copy: '©', euro: '€',
};

// eslint-disable-next-line no-control-regex -- classement voulu des caractères de contrôle
const CONTROL = /^[\u0000-\u001f\u007f-\u009f]$/;

function entity(name: string): string | null {
    if (name.startsWith('#')) {
        const num = name.slice(1);
        const n = /^[xX]/.test(num) ? (/^[xX][0-9A-Fa-f]+$/.test(num) ? parseInt(num.slice(1), 16) : NaN) : (/^\d+$/.test(num) ? parseInt(num, 10) : NaN);
        if (!Number.isFinite(n) || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
        const c = String.fromCodePoint(n);
        return CONTROL.test(c) && c !== '\n' && c !== '\t' ? null : c;
    }
    return NAMED[name] ?? null;
}

export function decodeEntities(s: string): string {
    let out = '';
    let rest = s;
    for (let i = rest.indexOf('&'); i >= 0; i = rest.indexOf('&')) {
        out += rest.slice(0, i);
        const tail = rest.slice(i);
        const semi = tail.indexOf(';', 1);
        const e = semi > 1 && semi - 1 <= 10 ? semi - 1 : -1;
        const c = e > 0 ? entity(tail.slice(1, e + 1)) : null;
        if (c !== null) {
            out += c;
            rest = tail.slice(e + 2);
        } else {
            out += '&';
            rest = tail.slice(1);
        }
    }
    return out + rest;
}

function tagName(inner: string): { name: string; closing: boolean } {
    const closing = inner.startsWith('/');
    const m = /^[A-Za-z0-9]{0,16}/.exec(inner.replace(/^\/+/, ''));
    return { name: (m?.[0] ?? '').toLowerCase(), closing };
}

const INVISIBLE = /^[​-‏‪-‮⁦-⁩]$/;

/** Blancs réduits (sauts de ligne gardés, un seul), contrôles et caractères invisibles retirés, `maxChars` au plus. */
function tidy(raw: string, maxChars: number): string {
    let out = '';
    let count = 0;
    let newlines = 0;
    let space = false;
    for (const c of raw) {
        if (count >= maxChars) break;
        if (c === '\n') {
            newlines++;
            space = false;
            continue;
        }
        if (/^\s$/u.test(c)) {
            space = true;
            continue;
        }
        if (CONTROL.test(c) || INVISIBLE.test(c)) continue;
        if (out) {
            if (newlines > 0) {
                out += '\n';
                count++;
            } else if (space) {
                out += ' ';
                count++;
            }
        }
        newlines = 0;
        space = false;
        out += c;
        count++;
    }
    return out;
}

export interface Page { title?: string; text: string }

export function htmlToText(html: string, maxChars: number): Page {
    let raw = '';
    let title = '';
    let inTitle = false;
    let skip: string | null = null;
    let rest = html;
    const budget = Math.max(maxChars * 4, 4096);
    while (rest && raw.length < budget) {
        const lt = rest.indexOf('<');
        if (lt < 0) {
            if (skip === null) raw += rest;
            break;
        }
        const text = rest.slice(0, lt);
        if (skip === null) {
            if (inTitle) title += text;
            else raw += text;
        }
        const tail = rest.slice(lt);
        if (tail.startsWith('<!--')) {
            const e = tail.indexOf('-->');
            rest = e >= 0 ? tail.slice(e + 3) : '';
            continue;
        }
        const gt = tail.indexOf('>');
        if (gt < 0) break;
        const inner = tail.slice(1, gt);
        rest = tail.slice(gt + 1);
        const { name, closing } = tagName(inner);
        if (skip !== null) {
            if (closing && skip === name) skip = null;
            continue;
        }
        if (name === 'title') {
            inTitle = !closing;
            continue;
        }
        if (!closing && SKIP.has(name) && !inner.trimEnd().endsWith('/')) {
            if (name !== 'head') skip = name;
            continue;
        }
        if (BLOCK.has(name)) raw += '\n';
        else if (name === 'td' || name === 'th') raw += ' ';
    }
    const t = tidy(decodeEntities(title), 200);
    return { ...(t && { title: t }), text: tidy(decodeEntities(raw), maxChars) };
}

/** Texte brut : contrôles retirés (sauf saut de ligne et tabulation), `maxChars` au plus. */
export function plainText(body: string, maxChars: number): string {
    let out = '';
    let n = 0;
    for (const c of body) {
        if (n >= maxChars) break;
        if (CONTROL.test(c) && c !== '\n' && c !== '\t') continue;
        out += c;
        n++;
    }
    return out;
}
