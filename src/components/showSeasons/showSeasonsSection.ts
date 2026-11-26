import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import escapeHtml from 'escape-html';
import type { ApiClient } from 'jellyfin-apiclient';

import { getDefaultBackgroundClass } from 'components/cardbuilder/utils/builder';
import imageLoader from 'components/images/imageLoader';
import layoutManager from 'components/layoutManager';
import listView from 'components/listview/listview';
import globalize from 'lib/globalize';
import 'elements/emby-button/emby-button';
import 'elements/emby-itemscontainer/emby-itemscontainer';
import 'elements/emby-select/emby-select';

import { defaultSeasonNumber, episodeRow, menuStatus, statusLine, type Tint } from './seasonDisplay';
import { getFullSeasons } from './showSeasonsApi';
import type { EpisodeInfo, SeasonInfo, ShowSeasons } from './showSeasonsTypes';
import './showSeasons.scss';

// Personal fork: the show page's every-season section, as Sharkfin's series page (option A). A season picker, the
// season's status line with its Get pill, and every episode in the server's order: library episodes as today's list
// rows, the rest muted. The server decides every state; this only draws them.

export interface ShowSeasonsSectionOptions {
    /** The season to open on (the page's `season` query parameter). */
    season?: number;
    /** Called after a Get (Task 5). */
    onGet?: () => void;
}

export interface ShowSeasonsSection {
    /** False when the server can't answer (stock server or failure): the caller shows today's season cards. */
    load: () => Promise<boolean>;
    /** Fetches the states again; a failure keeps the current list. */
    reload: () => Promise<void>;
    selectSeason: (seasonNumber: number) => void;
    destroy: () => void;
    readonly show: ShowSeasons | null;
}

const EPISODE_FIELDS = 'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount,Overview';

export function tintClass(tint: Tint): string {
    return tint === 'primary' ? '' : ` showSeasons-${tint}`;
}

/** The Season page's list row options (itemDetails renderChildren), so play, watched and menus work as there. */
function libraryRowHtml(item: BaseItemDto): string {
    return listView.getListViewHtml({
        items: [item],
        showIndexNumber: false,
        enableOverview: true,
        enablePlayedButton: !layoutManager.mobile,
        infoButton: !layoutManager.mobile,
        imageSize: 'large',
        enableSideMediaInfo: false,
        highlight: false,
        action: !layoutManager.desktop ? 'link' : 'none',
        imagePlayButton: true,
        includeParentInfoInTitle: false
    });
}

function episodeTitle(episode: EpisodeInfo): string {
    const name = episode.Name ?? '';
    return episode.EpisodeNumber != null ? `${episode.EpisodeNumber}. ${name}` : name;
}

/** A row for an episode not in the library: greyed still, number and name, overview, and the server's state. */
function mutedRowHtml(episode: EpisodeInfo, index: number, locale: string | undefined): string {
    const row = episodeRow(episode, locale);
    const title = episodeTitle(episode);
    const image = episode.StillUrl ?
        `<div class="listItemImage listItemImage-large showSeasons-still lazy" data-src="${escapeHtml(episode.StillUrl)}"></div>` :
        `<div class="listItemImage listItemImage-large showSeasons-still cardImageContainer ${getDefaultBackgroundClass(title)}"></div>`;
    const overview = episode.Overview ?
        `<div class="secondary listItem-overview listItemBodyText showSeasons-overview"><bdi>${escapeHtml(episode.Overview)}</bdi></div>` :
        '';
    const bottom = row.bottom ?
        `<div class="secondary listItemBodyText showSeasons-bottom">${escapeHtml(row.bottom)}</div>` :
        '';
    const rightIcon = row.rightIcon ?
        `<span class="material-icons listItemIcon showSeasons-rightIcon ${row.rightIcon}${tintClass(row.tint)}" aria-hidden="true"></span>` :
        '';
    const mutedClass = row.muted ? ' showSeasons-muted' : '';
    return `<div class="listItem listItem-largeImage${mutedClass}" data-episode-index="${index}">`
        + image
        + '<div class="listItemBody">'
        + `<div class="listItemBodyText showSeasons-episodeTitle"><bdi>${escapeHtml(title)}</bdi></div>`
        + overview
        + bottom
        + '</div>'
        + rightIcon
        + '</div>';
}

function optionText(season: SeasonInfo): string {
    const name = season.Name ?? `Season ${season.SeasonNumber}`;
    const status = menuStatus(season).text;
    return status ? `${name} · ${status}` : name;
}

function statusHtml(season: SeasonInfo): string | null {
    const line = statusLine(season);
    if (!line) return null;
    const tint = tintClass(menuStatus(season).tint);
    const detail = line.detail ? ` · ${escapeHtml(line.detail)}` : '';
    const pill = line.getLabel ?
        `<button is="emby-button" type="button" class="raised showSeasons-get" data-action="getSeason" data-season="${season.SeasonNumber}">`
            + '<span class="material-icons cloud_download" aria-hidden="true"></span>'
            + `<span>${escapeHtml(line.getLabel)}</span>`
            + '</button>' :
        '';
    return `<span class="material-icons showSeasons-statusIcon ${line.icon}${tint}" aria-hidden="true"></span>`
        + `<span class="showSeasons-statusText"><b>${escapeHtml(line.title)}</b>${detail}</span>`
        + pill;
}

