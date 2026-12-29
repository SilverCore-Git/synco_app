import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const TAURI_CONF_PATH = path.resolve(ROOT_DIR, 'src-tauri/tauri.conf.json');
const DEV_LAN_ORIGIN_PLACEHOLDER = '__DEV_LAN_ORIGIN__';

const [mode, ...forwardedArgs] = process.argv.slice(2);

if (mode !== 'dev' && mode !== 'build') {
  console.error('Usage: node scripts/tauri-run.js <dev|build> [...tauri args]');
  process.exit(1);
}

function readEnvValue(envFile, key) {
  const envPath = path.resolve(ROOT_DIR, envFile);
  if (!fs.existsSync(envPath)) return undefined;
  const content = fs.readFileSync(envPath, 'utf-8');
  const match = content.match(new RegExp(`^${key}=(.*)$`, 'm'));
  if (!match) return undefined;
  const value = match[1].trim().replace(/^['"]|['"]$/g, '');
  return value || undefined;
}

// En dev on lit .env (poste local), en build on lit .env.production (config qui part dans le binaire livré).
const envFile = mode === 'build' ? '.env.production' : '.env';
const devLanIp = readEnvValue(envFile, 'VITE_TAURI_DEV_IP');
// Vite sert en https dès que VITE_USE_HTTPS n'est pas « false » (vite.config.ts) : la fenêtre doit charger le même
// protocole, sinon elle reste blanche. En build, devUrl ne sert pas (frontendDist).
const useHttps = (process.env.VITE_USE_HTTPS ?? readEnvValue('.env', 'VITE_USE_HTTPS') ?? 'false') !== 'false';
const devUrl = `${useHttps ? 'https' : 'http'}://localhost:5174`;

const tauriConf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, 'utf-8'));
const baseCsp = tauriConf.app.security.csp;

// __DEV_LAN_ORIGIN__ est toujours précédé d'un espace dans le CSP de base, donc en son
// absence on retire aussi cet espace pour ne pas laisser de séparateur vide dans la CSP finale.
let patchedCsp = devLanIp
  ? baseCsp.split(DEV_LAN_ORIGIN_PLACEHOLDER).join(`https://${devLanIp}:*`)
  : baseCsp.split(` ${DEV_LAN_ORIGIN_PLACEHOLDER}`).join('');

// localhost:* ne doit jamais atteindre un binaire `tauri build` : avant ce
// correctif ces origines étaient écrites en dur dans tauri.conf.json, donc
// présentes même dans une release (audit FX5). `mode` ('dev'/'build') vient
// de l'argument CLI passé à ce script, pas de NODE_ENV.
const isProd = mode === 'build';
const devHosts = isProd ? '' : ' http://localhost:* https://localhost:*';
const devConnect = isProd ? '' : ' http://localhost:* https://localhost:* ws://localhost:* wss://localhost:*';
// synco_keyguard (récupération par PIN, E2EE v4 §14) est appelé directement par la fenêtre : seule l'origine de
// VITE_KEYGUARD_URL entre dans connect-src (même logique que keyguardCspOrigin dans vite.config.ts).
function keyguardCspOrigin(raw) {
  try {
    const url = new URL(String(raw ?? '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? ` ${url.origin}` : '';
  } catch {
    return '';
  }
}
const keyguardUrl = process.env.VITE_KEYGUARD_URL ?? readEnvValue(envFile, 'VITE_KEYGUARD_URL');
patchedCsp = patchedCsp.split('__CSP_KEYGUARD__').join(keyguardCspOrigin(keyguardUrl));

// Linux : blob: dans script-src pour le shim de tauri-plugin-webrtc (AudioWorklet, RTCRtpScriptTransform de l'E2EE
// des appels), comme la balise <meta> d'index.html (devLanCspPlugin, vite.config.ts). Ce script ne lance que des
// builds desktop pour la machine courante : process.platform est la cible.
patchedCsp = patchedCsp.split('__CSP_LINUX_WEBRTC__').join(process.platform === 'linux' ? ' blob:' : '');

patchedCsp = patchedCsp
  .split('__CSP_DEV_SCRIPT__').join(devHosts)
  .split('__CSP_DEV_CONNECT__').join(devConnect)
  .split('__CSP_DEV_IMG__').join(devHosts)
  .split('__CSP_DEV_FRAME__').join(devHosts);

// On résout et on lance le binaire du CLI Tauri directement (plutôt que via npx) pour ne pas
// dépendre de la façon dont le gestionnaire de paquets (npm/bun) a posé les shims dans .bin.
const tauriCliEntry = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');

// Passée en --config (et non plus par la variable TAURI_CONFIG) : le CLI ignore TAURI_CONFIG dès qu'un
// --config est donné, si bien qu'un `-- --config …` ajouté par l'appelant (ex. réutiliser un serveur Vite
// déjà lancé) faisait perdre la CSP résolue et le devUrl https — toutes les commandes Tauri étaient alors
// refusées (« not allowed on window main, URL … »). Plusieurs --config sont fusionnés dans l'ordre.
const runConfig = JSON.stringify({ app: { security: { csp: patchedCsp } }, ...(isProd ? {} : { build: { devUrl } }) });

// Rich Presence Discord : lue par option_env! à la compilation de src-tauri (discord_presence.rs), donc
// passée dans l'environnement de cargo — le .env n'est lu que par Vite. Vide = fonctionnalité masquée.
const discordClientId = process.env.SYNCO_DISCORD_CLIENT_ID ?? readEnvValue(envFile, 'SYNCO_DISCORD_CLIENT_ID');

const result = spawnSync(process.execPath, [tauriCliEntry, mode, '--config', runConfig, ...forwardedArgs], {
  stdio: 'inherit',
  cwd: ROOT_DIR,
  env: { ...process.env, ...(discordClientId ? { SYNCO_DISCORD_CLIENT_ID: discordClientId } : {}) },
});

process.exit(result.status ?? 1);
