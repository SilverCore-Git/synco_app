/**
 * Document Yjs initial d'un fichier Markdown, identique chez tous les clients.
 *
 * Deux clients qui ouvrent le même fichier sans se voir encore construisent chacun leur document ; s'ils le
 * faisaient avec leur propre identifiant Yjs, la fusion dupliquerait tout le texte. Le document initial est donc
 * écrit sous un identifiant de client tiré du contenu (SHA-256 du Markdown) : même fichier, mêmes opérations
 * Yjs octet pour octet, que Yjs reconnaît comme déjà connues. Un fichier différent donne un autre identifiant.
 */
import * as Y from 'yjs';
import { prosemirrorToYXmlFragment, yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap';
import type { JSONContent } from '@tiptap/core';
import { DOC_FRAGMENT, docTools } from './docSchema';
import { markdownToDocJSON, docJSONToMarkdown } from './docMarkdown';

const SEED_LABEL = 'synco-doc-seed-v1|';

/** Identifiant de client Yjs (entier non signé de 32 bits) tiré du contenu. */
export async function seedClientId(markdown: string): Promise<number> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(SEED_LABEL + markdown)));
    return new DataView(digest.buffer).getUint32(0, false);
}

/** Mise à jour Yjs qui contient le document initial de ce Markdown. */
export async function seedUpdate(markdown: string): Promise<Uint8Array> {
    const { schema } = docTools();
    const node = schema.nodeFromJSON(markdownToDocJSON(markdown));
    node.check();
    const seed = new Y.Doc({ gc: false });
    seed.clientID = await seedClientId(markdown);
    prosemirrorToYXmlFragment(node, seed.getXmlFragment(DOC_FRAGMENT));
    const update = Y.encodeStateAsUpdate(seed);
    seed.destroy();
    return update;
}

/** Markdown du document Yjs (ce qui est enregistré dans le fichier). */
export function yDocToMarkdown(doc: Y.Doc): string {
    return docJSONToMarkdown(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(DOC_FRAGMENT)) as JSONContent);
}
