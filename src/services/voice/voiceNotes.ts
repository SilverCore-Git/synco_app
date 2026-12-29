/**
 * Envoi et lecture des messages vocaux (spéc synco_messages_vocaux §2 et §4).
 *
 * Envoi : `createVoiceFile` fait du vocal enregistré un `File` ordinaire (audio + bourrage, nom aléatoire) et retient pour
 * lui les réglages d'envoi ; `uploadFile` les applique (type neutre annoncé au serveur, `voice` dans le manifeste chiffré).
 * Les composers n'ont donc qu'à envoyer ce fichier comme n'importe quelle pièce jointe.
 *
 * Lecture : `readVoiceMeta` ouvre le manifeste chiffré (sans télécharger l'audio) pour savoir si une pièce jointe est un
 * vocal ; `voiceMediaCache` télécharge, déchiffre et coupe le bourrage.
 */
import { fetchDecryptedFile, fetchFileMetadata, fileKekOf } from '@/assets/utils/downloadFile';
import { openChunkedFileKey } from '@/assets/utils/chunkedCrypto';
import { isFileKeyV3 } from '@/assets/utils/fileKeyV3';
import { createMediaCache } from '@/assets/utils/mediaCache';
import { detectMediaMime, getMediaKind } from '@/assets/utils/mediaTypes';
import { MediaPreviewError } from '@/assets/utils/mediaPreview';
import type { UploadOptions } from '@/services/transfers/chunkedUpload';
import { VOICE_DECLARED_MIME, padAudio, parseVoiceMeta, randomVoiceFileName, type VoiceMeta } from './voiceFormat';
import type { RecordedVoice } from './voiceRecorder';

/** Libellé du vocal dans le panneau des transferts (le nom du fichier est aléatoire). */
export const VOICE_TRANSFER_LABEL = 'Message vocal';

const pendingVoiceUploads = new WeakMap<File, UploadOptions>();

/** Le vocal enregistré, prêt à être envoyé comme pièce jointe. */
export async function createVoiceFile(recorded: RecordedVoice): Promise<File> {
    const audio = new Uint8Array(await recorded.blob.arrayBuffer());
    const file = new File([padAudio(audio)], randomVoiceFileName(), { type: recorded.mime });
    pendingVoiceUploads.set(file, {
        declaredMime: VOICE_DECLARED_MIME,
        manifestExtra: { voice: { durationMs: recorded.durationMs, peaks: recorded.peaks, audioBytes: audio.byteLength } },
    });
    return file;
}

/** Réglages d'envoi d'un fichier créé par `createVoiceFile`, sinon undefined. */
export const voiceUploadOptions = (file: File): UploadOptions | undefined => pendingVoiceUploads.get(file);

const metaCache = new Map<string, Promise<VoiceMeta | null>>();

/**
 * `voice` du manifeste chiffré d'une pièce jointe, ou null si ce n'est pas un vocal. Gardé par fichier : une erreur
 * (réseau, clé indisponible) n'est pas gardée, pour qu'un nouvel affichage réessaie.
 */
export function readVoiceMeta(fileId: string): Promise<VoiceMeta | null> {
    let pending = metaCache.get(fileId);
    if (!pending) {
        pending = (async () => {
            const metadata = await fetchFileMetadata(fileId);
            if (!isFileKeyV3(metadata.encryptedFileKey)) return null;
            const { manifest } = await openChunkedFileKey(metadata.encryptedFileKey, await fileKekOf(metadata), metadata.originalName);
            return parseVoiceMeta(manifest?.voice);
        })();
        pending.catch(() => metaCache.delete(fileId));
        metaCache.set(fileId, pending);
    }
    return pending;
}

/** Candidat à l'affichage en vocal : seul un fichier au type neutre peut en être un. */
export const mayBeVoiceNote = (file: { mimeType?: string | null }) => (file.mimeType ?? '').toLowerCase() === VOICE_DECLARED_MIME;

const loadVoiceBlob = async (fileId: string): Promise<Blob> => {
    const voice = await readVoiceMeta(fileId);
    if (!voice) throw new MediaPreviewError("Ce fichier n'est pas un message vocal");
    const { buffer } = await fetchDecryptedFile(fileId);
    const audio = new Uint8Array(buffer, 0, Math.min(voice.audioBytes, buffer.byteLength));
    // Le format réel vient des octets ; on n'accepte que de l'audio de la liste blanche (mediaTypes.ts).
    const mime = detectMediaMime(audio.subarray(0, 16), 'audio/webm');
    if (!mime || getMediaKind(mime) !== 'audio') throw new MediaPreviewError('Format audio non reconnu');
    return new Blob([audio], { type: mime });
};

export const voiceMediaCache = createMediaCache({ load: loadVoiceBlob });
