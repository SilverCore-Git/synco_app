// Moteur de transcription vocale (transcription des appels) : fichiers auto-hébergés.
//
// La CSP de l'app (script-src 'self') interdit d'importer le moteur d'ONNX Runtime depuis jsdelivr, où
// transformers.js et la VAD vont le chercher par défaut. On sert donc depuis notre origine, sous
// /speech-assets/ : lus dans node_modules en dev, copiés dans le build (jamais commités).
//
//   /speech-assets/ort/  : ONNX Runtime de transformers.js (build « asyncify » : WebGPU et CPU), pour Whisper
//   /speech-assets/vad/  : modèle Silero, worklet et ONNX Runtime propre à @ricky0123/vad-web
//
// Les chemins doivent rester ceux de src/services/callTranscript/speechAssets.ts.

import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';

export const SPEECH_ASSETS_DIR = 'speech-assets';

interface Asset { url: string; file: string; type: string }

const VAD = '@ricky0123/vad-web';
const nestedOrt = `node_modules/${VAD}/node_modules/onnxruntime-web/dist`;

const ASSETS: Asset[] = [
    { url: 'ort/ort-wasm-simd-threaded.asyncify.mjs', file: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs', type: 'text/javascript' },
    { url: 'ort/ort-wasm-simd-threaded.asyncify.wasm', file: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', type: 'application/wasm' },
    { url: 'vad/silero_vad_v5.onnx', file: `node_modules/${VAD}/dist/silero_vad_v5.onnx`, type: 'application/octet-stream' },
    { url: 'vad/vad.worklet.bundle.min.js', file: `node_modules/${VAD}/dist/vad.worklet.bundle.min.js`, type: 'text/javascript' },
    { url: 'vad/ort-wasm-simd-threaded.mjs', file: `${nestedOrt}/ort-wasm-simd-threaded.mjs`, type: 'text/javascript' },
    { url: 'vad/ort-wasm-simd-threaded.wasm', file: `${nestedOrt}/ort-wasm-simd-threaded.wasm`, type: 'application/wasm' },
];

export function speechAssetsPlugin(): Plugin {
    let root = process.cwd();
    let isBuild = false;
    const byUrl = () => new Map(ASSETS.map(a => [a.url, a]));
    return {
        name: 'speech-assets',
        configResolved(config) {
            root = config.root;
            isBuild = config.command === 'build';
        },
        configureServer(server) {
            server.middlewares.use(`/${SPEECH_ASSETS_DIR}/`, (req, res, next) => {
                const rel = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\/+/, '');
                // Liste fermée : jamais un chemin libre.
                const asset = byUrl().get(rel);
                const file = asset ? path.join(root, asset.file) : '';
                if (!asset || !fs.existsSync(file)) return next();
                res.setHeader('Content-Type', asset.type);
                res.setHeader('Cache-Control', 'public, max-age=86400');
                fs.createReadStream(file).pipe(res);
            });
        },
        generateBundle() {
            if (!isBuild) return;
            for (const a of ASSETS) {
                const file = path.join(root, a.file);
                if (!fs.existsSync(file)) this.error(`[speech-assets] fichier introuvable : ${a.file}`);
                this.emitFile({ type: 'asset', fileName: `${SPEECH_ASSETS_DIR}/${a.url}`, source: fs.readFileSync(file) });
            }
        },
    };
}
