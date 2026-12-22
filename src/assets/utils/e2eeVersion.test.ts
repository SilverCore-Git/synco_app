import { describe, expect, test } from "bun:test";
import { e2eeVersionOf } from "./e2eeVersion";
import vectors from "../../../tests/vectors/e2ee-version.json";

describe("e2eeVersionOf (D9) : cas partagés avec synco_api", () => {
    for (const c of vectors.cases) {
        test(c.name, () => {
            expect(e2eeVersionOf(c.pinSalt, c.publicKey, c.publicSignKey)).toBe(c.expected as any);
        });
    }
});
