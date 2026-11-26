/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { createDiscoveryListLoader, renderDiscoveryListPage } from './discoveryListPage';

const play = vi.fn();
const getListViewHtml = vi.fn();
const lazyChildren = vi.fn();

vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('elements/emby-itemscontainer/emby-itemscontainer', () => ({}));
vi.mock('components/playback/playbackmanager', () => ({ playbackManager: { play: (o: unknown) => play(o) } }));
vi.mock('components/confirm/confirm', () => ({ default: vi.fn() }));
vi.mock('components/toast/toast', () => ({ default: vi.fn() }));
vi.mock('components/showSeasons/showSeasonsApi', () => ({ getFullSeasons: vi.fn() }));
vi.mock('components/images/imageLoader', () => ({ default: { lazyChildren: (e: unknown) => lazyChildren(e) } }));
vi.mock('components/layoutManager', () => ({ default: { mobile: false, desktop: true, tv: false } }));
// The real list view: one element per item carrying data-id, which itemShortcuts navigates from.
vi.mock('components/listview/listview', () => ({
    default: {
        getListViewHtml: (o: { items: BaseItemDto[] }) => {
            getListViewHtml(o);
            return o.items.map(i => `<div class="listItem" data-action="link" data-id="${i.Id}" data-serverid="s" data-type="Movie">`
                + `<div class="listItemImage itemAction" data-action="link"></div>${i.Name}</div>`).join('');
        }
    }
}));

interface Req { type: string; url: string }

const watchTrailers = { Id: 'watch-trailers', Label: 'Watch trailers', Icon: 'trailer', Kind: 'play-queue' };
const film = (Id: string, Name: string) => ({ Id, Name, ServerId: 's', Type: 'Movie' }) as BaseItemDto;
const listPage = (extra: Record<string, unknown> = {}) => ({
    Id: 'tmdb-top',
    Title: 'Top films',
    Overview: 'The best of the year.',
    BackdropItemId: 'f2',
    PrimaryItemId: 'f1',
    Items: [film('f1', 'Alpha'), film('f2', 'Beta')],
    ...extra
});

type Handler = (req: Req) => unknown;

function createApiClient(routes: { page?: Handler; actions?: Handler; queue?: Handler }) {
    const calls: Req[] = [];
    const notFound = () => {
        throw new Response(null, { status: 404 });
    };
    const client = {
        getUrl: (p: string) => `https://s/${p}`,
        getScaledImageUrl: (id: string, o: { type: string; maxWidth: number }) => `https://s/Items/${id}/Images/${o.type}?maxWidth=${o.maxWidth}`,
        ajax: (req: Req) => {
            calls.push(req);
            const path = req.url.split('?')[0];
            let handler: Handler = notFound;
            if (path.endsWith('/Page')) handler = routes.page ?? notFound;
            else if (path.endsWith('/Actions')) handler = routes.actions ?? notFound;
            else if (path.endsWith('/Queue')) handler = routes.queue ?? notFound;
            try {
                return Promise.resolve(handler(req));
            } catch (e) {
                return Promise.reject(e);
            }
        }
    } as unknown as ApiClient;
    return { client, calls };
}

const flush = () => new Promise(r => setTimeout(r, 0));

