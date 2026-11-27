/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const show = vi.fn();
const showItem = vi.fn();
const menuShow = vi.fn();

vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApi: () => ({}),
        getApiClient: () => ({
            getCurrentUserId: () => 'u1',
            getCurrentUser: () => Promise.resolve({ Policy: {} }),
            getItem: (_u: string, id: string) => Promise.resolve({ Id: id, ServerId: 'srv', Type: 'Episode' })
        })
    }
}));
vi.mock('./itemContextMenu', () => ({
    show: (o: unknown) => {
        menuShow(o);
        return Promise.resolve({});
    }
}));
vi.mock('./playback/playbackmanager', () => ({ playbackManager: {} }));
vi.mock('../scripts/inputManager', () => ({ default: { on: vi.fn(), off: vi.fn() } }));
vi.mock('./router/appRouter', () => ({
    appRouter: {
        show: (url: string) => show(url),
        showItem: (...a: unknown[]) => showItem(...a),
        getRouteUrl: (item: { Id: string; ServerId: string }) => `#/details?id=${item.Id}&serverId=${item.ServerId}`
    }
}));
vi.mock('../lib/globalize', () => ({ default: { translate: (k: string) => k } }));
vi.mock('./recordingcreator/recordinghelper', () => ({ default: {} }));
vi.mock('./toast/toast', () => ({ default: vi.fn() }));
vi.mock('../scripts/settings/userSettings', () => ({}));

import itemShortcuts from './shortcuts';

function clickFilm(listId?: string) {
    const listAttr = listId ? ` data-listid="${listId}"` : '';
    document.body.innerHTML = `<div class="itemsContainer"><div class="listItem" data-action="link" data-id="f1" data-serverid="srv" data-type="Movie"${listAttr}>`
        + '<div class="listItemImage itemAction" data-action="link"></div></div></div>';
    const container = document.querySelector('.itemsContainer') as HTMLElement;
    itemShortcuts.on(container, { command: false });
    (document.querySelector('.listItemImage') as HTMLElement).click();
    itemShortcuts.off(container, { command: false });
}

describe('itemShortcuts link action', () => {
    beforeEach(() => vi.clearAllMocks());

    it('opens a list film with the list id', () => {
        clickFilm('user:abc');
        expect(show).toHaveBeenCalledWith('#/details?id=f1&serverId=srv&listId=user%3Aabc');
        expect(showItem).not.toHaveBeenCalled();
    });

    it('opens other items as before', () => {
        clickFilm();
        expect(showItem).toHaveBeenCalledOnce();
        expect(show).not.toHaveBeenCalled();
    });
});

function openCardMenu(clickPlays: boolean, extraAttrs = '') {
    const attr = (clickPlays ? ' data-clickplays="true"' : '') + extraAttrs;
    document.body.innerHTML = `<div class="itemsContainer"><div class="card" data-id="e1" data-serverid="srv" data-type="Episode"${attr}>`
        + '<button class="itemAction btnCardOptions" data-action="menu"></button></div></div>';
    const container = document.querySelector('.itemsContainer') as HTMLElement;
    itemShortcuts.on(container, { command: false });
    (document.querySelector('.btnCardOptions') as HTMLElement).click();
    itemShortcuts.off(container, { command: false });
}

describe('itemShortcuts menu action', () => {
    beforeEach(() => vi.clearAllMocks());

    it('asks the menu for Open on a card whose click plays', async () => {
        openCardMenu(true);
        await vi.waitFor(() => expect(menuShow).toHaveBeenCalledOnce());
        expect(menuShow.mock.calls[0][0]).toMatchObject({ openItem: true });
    });

    it('does not ask for Open on other cards', async () => {
        openCardMenu(false);
        await vi.waitFor(() => expect(menuShow).toHaveBeenCalledOnce());
        expect(menuShow.mock.calls[0][0]).toMatchObject({ openItem: false });
    });

    it('passes the card context, parent and list id to the menu', async () => {
        openCardMenu(true, ' data-context="movies" data-parentid="p1" data-listid="user:abc"');
        await vi.waitFor(() => expect(menuShow).toHaveBeenCalledOnce());
        expect(menuShow.mock.calls[0][0]).toMatchObject({ context: 'movies', parentId: 'p1', listId: 'user:abc' });
    });
});
