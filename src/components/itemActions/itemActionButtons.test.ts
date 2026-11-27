/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { actionButtonModel, createNotInLibraryLine, isNotInLibrary, renderItemActions } from './itemActionButtons';
import { homeRowsEvents } from 'components/homeRows/homeRowsApi';
import Events from 'utils/events';
import type { ItemAction } from './itemActionsTypes';

const play = vi.fn();
const confirm = vi.fn();
const toast = vi.fn();
const getFullSeasons = vi.fn();

vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('components/playback/playbackmanager', () => ({ playbackManager: { play: (o: unknown) => play(o) } }));
vi.mock('components/confirm/confirm', () => ({ default: (o: unknown) => confirm(o) }));
vi.mock('components/toast/toast', () => ({ default: (o: unknown) => toast(o) }));
vi.mock('components/showSeasons/showSeasonsApi', () => ({ getFullSeasons: (...a: unknown[]) => getFullSeasons(...a) }));

const save = (State: string): ItemAction => ({ Id: 'save', Label: 'Save', Icon: 'bookmark', Kind: 'toggle', State });
const download = (State: string, extra: Partial<ItemAction> = {}): ItemAction => ({ Id: 'download', Label: 'Download', Icon: 'download', Kind: 'request', State, ...extra });
const trailer: ItemAction = { Id: 'watch-trailer', Label: 'Watch trailer', Icon: 'trailer', Kind: 'play-queue' };

interface Req { type: string; url: string }

