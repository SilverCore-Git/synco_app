// Retour de Keycloak pour le client du keyguard (src/assets/e2eeV4/keyguardLogin.ts). La page ne lit rien :
// elle rend l'adresse à l'application, qui vérifie `state` et échange le code (PKCE). Même origine seulement.
const channel = new BroadcastChannel('synco-keyguard-login');
channel.postMessage(location.search);
channel.close();
history.replaceState(null, '', location.pathname);
if (window === window.top) window.close();
