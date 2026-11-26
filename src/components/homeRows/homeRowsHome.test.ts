import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { getBackdropShape, getPortraitShape, getSquareShape } from 'components/cardbuilder/utils/shape';

import { loadLibraryButtons } from 'components/homesections/sections/libraryButtons';
import { loadLibraryTiles } from 'components/homesections/sections/libraryTiles';

import { discoveryListUrl } from 'components/discoveryList/discoveryListUrl';

import { fetchRowItems, getHomeRowTitle, getRowCardOptions, haveHomeRowsChanged, isHomeRowsHome, isRowShown, loadHomeRows } from './homeRowsHome';
import type { HomeRowCardShape, HomeRowInstance, HomeRowItems } from './homeRowsTypes';

vi.mock('components/cardbuilder/cardBuilder', () => ({ default: { getCardsHtml: vi.fn() } }));
vi.mock('components/homesections/sections/libraryButtons', () => ({ loadLibraryButtons: vi.fn() }));
vi.mock('components/homesections/sections/libraryTiles', () => ({ loadLibraryTiles: vi.fn() }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));

const row: HomeRowInstance = { Id: 'r1', Provider: 'next-up', Title: null, Config: {}, Enabled: true, IsAvailable: true };
const items: HomeRowItems = {
    RowId: 'r1',
    Title: 'Next Up',
    Items: [ { Id: 'i1' } ],
    TotalRecordCount: 1,
    StartIndex: 0,
    Presentation: { CardShape: 'Thumb', PreferredImageType: 'Thumb' },
    Error: null
};

describe('isRowShown', () => {
    it('shows an enabled, available row with items', () => {
        expect(isRowShown(row, items)).toBe(true);
    });

    it.each([
        [ 'disabled', { ...row, Enabled: false }, items ],
        [ 'unavailable', { ...row, IsAvailable: false }, items ],
        [ 'failed to load', row, null ],
        [ 'needing configuration', row, { ...items, Error: 'needs-configuration' } ],
        [ 'reporting any other error', row, { ...items, Error: 'provider-failed' } ],
        [ 'empty', row, { ...items, Items: [] } ]
    ])('hides a row that is %s', (_, r, i) => {
        expect(isRowShown(r, i)).toBe(false);
    });
});

describe('getHomeRowTitle', () => {
    const provider = { Id: 'next-up', Name: 'Next Up (provider)', Description: '', Schema: { type: 'object' as const, properties: {} }, Defaults: {} };

    it('prefers the trimmed custom title', () => {
        expect(getHomeRowTitle({ ...row, Title: '  Mine ' }, items, provider)).toBe('Mine');
    });

    it('then the items title, the provider name, and the provider id', () => {
        expect(getHomeRowTitle(row, items, provider)).toBe('Next Up');
        expect(getHomeRowTitle(row, { ...items, Title: null }, provider)).toBe('Next Up (provider)');
        expect(getHomeRowTitle(row, null)).toBe('next-up');
    });
});

describe('getRowCardOptions', () => {
    const common = {
        showTitle: true,
        showParentTitle: true,
        overlayPlayButton: true,
        context: 'home',
        lazy: true,
        lines: 2,
        showDetailsMenu: true
    };

    it('uses wide cards with the episode image for thumb rows', () => {
        expect(getRowCardOptions({ CardShape: 'Thumb', PreferredImageType: 'Thumb' }, true)).toMatchObject({
            ...common,
            shape: getBackdropShape(true),
            preferThumb: true,
            inheritThumb: false
        });
    });

    it('Poster is portrait, Thumb and unknown shapes are landscape', () => {
        const landscape = { shape: getBackdropShape(true), preferThumb: true, inheritThumb: false };

        expect(getRowCardOptions({ CardShape: 'Poster', PreferredImageType: 'Primary' }, true))
            .toMatchObject({ shape: getPortraitShape(true), preferThumb: false });
        expect(getRowCardOptions({ CardShape: 'Thumb', PreferredImageType: 'Thumb' }, true)).toMatchObject(landscape);
        expect(getRowCardOptions({ CardShape: 'Banner' as HomeRowCardShape, PreferredImageType: 'Primary' }, true))
            .toMatchObject(landscape);
    });

    it('uses posters for poster rows', () => {
        expect(getRowCardOptions({ CardShape: 'Poster', PreferredImageType: 'Primary' }, true)).toMatchObject({
            ...common,
            shape: getPortraitShape(true),
            preferThumb: false
        });
    });

    it('uses squares for square rows', () => {
        expect(getRowCardOptions({ CardShape: 'Square', PreferredImageType: 'Primary' }, false)).toMatchObject({
            ...common,
            shape: getSquareShape(false)
        });
    });
});

describe('fetchRowItems', () => {
    it('resolves null when the request fails', async () => {
        const apiClient = {
            getUrl: (path: string) => path,
            ajax: () => Promise.reject(new Response(null, { status: 500 }))
        } as unknown as ApiClient;

        await expect(fetchRowItems(apiClient, 'r1')).resolves.toBeNull();
    });
});

