// Point d'entrée de la fenêtre de tableau blanc détachée (whiteboard.html) : sans routeur, sans session, sans clé.
// Mêmes styles que l'app pour reprendre ses jetons de thème et ses boutons.
import { createApp } from 'vue';
import '../style.css';
import { followStoredPalettes } from '../assets/themePalettes';
import 'bootstrap-icons/font/bootstrap-icons.css';
import WhiteboardPopup from './WhiteboardPopup.vue';
import isDesktopApp, { isMacDesktop } from '../assets/isDesktopApp';

// Même cadre arrondi que la fenêtre principale (src/main.ts, style.css html.desktop-frame).
if (isDesktopApp() && !isMacDesktop()) document.documentElement.classList.add('desktop-frame');

followStoredPalettes();
createApp(WhiteboardPopup).mount('#app');
