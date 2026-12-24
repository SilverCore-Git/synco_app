import { describe, expect, test } from "bun:test";
import { boardFrames, boardStats, dataUrlBytes, type BoardElementLike } from "./boardStats";

const el = (over: Partial<BoardElementLike> & { id: string; type: string }): BoardElementLike =>
    ({ x: 0, y: 0, width: 10, height: 10, ...over });

describe("boardFrames", () => {
    test("ordre de lecture, noms par défaut, éléments contenus, supprimés ignorés", () => {
        const frames = boardFrames([
            el({ id: "b", type: "frame", x: 500, y: 0, width: 300, height: 200, name: "Fin" }),
            el({ id: "a", type: "frame", x: 0, y: 20, width: 300, height: 200, name: null }),
            el({ id: "c", type: "magicframe", x: 0, y: 600, width: 300, height: 200 }),
            el({ id: "x", type: "frame", x: 0, y: 900, isDeleted: true }),
            el({ id: "r1", type: "rectangle", frameId: "a" }),
            el({ id: "r2", type: "text", frameId: "a", text: "hi" }),
            el({ id: "r3", type: "ellipse", frameId: "a", isDeleted: true }),
        ]);
        expect(frames).toEqual([
            { id: "a", name: "Cadre 1", named: false, children: 2 },
            { id: "b", name: "Fin", named: true, children: 0 },
            { id: "c", name: "Cadre 3", named: false, children: 0 },
        ]);
    });
});

describe("boardStats", () => {
    test("compte par type, mots, étendue et poids des images (une fois par fichier)", () => {
        const stats = boardStats([
            el({ id: "1", type: "rectangle" }),
            el({ id: "2", type: "diamond", x: 100, y: 50 }),
            el({ id: "3", type: "arrow", x: 20, y: 20, width: -30, height: 5 }),
            el({ id: "4", type: "text", text: "Bonjour le monde — 2026" }),
            el({ id: "5", type: "image", fileId: "f" }),
            el({ id: "6", type: "image", fileId: "f" }),
            el({ id: "7", type: "frame", width: 200, height: 100 }),
            el({ id: "8", type: "freedraw", isDeleted: true }),
        ], { f: { dataURL: "data:image/png;base64,AAAA" } });
        expect(stats).toMatchObject({
            elements: 6, shapes: 2, arrows: 1, texts: 1, images: 2, frames: 1, freedraw: 0,
            words: 4, imageBytes: 3, extent: { width: 210, height: 100 },
        });
    });

    test("tableau vide : pas d'étendue", () => {
        expect(boardStats([], {}).extent).toBeNull();
    });
});

describe("dataUrlBytes", () => {
    test("base64 décodé, remplissage retiré", () => {
        expect(dataUrlBytes("data:image/png;base64,AA==")).toBe(1);
        expect(dataUrlBytes("data:image/svg+xml,<svg/>")).toBe(6);
    });
});
