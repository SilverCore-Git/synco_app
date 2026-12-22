// Appels audio/vidéo sur Linux. WebKitGTK n'a pas WebRTC (les distributions le compilent sans ENABLE_WEB_RTC) :
// tauri-plugin-webrtc fournit RTCPeerConnection & co. par un shim JS adossé à un moteur Rust. Ce module branche
// ce qui reste à la charge de l'app, vérifié sur WebKitGTK 2.54.3 / GStreamer 1.28.10 :
//   1. la capture (getUserMedia, getDisplayMedia) reste celle de WebKitGTK : réglage enable-media-stream, désactivé
//      par défaut et jamais activé par wry, et réponse aux demandes de permission (refusées si personne n'y répond) ;
//   2. les décodeurs matériels NVIDIA de GStreamer échouent dans le WebCodecs de WebKitGTK (« Decode error » sur
//      toutes les trames) : la vidéo reçue reste noire tant qu'ils passent devant le décodeur logiciel.
// Le reste (la <video> d'envoi du shim suspendue par WebKitGTK) se corrige côté page : tauriWebrtcShim.ts.

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{Manager, Runtime, Webview};

/// Décodeurs NVDEC utilisés par le shim (VP8 et H.264, les seuls codecs vidéo qu'il négocie). Rang NONE : GStreamer
/// les ignore et WebKitGTK retombe sur vp8dec / avdec_h264. Sans effet sur une machine sans NVIDIA.
const DEMOTED_DECODERS: &[&str] = &["nvvp8dec:NONE", "nvh264dec:NONE"];

/// À appeler au tout début du processus, avant tout autre thread (la variable est lue par GStreamer dans le
/// processus web de WebKitGTK, qui hérite de l'environnement). Un GST_PLUGIN_FEATURE_RANK déjà posé par
/// l'utilisateur est conservé : nos réglages passent avant, les siens après, donc les siens l'emportent.
pub fn prepare_environment() {
    let ours = DEMOTED_DECODERS.join(",");
    let value = match std::env::var("GST_PLUGIN_FEATURE_RANK") {
        Ok(existing) if !existing.trim().is_empty() => format!("{ours},{existing}"),
        _ => ours,
    };
    std::env::set_var("GST_PLUGIN_FEATURE_RANK", value);
}

/// Origine de la page servie par l'app : tauri://localhost (ou http(s)://tauri.localhost), plus le serveur Vite
/// de devUrl en debug. Une page tierce chargée par erreur dans la fenêtre n'obtient jamais micro ni caméra.
fn is_app_origin<R: Runtime>(webview: &Webview<R>) -> bool {
    let Ok(url) = webview.url() else { return false };
    let host = url.host_str().unwrap_or_default();
    let packaged = match url.scheme() {
        "tauri" => host == "localhost",
        "http" | "https" => host == "tauri.localhost",
        _ => false,
    };
    if packaged {
        return true;
    }
    cfg!(debug_assertions)
        && webview
            .config()
            .build
            .dev_url
            .as_ref()
            .is_some_and(|dev| dev.origin() == url.origin())
}

/// Micro, caméra et partage d'écran : accordés à la fenêtre principale quand elle affiche l'app. Le partage
/// d'écran garde de toute façon le sélecteur du portail XDG (choix de l'écran ou de la fenêtre).
pub fn on_permission_request<R: Runtime>(webview: Webview<R>, kind: PermissionKind) -> PermissionResponse {
    let media = matches!(
        kind,
        PermissionKind::Microphone | PermissionKind::Camera | PermissionKind::DisplayCapture
    );
    if !media {
        return PermissionResponse::Default;
    }
    if webview.label() == "main" && is_app_origin(&webview) {
        PermissionResponse::Allow
    } else {
        log::warn!(
            "Accès {kind:?} refusé à la WebView « {} » ({:?})",
            webview.label(),
            webview.url().map(|u| u.origin().ascii_serialization())
        );
        PermissionResponse::Deny
    }
}

/// Active enable-media-stream sur la fenêtre principale. Tauri crée les fenêtres de tauri.conf.json avant
/// setup(), donc la page est déjà en cours de chargement : un réglage posé à ce moment-là fait apparaître
/// navigator.mediaDevices, mais la lecture d'un MediaStream dans un <audio>/<video> reste bloquée (vérifié).
/// La page est donc rechargée une fois, juste après, ce qui ne coûte que le premier chargement à peine entamé.
pub fn enable_media_capture<R: Runtime, M: Manager<R>>(manager: &M) -> tauri::Result<()> {
    let Some(window) = manager.get_webview_window("main") else {
        return Ok(());
    };
    window.with_webview(|platform| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        let webview = platform.inner();
        match webview.settings() {
            Some(settings) => {
                settings.set_enable_media_stream(true);
                webview.reload();
            }
            None => log::warn!("Réglages WebKitGTK introuvables : getUserMedia restera indisponible"),
        }
    })
}
