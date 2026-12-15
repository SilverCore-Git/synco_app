import { describe, expect, test } from "bun:test";
import {
    BoardFileError, MAX_BOARD_BYTES, MAX_BOARD_IMAGE_DATAURL, emptyBoardJson, encodeBoard, isWhiteboardFile, parseBoard,
} from "./boardFile";

const enc = (s: string) => new TextEncoder().encode(s);
const codeOf = (fn: () => unknown) => {
    try { fn(); } catch (e) { return e instanceof BoardFileError ? e.code : `autre: ${e}`; }
    return 'aucune erreur';
};

const rect = { id: "r1", type: "rectangle", x: 0, y: 0, width: 10, height: 10, version: 3 };

describe("parseBoard", () => {
    test("lit un fichier Excalidraw et garde éléments, appState et images", () => {
        const board = parseBoard(enc(JSON.stringify({
            type: "excalidraw", version: 2, source: "https://excalidraw.com",
            elements: [rect], appState: { viewBackgroundColor: "#fff" }, files: { f1: { dataURL: "data:image/png;base64,AA==" } },
        })));
        expect(board.elements).toEqual([rect]);
        expect(board.appState).toEqual({ viewBackgroundColor: "#fff" });
        expect(Object.keys(board.files)).toEqual(["f1"]);
    });

    test("un fichier vide (tout juste créé) est un tableau vide", () => {
        expect(parseBoard(new Uint8Array())).toEqual({ elements: [], appState: {}, files: {} });
        expect(parseBoard(enc("  \n"))).toEqual({ elements: [], appState: {}, files: {} });
    });

    test("ancien fichier sans appState ni files : valeurs par défaut", () => {
        const board = parseBoard(enc(JSON.stringify({ type: "excalidraw", elements: [rect] })));
        expect(board.appState).toEqual({});
        expect(board.files).toEqual({});
    });

    test("refuse ce qui n'est pas un tableau", () => {
        expect(codeOf(() => parseBoard(enc("{pas du json")))).toBe("invalid");
        expect(codeOf(() => parseBoard(enc("[]")))).toBe("invalid");
        expect(codeOf(() => parseBoard(enc(JSON.stringify({ type: "excalidrawlib", libraryItems: [] }))))).toBe("invalid");
        expect(codeOf(() => parseBoard(enc(JSON.stringify({ type: "excalidraw", elements: {} }))))).toBe("invalid");
        expect(codeOf(() => parseBoard(new Uint8Array([0xff, 0xfe, 0x00])))).toBe("invalid");
    });

    test("refuse un fichier trop gros sans le décoder", () => {
        expect(codeOf(() => parseBoard(new Uint8Array(MAX_BOARD_BYTES + 1)))).toBe("too_large");
    });
});

describe("encodeBoard", () => {
    test("aller-retour avec parseBoard", () => {
        const json = JSON.stringify({ type: "excalidraw", version: 2, elements: [rect], appState: {}, files: {} });
        expect(parseBoard(encodeBoard(json)).elements).toEqual([rect]);
    });

    test("taille max", () => {
        const big = JSON.stringify({ type: "excalidraw", elements: [], pad: "x".repeat(MAX_BOARD_BYTES) });
        expect(codeOf(() => encodeBoard(big))).toBe("too_large");
    });

    test("image trop grosse", () => {
        const files = { f1: { dataURL: "data:image/png;base64," + "A".repeat(MAX_BOARD_IMAGE_DATAURL) } };
        expect(codeOf(() => encodeBoard("{}", files))).toBe("image_too_large");
        expect(codeOf(() => encodeBoard("{}", { f1: { dataURL: "data:image/png;base64,AA==" } }))).toBe("aucune erreur");
    });
});

describe("tableau neuf et détection", () => {
    test("le contenu d'un tableau neuf se relit", () => {
        const board = parseBoard(enc(emptyBoardJson()));
        expect(board.elements).toEqual([]);
        expect(board.appState.viewBackgroundColor).toBe("#ffffff");
    });

    test("détection par extension, ou par MIME", () => {
        expect(isWhiteboardFile("plan.excalidraw")).toBe(true);
        expect(isWhiteboardFile("PLAN.Excalidraw", "application/octet-stream")).toBe(true);
        expect(isWhiteboardFile("sans-extension", "application/vnd.excalidraw+json")).toBe(true);
        expect(isWhiteboardFile("plan.excalidraw.json", "application/json")).toBe(false);
    });
});
