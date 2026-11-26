// Personal fork: a discovery list's page (#/discoverylist?listId=…&serverId=…), after Sharkfin's list page.
import { renderDiscoveryListPage } from 'components/discoveryList/discoveryListPage';
import loading from 'components/loading/loading';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import LibraryMenu from 'scripts/libraryMenu';

export default function (view, params) {
    const apiClient = params.serverId ? ServerConnections.getApiClient(params.serverId) : ServerConnections.currentApiClient();
    const serverId = params.serverId || apiClient.serverId();

    const setTitle = () => {
        LibraryMenu.setTitle(view.querySelector('.discoveryList-title')?.textContent || '');
    };

    view.addEventListener('viewshow', function (e) {
        // Back from a film: the page was kept as drawn, with its scroll position; the films' played and favourite
        // buttons follow the user's changes on their own
        if (e.detail.isRestored) {
            setTitle();
            return;
        }

        loading.show();
        renderDiscoveryListPage(view, params.listId || '', serverId, apiClient)
            .then(setTitle)
            .catch(error => console.error('[DiscoveryList] failed to load the list', error))
            .finally(() => loading.hide());
    });
}
