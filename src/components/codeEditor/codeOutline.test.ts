import { describe, expect, test } from "bun:test";
import { Text } from "@codemirror/state";
import { parser as jsParser } from "@lezer/javascript";
import { parser as pyParser } from "@lezer/python";
import { parser as rustParser } from "@lezer/rust";
import { parser as goParser } from "@lezer/go";
import { codeSymbols, codeTextStats } from "./codeOutline";

const symbols = (parse: (s: string) => import("@lezer/common").Tree, src: string) =>
    codeSymbols(parse(src), Text.of(src.split("\n"))).map(({ name, kind, line, depth }) => ({ name, kind, line, depth }));

describe("codeSymbols", () => {
    test("TypeScript : fonctions, classes et méthodes imbriquées, interfaces, fonctions fléchées", () => {
        const ts = jsParser.configure({ dialect: "ts" });
        const src = [
            "export function load(a: number) { const inner = 1; }",
            "class Store {",
            "  get(id: string) { return id; }",
            "}",
            "interface Item { id: string }",
            "type Id = string;",
            "const save = async (x: Item) => x;",
            "const notAFunction = 3;",
        ].join("\n");
        expect(symbols((s) => ts.parse(s), src)).toEqual([
            { name: "load", kind: "function", line: 1, depth: 0 },
            { name: "Store", kind: "class", line: 2, depth: 0 },
            { name: "get", kind: "function", line: 3, depth: 1 },
            { name: "Item", kind: "type", line: 5, depth: 0 },
            { name: "Id", kind: "type", line: 6, depth: 0 },
            { name: "save", kind: "function", line: 7, depth: 0 },
        ]);
    });

    test("Python : classes et méthodes", () => {
        const src = ["class A:", "    def run(self, x):", "        pass", "", "def main():", "    pass"].join("\n");
        expect(symbols((s) => pyParser.parse(s), src)).toEqual([
            { name: "A", kind: "class", line: 1, depth: 0 },
            { name: "run", kind: "function", line: 2, depth: 1 },
            { name: "main", kind: "function", line: 5, depth: 0 },
        ]);
    });

    test("Rust et Go", () => {
        const rs = ["struct P { x: i32 }", "impl P {", "  fn new() -> P { P { x: 0 } }", "}"].join("\n");
        expect(symbols((s) => rustParser.parse(s), rs).map((s) => [s.name, s.kind, s.depth])).toEqual([
            ["P", "class", 0], ["P", "class", 0], ["new", "function", 1],
        ]);
        const go = ["package main", "type T struct{}", "func (t T) Run() {}", "func main() {}"].join("\n");
        expect(symbols((s) => goParser.parse(s), go).map((s) => s.name)).toEqual(["T", "Run", "main"]);
    });
});

describe("codeTextStats", () => {
    test("lignes, mots, fins de ligne, indentation", () => {
        const s = codeTextStats("def f():\r\n    return 1\r\n");
        expect(s).toMatchObject({ lines: 3, codeLines: 2, words: 4, lineEnding: "CRLF", indentation: "4 espaces", trailingNewline: true });
        expect(codeTextStats("a\nb\r\nc").lineEnding).toBe("mixte");
        expect(codeTextStats("").lines).toBe(0);
        expect(codeTextStats("x").indentation).toBeNull();
    });
});
