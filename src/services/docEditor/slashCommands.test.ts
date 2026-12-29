import { describe, expect, test } from "bun:test";
import { SLASH_ITEMS, filterSlashItems, normalizeQuery } from "./slashCommands";

describe("menu « / »", () => {
    test("sans saisie : tout, dans l'ordre", () => {
        expect(filterSlashItems("")).toEqual(SLASH_ITEMS);
    });

    test("accents et majuscules ignorés, libellé avant mot-clé", () => {
        expect(normalizeQuery("  Séparateur ")).toBe("separateur");
        expect(filterSlashItems("sépa").map((i) => i.id)).toEqual(["hr"]);
        expect(filterSlashItems("titre").map((i) => i.id)).toEqual(["h1", "h2", "h3"]);
        expect(filterSlashItems("todo").map((i) => i.id)).toEqual(["task"]);
        const liste = filterSlashItems("liste").map((i) => i.id);
        expect(liste.slice(0, 3)).toEqual(["bullet", "ordered", "task"]);
    });

    test("les encadrés se trouvent par leur nom ou par « encadré »", () => {
        expect(filterSlashItems("encadre").map((i) => i.id)).toEqual(["callout-note", "callout-tip", "callout-important", "callout-warning", "callout-caution"]);
        expect(filterSlashItems("warn").map((i) => i.id)).toEqual(["callout-warning"]);
    });

    test("rien ne correspond", () => {
        expect(filterSlashItems("zzz")).toEqual([]);
    });
});