function createApiClient(handler: (req: Req) => unknown): { client: ApiClient; calls: Req[] } {
    const calls: Req[] = [];
    const client = {
        getUrl: (p: string, q?: { listId?: string }) => q?.listId ? `http://s/${p}?listId=${q.listId}` : `http://s/${p}`,
        ajax: (req: Req) => {
            calls.push(req);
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
const item = (Type = 'Movie') => ({ Id: 'i1', ServerId: 'srv', Type }) as BaseItemDto;

describe('actionButtonModel', () => {
    it('maps Save off and on', () => {
        expect(actionButtonModel(save('off'))).toEqual({ icon: 'bookmark_border', label: 'Save', disabled: false, active: false });
        expect(actionButtonModel(save('on'))).toMatchObject({ icon: 'bookmark', active: true });
    });
    it('maps download states', () => {
        expect(actionButtonModel(download('requested', { Enabled: false }))).toMatchObject({ icon: 'schedule', disabled: true });
        expect(actionButtonModel(download('available')).icon).toBe('cloud_download');
        expect(actionButtonModel(download('failed')).icon).toBe('cloud_download');
        expect(actionButtonModel({ ...download('downloading'), Label: 'Get series' }).icon).toBe('downloading');
    });
    it('maps trailer and unknown icons', () => {
        expect(actionButtonModel(trailer).icon).toBe('theaters');
        expect(actionButtonModel({ Id: 'x', Label: 'X', Icon: 'zzz', Kind: 'play-queue' }).icon).toBe('play_arrow');
        expect(actionButtonModel({ Id: 'x', Label: 'X', Icon: 'zzz', Kind: 'toggle' }).icon).toBe('touch_app');
    });
});

describe('renderItemActions', () => {
    let container: HTMLElement;
    beforeEach(() => {
        vi.clearAllMocks();
        document.body.innerHTML = '<div class="mainDetailButtons"><button class="btnPlayTrailer"></button><span class="itemActionButtons"></span></div>';
        container = document.querySelector('.itemActionButtons') as HTMLElement;
    });

    it('renders one button per action with its caption', async () => {
        const { client } = createApiClient(() => [save('off'), trailer]);
        await renderItemActions(container, item(), client);
        const buttons = container.querySelectorAll('button.detailButton');
        expect(buttons).toHaveLength(2);
        expect(buttons[0].getAttribute('title')).toBe('Save');
        expect(buttons[0].querySelector('.detailButton-text')?.textContent).toBe('Save');
        expect(buttons[0].querySelector('.detailButton-icon')?.classList.contains('bookmark_border')).toBe(true);
    });

    it('hides the stock trailer button when watch-trailer is present', async () => {
        const { client } = createApiClient(() => [trailer]);
        await renderItemActions(container, item(), client);
        expect(document.querySelector('.btnPlayTrailer')?.classList.contains('hide')).toBe(true);
    });

    it('keeps the stock trailer button hidden until the actions answer, then shows it again with no watch-trailer', async () => {
        let answer: (v: unknown) => void = vi.fn();
        const { client } = createApiClient(() => new Promise(resolve => {
            answer = resolve;
        }));
        const stock = document.querySelector('.btnPlayTrailer') as HTMLElement;
        const done = renderItemActions(container, item(), client);
        expect(stock.classList.contains('hide')).toBe(true);
        answer([save('off')]);
        await done;
        expect(stock.classList.contains('hide')).toBe(false);
    });

    it('keeps the stock trailer button hidden when the answer has watch-trailer', async () => {
        const { client } = createApiClient(() => [trailer]);
        await renderItemActions(container, item(), client);
        expect(document.querySelector('.btnPlayTrailer')?.classList.contains('hide')).toBe(true);
    });

    it('navigating from an item with watch-trailer to one without shows the stock button for the new item', async () => {
        const stock = document.querySelector('.btnPlayTrailer') as HTMLElement;
        const a = createApiClient(() => [trailer]);
        await renderItemActions(container, { ...item(), Id: 'a' }, a.client);
        expect(stock.classList.contains('hide')).toBe(true);
        const b = createApiClient(() => [save('off')]);
        // The page's stock logic: B has trailers
        const onSettled = vi.fn(() => stock.classList.remove('hide'));
        await renderItemActions(container, { ...item(), Id: 'b' }, b.client, { onSettled });
        expect(onSettled).toHaveBeenCalled();
        expect(stock.classList.contains('hide')).toBe(false);
    });

    it('the stock logic can leave the button hidden when the answer has no watch-trailer', async () => {
        const stock = document.querySelector('.btnPlayTrailer') as HTMLElement;
        const { client } = createApiClient(() => []);
        await renderItemActions(container, item(), client, { onSettled: () => stock.classList.add('hide') });
        expect(stock.classList.contains('hide')).toBe(true);
    });

    it("clears the old item's buttons at once when another item renders", async () => {
        const a = createApiClient(() => [save('off')]);
        await renderItemActions(container, { ...item(), Id: 'a' }, a.client);
        expect(container.querySelectorAll('button')).toHaveLength(1);
        const b = createApiClient(() => new Promise(() => undefined));
        void renderItemActions(container, { ...item(), Id: 'b' }, b.client);
        expect(container.querySelectorAll('button')).toHaveLength(0);
    });

    it('ignores a late answer for the old item', async () => {
        let answerA: (v: unknown) => void = vi.fn();
        const a = createApiClient(() => new Promise(resolve => {
            answerA = resolve;
        }));
        const doneA = renderItemActions(container, { ...item(), Id: 'a' }, a.client);
        const b = createApiClient(() => [download('available')]);
        await renderItemActions(container, { ...item(), Id: 'b' }, b.client);
        answerA([save('off')]);
        await doneA;
        const buttons = container.querySelectorAll('button');
        expect(buttons).toHaveLength(1);
        expect((buttons[0] as HTMLElement).dataset.actionId).toBe('download');
    });

    it('rendering the same item again keeps its buttons until the answer', async () => {
        const first = createApiClient(() => [save('off')]);
        await renderItemActions(container, item(), first.client);
        const before = container.querySelector('button');
        const second = createApiClient(() => new Promise(() => undefined));
        void renderItemActions(container, item(), second.client);
        expect(container.querySelector('button')).toBe(before);
    });

    it('does not clear the buttons while a reload waits for the answer', async () => {
        const { client } = createApiClient(() => [save('off')]);
        const handle = await renderItemActions(container, item(), client);
        const before = container.querySelector('button');
        const pending = handle.reload();
        expect(container.querySelector('button')).toBe(before);
        await pending;
        expect(container.querySelectorAll('button')).toHaveLength(1);
    });

    it('renders nothing on 404', async () => {
        const { client } = createApiClient(() => {
            throw new Response(null, { status: 404 });
        });
        await renderItemActions(container, item(), client);
        expect(container.children).toHaveLength(0);
        expect(document.querySelector('.btnPlayTrailer')?.classList.contains('hide')).toBe(false);
    });

    it('watch trailer plays the queue', async () => {
        const { client } = createApiClient(req => req.url.endsWith('/Queue') ? { ItemIds: ['t1', 't2'] } : [trailer]);
        await renderItemActions(container, item(), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(play).toHaveBeenCalledWith({ ids: ['t1', 't2'], serverId: 'srv' });
    });

    it('watch trailer sends the page\'s listId', async () => {
        const { client, calls } = createApiClient(req => req.url.includes('/Queue') ? { ItemIds: ['t1'] } : [trailer]);
        await renderItemActions(container, item(), client, { listId: 'oscars 2026' });
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(calls.some(c => c.url.endsWith('/Queue?listId=oscars 2026'))).toBe(true);
    });

    it('watch trailer sends no listId without one', async () => {
        const { client, calls } = createApiClient(req => req.url.includes('/Queue') ? { ItemIds: ['t1'] } : [trailer]);
        await renderItemActions(container, item(), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(calls.some(c => c.url.endsWith('/Queue'))).toBe(true);
        expect(calls.some(c => c.url.includes('listId'))).toBe(false);
    });

    it('onLoaded receives the actions', async () => {
        const { client } = createApiClient(() => [save('off'), trailer]);
        const onLoaded = vi.fn();
        await renderItemActions(container, item(), client, { onLoaded });
        expect(onLoaded).toHaveBeenCalledWith([save('off'), trailer], { failed: false });
    });

    it('onLoaded is called with no actions on 404', async () => {
        const { client } = createApiClient(() => {
            throw new Response(null, { status: 404 });
        });
        const onLoaded = vi.fn();
        await renderItemActions(container, item(), client, { onLoaded });
        expect(onLoaded).toHaveBeenCalledWith([], { failed: false });
    });

    it('onLoaded says the load failed on a 500', async () => {
        const { client } = createApiClient(() => {
            throw new Response(null, { status: 500 });
        });
        const onLoaded = vi.fn();
        await renderItemActions(container, item(), client, { onLoaded });
        expect(onLoaded).toHaveBeenCalledWith([], { failed: true });
    });

    it('onLoaded says the load did not fail on a 404', async () => {
        const { client } = createApiClient(() => {
            throw new Response(null, { status: 404 });
        });
        const onLoaded = vi.fn();
        await renderItemActions(container, item(), client, { onLoaded });
        expect(onLoaded).toHaveBeenCalledWith([], { failed: false });
    });

    it('save toggles and redraws from the answer', async () => {
        const { client, calls } = createApiClient(req => req.type === 'POST' ? save('on') : [save('off')]);
        const onChanged = vi.fn();
        await renderItemActions(container, item(), client, { onChanged });
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(calls.some(c => c.type === 'POST' && c.url.endsWith('Items/i1/Actions/save'))).toBe(true);
        expect(container.querySelector('.detailButton-icon')?.classList.contains('bookmark')).toBe(true);
        expect(container.querySelectorAll('button')).toHaveLength(1);
        expect(onChanged).toHaveBeenCalledOnce();
    });

    it('a successful Save triggers needsRebuild', async () => {
        const { client } = createApiClient(req => req.type === 'POST' ? save('on') : [save('off')]);
        const needsRebuild = vi.fn();
        Events.on(homeRowsEvents, 'needsRebuild', needsRebuild);
        try {
            await renderItemActions(container, item(), client);
            (container.querySelector('button') as HTMLElement).click();
            await flush();
            expect(needsRebuild).toHaveBeenCalledOnce();
        } finally {
            Events.off(homeRowsEvents, 'needsRebuild', needsRebuild);
        }
    });

    it("a failed Save doesn't trigger needsRebuild", async () => {
        const { client } = createApiClient(req => {
            if (req.type === 'POST') throw new Error('boom');
            return [save('off')];
        });
        const needsRebuild = vi.fn();
        Events.on(homeRowsEvents, 'needsRebuild', needsRebuild);
        try {
            await renderItemActions(container, item(), client);
            (container.querySelector('button') as HTMLElement).click();
            await flush();
            expect(needsRebuild).not.toHaveBeenCalled();
        } finally {
            Events.off(homeRowsEvents, 'needsRebuild', needsRebuild);
        }
    });

    it('disables a button while its request is in flight', async () => {
        let release: (a: ItemAction) => void = vi.fn();
        const { client, calls } = createApiClient(req => req.type === 'POST' ? new Promise(r => {
            release = r;
        }) : [save('off')]);
        await renderItemActions(container, item(), client);
        const button = container.querySelector('button') as HTMLButtonElement;
        button.click();
        button.click();
        await flush();
        expect(calls.filter(c => c.type === 'POST')).toHaveLength(1);
        expect(button.disabled).toBe(true);
        release(save('on'));
    });

    it('get series confirms with the season count', async () => {
        const getSeries: ItemAction = { Id: 'download', Label: 'Get series', Icon: 'download', Kind: 'request', State: 'available' };
        getFullSeasons.mockResolvedValue({ GetSeriesSeasonCount: 3, Seasons: [] });
        confirm.mockResolvedValue(undefined);
        const { client, calls } = createApiClient(req => req.type === 'POST' ? { ...getSeries, State: 'requested' } : [getSeries]);
        await renderItemActions(container, item('Series'), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(confirm).toHaveBeenCalledWith({ text: 'Get all 3 seasons?', confirmText: 'Get series' });
        expect(calls.some(c => c.type === 'POST')).toBe(true);
    });

    it('get series without FullSeasons asks about the whole series', async () => {
        getFullSeasons.mockResolvedValue(null);
        confirm.mockResolvedValue(undefined);
        const { client } = createApiClient(() => [download('available')]);
        await renderItemActions(container, item('Series'), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(confirm).toHaveBeenCalledWith({ text: 'Get the whole series?', confirmText: 'Get series' });
    });

    it('cancelling the confirm posts nothing', async () => {
        getFullSeasons.mockResolvedValue(null);
        confirm.mockRejectedValue(new Error('Confirm dialog rejected'));
        const { client, calls } = createApiClient(() => [download('available')]);
        await renderItemActions(container, item('Series'), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(calls.some(c => c.type === 'POST')).toBe(false);
        expect((container.querySelector('button') as HTMLButtonElement).disabled).toBe(false);
    });

    it('a failed post toasts and reloads', async () => {
        let gets = 0;
        const { client } = createApiClient(req => {
            if (req.type === 'POST') throw new Response(null, { status: 500 });
            gets++;
            return [{ ...download('available'), Label: 'Get series' }];
        });
        await renderItemActions(container, item('Movie'), client);
        (container.querySelector('button') as HTMLElement).click();
        await flush();
        expect(toast).toHaveBeenCalledWith("Couldn't get series: the server answered 500. Try again later.");
        expect(gets).toBe(2);
    });
});

describe('isNotInLibrary', () => {
    const film = (extra: Partial<BaseItemDto> = {}) => ({ Type: 'Movie', LocationType: 'Virtual', ...extra }) as BaseItemDto;

    it('is true for a virtual film without a trailer action', () => {
        expect(isNotInLibrary(film(), [])).toBe(true);
        expect(isNotInLibrary(film({ Type: 'Series' }), [save('off')])).toBe(true);
    });

    it('is false when watch-trailer is offered', () => {
        expect(isNotInLibrary(film(), [trailer])).toBe(false);
    });

    it('is false for an owned film', () => {
        expect(isNotInLibrary(film({ LocationType: 'FileSystem' }), [])).toBe(false);
    });

    it('is false for a virtual episode', () => {
        expect(isNotInLibrary(film({ Type: 'Episode' }), [])).toBe(false);
    });
});

describe('createNotInLibraryLine', () => {
    const virtual = { Id: 'a', Type: 'Movie', LocationType: 'Virtual' } as BaseItemDto;
    const owned = { Id: 'b', Type: 'Movie', LocationType: 'FileSystem' } as BaseItemDto;
    let el: HTMLElement;
    beforeEach(() => {
        document.body.innerHTML = '<div class="notInLibrary hide"></div>';
        el = document.querySelector('.notInLibrary') as HTMLElement;
    });

    it('shows for a virtual film without a trailer', () => {
        createNotInLibraryLine(el).begin(virtual)([], { failed: false });
        expect(el.classList.contains('hide')).toBe(false);
    });

    it('stays hidden when the load failed', () => {
        createNotInLibraryLine(el).begin(virtual)([], { failed: true });
        expect(el.classList.contains('hide')).toBe(true);
    });

    it('ignores a stale load that arrives after a newer page', () => {
        const line = createNotInLibraryLine(el);
        const first = line.begin(virtual);
        const second = line.begin(owned);
        second([], { failed: false });
        first([], { failed: false });
        expect(el.classList.contains('hide')).toBe(true);
    });

    it('ignores a stale owned load that arrives after a newer virtual page', () => {
        const line = createNotInLibraryLine(el);
        const first = line.begin(owned);
        const second = line.begin(virtual);
        second([], { failed: false });
        first([trailer], { failed: false });
        expect(el.classList.contains('hide')).toBe(false);
    });

    it('hides at the start of a new render', () => {
        const line = createNotInLibraryLine(el);
        line.begin(virtual)([], { failed: false });
        line.begin(owned);
        expect(el.classList.contains('hide')).toBe(true);
    });
});
