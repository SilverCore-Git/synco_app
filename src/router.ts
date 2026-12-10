import { createRouter, createWebHistory } from 'vue-router';
import sfetch from './assets/utils/sfetch';


import OrgSelection from './views/OrgsSelection/OrgSelection.vue';
import { orgNav } from './assets/orgOpen';
import { trackNavDirection } from './assets/navDirection';
import { installAppTabs } from './assets/appTabs';
import OrgLayout from './views/OrgSpace/OrgLayout.vue';
import SpaceView from './views/OrgSpace/views/SpaceView.vue';
import OrgHome from './views/OrgSpace/views/OrgHome.vue';
import ChatView from './views/OrgSpace/views/ChatView.vue';
import GeneralSettings from './views/OrgSpace/views/settings/views/GeneralSettings.vue';
import SettingsLayout from './views/OrgSpace/views/settings/SettingsLayout.vue';
import MembersSettings from './views/OrgSpace/views/settings/views/MembersSettings.vue';
import WebhooksSettings from './views/OrgSpace/views/settings/views/WebhooksSettings.vue';
import InviteView from './views/inviteView.vue';
import ThreadLayout from './views/OrgSpace/views/ThreadLayout.vue';
import SpaceFiles from './views/OrgSpace/views/SpaceFiles.vue';
import AdminPanel from './views/AdminPanel.vue';
import { loadSupportRole } from './services/support/role';
import { MY_DATA_PATH, MY_DATA_ROUTE_NAME } from './services/myData';


