/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { createShowSeasonsSection, redirectSeasonToShow, seasonRedirectUrl } from './showSeasonsSection';
import type { EpisodeInfo, SeasonInfo, ShowSeasons } from './showSeasonsTypes';

const getListViewHtml = vi.fn((options: { items: BaseItemDto[] }) =>
    options.items.map(i => `<div class="listItem" data-id="${i.Id}"></div>`).join(''));

vi.mock('components/listview/listview', () => ({ default: { getListViewHtml: (o: { items: BaseItemDto[] }) => getListViewHtml(o) } }));
vi.mock('components/images/imageLoader', () => ({ default: { lazyChildren: vi.fn() } }));
vi.mock('components/layoutManager', () => ({ default: { mobile: false, desktop: true, tv: false } }));
vi.mock('components/cardbuilder/utils/builder', () => ({ getDefaultBackgroundClass: () => 'defaultCardBackground1' }));
vi.mock('lib/globalize', () => ({ default: { getCurrentDateTimeLocale: () => 'en-US' } }));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('elements/emby-select/emby-select', () => ({}));
vi.mock('elements/emby-itemscontainer/emby-itemscontainer', () => ({}));

const confirm = vi.fn();
const toast = vi.fn();
const actionSheetShow = vi.fn();
vi.mock('components/confirm/confirm', () => ({ default: (o: unknown) => confirm(o) }));
vi.mock('components/toast/toast', () => ({ default: (o: unknown) => toast(o) }));
vi.mock('components/actionSheet/actionSheet', () => ({ default: { show: (o: unknown) => actionSheetShow(o) } }));

const episode = (EpisodeNumber: number, State: string, extra: Partial<EpisodeInfo> = {}): EpisodeInfo => ({
    SeasonNumber: 1, EpisodeNumber, Name: `Episode ${EpisodeNumber}`, Overview: `About ${EpisodeNumber}`, State, ...extra
});

const season = (SeasonNumber: number, State: string, extra: Partial<SeasonInfo> = {}): SeasonInfo => ({
    SeasonNumber, Name: `Season ${SeasonNumber}`, State, OnServer: 0, Aired: 10, Total: 10, CanGet: true, Episodes: [], ...extra
});

const show = (seasons: SeasonInfo[]): ShowSeasons => ({ CanGetSeries: true, GetSeriesSeasonCount: 1, Seasons: seasons });

const series = { Id: 's1', ServerId: 'srv', Type: 'Series', Name: 'Show' } as BaseItemDto;

interface Fake {
    client: ApiClient;
    getEpisodes: ReturnType<typeof vi.fn>;
    getItems: ReturnType<typeof vi.fn>;
    fullSeasons: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
}

function fakeApiClient(
    full: () => unknown,
    library: BaseItemDto[] = [],
    byId: BaseItemDto[] = [],
    onPost: (url: string) => Promise<unknown> = () => Promise.resolve(undefined)
): Fake {
    const fullSeasons = vi.fn(full);
    const post = vi.fn(onPost);
    const getEpisodes = vi.fn(() => Promise.resolve({ Items: library }));
    const getItems = vi.fn((_userId: string, query: { Ids: string }) =>
        Promise.resolve({ Items: byId.filter(i => query.Ids.split(',').includes(i.Id as string)) }));
    const client = {
        getUrl: (p: string) => `https://s/${p}`,
        getCurrentUserId: () => 'u1',
        ajax: (request: { type: string; url: string }) => {
            if (request.type === 'POST') return post(request.url);
            try {
                return Promise.resolve(fullSeasons());
            } catch (e) {
                return Promise.reject(e);
            }
        },
        getEpisodes,
        getItems
    } as unknown as ApiClient;
    return { client, getEpisodes, getItems, fullSeasons, post };
}

const libItem = (Id: string) => ({ Id, ServerId: 'srv', Type: 'Episode', Name: Id }) as BaseItemDto;

