//! Notifications système sur Linux (org.freedesktop.Notifications), envoyées sans tauri-plugin-notification.
//!
//! Le plugin ouvre une connexion D-Bus par notification et la ferme aussitôt. Quand GNOME Shell reconnaît
//! l'application (fichier .desktop), il retire toutes ses notifications dès que l'expéditeur quitte le bus
//! (`_onNameVanished`, notificationDaemon.js) : elles disparaissaient donc à peine arrivées. Ici, une seule
//! connexion, gardée jusqu'à la fin de l'application. L'expéditeur est « Synco » avec son logo ; le plugin
//! envoyait le nom du binaire, « app ».

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use zbus::blocking::Connection;
use zbus::zvariant::Value;

const APP_NAME: &str = "Synco";
const ICON: &[u8] = include_bytes!("../icons/128x128.png");

#[derive(Default)]
struct Bus {
    connection: Option<Connection>,
    /// Clé de conversation → identifiant donné par le serveur : la suivante remplace la précédente.
    shown: HashMap<i32, u32>,
}

#[derive(Default)]
pub struct LinuxNotifier(Mutex<Bus>);

/// Le corps accepte du balisage : un nom ou un titre ne doit pas pouvoir en contenir.
fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Nom du fichier .desktop, sans extension. Un gestionnaire d'AppImage peut l'avoir renommé : on prend celui qui
/// a lancé l'app, sauf si la variable est héritée d'un autre programme (terminal, éditeur).
fn desktop_entry(launched: Option<&str>) -> String {
    launched
        .and_then(|path| path.rsplit('/').next())
        .and_then(|file| file.strip_suffix(".desktop"))
        .filter(|id| id.to_lowercase().contains("synco"))
        .unwrap_or("synco")
        .to_string()
}

/// Logo écrit dans le cache : le serveur de notifications veut un chemin, et une AppImage n'installe pas d'icône.
fn icon_path(cache_dir: Option<PathBuf>) -> String {
    let write = |dir: PathBuf| -> std::io::Result<String> {
        let path = dir.join("notification.png");
        if std::fs::metadata(&path).map(|m| m.len() != ICON.len() as u64).unwrap_or(true) {
            std::fs::create_dir_all(&dir)?;
            std::fs::write(&path, ICON)?;
        }
        Ok(path.to_string_lossy().into_owned())
    };
    cache_dir.and_then(|dir| write(dir).ok()).unwrap_or_else(|| "synco".into())
}

impl LinuxNotifier {
    pub fn show(&self, cache_dir: Option<PathBuf>, key: i32, title: &str, body: &str) -> Result<(), String> {
        let icon = icon_path(cache_dir);
        let entry = desktop_entry(std::env::var("GIO_LAUNCHED_DESKTOP_FILE").ok().as_deref());
        let mut bus = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let replaces = bus.shown.get(&key).copied().unwrap_or(0);

        let connection = match &bus.connection {
            Some(c) => c.clone(),
            None => bus.connection.insert(Connection::session().map_err(|e| e.to_string())?).clone(),
        };
        let hints: HashMap<&str, Value> = HashMap::from([("desktop-entry", Value::from(entry))]);
        let reply = connection.call_method(
            Some("org.freedesktop.Notifications"),
            "/org/freedesktop/Notifications",
            Some("org.freedesktop.Notifications"),
            "Notify",
            &(APP_NAME, replaces, icon, title, escape(body), Vec::<&str>::new(), hints, -1i32),
        );
        match reply.and_then(|m| m.body().deserialize::<u32>()) {
            Ok(id) => {
                bus.shown.insert(key, id);
                Ok(())
            }
            Err(e) => {
                // Bus redémarré : la prochaine notification rouvrira une connexion.
                bus.connection = None;
                Err(e.to_string())
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_entry_ignore_les_autres_programmes() {
        assert_eq!(desktop_entry(None), "synco");
        assert_eq!(desktop_entry(Some("/usr/share/applications/org.gnome.Ptyxis.desktop")), "synco");
        assert_eq!(desktop_entry(Some("/home/u/.local/share/applications/synco.desktop")), "synco");
        assert_eq!(desktop_entry(Some("/a/appimagekit_0a96-synco.desktop")), "appimagekit_0a96-synco");
    }

    #[test]
    fn le_corps_ne_peut_pas_contenir_de_balisage() {
        assert_eq!(escape("<b>A</b> & B"), "&lt;b&gt;A&lt;/b&gt; &amp; B");
    }

    /// Essai sur le vrai bureau : `cargo test --lib notification_reelle -- --ignored`.
    #[test]
    #[ignore = "affiche de vraies notifications"]
    fn notification_reelle() {
        let notifier = LinuxNotifier::default();
        let cache = std::env::temp_dir().join("synco-notification-test");
        notifier.show(Some(cache.clone()), 1, "Synco", "Notification de test").unwrap();
        std::thread::sleep(std::time::Duration::from_secs(5));
        let first = notifier.0.lock().unwrap().shown[&1];
        notifier.show(Some(cache), 1, "Synco", "2 nouveaux messages (remplace la précédente)").unwrap();
        // Même identifiant : le serveur avait encore la première, 5 s plus tard.
        assert_eq!(notifier.0.lock().unwrap().shown[&1], first);
        std::thread::sleep(std::time::Duration::from_secs(25));
    }
}
