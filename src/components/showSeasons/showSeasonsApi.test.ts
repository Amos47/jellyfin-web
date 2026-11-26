import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { getAllSeasons, getFullSeasons, getSeason } from './showSeasonsApi';

interface AjaxRequest {
    type: string;
    url: string;
    dataType?: string;
}

function response(status: number, body?: unknown): Response {
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

function createApiClient(ajax: (request: AjaxRequest) => Promise<unknown>) {
    const fake = {
        getUrl: (path: string) => `https://server/${path}`,
        ajax: vi.fn(ajax)
    };
    return { apiClient: fake as unknown as ApiClient, ajax: fake.ajax };
}

describe('showSeasonsApi', () => {
    describe('getFullSeasons', () => {
        it('returns the page', async () => {
            const page = { CanGetSeries: true, GetSeriesSeasonCount: 1, Seasons: [] };
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(page));

            await expect(getFullSeasons(apiClient, 's1')).resolves.toEqual(page);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Shows/s1/FullSeasons',
                dataType: 'json'
            });
        });

        it('returns null on 404', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(404)));

            await expect(getFullSeasons(apiClient, 's1')).resolves.toBeNull();
        });

        it('throws on 500', async () => {
            const failure = response(500);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(getFullSeasons(apiClient, 's1')).rejects.toBe(failure);
        });
    });

    describe('getSeason', () => {
        it('posts to Seasons/4/Get', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(undefined));

            await expect(getSeason(apiClient, 's1', 4)).resolves.toBe('requested');
            expect(ajax).toHaveBeenCalledWith({ type: 'POST', url: 'https://server/Shows/s1/Seasons/4/Get' });
        });

        it('answers alreadyOnItsWay on 409', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(409)));

            await expect(getSeason(apiClient, 's1', 4)).resolves.toBe('alreadyOnItsWay');
        });

        it('throws on 500', async () => {
            const failure = response(500);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(getSeason(apiClient, 's1', 4)).rejects.toBe(failure);
        });
    });

    describe('getAllSeasons', () => {
        it('posts to GetAll', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(undefined));

            await expect(getAllSeasons(apiClient, 's1')).resolves.toBe('requested');
            expect(ajax).toHaveBeenCalledWith({ type: 'POST', url: 'https://server/Shows/s1/GetAll' });
        });
    });
});
