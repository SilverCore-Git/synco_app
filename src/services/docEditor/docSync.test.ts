import { describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import { MAX_PART_CHARS, PartAssembler, decodeAwareness, encodeAwareness, isLineage, sanitizeAwareness, splitParts } from "./docSync";

describe("morceaux", () => {
    test("découpe et réassemblage, dans le désordre, sans perte", () => {
        const data = "x".repeat(MAX_PART_CHARS * 2 + 5);
        const parts = splitParts(data);
        expect(parts).toHaveLength(3);
        const asm = new PartAssembler();
        expect(asm.add("s", { x: "t1", part: 2, parts: 3, data: parts[2] })).toBeNull();
        expect(asm.add("s", { x: "t1", part: 0, parts: 3, data: parts[0] })).toBeNull();
        expect(asm.add("s", { x: "t1", part: 1, parts: 3, data: parts[1] })).toBe(data);
        expect(splitParts("")).toEqual([""]);
    });

    test("doublons, morceaux incohérents et flux séparés", () => {
        const asm = new PartAssembler();
        expect(asm.add("s", { x: "t", part: 0, parts: 2, data: "a" })).toBeNull();
        expect(asm.add("s", { x: "t", part: 0, parts: 2, data: "z" })).toBeNull();
        expect(asm.add("s", { x: "t", part: 1, parts: 3, data: "b" })).toBeNull();
        // Même identifiant de transfert, autre expéditeur : flux distinct.
        expect(asm.add("autre", { x: "t", part: 0, parts: 1, data: "c" })).toBe("c");
        expect(asm.add("s", { x: "t", part: 1, parts: 2, data: "b" })).toBe("ab");
        for (const bad of [null, {}, { x: "t", part: 1, parts: 1, data: "" }, { x: "t", part: 0, parts: 401, data: "" }, { x: "", part: 0, parts: 1, data: "" }]) {
            expect(asm.add("s", bad)).toBeNull();
        }
    });

    test("les transferts abandonnés expirent", () => {
        let now = 0;
        const asm = new PartAssembler(() => now);
        for (let i = 0; i < 32; i++) asm.add("s", { x: `t${i}`, part: 0, parts: 2, data: "a" });
        expect(asm.add("s", { x: "plein", part: 0, parts: 1, data: "a" })).toBeNull();
        now = 61_000;
        expect(asm.add("s", { x: "plein", part: 0, parts: 1, data: "a" })).toBe("a");
    });

    test("lignée", () => {
        expect(isLineage(0)).toBe(true);
        expect(isLineage(0xffffffff)).toBe(true);
        for (const bad of [-1, 2 ** 32, 1.5, "1", null]) expect(isLineage(bad)).toBe(false);
    });
});

describe("présence", () => {
    const awarenessOf = (clientID: number, state: Record<string, unknown>) => {
        const doc = new Y.Doc();
        doc.clientID = clientID;
        const a = new Awareness(doc);
        a.setLocalState(state);
        const update = encodeAwarenessUpdate(a, [clientID]);
        a.destroy();
        return update;
    };
    const pos = { type: { client: 1, clock: 2 }, tname: null, item: { client: 3, clock: 4 }, assoc: 0 };
    const alice = { socketId: "sa", user: { name: "Alice", color: "#123456" } };

    test("même format que y-protocols, dans les deux sens", () => {
        const update = awarenessOf(42, { user: { name: "x" }, cursor: null });
        const entries = decodeAwareness(update);
        expect(entries).toEqual([{ clientId: 42, clock: 1, state: { user: { name: "x" }, cursor: null } }]);
        expect(encodeAwareness(entries)).toEqual(update);
    });

    test("nom et couleur imposés par l'expéditeur réel, état réduit au curseur", () => {
        const claims = new Map<number, string>();
        const r = sanitizeAwareness(awarenessOf(7, { user: { name: "Le patron", color: "red" }, cursor: { anchor: pos, head: pos }, evil: "<img>" }), alice, claims, 1);
        expect(r.claimed).toEqual([7]);
        expect(decodeAwareness(r.update!)[0]!.state).toEqual({ user: { name: "Alice", color: "#123456" }, cursor: { anchor: pos, head: pos } });
        const bad = sanitizeAwareness(awarenessOf(7, { cursor: { anchor: "x", head: pos } }), alice, claims, 1);
        expect(decodeAwareness(bad.update!)[0]!.state).toEqual({ user: alice.user, cursor: null });
    });

    test("identifiant de membre imposé par l'expéditeur réel (profil ouvert au clic sur le curseur)", () => {
        const sender = { socketId: "sa", user: { id: "user-alice", name: "Alice", color: "#123456" } };
        const r = sanitizeAwareness(awarenessOf(8, { user: { id: "user-patron", name: "Le patron", color: "#000000" }, cursor: null }), sender, new Map(), 1);
        expect(decodeAwareness(r.update!)[0]!.state).toEqual({ user: sender.user, cursor: null });
    });

    test("présence ooxml reconstruite depuis l'expéditeur, jamais depuis le message", () => {
        const raw = { user: { name: "Le patron" }, cursor: null, presence: { userName: "Le patron", userColor: "red", role: "owner", x: "<img>" } };
        const plain = sanitizeAwareness(awarenessOf(9, raw), alice, new Map(), 1);
        expect(decodeAwareness(plain.update!)[0]!.state).toEqual({ user: alice.user, cursor: null });
        const r = sanitizeAwareness(awarenessOf(9, raw), alice, new Map(), 1, 4, () => ({}));
        const state = decodeAwareness(r.update!)[0]!.state as Record<string, unknown>;
        const presence = state.presence as Record<string, unknown>;
        expect(Object.keys(presence).sort()).toEqual(["lastUpdated", "userColor", "userName"]);
        expect(presence.userName).toBe("Alice");
        expect(presence.userColor).toBe("#123456");
    });

    test("charge de présence filtrée par le validateur de l'éditeur, identité toujours imposée", () => {
        const raw = { cursor: null, presence: { range: "B2:C4", sheet: "s1", userName: "Le patron", evil: "<img>" } };
        const keepRange = (p: Record<string, unknown>) => (typeof p.range === "string" ? { range: p.range, userName: "x" } : {});
        const r = sanitizeAwareness(awarenessOf(9, raw), alice, new Map(), 1, 4, keepRange);
        const presence = (decodeAwareness(r.update!)[0]!.state as Record<string, unknown>).presence as Record<string, unknown>;
        expect(presence.range).toBe("B2:C4");
        expect(presence.userName).toBe("Alice");
        expect(presence.evil).toBeUndefined();
        expect(presence.sheet).toBeUndefined();
        const throws = sanitizeAwareness(awarenessOf(10, raw), alice, new Map(), 1, 4, () => { throw new Error("x"); });
        const p2 = (decodeAwareness(throws.update!)[0]!.state as Record<string, unknown>).presence as Record<string, unknown>;
        expect(Object.keys(p2).sort()).toEqual(["lastUpdated", "userColor", "userName"]);
    });

    test("un pair ne peut pas usurper l'identifiant d'un autre ni le nôtre", () => {
        const claims = new Map<number, string>([[7, "sb"]]);
        expect(sanitizeAwareness(awarenessOf(7, { cursor: null }), alice, claims, 1).update).toBeNull();
        expect(sanitizeAwareness(awarenessOf(1, { cursor: null }), alice, claims, 1).update).toBeNull();
        expect(claims.get(7)).toBe("sb");
    });

    test("nombre d'identifiants borné par socket ; message illisible ignoré", () => {
        const claims = new Map<number, string>();
        for (let id = 10; id < 14; id++) expect(sanitizeAwareness(awarenessOf(id, { cursor: null }), alice, claims, 1).update).not.toBeNull();
        expect(sanitizeAwareness(awarenessOf(99, { cursor: null }), alice, claims, 1).update).toBeNull();
        expect(sanitizeAwareness(new Uint8Array([1, 2]), alice, claims, 1)).toEqual({ update: null, claimed: [] });
        expect(sanitizeAwareness(new Uint8Array([200]), alice, claims, 1).update).toBeNull();
    });
});
