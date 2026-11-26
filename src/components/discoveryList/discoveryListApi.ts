import type { ApiClient } from 'jellyfin-apiclient';

import type { ItemAction } from '../itemActions/itemActionsTypes';
import type { DiscoveryListPage } from './discoveryListTypes';

function listPath(listId: string, suffix: string): string {
    return `Discovery/Lists/${encodeURIComponent(listId)}/${suffix}`;
}

/** The list's page. Null when the server doesn't know the list (or has no list routes). Other failures throw. */
export async function getListPage(apiClient: ApiClient, listId: string): Promise<DiscoveryListPage | null> {
    try {
        return await apiClient.ajax({
            type: 'GET',
            url: apiClient.getUrl(listPath(listId, 'Page'), {
                Fields: 'PrimaryImageAspectRatio,Overview',
                EnableImageTypes: 'Primary,Backdrop,Thumb,Logo',
                EnableUserData: true
            }),
            dataType: 'json'
        }) as DiscoveryListPage;
    } catch (error) {
        if (error instanceof Response && error.status === 404) return null;
        throw error;
    }
}

/** The server's actions for a list. Empty on 404 or any failure. */
export async function getListActions(apiClient: ApiClient, listId: string): Promise<ItemAction[]> {
    try {
        const actions = await apiClient.ajax({
            type: 'GET',
            url: apiClient.getUrl(listPath(listId, 'Actions')),
            dataType: 'json'
        }) as ItemAction[];
        return actions ?? [];
    } catch {
        return [];
    }
}

/** The item ids a list's play-queue action plays, in order. Throws on failure. */
export async function getListActionQueue(apiClient: ApiClient, listId: string, actionId: string): Promise<string[]> {
    const queue = await apiClient.ajax({
        type: 'GET',
        url: apiClient.getUrl(listPath(listId, `Actions/${actionId}/Queue`)),
        dataType: 'json'
    }) as { ItemIds?: string[] };
    return queue.ItemIds ?? [];
}
