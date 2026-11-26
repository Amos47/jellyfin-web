import type { ApiClient } from 'jellyfin-apiclient';

import type { GetResult, ShowSeasons } from './showSeasonsTypes';

/** Every season of a show with the server's states. Resolves null on 404 (a stock server); other failures throw. */
export async function getFullSeasons(apiClient: ApiClient, seriesId: string): Promise<ShowSeasons | null> {
    try {
        return await apiClient.ajax({
            type: 'GET',
            url: apiClient.getUrl(`Shows/${seriesId}/FullSeasons`),
            dataType: 'json'
        }) as ShowSeasons;
    } catch (error) {
        if (error instanceof Response && error.status === 404) {
            return null;
        }

        throw error;
    }
}

async function postGet(apiClient: ApiClient, path: string): Promise<GetResult> {
    try {
        await apiClient.ajax({ type: 'POST', url: apiClient.getUrl(path) });
        return 'requested';
    } catch (error) {
        if (error instanceof Response && error.status === 409) {
            return 'alreadyOnItsWay';
        }

        throw error;
    }
}

/** Asks the server to get one season. Never pulls other seasons. */
export function getSeason(apiClient: ApiClient, seriesId: string, seasonNumber: number): Promise<GetResult> {
    return postGet(apiClient, `Shows/${seriesId}/Seasons/${seasonNumber}/Get`);
}

/** Asks the server to get every season that can be got. */
export function getAllSeasons(apiClient: ApiClient, seriesId: string): Promise<GetResult> {
    return postGet(apiClient, `Shows/${seriesId}/GetAll`);
}
