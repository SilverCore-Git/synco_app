/** Adresses des fichiers du moteur vocal, servis par notre origine (vite/speechAssets.ts). Utilisable dans un worker. */
const root = (): string => new URL(`${import.meta.env.BASE_URL}speech-assets/`, self.location.href).href;

/** ONNX Runtime de transformers.js (`env.backends.onnx.wasm.wasmPaths`). */
export const ortWasmPaths = (): { mjs: string; wasm: string } => ({
    mjs: `${root()}ort/ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${root()}ort/ort-wasm-simd-threaded.asyncify.wasm`,
});

/** Dossier du modèle Silero, du worklet et d'ONNX Runtime de la VAD. */
export const vadAssetsPath = (): string => `${root()}vad/`;

/**
 * Règle transformers.js pour qu'il charge ONNX Runtime depuis notre origine : sans cela il l'importe depuis jsdelivr
 * (puis depuis une URL `blob:`), ce que la CSP de l'app interdit.
 */
export function selfHostOnnxRuntime(env: { useWasmCache?: boolean; backends: { onnx: { wasm?: { wasmPaths?: unknown } } } }): void {
    env.useWasmCache = false;
    const wasm = env.backends.onnx.wasm;
    if (wasm) wasm.wasmPaths = ortWasmPaths();
}
