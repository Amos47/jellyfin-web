import type { ApiClient } from 'jellyfin-apiclient';

import type { ItemAction } from './itemActionsTypes';

/**
 * The server's actions for an item. A 404 (stock server) is no actions and not a failure;
 * any other error is no actions with `failed: true`, so callers can tell "none" from "unknown".
 */
export async function loadItemActions(apiClient: ApiClient, itemId: string): Promise<{ actions: ItemAction[]; failed: boolean }> {
    try {
        const actions = await apiClient.ajax({
            type: 'GET',
            url: apiClient.getUrl(`Items/${itemId}/Actions`),
            dataType: 'json'
        }) as ItemAction[];
        return { actions: actions ?? [], failed: false };
    } catch (error) {
        return { actions: [], failed: !(error instanceof Response && error.status === 404) };
    }
}

/** The server's actions for an item. Empty on 404 or any failure, so a stock server shows no extra buttons. */
export async function getItemActions(apiClient: ApiClient, itemId: string): Promise<ItemAction[]> {
    return (await loadItemActions(apiClient, itemId)).actions;
}

/** Runs an action and resolves the updated action. Throws on failure. */
export function runItemAction(apiClient: ApiClient, itemId: string, actionId: string): Promise<ItemAction> {
    return apiClient.ajax({
        type: 'POST',
        url: apiClient.getUrl(`Items/${itemId}/Actions/${actionId}`),
        dataType: 'json'
    }) as Promise<ItemAction>;
}

/** The item ids a play-queue action plays, in order. `listId` scopes the queue to a list. Throws on failure. */
export async function getActionQueue(apiClient: ApiClient, itemId: string, actionId: string, listId?: string): Promise<string[]> {
    const path = `Items/${itemId}/Actions/${actionId}/Queue`;
    const queue = await apiClient.ajax({
        type: 'GET',
        url: listId ? apiClient.getUrl(path, { listId }) : apiClient.getUrl(path),
        dataType: 'json'
    }) as { ItemIds?: string[] };
    return queue.ItemIds ?? [];
}
