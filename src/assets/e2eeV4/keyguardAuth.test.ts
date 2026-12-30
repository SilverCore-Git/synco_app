import { describe, expect, test } from "bun:test";
import { KeyguardAccessError, KeyguardLoginNeeded, createKeyguardAuth, type KeyguardAuthPorts, type KeyguardTokens } from "./keyguardAuth";

const T0 = 1_800_000_000_000;
const jwt = (sub: string, ttlS = 300, at = T0, tag = "") => `h.${btoa(JSON.stringify({ sub, exp: at / 1000 + ttlS, tag })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;

function setup(over: Partial<KeyguardAuthPorts> = {}) {
    const calls: string[] = [];
    let time = T0;
    const none = async (): Promise<KeyguardTokens | null> => null;
    const auth = createKeyguardAuth({
        userId: () => "moi",
        now: () => time,
        silent: () => { calls.push("silent"); return (over.silent ?? none)(); },
        interactive: (o) => { calls.push(o.forceLogin ? "interactive+login" : "interactive"); return (over.interactive ?? none)(o); },
        refresh: (t) => { calls.push(`refresh:${t}`); return (over.refresh ?? none)(t); },
    });
    return { auth, calls, advance: (s: number) => { time += s * 1000; } };
}

describe("jeton du keyguard", () => {
    test("sans geste de l'utilisateur, aucune page n'est ouverte ; un seul essai invisible", async () => {
        const { auth, calls } = setup();
        for (let i = 0; i < 3; i++) expect(await auth.token().catch(e => e)).toBeInstanceOf(KeyguardLoginNeeded);
        expect(calls).toEqual(["silent"]);
    });

    test("après la confirmation, le jeton sert sans rien rouvrir, puis se renouvelle seul", async () => {
        const first = jwt("moi"), second = jwt("moi", 300, T0 + 290_000, "2");
        const { auth, calls, advance } = setup({
            interactive: async () => ({ token: first, refreshToken: "r1" }),
            refresh: async () => ({ token: second, refreshToken: "r2" }),
        });
        await auth.request();
        await auth.request();
        expect(await auth.token()).toBe(first);
        advance(290);
        expect(await auth.token()).toBe(second);
        expect(calls).toEqual(["interactive", "refresh:r1"]);
    });

    test("page ouverte sans attendre : le clic autorise encore la fenêtre", () => {
        const { auth, calls } = setup();
        void auth.request().catch(() => {});
        expect(calls).toEqual(["interactive"]);
    });

    test("autre compte dans le navigateur : refusé, et la connexion est redemandée ensuite", async () => {
        const { auth, calls } = setup({ interactive: async (o) => ({ token: jwt(o.forceLogin ? "moi" : "autre") }) });
        expect(await auth.request().catch(e => e)).toBeInstanceOf(KeyguardAccessError);
        expect(await auth.token().catch(e => e)).toBeInstanceOf(KeyguardLoginNeeded);
        await auth.request();
        expect(await auth.token()).toBe(jwt("moi"));
        expect(calls).toEqual(["interactive", "silent", "interactive+login"]);
    });

    test("jeton invisible d'un autre compte : jamais utilisé", async () => {
        const { auth } = setup({ silent: async () => ({ token: jwt("autre") }) });
        expect(await auth.token().catch(e => e)).toBeInstanceOf(KeyguardLoginNeeded);
    });

    test("abandon : erreur affichable, rien n'est gardé", async () => {
        const { auth } = setup();
        expect(await auth.request().catch(e => e)).toBeInstanceOf(KeyguardAccessError);
    });
});
