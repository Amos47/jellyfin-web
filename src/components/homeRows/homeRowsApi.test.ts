import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import {
    clearHomeRowsSupportCache,
    getHomeRowItems,
    getHomeRowsConfiguration,
    getHomeRowsSupport,
    isHomeRowsSupported,
    removeHomeRowsDefault,
    saveHomeRowsConfiguration,
    saveHomeRowsDefault
} from './homeRowsApi';

interface AjaxRequest {
    type: string;
    url: string;
    data?: string;
    contentType?: string;
    dataType?: string;
}

function response(status: number, body?: unknown): Response {
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
}

function createApiClient(ajax: (request: AjaxRequest) => Promise<unknown>, serverId = 'server1') {
    const fake = {
        serverId: () => serverId,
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

describe('homeRowsApi', () => {
    beforeEach(() => {
        clearHomeRowsSupportCache();
    });

    describe('getHomeRowsSupport', () => {
        it('tells a 404 from a failure it cannot read', async () => {
            const missing = createApiClient(() => Promise.reject(response(404)));
            const broken = createApiClient(() => Promise.reject(response(500)));

            await expect(getHomeRowsSupport(missing.apiClient)).resolves.toBe('unsupported');
            clearHomeRowsSupportCache();
            await expect(getHomeRowsSupport(broken.apiClient)).resolves.toBe('unknown');
        });
    });

    describe('getHomeRowsSupport answers', () => {
        it('another API version is unsupported, asked once', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ApiVersion: 2, Rows: [] }));

            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            expect(ajax).toHaveBeenCalledTimes(1);
        });

        it.each([ 400, 403, 405, 410 ])('a %i (say from a proxy) is unsupported, asked once', async status => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(response(status)));

            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            expect(ajax).toHaveBeenCalledTimes(1);
        });

        it('a page that is not JSON (an HTML 200) is unsupported, asked once', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(new SyntaxError('Unexpected token < in JSON')));

            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unsupported');
            expect(ajax).toHaveBeenCalledTimes(1);
        });

        it.each([ 401, 408, 429, 500, 502, 503 ])('a %i may pass, so it is unknown and asked again', async status => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(response(status)));

            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unknown');
            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unknown');
            expect(ajax).toHaveBeenCalledTimes(2);
        });

        it.each([
            [ 'a network error', new TypeError('Failed to fetch') ],
            [ 'a timeout', undefined ]
        ])('%s is unknown and asked again', async (_, error) => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(error));

            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unknown');
            await expect(getHomeRowsSupport(apiClient)).resolves.toBe('unknown');
            expect(ajax).toHaveBeenCalledTimes(2);
        });
    });

    describe('isHomeRowsSupported', () => {
        it('is true when the configuration reports API version 1', async () => {
            const { apiClient } = createApiClient(() => Promise.resolve({ ApiVersion: 1, Rows: [] }));

            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(true);
        });

        it('is false on 404 and caches the answer per server', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(response(404)));

            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            expect(ajax).toHaveBeenCalledTimes(1);
        });

        it('is false on a server error and retries next time', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(response(500)));

            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            expect(ajax).toHaveBeenCalledTimes(2);
        });

        it('is false on a network error and retries next time', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.reject(new TypeError('Failed to fetch')));

            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
            expect(ajax).toHaveBeenCalledTimes(2);
        });

        it('is false for an unknown API version', async () => {
            const { apiClient } = createApiClient(() => Promise.resolve({ ApiVersion: 2, Rows: [] }));

            await expect(isHomeRowsSupported(apiClient)).resolves.toBe(false);
        });

        it('caches separately per server', async () => {
            const first = createApiClient(() => Promise.reject(response(404)), 'a');
            const second = createApiClient(() => Promise.resolve({ ApiVersion: 1, Rows: [] }), 'b');

            await expect(isHomeRowsSupported(first.apiClient)).resolves.toBe(false);
            await expect(isHomeRowsSupported(second.apiClient)).resolves.toBe(true);
        });
    });

    describe('getHomeRowsConfiguration', () => {
        it('asks for the plain layout by default', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ApiVersion: 1, Rows: [] }));

            await getHomeRowsConfiguration(apiClient);

            expect(ajax.mock.calls[0][0].url).toBe('https://server/HomeRows/Configuration');
        });

        it('asks for the expanded layout when told to', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ApiVersion: 1, Rows: [] }));

            await getHomeRowsConfiguration(apiClient, { expand: true });

            expect(ajax.mock.calls[0][0].url).toBe('https://server/HomeRows/Configuration?expand=true');
        });

        it('isHomeRowsSupported uses the plain layout', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ ApiVersion: 1, Rows: [] }));

            await isHomeRowsSupported(apiClient);

            expect(ajax.mock.calls[0][0].url).toBe('https://server/HomeRows/Configuration');
        });
    });

    describe('getHomeRowItems', () => {
        it('requests the first page with the home section image options', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve({ Items: [] }));

            await getHomeRowItems(apiClient, 'abc', {});

            const request = ajax.mock.calls[0][0];
            expect(request.type).toBe('GET');
            expect(request.dataType).toBe('json');
            expect(request.url).toContain('https://server/HomeRows/abc/Items?');
            expect(request.url).toContain('startIndex=0');
            expect(request.url).toContain('limit=20');
            expect(request.url).toContain('fields=PrimaryImageAspectRatio');
            expect(request.url).toContain('imageTypeLimit=1');
            expect(request.url).toContain('enableImageTypes=Primary,Backdrop,Thumb');
        });
    });

    describe('saveHomeRowsConfiguration', () => {
        const rows = [{ Id: '00000000-0000-0000-0000-000000000000', Provider: 'next-up', Title: null, Config: {}, Enabled: true }];

        it('PUTs the rows as JSON and resolves null on success', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(response(204)));

            await expect(saveHomeRowsConfiguration(apiClient, rows)).resolves.toBeNull();

            const request = ajax.mock.calls[0][0];
            expect(request.type).toBe('PUT');
            expect(request.url).toBe('https://server/HomeRows/Configuration');
            expect(request.contentType).toBe('application/json');
            expect(JSON.parse(request.data ?? '')).toEqual({ Rows: rows });
        });

        it('resolves the validation errors on 400', async () => {
            const errors: Record<string, string[]> = {};
            errors['rows[0].limit'] = ['Must be at most 50.'];
            const { apiClient } = createApiClient(() => Promise.reject(response(400, { title: 'One or more validation errors occurred.', errors })));

            await expect(saveHomeRowsConfiguration(apiClient, rows)).resolves.toEqual(errors);
        });

        it('rejects on a server error', async () => {
            const { apiClient } = createApiClient(() => Promise.reject(response(500)));

            await expect(saveHomeRowsConfiguration(apiClient, rows)).rejects.toBeDefined();
        });
    });

    describe('household default', () => {
        it('saves with PUT and removes with DELETE', async () => {
            const { apiClient, ajax } = createApiClient(() => Promise.resolve(response(204)));

            await saveHomeRowsDefault(apiClient, []);
            await removeHomeRowsDefault(apiClient);

            expect(ajax.mock.calls[0][0]).toMatchObject({ type: 'PUT', url: 'https://server/HomeRows/DefaultConfiguration' });
            expect(ajax.mock.calls[1][0]).toMatchObject({ type: 'DELETE', url: 'https://server/HomeRows/DefaultConfiguration' });
        });
    });
});
