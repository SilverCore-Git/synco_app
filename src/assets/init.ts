import sfetch from "./utils/sfetch";
import { isLoaded, organizations, user, openedOrg } from "./var";
import router from "../router";
import { restoredLaunchPath } from "./appTabs";

// Premiers segments de route qui ne sont pas un identifiant d'organisation (router.ts).
const NON_ORG_SEGMENTS = ['invite', 'root', 'support', 'support-panel'];

class Init 
{

    constructor () {}

    // onStep : appelé après CHAQUE sous-requête (pas juste à la toute fin),
    // pour que App.vue puisse faire avancer sa barre de progression au fil
    // de l'eau plutôt que de rester figée pendant tout le Promise.all.
    public async run(onStep?: (label: string) => void)
    {
        const step = async (label: string, p: Promise<void>) => {
            await p;
            onStep?.(label);
        };
        try {
            await Promise.all([
                step('user', this.InitUser()),
                step('orgs', this.initOrg()),
                step('openedOrg', this.initOpenedOrg())
            ]);
        }
        catch (e) {
            console.log(e);
        }
        finally {
            isLoaded.value = true;
        }
    }

    private async InitUser()
    {
        const res = await sfetch('/api/users/me');
        // Une réponse d'erreur (compte banni, jeton rejeté...) reste un JSON
        // parfaitement valide : l'affecter à `user` ferait passer l'app pour
        // chargée avec un utilisateur fantôme, sans id ni clés E2EE.
        if (!res.ok) return;
        user.value = await res.json();
    }


    private async initOrg()
    {
        const orgs = await sfetch('/api/users/me/organizations').then(res => res.json());
        organizations.value = Array.isArray(orgs) ? orgs : [];
    }

    private async initOpenedOrg()
    {
        const path = window.location.pathname;
        let orgId = path.split('/')[1];

        // No org in the URL (fresh launch landing on "/"): fall back to the
        // last org the user had open, so the app doesn't always restart on
        // the org selection screen.
        const isFreshLaunch = !orgId;

        // App de bureau : les onglets de la session précédente sont restaurés (appTabs.ts), on rouvre
        // l'onglet actif tel qu'il était — y compris l'accueil — plutôt que la dernière organisation.
        const restoredPath = isFreshLaunch ? restoredLaunchPath() : null;
        if (restoredPath !== null) {
            if (restoredPath === '/') return;
            const first = restoredPath.split(/[/?#]/)[1] ?? '';
            if (first && !NON_ORG_SEGMENTS.includes(first)) {
                try {
                    const res = await sfetch(`/api/orgs/${first}`);
                    if (res.ok) openedOrg.value = await res.json();
                } catch (e) {
                    console.error('Failed to prefetch org', e);
                }
            }
            // Organisation devenue inaccessible : OrgLayout renvoie à la liste, comme pour un lien périmé.
            router.replace(restoredPath);
            return;
        }

        if (isFreshLaunch) {
            orgId = localStorage.getItem('lastOpenedOrgId') || '';
        }

        if (orgId && !['invite', 'root'].includes(orgId)) {
            try {
                const res = await sfetch(`/api/orgs/${orgId}`);
                if (res.ok) {
                    openedOrg.value = await res.json();
                    if (isFreshLaunch) {
                        // showView explicite : sur mobile (OrgLayout.showRouterView),
                        // l'absence du paramètre atterrit correctement sur le contenu
                        // par défaut, mais un lien explicite est plus robuste et évite
                        // toute ambiguïté si cette logique change côté OrgLayout.
                        router.replace({ name: 'OrgHome', params: { orgId }, query: { showView: '1' } });
                    }
                } else if (isFreshLaunch) {
                    // Org no longer accessible (left, deleted...): drop the stale preference.
                    localStorage.removeItem('lastOpenedOrgId');
                }
            } catch (e) {
                console.error('Failed to prefetch org', e);
            }
        }
    }

}


/**
 * Relit l'utilisateur courant. `required` : lève si le serveur ne répond pas, au lieu de garder
 * silencieusement la copie du chargement de la page (indispensable avant un contrôle E2EE).
 */
export const refetchUser = async (opts?: { required?: boolean }) => {
    const res = await sfetch('/api/users/me');
    if (!res.ok) {
        if (opts?.required) throw new Error(`Utilisateur non relu (HTTP ${res.status})`);
        return;
    }
    user.value = await res.json();
}

export default new Init();