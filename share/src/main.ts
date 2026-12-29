import { createApp, type Component } from 'vue';
import SharePage from './SharePage.vue';
import './share.css';

// /s/<id> : signature d'un PDF (moteur PDF et icônes chargés seulement ici) ; sinon téléchargement /l/<id>.
const isSignPage = window.location.pathname.startsWith('/s/');

const loadPage = async (): Promise<Component> => {
  if (!isSignPage) return SharePage;
  const [page] = await Promise.all([import('./SignPage.vue'), import('bootstrap-icons/font/bootstrap-icons.css')]);
  return page.default;
};

void loadPage().then((page) => createApp(page).mount('#app'));