describe('renderDiscoveryListPage', () => {
    let view: HTMLElement;
    beforeEach(() => {
        vi.clearAllMocks();
        document.body.innerHTML = '<div class="page"></div>';
        view = document.querySelector('.page') as HTMLElement;
    });

    it('loads the films\' images', async () => {
        const { client } = createApiClient({ page: () => listPage(), actions: () => [watchTrailers] });
        await renderDiscoveryListPage(view, 'tmdb-top', 's', client);
        expect(lazyChildren).toHaveBeenCalledWith(view.querySelector('.discoveryList-films'));
    });

    it('renders the title, overview and films', async () => {
        const { client } = createApiClient({ page: () => listPage(), actions: () => [watchTrailers] });
        expect(await renderDiscoveryListPage(view, 'tmdb-top', 's', client)).toBe('ok');
        expect(view.querySelector('.discoveryList-title')?.textContent).toBe('Top films');
        expect(view.querySelector('.discoveryList-overview')?.textContent).toBe('The best of the year.');
        const backdrop = view.querySelector('.discoveryList-backdrop') as HTMLElement;
        expect(backdrop.style.backgroundImage).toContain('https://s/Items/f2/Images/Backdrop?maxWidth=1920');
        const films = view.querySelector('.discoveryList-films');
        expect(films?.getAttribute('is')).toBe('emby-itemscontainer');
        expect([...view.querySelectorAll('.listItem')].map(e => e.getAttribute('data-id'))).toEqual(['f1', 'f2']);
        expect(getListViewHtml).toHaveBeenCalledWith(expect.objectContaining({ enableOverview: true, imageSize: 'large' }));
    });

    it('falls back to the poster film backdrop, then to none', async () => {
        const { client } = createApiClient({ page: () => listPage({ BackdropItemId: null }) });
        await renderDiscoveryListPage(view, 'tmdb-top', 's', client);
        expect((view.querySelector('.discoveryList-backdrop') as HTMLElement).style.backgroundImage).toContain('Items/f1/Images/Backdrop');

        const bare = createApiClient({ page: () => listPage({ BackdropItemId: null, PrimaryItemId: null, Overview: null }) });
        await renderDiscoveryListPage(view, 'tmdb-top', 's', bare.client);
        expect(view.querySelector('.discoveryList-backdrop')).toBeNull();
        expect(view.querySelector('.discoveryList-overview')).toBeNull();
        expect(view.querySelector('.discoveryList-title')?.textContent).toBe('Top films');
    });

    it('film links carry the listId', async () => {
        const { client } = createApiClient({ page: () => listPage() });
        await renderDiscoveryListPage(view, 'user:abc', 's', client);
        const items = [...view.querySelectorAll('.listItem')];
        expect(items).toHaveLength(2);
        for (const el of items) expect(el.getAttribute('data-listid')).toBe('user:abc');
    });

    it('opens a user list', async () => {
        const { client, calls } = createApiClient({ page: () => listPage(), actions: () => [] });
        await renderDiscoveryListPage(view, 'user:abc', 's', client);
        const pageCalls = calls.filter(c => c.url.split('?')[0].endsWith('/Page'));
        expect(pageCalls).toHaveLength(1);
        expect(pageCalls[0].url).toContain('Discovery/Lists/user%3Aabc/Page');
        expect(calls.some(c => c.url.includes('%253A'))).toBe(false);
    });

    it('watch trailers plays the list queue', async () => {
        const save = { Id: 'save', Label: 'Save', Icon: 'bookmark', Kind: 'toggle', State: 'off' };
        const { client, calls } = createApiClient({
            page: () => listPage(),
            actions: () => [watchTrailers, save],
            queue: () => ({ ItemIds: ['t1', 't2'] })
        });
        await renderDiscoveryListPage(view, 'tmdb-top', 's', client);
        const buttons = [...view.querySelectorAll<HTMLButtonElement>('.discoveryList-actions button')];
        expect(buttons).toHaveLength(2);
        expect(buttons[0].classList.contains('raised')).toBe(true);
        expect(buttons[0].textContent).toContain('Watch trailers');
        expect(buttons[1].disabled).toBe(true);
        buttons[0].click();
        await flush();
        expect(calls.some(c => c.url.endsWith('Discovery/Lists/tmdb-top/Actions/watch-trailers/Queue'))).toBe(true);
        expect(play).toHaveBeenCalledWith({ ids: ['t1', 't2'], serverId: 's' });
    });

    it('shows No items for an empty list', async () => {
        const { client } = createApiClient({ page: () => listPage({ Items: [] }) });
        expect(await renderDiscoveryListPage(view, 'tmdb-top', 's', client)).toBe('ok');
        expect(view.querySelector('.discoveryList-empty')?.textContent).toBe('No items');
        expect(view.querySelectorAll('.listItem')).toHaveLength(0);
    });

    it('a missing list says it isn\'t available', async () => {
        const { client } = createApiClient({});
        expect(await renderDiscoveryListPage(view, 'gone', 's', client)).toBe('missing');
        expect(view.querySelector('.discoveryList')?.textContent?.trim()).toBe('This list isn\'t available any more');
        expect(view.querySelector('button')).toBeNull();
    });

    it('actions 404 renders no buttons', async () => {
        const { client } = createApiClient({ page: () => listPage() });
        await renderDiscoveryListPage(view, 'tmdb-top', 's', client);
        expect(view.querySelectorAll('.discoveryList-actions button')).toHaveLength(0);
        expect(view.querySelectorAll('.listItem')).toHaveLength(2);
    });

    it('a failed load says it couldn\'t load the list', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { client } = createApiClient({
            page: () => {
                throw new Response(null, { status: 500 });
            }
        });
        expect(await renderDiscoveryListPage(view, 'tmdb-top', 's', client)).toBe('error');
        expect(view.querySelector('.discoveryList')?.textContent?.trim()).toBe('Couldn\'t load this list');
        expect(view.querySelector('button')).toBeNull();
        expect(logged).toHaveBeenCalledOnce();
        logged.mockRestore();
    });
});

describe('createDiscoveryListLoader', () => {
    let view: HTMLElement;
    beforeEach(() => {
        vi.clearAllMocks();
        document.body.innerHTML = '<div class="page"></div>';
        view = document.querySelector('.page') as HTMLElement;
    });

    const pageCalls = (calls: Req[]) => calls.filter(c => c.url.split('?')[0].endsWith('/Page')).length;

    it('a restored show after a failed first render renders again', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        let fail = true;
        const { client, calls } = createApiClient({
            page: () => {
                if (fail) throw new Response(null, { status: 500 });
                return listPage();
            }
        });
        const loader = createDiscoveryListLoader(view, 'tmdb-top', 's', client);
        expect(await loader.show(false)).toBe('error');
        fail = false;
        expect(await loader.show(true)).toBe('ok');
        expect(pageCalls(calls)).toBe(2);
        expect(view.querySelector('.discoveryList-title')?.textContent).toBe('Top films');
        logged.mockRestore();
    });

    it('a restored show after a successful render keeps the page', async () => {
        const { client, calls } = createApiClient({ page: () => listPage() });
        const loader = createDiscoveryListLoader(view, 'tmdb-top', 's', client);
        expect(await loader.show(false)).toBe('ok');
        const films = view.querySelector('.discoveryList-films');
        expect(await loader.show(true)).toBe('kept');
        expect(pageCalls(calls)).toBe(1);
        expect(view.querySelector('.discoveryList-films')).toBe(films);
    });
});