const routes = [

  {
    path: '/',
    name: 'OrgSelection',
    component: OrgSelection,
  },

  {
    path: '/root',
    name: 'AdminPanel',
    component: AdminPanel,
    redirect: '/root/users',
    // meta.overlay : transition "push" (App.vue/style.css) — cette page
    // glisse depuis la droite et recouvre la page du dessous au lieu de la
    // remplacer instantanément. Hérité par les enfants (users/orgs), qui
    // partagent ce même composant/cette même entrée dans RouterView.
    meta: { overlay: true },
    beforeEnter: async (_to: any, _from: any, next: any) => {
      try {
        const res = await sfetch('/api/admin/isAdmin');
        if (res.ok) {
          const data = await res.json();
          if (data.isAdmin) return next();
        }
        return next('/');
      } catch (e) {
        return next('/');
      }
    },
    children: [
      {
        path: 'users',
        name: 'AdminUsers',
        component: () => import('./views/admin/UsersQuota.vue'),
      },
      {
        path: 'orgs',
        name: 'AdminOrgs',
        component: () => import('./views/admin/OrgsQuota.vue'),
      },
      // R11 : écrans RGPD (données personnelles), sous la même garde `isAdmin`. Le serveur décide de tout
      // (admin, référent) ; la garde du routeur n'est qu'un confort d'affichage.
      {
        path: 'privacy',
        component: () => import('./views/admin/privacy/PrivacyLayout.vue'),
        children: [
          { path: '', name: 'AdminPrivacy', component: () => import('./views/admin/privacy/PrivacyOverviewPage.vue') },
          { path: 'requests', name: 'AdminPrivacyRequests', component: () => import('./views/admin/privacy/PrivacyRequestsPage.vue') },
          { path: 'log', name: 'AdminPrivacyLog', component: () => import('./views/admin/privacy/PrivacyLogPage.vue') },
        ],
      },
    ]
  },

  {
    // Page dédiée à la suppression du compte (lien direct partageable, ex.
    // exigence des stores). Déclarée avant '/:orgId', qui la capterait.
    path: '/deletemyaccount',
    name: 'DeleteMyAccount',
    component: () => import('./views/DeleteAccountView.vue'),
    meta: { overlay: true },
  },

  {
    path: '/support',
    name: 'SupportTicketList',
    component: () => import('./views/Support/SupportTicketList.vue'),
    // meta.overlay : voir le commentaire sur /root ci-dessus.
    meta: { overlay: true },
  },

  {
    path: '/support/:id',
    name: 'SupportTicketView',
    component: () => import('./views/Support/SupportTicketView.vue'),
    props: true,
    meta: { overlay: true },
  },

  // Liens de téléchargement reçus (destinataires d'un lien « utilisateurs »).
  // Cible des notifications : /shared/<linkId>.
  {
    path: '/shared/:linkId?',
    name: 'SharedWithMe',
    component: () => import('./views/Shared/SharedWithMe.vue'),
    props: true,
    meta: { overlay: true },
  },

  {
    path: '/support-panel',
    name: 'SupportPanel',
    component: () => import('./views/Support/SupportPanel.vue'),
    meta: { overlay: true },
    // Même logique que le guard du panel admin (/root) : GET /api/support/me
    // dit si l'utilisateur est membre de l'équipe (super-admin, admin ou
    // modérateur) — un modérateur n'a pas accès à /api/admin mais doit
    // pouvoir ouvrir ce panel.
    beforeEnter: async (_to: any, _from: any, next: any) => {
      try {
        const role = await loadSupportRole();
        if (role) return next();
        return next('/');
      } catch (e) {
        return next('/');
      }
    },
  },

  {
    path: '/support-panel/:id',
    name: 'SupportPanelTicketView',
    component: () => import('./views/Support/SupportPanelTicketView.vue'),
    props: true,
    meta: { overlay: true },
    beforeEnter: async (_to: any, _from: any, next: any) => {
      try {
        const role = await loadSupportRole();
        if (role) return next();
        return next('/');
      } catch (e) {
        return next('/');
      }
    },
  },

  {
    // « Mes données » (PC122) : plein écran, sans le shell de l'app. Seule route qu'un compte banni
    // peut afficher (PC123, App.vue + bannedMayShowRoute) : l'API ne lui ouvre que /api/me/privacy.
    path: MY_DATA_PATH,
    name: MY_DATA_ROUTE_NAME,
    component: () => import('./views/MyData/MyDataView.vue'),
    meta: { overlay: true, title: 'Mes données · Synco' },
  },

  {
    path: '/invite/:code',
    name: 'InviteView',
    component: InviteView,
    props: true,
  },

  {
    path: '/invite/vocal/:code',
    name: 'GuestVoiceView',
    component: () => import('./views/GuestVoiceView.vue'),
    props: true,
  },

  {
    path: '/:orgId',
    // La query est reconduite : sur mobile on entre dans une organisation par
    // `/<orgId>?showView=0`, qui demande d'afficher les barres plutôt que le
    // contenu. La perdre ici faisait atterrir sur l'accueil en plein écran,
    // barres masquées — et la flèche de retour n'avait alors plus d'autre
    // choix que de ressortir de l'organisation.
    redirect: (to: any) => ({
      name: 'OrgHome',
      params: { orgId: to.params.orgId },
      query: to.query,
      hash: to.hash
    })
  },

  {
    path: '/:orgId',
    name: 'OrgLayout',
    component: OrgLayout,
    props: true,
    children: [
      {
        path: 'home',
        name: 'OrgHome',
        props: true,
        component: OrgHome,
      },
      {
        path: 'settings',
        name: 'OrgSettings',
        props: true,
        component: SettingsLayout,
        
        children: [
          {
            path: 'general',
            name: 'OrgSettingsGeneral',
            props: true,
            component: GeneralSettings,
          },
          {
            path: 'members',
            name: 'OrgSettingsMembers',
            props: true,
            component: MembersSettings,
          },
          {
            path: 'webhooks',
            name: 'OrgSettingsWebhooks',
            props: true,
            component: WebhooksSettings,
          },
          {
            path: 'roles',
            name: 'OrgSettingsRoles',
            props: true,
            component: () => import('./views/OrgSpace/views/settings/views/RolesSettings.vue'),
          },
          {
            path: 'ai',
            name: 'OrgSettingsAI',
            props: true,
            component: () => import('./views/OrgSpace/views/settings/views/AISettings.vue'),
          },
          // Sous-pages de Synco AI (anciens onglets) : une entrée chacune sous « Synco AI » dans la barre.
          {
            path: 'ai/members',
            name: 'OrgSettingsAIMembers',
            component: () => import('./views/OrgSpace/views/settings/views/AISettingsSection.vue'),
          },
          {
            path: 'ai/runtime',
            name: 'OrgSettingsAIRuntime',
            component: () => import('./views/OrgSpace/views/settings/views/AISettingsSection.vue'),
          },
          {
            path: 'ai/security',
            name: 'OrgSettingsAISecurity',
            component: () => import('./views/OrgSpace/views/settings/views/AISettingsSection.vue'),
          },
          {
            path: 'storage',
            name: 'OrgSettingsStorage',
            props: true,
            component: () => import('./views/OrgSpace/views/settings/views/StorageSettings.vue'),
          },
          {
            path: 'links',
            name: 'OrgSettingsLinks',
            props: true,
            component: () => import('./views/OrgSpace/views/settings/views/LinksSettings.vue'),
          },
          {
            path: 'stats',
            name: 'OrgSettingsStats',
            props: true,
            component: () => import('./views/OrgSpace/views/settings/views/StatsSettings.vue'),
          }
        ]

      },
      {
        path: 'home/:threadId',
        name: 'OrgThreadHome',
        props: true,
        component: ThreadLayout,
      },
      {
        path: 'chat',
        name: 'OrgChat',
        props: true,
        component: ChatView,
      },
      {
        path: 'chat/:userId',
        name: 'OrgThreadChat',
        props: true,
        component: ChatView,
      },
      {
        path: 'chat/privateMeet/:userId',
        name: 'OrgThreadChatPrivateMeet',
        props: true,
        component: ChatView,
      },
      
      {
        path: ':spaceId',
        name: 'SpaceView',
        component: SpaceView,
        props: true,
      },
      {
        path: ':spaceId/:threadId',
        name: 'SpaceThreadView',
        component: ThreadLayout,
        props: true,
      },
      {
        path: ':spaceId/files',
        name: 'SpaceFiles',
        component: SpaceFiles,
        props: true,
      },
      {
        path: 'ai',
        name: 'OrgAI',
        component: () => import('./views/OrgSpace/views/OrgAI.vue'),
        props: true,
      },
      {
        path: 'tasks',
        name: 'TasksGlobal',
        component: () => import('./views/OrgSpace/views/TasksGlobal.vue'),
        props: true,
      },
      {
        path: 'tasks/archived',
        name: 'TasksGlobalArchived',
        component: () => import('./views/OrgSpace/views/TasksArchive.vue'),
        props: true,
      },
      {
        path: 'agenda',
        name: 'AgendaGlobal',
        component: () => import('./views/OrgSpace/views/Agenda/AgendaView.vue'),
        props: true,
      },
      {
        path: ':spaceId/tasks',
        name: 'TasksSpace',
        component: () => import('./views/OrgSpace/views/TasksSpace.vue'),
        props: true,
      },
      {
        path: ':spaceId/tasks/archived',
        name: 'TasksSpaceArchived',
        component: () => import('./views/OrgSpace/views/TasksArchive.vue'),
        props: true,
      }

    ]
  },

  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }

]



