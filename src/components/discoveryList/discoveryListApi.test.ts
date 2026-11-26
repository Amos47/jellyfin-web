import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { getListActionQueue, getListActions, getListPage } from './discoveryListApi';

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
        getUrl: (path: string, query?: Record<string, unknown>) => {
            const search = query ?
                '?' + Object.entries(query).map(([k, v]) => `${k}=${String(v)}`).join('&') :
                '';
            return `https://server/${path}${search}`;
        },
        ajax: vi.fn(ajax)
    };
    return { apiClient: fake as unknown as ApiClient, ajax: fake.ajax };
}

const PAGE_QUERY = '?Fields=PrimaryImageAspectRatio,Overview&EnableImageTypes=Primary,Backdrop,Thumb,Logo&EnableUserData=true';

describe('discoveryListApi', () => {
    describe('getListPage', () => {
        it('returns the page', async () => {
            const page = { Id: 'l1', Title: 'Best of 2025', Items: [] };
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(page));

            await expect(getListPage(apiClient, 'l1')).resolves.toEqual(page);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: `https://server/Discovery/Lists/l1/Page${PAGE_QUERY}`,
                dataType: 'json'
            });
        });

        it('returns null on 404', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(404)));

            await expect(getListPage(apiClient, 'l1')).resolves.toBeNull();
        });

        it('throws on 500', async () => {
            const failure = response(500);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(getListPage(apiClient, 'l1')).rejects.toBe(failure);
        });

        it('encodes a user list id once', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ Id: 'user:abc', Items: [] }));

            await getListPage(apiClient, 'user:abc');

            expect(ajax).toHaveBeenCalledWith(expect.objectContaining({
                url: `https://server/Discovery/Lists/user%3Aabc/Page${PAGE_QUERY}`
            }));
        });
    });

    describe('getListActions', () => {
        it('returns the actions', async () => {
            const actions = [{ Id: 'watch-trailers', Label: 'Watch trailers', Icon: 'play', Kind: 'play-queue' }];
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(actions));

            await expect(getListActions(apiClient, 'user:abc')).resolves.toEqual(actions);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Discovery/Lists/user%3Aabc/Actions',
                dataType: 'json'
            });
        });

        it('returns [] on 404', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(404)));

            await expect(getListActions(apiClient, 'l1')).resolves.toEqual([]);
        });
    });

    describe('getListActionQueue', () => {
        it('returns ItemIds', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ItemIds: ['a', 'b'] }));

            await expect(getListActionQueue(apiClient, 'l1', 'watch-trailers')).resolves.toEqual(['a', 'b']);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Discovery/Lists/l1/Actions/watch-trailers/Queue',
                dataType: 'json'
            });
        });

        it('returns [] without ItemIds', async () => {
            const { apiClient } = createApiClient(() => Promise.resolve({}));

            await expect(getListActionQueue(apiClient, 'l1', 'watch-trailers')).resolves.toEqual([]);
        });

        it('throws on failure', async () => {
            const failure = response(404);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(getListActionQueue(apiClient, 'l1', 'watch-trailers')).rejects.toBe(failure);
        });
    });
});