interface FakeContainer extends HTMLElement {
    fetchData: () => Promise<unknown[]>;
    resume?: () => Promise<void>;
}

/** Mimics the v0 custom elements polyfill: items containers gain resume() only after a microtask. */
function upgradeLater(elem: HTMLElement, resumed: string[]) {
    const observer = new MutationObserver(() => {
        elem.querySelectorAll<FakeContainer>('.itemsContainer').forEach(container => {
            container.resume ??= () => {
                resumed.push(container.closest<HTMLElement>('.homeRow')?.dataset.rowid ?? '');
                return Promise.resolve();
            };
        });
    });
    observer.observe(elem, { childList: true, subtree: true });
    return observer;
}

const defaultRows = [
    { Id: 'a', Provider: 'library-tiles', Config: {}, Enabled: true, IsAvailable: true },
    { Id: 'b', Provider: 'next-up', Config: {}, Enabled: true, IsAvailable: true }
];

function homeApiClient(rowItems: Record<string, unknown>, rows: HomeRowInstance[] = defaultRows, requested: string[] = []) {
    return {
        serverId: () => 'home-test',
        getUrl: (path: string, query?: Record<string, unknown>) => (query ?
            `${path}?${new URLSearchParams(Object.entries(query).map(([ k, v ]) => [ k, String(v) ])).toString()}` :
            path),
        ajax: ({ url }: { url: string }) => {
            requested.push(url);
            if (url.startsWith('HomeRows/Configuration')) {
                return Promise.resolve({ ApiVersion: 1, Source: 'User', IsCustomized: true, Rows: rows });
            }
            if (url === 'HomeRows/Providers') return Promise.resolve({ ApiVersion: 1, Providers: [] });
            const id = url.split('/')[1];
            return Promise.resolve(rowItems[id]);
        }
    } as unknown as ApiClient;
}

describe('loadHomeRows', () => {
    it('loads every row after the custom elements upgrade', async () => {
        const elem = document.createElement('div');
        const resumed: string[] = [];
        const observer = upgradeLater(elem, resumed);

        await loadHomeRows(elem, homeApiClient({}));
        observer.disconnect();

        expect(resumed).toEqual([ 'a', 'b' ]);
    });

    it('Home asks for the expanded layout', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        const requested: string[] = [];

        await loadHomeRows(elem, homeApiClient({}, defaultRows, requested));
        observer.disconnect();

        expect(requested.filter(url => url.startsWith('HomeRows/Configuration'))).toEqual([ 'HomeRows/Configuration?expand=true' ]);
    });

    it('three picked lists render three rows with their own titles and links', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        const ids = [ 'm~1', 'm~2', 'm~3' ];
        const rows = ids.map(Id => ({ Id, Provider: 'movie-discovery', Title: null, Config: {}, Enabled: true, IsAvailable: true }));
        const rowItems = Object.fromEntries(ids.map((id, i) => [ id, {
            ...items,
            RowId: id,
            Title: `List ${i + 1}`,
            Presentation: { CardShape: 'Poster', PreferredImageType: 'Primary', PageListId: `list-${i + 1}` }
        } ]));

        await loadHomeRows(elem, homeApiClient(rowItems, rows));
        observer.disconnect();
        await Promise.all(Array.from(elem.querySelectorAll<FakeContainer>('.itemsContainer')).map(c => c.fetchData()));

        const rowElems = Array.from(elem.querySelectorAll<HTMLElement>('.homeRow'));
        expect(rowElems.map(r => r.dataset.rowid)).toEqual(ids);
        expect(rowElems.map(r => r.querySelector('h2.sectionTitle')!.textContent)).toEqual([ 'List 1', 'List 2', 'List 3' ]);
        expect(rowElems.map(r => r.querySelector('a.sectionTitleTextButton')!.getAttribute('href'))).toEqual(
            [ 1, 2, 3 ].map(n => discoveryListUrl(`list-${n}`, 'home-test'))
        );
    });

    it('a row with any error is hidden', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        await loadHomeRows(elem, homeApiClient({
            b: { ...items, RowId: 'b', Error: 'provider-failed' }
        }));
        observer.disconnect();

        const container = elem.querySelector<FakeContainer>('[data-rowid="b"] .itemsContainer')!;
        await expect(container.fetchData()).resolves.toEqual([]);
        expect(elem.querySelector('[data-rowid="b"]')!.classList.contains('hide')).toBe(true);
    });

    it('draws library rows with the upstream library tiles', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        const views = [ { Id: 'v1', Type: 'CollectionFolder' }, { Id: 'v2', Type: 'UserView' } ];
        await loadHomeRows(elem, homeApiClient({
            a: { ...items, RowId: 'a', Items: views, Presentation: { CardShape: 'Thumb', PreferredImageType: 'Primary' } }
        }));
        observer.disconnect();

        const container = elem.querySelector<FakeContainer>('[data-rowid="a"] .itemsContainer')!;
        await expect(container.fetchData()).resolves.toEqual([]);

        expect(loadLibraryTiles).toHaveBeenCalledWith(elem.querySelector('[data-rowid="a"]'), views, { enableOverflow: true });
        expect(loadLibraryButtons).not.toHaveBeenCalled();
    });

    it('a row with PageListId links its title to the list page', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        await loadHomeRows(elem, homeApiClient({
            a: { ...items, RowId: 'a', Title: 'Top <Rated>', Presentation: { CardShape: 'Poster', PreferredImageType: 'Primary', PageListId: 'user:x y' } }
        }));
        observer.disconnect();

        const container = elem.querySelector<FakeContainer>('[data-rowid="a"] .itemsContainer')!;
        await container.fetchData();

        const link = elem.querySelector<HTMLAnchorElement>('[data-rowid="a"] a.more.button-flat.button-flat-mini.sectionTitleTextButton')!;
        expect(link.getAttribute('href')).toBe(discoveryListUrl('user:x y', 'home-test'));
        expect(link.getAttribute('is')).toBe('emby-linkbutton');
        expect(link.querySelector('h2.sectionTitle')!.textContent).toBe('Top <Rated>');
        expect(link.querySelector('span.material-icons.chevron_right')).not.toBeNull();
    });

    it('a row without PageListId keeps a plain title', async () => {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        await loadHomeRows(elem, homeApiClient({
            a: { ...items, RowId: 'a', Presentation: { CardShape: 'Poster', PreferredImageType: 'Primary' } }
        }));
        observer.disconnect();

        const container = elem.querySelector<FakeContainer>('[data-rowid="a"] .itemsContainer')!;
        await container.fetchData();

        expect(elem.querySelector('[data-rowid="a"] a.sectionTitleTextButton')).toBeNull();
        expect(elem.querySelector('[data-rowid="a"] h2.sectionTitle')!.textContent).toBe('Next Up');
    });
});

