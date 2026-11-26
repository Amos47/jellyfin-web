// Personal fork: a discovery list's page (#/discoverylist?listId=…&serverId=…), after Sharkfin's list page.
import { createDiscoveryListLoader } from 'components/discoveryList/discoveryListPage';
import loading from 'components/loading/loading';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import LibraryMenu from 'scripts/libraryMenu';

export default function (view, params) {
    const apiClient = params.serverId ? ServerConnections.getApiClient(params.serverId) : ServerConnections.currentApiClient();
    const serverId = params.serverId || apiClient.serverId();
    const loader = createDiscoveryListLoader(view, params.listId || '', serverId, apiClient);

    const setTitle = () => {
        LibraryMenu.setTitle(view.querySelector('.discoveryList-title')?.textContent || '');
    };

    // Back from a film keeps the page as drawn (and its scroll position) unless the last load failed; the films'
    // played and favourite buttons follow the user's changes on their own
    view.addEventListener('viewshow', function (e) {
        loading.show();
        loader.show(e.detail.isRestored)
            .then(setTitle)
            .catch(error => console.error('[DiscoveryList] failed to load the list', error))
            .finally(() => loading.hide());
    });
}
