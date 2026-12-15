// Point d'entrée de la fenêtre de tableau blanc détachée (whiteboard.html) : sans routeur, sans session, sans clé.
// Mêmes styles que l'app pour reprendre ses jetons de thème et ses boutons.
import { createApp } from 'vue';
import '../style.css';
import 'bootstrap-icons/font/bootstrap-icons.css';
import WhiteboardPopup from './WhiteboardPopup.vue';

createApp(WhiteboardPopup).mount('#app');
