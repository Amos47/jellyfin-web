/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { createShowSeasonsSection } from './showSeasonsSection';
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
}

function fakeApiClient(full: () => unknown, library: BaseItemDto[] = [], byId: BaseItemDto[] = []): Fake {
    const fullSeasons = vi.fn(full);
    const getEpisodes = vi.fn(() => Promise.resolve({ Items: library }));
    const getItems = vi.fn((_userId: string, query: { Ids: string }) =>
        Promise.resolve({ Items: byId.filter(i => query.Ids.split(',').includes(i.Id as string)) }));
    const client = {
        getUrl: (p: string) => `http://s/${p}`,
        getCurrentUserId: () => 'u1',
        ajax: () => {
            try {
                return Promise.resolve(fullSeasons());
            } catch (e) {
                return Promise.reject(e);
            }
        },
        getEpisodes,
        getItems
    } as unknown as ApiClient;
    return { client, getEpisodes, getItems, fullSeasons };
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
