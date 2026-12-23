import { describe, expect, test } from "bun:test";
import { PDF_TOOLS, PDF_TOOL_DEFAULTS, formatZoom, parsePageInput, toolById } from "./pdfTools";

describe("pdfTools", () => {
  test("chaque outil a un identifiant unique", () => {
    const ids = PDF_TOOLS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("les couleurs par défaut visent le champ de couleur de l'outil", () => {
    for (const tool of PDF_TOOL_DEFAULTS) {
      if (!('defaults' in tool)) continue; // réglage sans couleur (image)
      const field = toolById(tool.id)?.colorField;
      expect(field).toBeTruthy();
      expect(Object.keys((tool as { defaults?: object }).defaults ?? {})).toContain(field!);
    }
  });

  test("formatZoom arrondit au pourcent", () => {
    expect(formatZoom(1)).toBe("100 %");
    expect(formatZoom(1.254)).toBe("125 %");
  });

  test("parsePageInput borne au document", () => {
    expect(parsePageInput("3", 12)).toBe(2);
    expect(parsePageInput(" 12 / 12", 12)).toBe(11);
    expect(parsePageInput("0", 12)).toBeNull();
    expect(parsePageInput("13", 12)).toBeNull();
    expect(parsePageInput("abc", 12)).toBeNull();
  });
});
