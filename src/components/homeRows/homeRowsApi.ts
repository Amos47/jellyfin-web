import type { ApiClient } from 'jellyfin-apiclient';

import type {
    HomeRowConfiguration,
    HomeRowInstance,
    HomeRowItems,
    HomeRowProviders,
    HomeRowSaveErrors
} from './homeRowsTypes';

const API_VERSION = 1;

/** Answers that are known for the session, per server id. Failures that might be transient aren't cached. */
const supportCache = new Map<string, boolean>();

/** Events target: `'changed'` is triggered after the user's layout is saved or reset. */
export const homeRowsEvents = {};

function getStatus(error: unknown): number | undefined {
    return error instanceof Response ? error.status : undefined;
}

function sendJson(apiClient: ApiClient, type: 'PUT', path: string, body: unknown) {
    return apiClient.ajax({
        type,
        url: apiClient.getUrl(path),
        data: JSON.stringify(body),
        contentType: 'application/json'
    });
}

async function saveRows(apiClient: ApiClient, path: string, rows: HomeRowInstance[]): Promise<HomeRowSaveErrors | null> {
    try {
        await sendJson(apiClient, 'PUT', path, { Rows: rows });
        return null;
    } catch (error) {
        if (error instanceof Response && error.status === 400) {
            const body = await error.json() as { errors?: HomeRowSaveErrors };
            return body.errors ?? {};
        }

        throw error;
    }
}

export type HomeRowsSupport = 'supported' | 'unsupported' | 'unknown';

/**
 * Whether this server has the fork's HomeRows API. 'unsupported' is a 404 or another API version, and is asked once
 * per server per session. Any other failure is 'unknown' and is asked again next time.
 */
export async function getHomeRowsSupport(apiClient: ApiClient): Promise<HomeRowsSupport> {
    const serverId = apiClient.serverId();
    const cached = supportCache.get(serverId);
    if (cached !== undefined) {
        return cached ? 'supported' : 'unsupported';
    }

    try {
        const configuration = await getHomeRowsConfiguration(apiClient);
        const supported = configuration?.ApiVersion === API_VERSION;
        supportCache.set(serverId, supported);
        return supported ? 'supported' : 'unsupported';
    } catch (error) {
        if (getStatus(error) === 404) {
            supportCache.set(serverId, false);
            return 'unsupported';
        }

        return 'unknown';
    }
}

/** Whether this server has the fork's HomeRows API; false when that can't be told. */
export async function isHomeRowsSupported(apiClient: ApiClient): Promise<boolean> {
    return (await getHomeRowsSupport(apiClient)) === 'supported';
}

/** Clears the support cache. For tests. */
export function clearHomeRowsSupportCache() {
    supportCache.clear();
}

/**
 * The user's effective layout. `expand` asks for one row per picked list (derived ids, no titles), for Home only:
 * the server rejects saving derived ids, so the editor and the support check use the plain layout.
 */
export function getHomeRowsConfiguration(
    apiClient: ApiClient,
    { expand = false }: { expand?: boolean } = {}
): Promise<HomeRowConfiguration> {
    return apiClient.ajax({
        type: 'GET',
        url: apiClient.getUrl('HomeRows/Configuration', expand ? { expand: true } : undefined),
        dataType: 'json'
    }) as Promise<HomeRowConfiguration>;
}

export function getHomeRowProviders(apiClient: ApiClient): Promise<HomeRowProviders> {
    return apiClient.ajax({
        type: 'GET',
        url: apiClient.getUrl('HomeRows/Providers'),
        dataType: 'json'
    }) as Promise<HomeRowProviders>;
}

export function getHomeRowItems(
    apiClient: ApiClient,
    rowId: string,
    { startIndex = 0, limit = 20 }: { startIndex?: number; limit?: number }
): Promise<HomeRowItems> {
    return apiClient.ajax({
        type: 'GET',
        url: apiClient.getUrl(`HomeRows/${rowId}/Items`, {
            startIndex,
            limit,
            fields: 'PrimaryImageAspectRatio',
            imageTypeLimit: 1,
            enableImageTypes: 'Primary,Backdrop,Thumb'
        }),
        dataType: 'json'
    }) as Promise<HomeRowItems>;
}

/** Saves the user's own layout. Resolves null when saved, or the validation errors on 400. */
export function saveHomeRowsConfiguration(apiClient: ApiClient, rows: HomeRowInstance[]) {
    return saveRows(apiClient, 'HomeRows/Configuration', rows);
}

/** Removes the user's own layout, so they inherit the household default again. */
export async function resetHomeRowsConfiguration(apiClient: ApiClient): Promise<void> {
    await apiClient.ajax({ type: 'DELETE', url: apiClient.getUrl('HomeRows/Configuration') });
}

/** Saves the household default. Admins only. */
export function saveHomeRowsDefault(apiClient: ApiClient, rows: HomeRowInstance[]) {
    return saveRows(apiClient, 'HomeRows/DefaultConfiguration', rows);
}

/** Removes the household default. Admins only. */
export async function removeHomeRowsDefault(apiClient: ApiClient): Promise<void> {
    await apiClient.ajax({ type: 'DELETE', url: apiClient.getUrl('HomeRows/DefaultConfiguration') });
}
