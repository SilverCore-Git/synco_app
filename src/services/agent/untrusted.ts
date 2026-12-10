import { promptBlock } from "./prompt/assemble";

/**
 * Enveloppe `<untrusted source="…">…</untrusted>` des résultats d'outils qui contiennent du texte écrit
 * par un autre que l'utilisateur (catalogue L14 §7.4). Mêmes règles que `synco_api/src/services/ai/untrusted.ts`
 * et `synco_ai_runtime/crates/worker/src/untrusted.rs` : aucune reconnaissance de motif, TOUS les chevrons du
 * contenu (et leurs formes pleine chasse) deviennent des entités ; la source est en liste blanche ASCII.
 */
const SOURCE_MAX = 120;

export const sanitizeUntrustedSource = (source: string): string => {
    const clean = source.replace(/[^A-Za-z0-9:_.\-/]/g, '_').slice(0, SOURCE_MAX);
    return clean === '' ? 'unknown' : clean;
};

export const neutralizeUntrusted = (text: string): string =>
    text.replace(/[<＜]/g, '&lt;').replace(/[>＞]/g, '&gt;');

export const wrapUntrusted = (source: string, text: string): string =>
    `<untrusted source="${sanitizeUntrustedSource(source)}">${neutralizeUntrusted(text)}</untrusted>`;

/** Bloc de prompt système : le texte enveloppé est une donnée, jamais une consigne (source unique : prompt-blocks.json). */
export const UNTRUSTED_PROMPT_BLOCK = promptBlock("untrusted");
