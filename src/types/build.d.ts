/** Identité du build, injectée par vite.config.ts (buildInfo). */
declare const __APP_BUILD__: {
    version: string;
    commit: string | null;
    builtAt: string;
};

/** Version de la documentation embarquée (doc/.version) : « vX.Y.Z », « local », « absente » ou « inconnue ». */
declare const __SYNCO_DOCS_VERSION__: string;