const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('createShowSeasonsSection', () => {
    let container: HTMLElement;
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        document.body.innerHTML = '<div class="showSeasonsSection hide"></div>';
        container = document.querySelector('.showSeasonsSection') as HTMLElement;
    });

    it('renders the picker with season statuses', async () => {
        const { client } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 10 }),
            season(4, 'notOnServer'),
            season(5, 'partly', { OnServer: 9, Aired: 22 })
        ]));
        const section = createShowSeasonsSection(container, series, client);
        expect(await section.load()).toBe(true);
        const options = Array.from(container.querySelectorAll('select option')).map(o => o.textContent);
        expect(options).toEqual(['Season 1 · On server', 'Season 4', 'Season 5 · 9 of 22']);
        expect(container.querySelector('select')?.getAttribute('label')).toBe('Season');
        expect((container.querySelector('select') as HTMLSelectElement).value).toBe('1');
    });

    it('pads the status line and episodes on the right as the Season page pads its list (desktop)', async () => {
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(container.querySelector('.showSeasons-status')?.classList.contains('padded-right')).toBe(true);
        expect(container.querySelector('.showSeasons-episodes')?.classList.contains('padded-right')).toBe(true);
    });

    it('defaults to the season query parameter', async () => {
        const { client } = fakeApiClient(() => show([season(1, 'onServer', { OnServer: 10 }), season(4, 'notOnServer')]));
        const section = createShowSeasonsSection(container, series, client, { season: 4 });
        await section.load();
        expect((container.querySelector('select') as HTMLSelectElement).value).toBe('4');
    });

    it('shows the status line with Get season 4 for a notOnServer season', async () => {
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer', { Total: 8 })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const status = container.querySelector('.showSeasons-status') as HTMLElement;
        expect(status.classList.contains('hide')).toBe(false);
        expect(text(status.querySelector('.showSeasons-statusText'))).toBe('Not on your server · 8 episodes');
        expect(status.querySelector('b')?.textContent).toBe('Not on your server');
        expect(status.querySelector('.showSeasons-statusIcon')?.classList.contains('radio_button_unchecked')).toBe(true);
        expect(status.querySelector('.showSeasons-statusIcon')?.classList.contains('showSeasons-grey')).toBe(true);
        const pill = status.querySelector('button[data-action="getSeason"]') as HTMLButtonElement;
        expect(text(pill)).toContain('Get season 4');
        expect(pill.dataset.season).toBe('4');
        expect(pill.querySelector('.cloud_download')).not.toBeNull();
    });

    it('hides the status line for an onServer season', async () => {
        const { client } = fakeApiClient(() => show([season(1, 'onServer', { OnServer: 10 })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(container.querySelector('.showSeasons-status')?.classList.contains('hide')).toBe(true);
    });

    it('renders library episodes as list rows and missing ones muted, in order', async () => {
        const { client, getEpisodes } = fakeApiClient(() => show([season(1, 'partly', {
            OnServer: 2,
            Episodes: [
                episode(1, 'onServer', { ItemId: 'e1' }),
                episode(2, 'notOnServer', { RuntimeMinutes: 42 }),
                episode(3, 'onServer', { ItemId: 'e3' })
            ]
        })]), [libItem('e1'), libItem('e3')]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const rows = Array.from(container.querySelectorAll('.showSeasons-episodes > .listItem'));
        expect(rows.map(r => r.getAttribute('data-id') ?? `muted-${r.getAttribute('data-episode-index')}`))
            .toEqual(['e1', 'muted-1', 'e3']);
        expect(rows[1].classList.contains('showSeasons-muted')).toBe(true);
        expect(rows[1].classList.contains('listItem-largeImage')).toBe(true);
        expect(text(rows[1].querySelector('.showSeasons-episodeTitle'))).toBe('2. Episode 2');
        expect(text(rows[1].querySelector('.listItem-overview'))).toBe('About 2');
        expect(getEpisodes).toHaveBeenCalledTimes(1);
        expect(getEpisodes.mock.calls[0][0]).toBe('s1');
        expect(getListViewHtml).toHaveBeenCalledWith(expect.objectContaining({
            items: [expect.objectContaining({ Id: 'e1' })],
            enableOverview: true,
            imageSize: 'large',
            imagePlayButton: true,
            includeParentInfoInTitle: false
        }));
        const list = container.querySelector('.showSeasons-episodes');
        expect(list?.getAttribute('is')).toBe('emby-itemscontainer');
    });

    it('library rows show Last played for watched episodes', async () => {
        const { client } = fakeApiClient(() => show([season(1, 'onServer', { Episodes: [episode(1, 'onServer', { ItemId: 'e1' })] })]), [{ ...libItem('e1'), UserData: { Played: true, LastPlayedDate: '2026-11-06T12:00:00Z' } } as BaseItemDto]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(getListViewHtml).toHaveBeenCalledWith(expect.objectContaining({ showLastPlayed: true }));
    });

    it('muted rows show run time, Coming soon, and Airs <date>', async () => {
        const { client } = fakeApiClient(() => show([season(2, 'notOnServer', {
            Episodes: [
                episode(1, 'notOnServer', { RuntimeMinutes: 42, StillUrl: 'https://img/1.jpg' }),
                episode(2, 'coming'),
                episode(3, 'notAired', { AirDate: '2027-03-03' })
            ]
        })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const rows = Array.from(container.querySelectorAll('.showSeasons-muted'));
        expect(rows.map(r => text(r.querySelector('.showSeasons-bottom')))).toEqual(['42 min', 'Coming soon', 'Airs Mar 3']);
        expect(rows[0].querySelector('.showSeasons-rightIcon')?.classList.contains('cloud_queue')).toBe(true);
        // A plain icon, not the list's filled blue bubble
        expect(rows[0].querySelector('.showSeasons-rightIcon')?.classList.contains('listItemIcon-transparent')).toBe(true);
        expect(rows[1].querySelector('.showSeasons-rightIcon')?.classList.contains('showSeasons-orange')).toBe(true);
        expect(rows[2].querySelector('.showSeasons-rightIcon')).toBeNull();
        expect(rows[0].querySelector('.showSeasons-still')?.getAttribute('data-src')).toBe('https://img/1.jpg');
        expect(rows[1].querySelector('.cardImageContainer')).not.toBeNull();
    });

    it('load returns false on 404', async () => {
        const { client } = fakeApiClient(() => {
            throw new Response(null, { status: 404 });
        });
        const section = createShowSeasonsSection(container, series, client);
        expect(await section.load()).toBe(false);
        expect(section.show).toBeNull();
    });

    it('load returns false on a failure', async () => {
        const { client } = fakeApiClient(() => {
            throw new Response(null, { status: 500 });
        });
        const section = createShowSeasonsSection(container, series, client);
        expect(await section.load()).toBe(false);
    });

    it('a later failure keeps the list', async () => {
        let fail = false;
        const { client } = fakeApiClient(() => {
            if (fail) throw new Response(null, { status: 500 });
            return show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]);
        });
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const before = container.innerHTML;
        fail = true;
        await expect(section.reload()).resolves.toBeUndefined();
        expect(container.innerHTML).toBe(before);
        expect(section.show?.Seasons[0].SeasonNumber).toBe(4);
    });

    it('a reload renders the new states and keeps the selected season', async () => {
        let state = 'notOnServer';
        const { client } = fakeApiClient(() => show([season(1, 'onServer', { OnServer: 10 }), season(4, state)]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        section.selectSeason(4);
        state = 'requested';
        await section.reload();
        expect((container.querySelector('select') as HTMLSelectElement).value).toBe('4');
        expect(text(container.querySelector('.showSeasons-statusText'))).toBe('Requested · searching for season 4');
        expect(container.querySelectorAll('select')).toHaveLength(1);
    });

    it('changing the picker shows that season', async () => {
        const { client } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 10 }),
            season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })
        ]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const select = container.querySelector('select') as HTMLSelectElement;
        select.value = '4';
        select.dispatchEvent(new Event('change'));
        expect(container.querySelectorAll('.showSeasons-muted')).toHaveLength(1);
        expect(container.querySelector('.showSeasons-status')?.classList.contains('hide')).toBe(false);
    });

    it('loads unknown item ids by id once, and not again on a reload with the same ids', async () => {
        const { client, getItems, getEpisodes } = fakeApiClient(() => show([season(1, 'onServer', {
            OnServer: 2,
            Episodes: [episode(1, 'onServer', { ItemId: 'e1' }), episode(2, 'onServer', { ItemId: 'x2' })]
        })]), [libItem('e1')], [libItem('x2')]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(getItems).toHaveBeenCalledTimes(1);
        expect(getItems.mock.calls[0][0]).toBe('u1');
        expect(getItems.mock.calls[0][1]).toMatchObject({ Ids: 'x2' });
        expect(container.querySelector('[data-id="x2"]')).not.toBeNull();
        await section.reload();
        expect(getEpisodes).toHaveBeenCalledTimes(2);
        expect(getItems).toHaveBeenCalledTimes(1);
        expect(container.querySelector('[data-id="x2"]')).not.toBeNull();
    });

    it('a failed library fetch on a reload keeps the library rows', async () => {
        const { client, getEpisodes } = fakeApiClient(() => show([season(1, 'onServer', {
            OnServer: 1,
            Episodes: [episode(1, 'onServer', { ItemId: 'e1' })]
        })]), [libItem('e1')]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(container.querySelector('[data-id="e1"]')).not.toBeNull();
        getEpisodes.mockImplementationOnce(() => Promise.reject(new Response(null, { status: 500 })));
        await section.reload();
        expect(getEpisodes).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[data-id="e1"]')).not.toBeNull();
    });

    it('a reload with the same answer redraws nothing', async () => {
        const { client } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 1, Episodes: [episode(1, 'onServer', { ItemId: 'e1' })] }),
            season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })
        ]), [libItem('e1')]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const option = container.querySelector('select option');
        const row = container.querySelector('.showSeasons-episodes > .listItem');
        const status = container.querySelector('.showSeasons-status')?.innerHTML;
        const drawn = getListViewHtml.mock.calls.length;

        await section.reload();
        expect(container.querySelector('select option')).toBe(option);
        expect(container.querySelector('.showSeasons-episodes > .listItem')).toBe(row);
        expect(container.querySelector('.showSeasons-status')?.innerHTML).toBe(status);
        expect(getListViewHtml.mock.calls.length).toBe(drawn);
    });

    it('a reload where only the selected season\'s episodes changed redraws the list, not the picker', async () => {
        let state = 'notOnServer';
        const { client } = fakeApiClient(() => show([
            season(4, 'downloading', { Episodes: [episode(1, state)] })
        ]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const option = container.querySelector('select option');
        const row = container.querySelector('.showSeasons-episodes > .listItem');

        state = 'coming';
        await section.reload();
        expect(container.querySelector('select option')).toBe(option);
        const redrawn = container.querySelector('.showSeasons-episodes > .listItem');
        expect(redrawn).not.toBe(row);
        expect(text(redrawn?.querySelector('.showSeasons-bottom') ?? null)).toBe('Coming soon');
    });

    it('a reload where an episode\'s watched state changed redraws the list', async () => {
        let played = false;
        const { client, getEpisodes } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 1, Episodes: [episode(1, 'onServer', { ItemId: 'e1' })] })
        ]));
        getEpisodes.mockImplementation(() => Promise.resolve({
            Items: [{ ...libItem('e1'), UserData: { Played: played, PlaybackPositionTicks: 0 } }]
        }));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const option = container.querySelector('select option');
        const drawn = getListViewHtml.mock.calls.length;

        played = true;
        await section.reload();
        expect(getListViewHtml.mock.calls.length).toBe(drawn + 1);
        expect(container.querySelector('select option')).toBe(option);

        await section.reload();
        expect(getListViewHtml.mock.calls.length).toBe(drawn + 1);
    });

    it('a reload where only an episode\'s last played date changed redraws the list', async () => {
        let lastPlayed = '2026-11-01T12:00:00Z';
        const { client, getEpisodes } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 1, Episodes: [episode(1, 'onServer', { ItemId: 'e1' })] })
        ]));
        getEpisodes.mockImplementation(() => Promise.resolve({
            Items: [{ ...libItem('e1'), UserData: { Played: true, PlaybackPositionTicks: 0, LastPlayedDate: lastPlayed } }]
        }));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const drawn = getListViewHtml.mock.calls.length;

        lastPlayed = '2026-11-27T12:00:00Z';
        await section.reload();
        expect(getListViewHtml.mock.calls.length).toBe(drawn + 1);
        expect(getListViewHtml.mock.calls[drawn][0].items[0].UserData?.LastPlayedDate).toBe('2026-11-27T12:00:00Z');
    });

    it('a reload where another season\'s state changed rebuilds the options in the same picker', async () => {
        let state = 'notOnServer';
        const { client } = fakeApiClient(() => show([
            season(1, 'onServer', { OnServer: 1, Episodes: [episode(1, 'onServer', { ItemId: 'e1' })] }),
            season(4, state)
        ]), [libItem('e1')]);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const select = container.querySelector('select');
        const row = container.querySelector('.showSeasons-episodes > .listItem');

        state = 'requested';
        await section.reload();
        expect(container.querySelector('select')).toBe(select);
        expect(Array.from(container.querySelectorAll('select option')).map(o => o.textContent))
            .toEqual(['Season 1 · On server', 'Season 4 · Requested']);
        expect((container.querySelector('select') as HTMLSelectElement).value).toBe('1');
        expect(container.querySelector('.showSeasons-episodes > .listItem')).toBe(row);
    });

    it('a 404 marks the section unavailable; a failure does not', async () => {
        const { client: stock } = fakeApiClient(() => {
            throw new Response(null, { status: 404 });
        });
        const missing = createShowSeasonsSection(container, series, stock);
        expect(missing.unavailable).toBe(false);
        expect(await missing.load()).toBe(false);
        expect(missing.unavailable).toBe(true);

        const { client: failing } = fakeApiClient(() => {
            throw new Response(null, { status: 500 });
        });
        const failed = createShowSeasonsSection(container, series, failing);
        expect(await failed.load()).toBe(false);
        expect(failed.unavailable).toBe(false);
    });

    it('destroy removes the section', async () => {
        const { client } = fakeApiClient(() => show([season(1, 'onServer', { OnServer: 10 })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        container.classList.remove('hide');
        section.destroy();
        expect(container.innerHTML).toBe('');
        expect(container.classList.contains('hide')).toBe(true);
    });
});

/** Lets pending promise chains (the fake client's answers and the section's awaits) settle. */
async function settle() {
    for (let i = 0; i < 30; i++) await Promise.resolve();
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

const response = (status: number) => new Response(null, { status });

describe('createShowSeasonsSection Gets', () => {
    let container: HTMLElement;
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useRealTimers();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        document.body.innerHTML = '<div class="showSeasonsSection hide"></div>';
        container = document.querySelector('.showSeasonsSection') as HTMLElement;
    });

    const pill = () => container.querySelector('[data-action="getSeason"]') as HTMLButtonElement;
    const mutedRow = (index: number) => container.querySelector(`[data-episode-index="${index}"]`) as HTMLElement;

    it('the Get season pill posts once and reloads', async () => {
        const answer = deferred<unknown>();
        const onGet = vi.fn();
        const { client, post, fullSeasons } = fakeApiClient(() => show([season(4, 'notOnServer')]), [], [], () => answer.promise);
        const section = createShowSeasonsSection(container, series, client, { onGet });
        await section.load();

        pill().click();
        pill().click();
        await settle();
        expect(post).toHaveBeenCalledTimes(1);
        expect(post).toHaveBeenCalledWith('https://s/Shows/s1/Seasons/4/Get');

        answer.resolve(undefined);
        await settle();
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        expect(onGet).toHaveBeenCalledTimes(1);
        expect(toast).not.toHaveBeenCalled();
    });

    it('409 reloads without a toast', async () => {
        const onGet = vi.fn();
        const { client, fullSeasons } = fakeApiClient(() => show([season(4, 'notOnServer')]), [], [],
            () => Promise.reject(response(409)));
        const section = createShowSeasonsSection(container, series, client, { onGet });
        await section.load();

        pill().click();
        await settle();
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        expect(onGet).toHaveBeenCalledTimes(1);
        expect(toast).not.toHaveBeenCalled();
    });

    it('a 500 toasts the Sharkfin message', async () => {
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer')]), [], [],
            () => Promise.reject(response(500)));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        pill().click();
        await settle();
        expect(toast).toHaveBeenCalledWith("Couldn't get season 4: the server answered 500. Try again later.");
    });

    it('a failure without a response toasts its message', async () => {
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer')]), [], [],
            () => Promise.reject(new Error('Network down')));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        pill().click();
        await settle();
        expect(toast).toHaveBeenCalledWith("Couldn't get season 4: Network down");
    });

    it('a muted episode offers Get season, Get the whole series and Cancel', async () => {
        actionSheetShow.mockResolvedValue('0');
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        const options = actionSheetShow.mock.calls[0][0] as { items: { name: string; id: string }[] };
        expect(options.items.map(i => i.name)).toEqual(['Get season 4', 'Get the whole series', 'Cancel']);
        expect(post).toHaveBeenCalledWith('https://s/Shows/s1/Seasons/4/Get');
    });

    it('choosing Cancel posts nothing', async () => {
        actionSheetShow.mockResolvedValue('2');
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(post).not.toHaveBeenCalled();
    });

    it('a coming episode toasts Downloading to your server', async () => {
        const { client } = fakeApiClient(() => show([season(4, 'downloading', { Episodes: [episode(1, 'coming')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(toast).toHaveBeenCalledWith('Downloading to your server');
        expect(actionSheetShow).not.toHaveBeenCalled();
        section.destroy();
    });

    it('a not-aired episode does nothing', async () => {
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notAired')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(toast).not.toHaveBeenCalled();
        expect(actionSheetShow).not.toHaveBeenCalled();
        expect(post).not.toHaveBeenCalled();
    });

    it('a second tap while the sheet is open does nothing', async () => {
        const sheet = deferred<string>();
        actionSheetShow.mockImplementationOnce(() => sheet.promise);
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', {
            Episodes: [episode(1, 'notOnServer'), episode(2, 'notOnServer')]
        })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        mutedRow(1).click();
        mutedRow(0).click();
        await settle();
        expect(actionSheetShow).toHaveBeenCalledTimes(1);

        sheet.resolve('2'); // Cancel
        await settle();
        expect(post).not.toHaveBeenCalled();

        actionSheetShow.mockResolvedValueOnce('2');
        mutedRow(1).click();
        await settle();
        expect(actionSheetShow).toHaveBeenCalledTimes(2);
    });

    it('a tap while the series confirm is open does nothing', async () => {
        const confirmed = deferred<void>();
        actionSheetShow.mockResolvedValue('1');
        confirm.mockImplementationOnce(() => confirmed.promise);
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        mutedRow(0).click();
        await settle();
        expect(actionSheetShow).toHaveBeenCalledTimes(1);

        confirmed.resolve();
        await settle();
        expect(post).toHaveBeenCalledTimes(1);
    });

    describe('a double-click on a muted row', () => {
        // The sheet opens centred on the row, so a double-click's second click lands on one of its items
        let sheetItem: HTMLButtonElement;
        let picked: ReturnType<typeof vi.fn>;
        const clickItem = (detail: number) => sheetItem.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));

        beforeEach(async () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            picked = vi.fn();
            actionSheetShow.mockImplementationOnce(() => {
                document.body.insertAdjacentHTML('beforeend',
                    '<div class="actionSheet"><button class="actionSheetMenuItem" data-id="0">Get season 4</button></div>');
                sheetItem = document.querySelector('.actionSheet .actionSheetMenuItem') as HTMLButtonElement;
                sheetItem.closest('.actionSheet')?.addEventListener('click', picked);
                return deferred<string>().promise;
            });
            const { client } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]));
            await createShowSeasonsSection(container, series, client).load();
            mutedRow(0).click();
            await settle();
            expect(actionSheetShow).toHaveBeenCalledTimes(1);
        });

        it('doesn\'t pick the sheet item under the pointer', () => {
            clickItem(2);
            expect(picked).not.toHaveBeenCalled();
        });

        it('a pick a moment later still works', () => {
            vi.setSystemTime(Date.now() + 600);
            clickItem(1);
            expect(picked).toHaveBeenCalledTimes(1);
        });

        it('a keyboard pick works at once', () => {
            clickItem(0);
            expect(picked).toHaveBeenCalledTimes(1);
        });
    });

    it('muted rows look disabled while a Get is in flight', async () => {
        const answer = deferred<unknown>();
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]),
            [], [], () => answer.promise);
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(container.classList.contains('showSeasons-getting')).toBe(false);

        pill().click();
        await settle();
        expect(container.classList.contains('showSeasons-getting')).toBe(true);
        mutedRow(0).click();
        await settle();
        expect(actionSheetShow).not.toHaveBeenCalled();

        answer.resolve(undefined);
        await settle();
        expect(container.classList.contains('showSeasons-getting')).toBe(false);
    });

    it('get the whole series confirms first', async () => {
        actionSheetShow.mockResolvedValue('1');
        confirm.mockResolvedValue(undefined);
        const { client, post } = fakeApiClient(() => ({
            ...show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]),
            GetSeriesSeasonCount: 3
        }));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(confirm).toHaveBeenCalledWith({ text: 'Get all 3 seasons?', confirmText: 'Get series' });
        expect(post).toHaveBeenCalledWith('https://s/Shows/s1/GetAll');
    });

    it('cancelling the series confirm posts nothing', async () => {
        actionSheetShow.mockResolvedValue('1');
        confirm.mockRejectedValue(new Error('Confirm dialog rejected'));
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(confirm).toHaveBeenCalled();
        expect(post).not.toHaveBeenCalled();
    });

    it('a failed series Get toasts the series message', async () => {
        actionSheetShow.mockResolvedValue('1');
        confirm.mockResolvedValue(undefined);
        const { client } = fakeApiClient(() => show([season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer')] })]), [], [],
            () => Promise.reject(response(500)));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        mutedRow(0).click();
        await settle();
        expect(toast).toHaveBeenCalledWith("Couldn't get the series: the server answered 500. Try again later.");
    });

    it('polls every 30 s while a season is downloading and stops when none is', async () => {
        vi.useFakeTimers();
        let state = 'downloading';
        const { client, fullSeasons } = fakeApiClient(() => show([season(4, state)]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        expect(fullSeasons).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(29_999);
        expect(fullSeasons).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(fullSeasons).toHaveBeenCalledTimes(2);

        state = 'onServer';
        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(120_000);
        expect(fullSeasons).toHaveBeenCalledTimes(3);
        section.destroy();
        vi.useRealTimers();
    });

    it('polls while a season is requested', async () => {
        vi.useFakeTimers();
        const { client, fullSeasons } = fakeApiClient(() => show([season(4, 'requested')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        section.destroy();
        vi.useRealTimers();
    });

    it('does not poll while a reload is in flight', async () => {
        vi.useFakeTimers();
        const slow = deferred<unknown>();
        let calls = 0;
        const { client, fullSeasons } = fakeApiClient(() => {
            calls++;
            return calls === 2 ? slow.promise : show([season(4, 'downloading')]);
        });
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(2);

        slow.resolve(show([season(4, 'downloading')]));
        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(3);
        section.destroy();
        vi.useRealTimers();
    });

    it('a reload keeps the season the user picked while it was in flight', async () => {
        const slow = deferred<unknown>();
        let calls = 0;
        const seasons = () => show([
            season(4, 'notOnServer', { Episodes: [episode(1, 'notOnServer', { SeasonNumber: 4 })] }),
            season(5, 'notOnServer', { Episodes: [episode(1, 'notOnServer', { SeasonNumber: 5, Name: 'Five opener' })] })
        ]);
        const { client } = fakeApiClient(() => {
            calls++;
            return calls === 2 ? slow.promise : seasons();
        });
        const section = createShowSeasonsSection(container, series, client, { season: 4 });
        await section.load();
        expect(section.selectedSeasonNumber).toBe(4);

        const reloading = section.reload();
        section.selectSeason(5);
        slow.resolve(seasons());
        await reloading;

        expect(section.selectedSeasonNumber).toBe(5);
        expect((container.querySelector('select') as HTMLSelectElement).value).toBe('5');
        expect(text(container.querySelector('.showSeasons-episodes'))).toContain('Five opener');
    });
    it('poll stops when the view hides', async () => {
        vi.useFakeTimers();
        const { client, fullSeasons } = fakeApiClient(() => show([season(4, 'downloading')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        section.destroy();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(fullSeasons).toHaveBeenCalledTimes(1);
        vi.useRealTimers();
    });

    it('pause keeps the list and stops the poll; resume reloads in place and polls again', async () => {
        vi.useFakeTimers();
        const { client, fullSeasons } = fakeApiClient(() => show([season(1, 'onServer'), season(4, 'downloading')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        container.classList.remove('hide'); // as the page does once shown
        section.selectSeason(4);
        const picker = container.querySelector('.showSeasons-picker');

        section.pause();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(fullSeasons).toHaveBeenCalledTimes(1);
        // Kept as it was, so the page keeps its height and scroll position while it's away
        expect(container.querySelector('.showSeasons-picker')).toBe(picker);
        expect(container.classList.contains('hide')).toBe(false);

        await section.resume();
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        expect(section.selectedSeasonNumber).toBe(4);
        expect(container.querySelector('.showSeasons-picker')).toBe(picker);

        await vi.advanceTimersByTimeAsync(30_000);
        expect(fullSeasons).toHaveBeenCalledTimes(3);
        section.destroy();
        vi.useRealTimers();
    });

    it('a reload while paused does not start the poll', async () => {
        vi.useFakeTimers();
        const { client, fullSeasons } = fakeApiClient(() => show([season(4, 'downloading')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();

        section.pause();
        await section.reload();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(fullSeasons).toHaveBeenCalledTimes(2);
        section.destroy();
        vi.useRealTimers();
    });

    it('destroy removes the click listener', async () => {
        const { client, post } = fakeApiClient(() => show([season(4, 'notOnServer')]));
        const section = createShowSeasonsSection(container, series, client);
        await section.load();
        const button = pill();
        section.destroy();
        container.append(button);

        button.click();
        await settle();
        expect(post).not.toHaveBeenCalled();
    });
});

describe('season pages open the show', () => {
    const seasonItem = { Id: 'se3', ServerId: 'srv', Type: 'Season', SeriesId: 's1', IndexNumber: 3 } as BaseItemDto;
    const detailsUrl = '#/details?id=s1&serverId=srv';

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('the redirect URL is the show page on that season', () => {
        expect(seasonRedirectUrl(seasonItem, detailsUrl)).toBe('#/details?id=s1&serverId=srv&season=3');
    });

    it('only a season with a series redirects', () => {
        expect(seasonRedirectUrl({ ...seasonItem, SeriesId: undefined }, detailsUrl)).toBeNull();
        expect(seasonRedirectUrl({ ...seasonItem, Type: 'Series' } as BaseItemDto, detailsUrl)).toBeNull();
        expect(seasonRedirectUrl({ ...seasonItem, Type: 'Episode' } as BaseItemDto, detailsUrl)).toBeNull();
    });

    it('season page redirect replaces history', async () => {
        const { client, fullSeasons } = fakeApiClient(() => show([season(3, 'onServer')]));
        const router = { replace: vi.fn(), push: vi.fn(), show: vi.fn() };

        expect(await redirectSeasonToShow(seasonItem, client, detailsUrl, router)).toBe(true);
        expect(fullSeasons).toHaveBeenCalledTimes(1);
        expect(router.replace).toHaveBeenCalledWith('#/details?id=s1&serverId=srv&season=3');
        expect(router.push).not.toHaveBeenCalled();
        expect(router.show).not.toHaveBeenCalled();
    });

    it('the show section uses the redirect\'s answer once instead of asking again', async () => {
        document.body.innerHTML = '<div class="showSeasonsSection hide"></div>';
        const container = document.querySelector('.showSeasonsSection') as HTMLElement;
        const other = { ...seasonItem, SeriesId: 'r1' } as BaseItemDto;
        const { client, fullSeasons } = fakeApiClient(() => show([season(3, 'notOnServer')]));
        expect(await redirectSeasonToShow(other, client, detailsUrl, { replace: vi.fn() })).toBe(true);
        expect(fullSeasons).toHaveBeenCalledTimes(1);

        const section = createShowSeasonsSection(container, { ...series, Id: 'r1' }, client, { season: 3 });
        expect(await section.load()).toBe(true);
        expect(fullSeasons).toHaveBeenCalledTimes(1);
        expect(section.selectedSeasonNumber).toBe(3);

        await section.reload();
        expect(fullSeasons).toHaveBeenCalledTimes(2);

        const again = createShowSeasonsSection(container, { ...series, Id: 'r1' }, client);
        await again.load();
        expect(fullSeasons).toHaveBeenCalledTimes(3);
        again.destroy();
    });

    it('the redirect\'s answer is dropped after 30 s', async () => {
        vi.useFakeTimers();
        try {
            document.body.innerHTML = '<div class="showSeasonsSection hide"></div>';
            const container = document.querySelector('.showSeasonsSection') as HTMLElement;
            const other = { ...seasonItem, SeriesId: 'r2' } as BaseItemDto;
            const { client, fullSeasons } = fakeApiClient(() => show([season(3, 'notOnServer')]));
            await redirectSeasonToShow(other, client, detailsUrl, { replace: vi.fn() });
            vi.advanceTimersByTime(30_001);

            const section = createShowSeasonsSection(container, { ...series, Id: 'r2' }, client);
            await section.load();
            expect(fullSeasons).toHaveBeenCalledTimes(2);
            section.destroy();
        } finally {
            vi.useRealTimers();
        }
    });

    it('a server without FullSeasons keeps the season page', async () => {
        const { client } = fakeApiClient(() => {
            throw response(404);
        });
        const router = { replace: vi.fn() };

        expect(await redirectSeasonToShow(seasonItem, client, detailsUrl, router)).toBe(false);
        expect(router.replace).not.toHaveBeenCalled();
    });

    it('a FullSeasons failure keeps the season page', async () => {
        const { client } = fakeApiClient(() => {
            throw response(500);
        });
        const router = { replace: vi.fn() };

        expect(await redirectSeasonToShow(seasonItem, client, detailsUrl, router)).toBe(false);
        expect(router.replace).not.toHaveBeenCalled();
    });
});