describe('refreshing a drawn Home', () => {
    async function drawn(rows: HomeRowInstance[] = defaultRows) {
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        await loadHomeRows(elem, homeApiClient({}, rows));
        observer.disconnect();
        return elem;
    }

    it('knows a Home drawn by HomeRows from a stock one, and forgets it once emptied', async () => {
        const elem = await drawn();
        expect(isHomeRowsHome(elem)).toBe(true);
        expect(isHomeRowsHome(document.createElement('div'))).toBe(false);

        elem.innerHTML = '';
        expect(isHomeRowsHome(elem)).toBe(false);
    });

    it('the same expanded rows are not a change', async () => {
        const elem = await drawn();
        const requested: string[] = [];

        await expect(haveHomeRowsChanged(elem, homeApiClient({}, defaultRows, requested))).resolves.toBe(false);
        expect(requested).toEqual([ 'HomeRows/Configuration?expand=true' ]);
    });

    it('a disabled or unavailable row the server adds is not a change', async () => {
        const elem = await drawn();
        const rows = [
            ...defaultRows,
            { Id: 'c', Provider: 'next-up', Config: {}, Enabled: false, IsAvailable: true },
            { Id: 'd', Provider: 'next-up', Config: {}, Enabled: true, IsAvailable: false }
        ];

        await expect(haveHomeRowsChanged(elem, homeApiClient({}, rows))).resolves.toBe(false);
    });

    it.each([
        [ 'a new row', [ ...defaultRows, { Id: 'c', Provider: 'next-up', Config: {}, Enabled: true, IsAvailable: true } ] ],
        [ 'a removed row', defaultRows.slice(0, 1) ],
        [ 'reordered rows', [ ...defaultRows ].reverse() ]
    ])('%s is a change', async (_, rows) => {
        const elem = await drawn();

        await expect(haveHomeRowsChanged(elem, homeApiClient({}, rows))).resolves.toBe(true);
    });

    it("keeps what's drawn when the layout can't be asked", async () => {
        const elem = await drawn();
        const failing = { ...homeApiClient({}), ajax: () => Promise.reject(new Response(null, { status: 500 })) } as unknown as ApiClient;
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        await expect(haveHomeRowsChanged(elem, failing)).resolves.toBe(false);
        warn.mockRestore();
    });

    it("each row's fetchData asks the server again, so a refresh in place refetches it", async () => {
        const requested: string[] = [];
        const elem = document.createElement('div');
        const observer = upgradeLater(elem, []);
        await loadHomeRows(elem, homeApiClient({ b: { ...items, RowId: 'b' } }, defaultRows, requested));
        observer.disconnect();
        const container = elem.querySelector<FakeContainer>('[data-rowid="b"] .itemsContainer')!;

        await container.fetchData();
        await container.fetchData();

        expect(requested.filter(url => url.startsWith('HomeRows/b/Items'))).toHaveLength(2);
    });
});