export function createShowSeasonsSection(
    container: HTMLElement,
    series: BaseItemDto,
    apiClient: ApiClient,
    options: ShowSeasonsSectionOptions = {}
): ShowSeasonsSection {
    const seriesId = series.Id as string;
    let show: ShowSeasons | null = null;
    let selected: number | null = null;
    let destroyed = false;
    /** Bumped by every load or reload so an older answer never draws over a newer one. */
    let generation = 0;
    let libraryItems = new Map<string, BaseItemDto>();
    /** Items fetched by id because the series' episode list didn't have them, and the ids asked for. */
    let fetchedIds = '';
    let fetchedItems: BaseItemDto[] = [];
    let select: HTMLSelectElement | null = null;

    function locale(): string | undefined {
        try {
            return globalize.getCurrentDateTimeLocale() || undefined;
        } catch {
            return undefined;
        }
    }

    /**
     * The series' library episodes, by id. On a failure, the items from the last render, so a transient error on a
     * reload doesn't turn playable rows into plain ones.
     */
    async function loadSeriesEpisodes(userId: string): Promise<Map<string, BaseItemDto>> {
        try {
            const result = await apiClient.getEpisodes(seriesId, { userId, Fields: EPISODE_FIELDS });
            const items = new Map<string, BaseItemDto>();
            for (const item of result.Items ?? []) {
                if (item.Id) items.set(item.Id, item);
            }
            return items;
        } catch (error) {
            console.error('[ShowSeasons] library episodes failed', error);
            return new Map(libraryItems);
        }
    }

    /** Items by id, fetched only when the set of ids changed since the last fetch. */
    async function loadItemsById(userId: string, ids: string): Promise<BaseItemDto[]> {
        if (ids !== fetchedIds) {
            try {
                const result = await apiClient.getItems(userId, { Ids: ids, Fields: EPISODE_FIELDS });
                fetchedItems = result.Items ?? [];
                fetchedIds = ids;
            } catch (error) {
                console.error('[ShowSeasons] episodes by id failed', error);
                return [];
            }
        }
        return fetchedItems;
    }

    /** Library items for the episodes on the server: the series' episodes, plus any ids it didn't list. */
    async function loadLibraryItems(next: ShowSeasons): Promise<Map<string, BaseItemDto>> {
        const userId = apiClient.getCurrentUserId();
        const items = await loadSeriesEpisodes(userId);
        const missing = next.Seasons.flatMap(s => s.Episodes)
            .filter(e => e.State === 'onServer' && e.ItemId && !items.has(e.ItemId))
            .map(e => e.ItemId as string);
        const ids = Array.from(new Set(missing)).sort((a, b) => a.localeCompare(b)).join(',');
        if (ids) {
            for (const item of await loadItemsById(userId, ids)) {
                if (item.Id && !items.has(item.Id)) items.set(item.Id, item);
            }
        }
        return items;
    }

    function selectedSeason(): SeasonInfo | undefined {
        return show?.Seasons.find(s => s.SeasonNumber === selected);
    }

    function renderPicker() {
        if (!show || !select) return;
        select.innerHTML = show.Seasons
            .map(s => `<option value="${s.SeasonNumber}">${escapeHtml(optionText(s))}</option>`)
            .join('');
        if (selected != null) select.value = String(selected);
    }

    function renderSeason() {
        const season = selectedSeason();
        const status = container.querySelector('.showSeasons-status') as HTMLElement;
        const episodes = container.querySelector('.showSeasons-episodes') as HTMLElement;
        const line = season ? statusHtml(season) : null;
        status.innerHTML = line ?? '';
        status.classList.toggle('hide', !line);

        const dateLocale = locale();
        episodes.innerHTML = (season?.Episodes ?? []).map((episode, index) => {
            const item = episode.State === 'onServer' && episode.ItemId ? libraryItems.get(episode.ItemId) : undefined;
            return item ? libraryRowHtml(item) : mutedRowHtml(episode, index, dateLocale);
        }).join('');
        imageLoader.lazyChildren(episodes);
    }

    function onPickerChange() {
        if (select) selectSeason(parseInt(select.value, 10));
    }

    function renderSkeleton() {
        container.innerHTML = '<div class="selectContainer showSeasons-pickerContainer">'
            + '<select is="emby-select" label="Season" class="showSeasons-picker"></select>'
            + '</div>'
            + '<div class="showSeasons-status hide"></div>'
            + '<div is="emby-itemscontainer" class="itemsContainer vertical-list showSeasons-episodes"></div>';
        select = container.querySelector('.showSeasons-picker');
        select?.addEventListener('change', onPickerChange);
    }

    function render() {
        if (!select) renderSkeleton();
        renderPicker();
        renderSeason();
    }

    /** Fetches and draws; false when the server didn't answer (nothing is drawn then). */
    async function fetchAndRender(requested: number | null): Promise<boolean> {
        const current = ++generation;
        let next: ShowSeasons | null;
        try {
            next = await getFullSeasons(apiClient, seriesId);
        } catch (error) {
            console.error('[ShowSeasons] FullSeasons failed', error);
            return false;
        }
        if (!next || destroyed || current !== generation) return false;

        const items = await loadLibraryItems(next);
        if (destroyed || current !== generation) return false;

        show = next;
        libraryItems = items;
        selected = defaultSeasonNumber(next, requested ?? undefined);
        render();
        return true;
    }

    function selectSeason(seasonNumber: number) {
        if (!show?.Seasons.some(s => s.SeasonNumber === seasonNumber)) return;
        selected = seasonNumber;
        if (select) select.value = String(seasonNumber);
        renderSeason();
    }

    return {
        load: () => fetchAndRender(options.season ?? null),
        reload: async () => {
            // Before the first successful load there's nothing to keep or refresh: load() draws the section.
            if (!show) return;
            await fetchAndRender(selected);
        },
        selectSeason,
        destroy: () => {
            destroyed = true;
            select?.removeEventListener('change', onPickerChange);
            select = null;
            container.innerHTML = '';
            container.classList.add('hide');
        },
        get show() {
            return show;
        }
    };
}
