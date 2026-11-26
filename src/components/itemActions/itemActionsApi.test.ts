import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { getActionQueue, getItemActions, loadItemActions, runItemAction } from './itemActionsApi';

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

describe('itemActionsApi', () => {
    describe('loadItemActions', () => {
        it('is not failed on 404', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(404)));
            await expect(loadItemActions(apiClient, 'i1')).resolves.toEqual({ actions: [], failed: false });
        });

        it('is failed on 500', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(500)));
            await expect(loadItemActions(apiClient, 'i1')).resolves.toEqual({ actions: [], failed: true });
        });

        it('is failed on a network error', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(new TypeError('network')));
            await expect(loadItemActions(apiClient, 'i1')).resolves.toEqual({ actions: [], failed: true });
        });
    });

    describe('getItemActions', () => {
        it('returns the actions', async () => {
            const actions = [{ Id: 'save', Label: 'Save', Icon: 'bookmark', Kind: 'toggle', State: 'off' }];
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(actions));

            await expect(getItemActions(apiClient, 'i1')).resolves.toEqual(actions);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Items/i1/Actions',
                dataType: 'json'
            });
        });

        it('returns [] on 404', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(404)));

            await expect(getItemActions(apiClient, 'i1')).resolves.toEqual([]);
        });

        it('returns [] on a network error', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(new TypeError('Failed to fetch')));

            await expect(getItemActions(apiClient, 'i1')).resolves.toEqual([]);
        });
    });

    describe('runItemAction', () => {
        it('posts to Actions/download and returns the body', async () => {
            const updated = { Id: 'download', Label: 'Requested', Icon: 'download', Kind: 'request', State: 'requested' };
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(updated));

            await expect(runItemAction(apiClient, 'i1', 'download')).resolves.toEqual(updated);
            expect(ajax).toHaveBeenCalledWith({
                type: 'POST',
                url: 'https://server/Items/i1/Actions/download',
                dataType: 'json'
            });
        });

        it('throws on failure', async () => {
            const failure = response(400);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(runItemAction(apiClient, 'i1', 'download')).rejects.toBe(failure);
        });
    });

    describe('getActionQueue', () => {
        it('returns ItemIds', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ItemIds: ['a', 'b'], Items: [] }));

            await expect(getActionQueue(apiClient, 'i1', 'watch-trailer')).resolves.toEqual(['a', 'b']);
            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Items/i1/Actions/watch-trailer/Queue',
                dataType: 'json'
            });
        });

        it('sends listId when given', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ItemIds: ['a'] }));

            await getActionQueue(apiClient, 'i1', 'watch-trailer', 'user:abc');

            expect(ajax).toHaveBeenCalledWith({
                type: 'GET',
                url: 'https://server/Items/i1/Actions/watch-trailer/Queue?listId=user:abc',
                dataType: 'json'
            });
        });

        it('omits listId when not given', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ItemIds: ['a'] }));

            await getActionQueue(apiClient, 'i1', 'watch-trailer');

            expect(ajax.mock.calls[0][0].url).not.toContain('listId');
        });

        it('returns [] without ItemIds', async () => {
            const { apiClient } = createApiClient(() => Promise.resolve({}));

            await expect(getActionQueue(apiClient, 'i1', 'watch-trailer')).resolves.toEqual([]);
        });

        it('throws on failure', async () => {
            const failure = response(404);
            const { apiClient } = createApiClient(() => Promise.reject(failure));

            await expect(getActionQueue(apiClient, 'i1', 'watch-trailer')).rejects.toBe(failure);
        });
    });
});
