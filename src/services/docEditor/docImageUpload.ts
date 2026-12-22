/**
 * Ajout d'images dans un document : collage, glisser-déposer ou entrée « Image » du menu « / ». Chaque image est
 * envoyée comme fichier Synco chiffré (par `upload`, fourni par l'appelant) puis insérée à l'endroit choisi, suivi
 * pendant l'envoi par un repère local (décoration) qui se déplace avec les modifications, les siennes comme celles
 * des autres. Rien n'est inséré dans le document partagé avant la fin de l'envoi.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { DOC_IMAGE_MAX_BYTES, DOC_IMAGE_TYPES, primeDocImage, syncoImageSrc } from '@/composables/useDocImages';

export type ImageUploadError = 'unavailable' | 'format' | 'size' | 'upload';

export interface DocImageUploadOptions {
    /** Envoie le fichier et rend l'identifiant du fichier Synco créé ; `null` : pas d'images dans ce document. */
    upload: ((file: File) => Promise<string>) | null;
    onError: (reason: ImageUploadError, file?: File) => void;
}

declare module '@tiptap/core' {
    interface Storage {
        docImageUpload: { pick: () => void };
    }
}

type Meta = { add: { id: object; pos: number } } | { remove: { id: object } };
export const imageUploadKey = new PluginKey<DecorationSet>('docImageUpload');

function placeholder(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'doc-image-uploading';
    el.setAttribute('contenteditable', 'false');
    el.textContent = "Envoi de l'image…";
    return el;
}

const findPlaceholder = (state: EditorState, id: object): number | null => {
    const found = imageUploadKey.getState(state)?.find(undefined, undefined, (spec) => spec.id === id) ?? [];
    return found.length ? found[0]!.from : null;
};

const imageFiles = (list: FileList | null | undefined): File[] => [...(list ?? [])].filter((f) => f.type.startsWith('image/'));

export async function uploadDocImages(view: EditorView, files: File[], pos: number, opts: DocImageUploadOptions): Promise<void> {
    if (!opts.upload) return opts.onError('unavailable');
    for (const file of files) {
        if (!DOC_IMAGE_TYPES.has(file.type)) { opts.onError('format', file); continue; }
        if (file.size > DOC_IMAGE_MAX_BYTES) { opts.onError('size', file); continue; }
        if (view.isDestroyed) return;
        const id = {};
        view.dispatch(view.state.tr.setMeta(imageUploadKey, { add: { id, pos: Math.min(pos, view.state.doc.content.size) } } satisfies Meta));
        try {
            const fileId = await opts.upload(file);
            if (view.isDestroyed) return;
            primeDocImage(fileId, file);
            const at = findPlaceholder(view.state, id);
            const tr = view.state.tr.setMeta(imageUploadKey, { remove: { id } } satisfies Meta);
            if (at !== null) {
                const alt = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 120);
                tr.insert(at, view.state.schema.nodes.image!.create({ src: syncoImageSrc(fileId), alt }));
                pos = tr.mapping.map(at) ;
            }
            view.dispatch(tr);
        } catch (error) {
            console.error('[Doc] envoi d’image', error);
            if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(imageUploadKey, { remove: { id } } satisfies Meta));
            opts.onError('upload', file);
        }
    }
}

export const DocImageUpload = Extension.create<DocImageUploadOptions>({
    name: 'docImageUpload',
    addOptions: () => ({ upload: null, onError: () => {} }),
    addStorage: () => ({ pick: () => {} }),
    onCreate() {
        this.storage.pick = () => {
            const view = this.editor.view;
            if (!this.options.upload) return this.options.onError('unavailable');
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = [...DOC_IMAGE_TYPES].join(',');
            input.multiple = true;
            input.onchange = () => { void uploadDocImages(view, imageFiles(input.files), view.state.selection.from, this.options); };
            input.click();
        };
    },
    addProseMirrorPlugins() {
        const opts = this.options;
        return [new Plugin<DecorationSet>({
            key: imageUploadKey,
            state: {
                init: () => DecorationSet.empty,
                apply(tr, set) {
                    let next = set.map(tr.mapping, tr.doc);
                    const meta = tr.getMeta(imageUploadKey) as Meta | undefined;
                    if (meta && 'add' in meta) next = next.add(tr.doc, [Decoration.widget(meta.add.pos, placeholder, { id: meta.add.id, side: -1 })]);
                    if (meta && 'remove' in meta) next = next.remove(next.find(undefined, undefined, (spec) => spec.id === meta.remove.id));
                    return next;
                },
            },
            props: {
                decorations: (state) => imageUploadKey.getState(state),
                handlePaste(view, event) {
                    const files = imageFiles(event.clipboardData?.files);
                    if (!view.editable || !files.length) return false;
                    if (view.state.selection.$from.parent.type.spec.code) return false;
                    void uploadDocImages(view, files, view.state.selection.from, opts);
                    return true;
                },
                handleDrop(view, event) {
                    const files = imageFiles(event.dataTransfer?.files);
                    if (!view.editable || !files.length) return false;
                    const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from;
                    event.preventDefault();
                    void uploadDocImages(view, files, at, opts);
                    return true;
                },
            },
        })];
    },
});