const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior(to, _from, _savedPosition) 
  {

    if (to.hash && (to.hash.includes('state=') || to.hash.includes('access_token='))) 
    {
      return false;
    }

    if (to.hash) 
    {
      const el = document.querySelector(to.hash);
      if (el) return { top: (el as HTMLElement).offsetTop, behavior: 'smooth' };
    }

    return { top: 0 };

  }
});

// Plus de View Transition à chaque navigation : elle figeait la page sur une capture le temps de l'animation et
// étirait la carte de l'organisation en plein écran (déformée, souvent sur l'état « chargement »). L'ouverture
// d'une organisation est une apparition échelonnée en CSS (style.css, « Apparition échelonnée »).

trackNavDirection(router);
// Onglets de l'app de bureau (inerte ailleurs) : chaque navigation s'inscrit dans l'onglet actif.
installAppTabs(router);

router.beforeEach((to: any, from: any, next: any) => {
  // Sens de la navigation liste <-> organisation, lu par App.vue pour n'animer que ce passage (orgOpen.ts).
  const isOrg = (r: any) => r.matched?.some((m: any) => m.name === 'OrgLayout');
  orgNav.value = from.name === 'OrgSelection' && isOrg(to) ? 'open'
    : isOrg(from) && to.name === 'OrgSelection' ? 'close'
    : null;

  const title = to.meta.title as string;

  if (title) {
    document.title = title;

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute('content', title);
    } else {
      const meta = document.createElement('meta');
      meta.setAttribute('property', 'og:title');
      meta.setAttribute('content', title);
      document.head.appendChild(meta);
    }
  }

  next();
});



export default router
