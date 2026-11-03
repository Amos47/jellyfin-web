import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

const mocks = vi.hoisted(() => ({
    isHomeRowsSupported: vi.fn(),
    loadHomeRows: vi.fn(),
    fetchQuery: vi.fn()
}));

vi.mock('components/homeRows/homeRowsApi', () => ({ isHomeRowsSupported: mocks.isHomeRowsSupported }));
vi.mock('components/homeRows/homeRowsHome', () => ({ loadHomeRows: mocks.loadHomeRows }));
vi.mock('utils/query/queryClient', () => ({ queryClient: { fetchQuery: mocks.fetchQuery } }));
vi.mock('hooks/api/useUserViews', () => ({ getUserViewsQuery: vi.fn() }));
vi.mock('lib/jellyfin-apiclient/ServerConnections', () => ({ default: { getApi: vi.fn() } }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));
vi.mock('utils/dashboard', () => ({ default: { navigate: vi.fn() } }));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));
vi.mock('elements/emby-itemscontainer/emby-itemscontainer', () => ({}));
vi.mock('elements/emby-scroller/emby-scroller', () => ({}));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('components/homesections/sections/activeRecordings', () => ({}));
vi.mock('components/homesections/sections/libraryButtons', () => ({}));
vi.mock('components/homesections/sections/libraryTiles', () => ({}));
vi.mock('components/homesections/sections/liveTv', () => ({}));
vi.mock('components/homesections/sections/nextUp', () => ({}));
vi.mock('components/homesections/sections/recentlyAdded', () => ({}));
vi.mock('components/homesections/sections/resume', () => ({}));

const apiClient = { serverId: () => 's', getCurrentUserId: () => 'u' } as unknown as ApiClient;

describe('homesections.loadSections', () => {
    let loadSections: (elem: HTMLElement, apiClient: ApiClient, user: unknown, userSettings: unknown) => Promise<unknown>;

    beforeAll(async () => {
        ({ loadSections } = await import('components/homesections/homesections'));
    });

    beforeEach(() => {
        mocks.fetchQuery.mockResolvedValue({ Items: [] });
        mocks.loadHomeRows.mockResolvedValue(undefined);
    });

    it('draws HomeRows when the server supports them', async () => {
        mocks.isHomeRowsSupported.mockResolvedValue(true);
        const elem = document.createElement('div');

        await loadSections(elem, apiClient, { Id: 'u' }, {});

        expect(mocks.loadHomeRows).toHaveBeenCalledWith(elem, apiClient);
        expect(mocks.fetchQuery).not.toHaveBeenCalled();
    });

    it('keeps the stock home sections on a server without HomeRows', async () => {
        mocks.isHomeRowsSupported.mockResolvedValue(false);
        const elem = document.createElement('div');

        await loadSections(elem, apiClient, { Id: 'u' }, {});

        expect(mocks.loadHomeRows).not.toHaveBeenCalled();
        expect(mocks.fetchQuery).toHaveBeenCalled();
    });
});
