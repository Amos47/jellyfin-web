import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import escapeHtml from 'escape-html';
import type { ApiClient } from 'jellyfin-apiclient';

import actionSheet from 'components/actionSheet/actionSheet';
import { getDefaultBackgroundClass } from 'components/cardbuilder/utils/builder';
import confirm from 'components/confirm/confirm';
import imageLoader from 'components/images/imageLoader';
import layoutManager from 'components/layoutManager';
import listView from 'components/listview/listview';
import { homeRowsEvents } from 'components/homeRows/homeRowsApi';
import toast from 'components/toast/toast';
import globalize from 'lib/globalize';
import Events from 'utils/events';
import 'elements/emby-button/emby-button';
import 'elements/emby-itemscontainer/emby-itemscontainer';
import 'elements/emby-select/emby-select';

import {
    defaultSeasonNumber,
    episodeRow,
    getSeriesConfirmation,
    menuStatus,
    statusLine,
    tapChoices,
    tapChoiceTitle,
    type Tint
} from './seasonDisplay';
import { getAllSeasons, getFullSeasons, getSeason } from './showSeasonsApi';
import type { EpisodeInfo, SeasonInfo, ShowSeasons } from './showSeasonsTypes';
import './showSeasons.scss';

// Personal fork: the show page's every-season section, as Sharkfin's series page (option A). A season picker, the
// season's status line with its Get pill, and every episode in the server's order: library episodes as today's list
// rows, the rest muted. The server decides every state; this only draws them.

export interface ShowSeasonsSectionOptions {
    /** The season to open on (the page's `season` query parameter). */
    season?: number;
    /** Called after a Get, so the page's other controls (the item action buttons) refresh too. */
    onGet?: () => void;
}

export interface ShowSeasonsSection {
    /** False when the server can't answer (stock server or failure): the caller shows today's season cards. */
    load: () => Promise<boolean>;
    /** Fetches the states again; a failure keeps the current list. */
    reload: () => Promise<void>;
    selectSeason: (seasonNumber: number) => void;
    /** While the page is hidden: stops the poll and keeps the section as drawn (so the page keeps its scroll position). */
    pause: () => void;
    /** Back on the page: fetches the states again in place, on the same season, and polls again if needed. */
    resume: () => Promise<void>;
    /** Stops the poll and listeners and empties the section. */
    destroy: () => void;
    readonly show: ShowSeasons | null;
    /** True once the server answered 404 (a stock server): the page needn't ask again for this show. */
    readonly unavailable: boolean;
    /** The season shown in the picker. */
    readonly selectedSeasonNumber: number | null;
}

const EPISODE_FIELDS = 'ItemCounts,PrimaryImageAspectRatio,CanDelete,MediaSourceCount,Overview';

/** How often the section asks again while a season is on its way (as Sharkfin). */
export const POLL_INTERVAL_MS = 30_000;

/** Season states that change on their own while the server gets them. */
const ACTIVE_STATES = new Set(['requested', 'downloading']);

/** What a Get asks for: one season, or every season that can be got. */
type GetTarget = { kind: 'season'; season: number } | { kind: 'series' };

function getFailureMessage(target: GetTarget, error: unknown): string {
    const what = target.kind === 'season' ? `season ${target.season}` : 'the series';
    if (error instanceof Response) {
        return `Couldn't get ${what}: the server answered ${error.status}. Try again later.`;
    }
    const message = error instanceof Error ? error.message : String(error);
    return `Couldn't get ${what}: ${message}`;
}

/** A pointer click on the tap sheet this soon after it opened is a double-click's second click, not a choice. */
const SHEET_CLICK_GUARD_MS = 500;

/**
 * The tap sheet opens centred on the row, so a double-click's second click would land on one of its items (it could
 * start a Get). Until `release`, pointer clicks on an action sheet in the guard window are dropped; keyboard picks
 * (detail 0) go through.
 */
function guardSheetAgainstDoubleClick(): () => void {
    const openedAt = Date.now();
    const drop = (event: MouseEvent) => {
        if (event.detail > 0
            && Date.now() - openedAt < SHEET_CLICK_GUARD_MS
            && (event.target as Element | null)?.closest?.('.actionSheet')) {
            event.stopImmediatePropagation();
            event.preventDefault();
        }
    };
    document.addEventListener('click', drop, true);
    return () => document.removeEventListener('click', drop, true);
}

/** How long the redirect's FullSeasons answer waits for the show page to take it. */
const REDIRECT_ANSWER_TTL_MS = 30_000;

/** The season redirect's FullSeasons answers by series id, so the show page it opens doesn't ask again. Used once. */
const redirectAnswers = new Map<string, { show: ShowSeasons; expires: number }>();

function takeRedirectAnswer(seriesId: string): ShowSeasons | null {
    const answer = redirectAnswers.get(seriesId);
    redirectAnswers.delete(seriesId);
    return answer && answer.expires > Date.now() ? answer.show : null;
}

/**
 * The show page URL that replaces a season's page: the show's details URL opened on that season. Null for anything
 * but a season of a series.
 */
export function seasonRedirectUrl(item: BaseItemDto, detailsUrl: string): string | null {
    if (item.Type !== 'Season' || !item.SeriesId) return null;
    return item.IndexNumber != null ? `${detailsUrl}&season=${item.IndexNumber}` : detailsUrl;
}

/**
 * Replaces the season page with its show page, when the server has FullSeasons for that show. `router.replace` swaps
 * the current history entry, so Back never returns to the season page. False (and nothing changed) on a stock server,
 * a failure, or an item that isn't a season.
 */
export async function redirectSeasonToShow(
    item: BaseItemDto,
    apiClient: ApiClient,
    detailsUrl: string,
    router: { replace: (url: string) => void }
): Promise<boolean> {
    const url = seasonRedirectUrl(item, detailsUrl);
    if (!url) return false;
    const seriesId = item.SeriesId as string;
    try {
        const show = await getFullSeasons(apiClient, seriesId);
        if (!show) return false;
        redirectAnswers.set(seriesId, { show, expires: Date.now() + REDIRECT_ANSWER_TTL_MS });
    } catch (error) {
        console.error('[ShowSeasons] FullSeasons for the season redirect failed', error);
        return false;
    }
    router.replace(url);
    return true;
}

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
        includeParentInfoInTitle: false,
        showLastPlayed: true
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
        `<span class="material-icons listItemIcon listItemIcon-transparent showSeasons-rightIcon ${row.rightIcon}${tintClass(row.tint)}" aria-hidden="true"></span>` :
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

/** What the picker shows: every season's number and state. */
function pickerSignature(show: ShowSeasons): string {
    return JSON.stringify(show.Seasons.map(s => [s.SeasonNumber, s.State, s.OnServer, s.Aired, s.Total, s.CanGet]));
}

/** What the status line and episode list show for a season: its episodes and their library items' watched state and last played date. */
function seasonSignature(season: SeasonInfo | undefined, libraryItems: Map<string, BaseItemDto>): string {
    if (!season) return '';
    return JSON.stringify([
        season.SeasonNumber,
        season.State,
        season.OnServer,
        season.Aired,
        season.Total,
        season.CanGet,
        season.Episodes.map(e => {
            const userData = e.ItemId ? libraryItems.get(e.ItemId)?.UserData : undefined;
            return [e.EpisodeNumber, e.State, e.ItemId, userData?.Played, userData?.PlaybackPositionTicks, userData?.LastPlayedDate];
        })
    ]);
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
    let paused = false;
    /** Bumped by every load or reload so an older answer never draws over a newer one. */
    let generation = 0;
    let libraryItems = new Map<string, BaseItemDto>();
    /** Items fetched by id because the series' episode list didn't have them, and the ids asked for. */
    let fetchedIds = '';
    let fetchedItems: BaseItemDto[] = [];
    let select: HTMLSelectElement | null = null;
    /** Fetches in flight, so the poll never stacks a reload on one. */
    let fetching = 0;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    /** A Get in flight: its controls stay disabled and further taps are ignored until it and its reload finish. */
    let getting = false;
    /** A tap's sheet or confirm is open (or opening): further taps are ignored until it closes. */
    let choosing = false;
    /** The server answered 404 (a stock server). */
    let unavailable = false;
    /** The signatures of what's drawn, so a reload with the same answer draws nothing. */
    let drawnPicker: string | null = null;
    let drawnSeason: string | null = null;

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
        drawnPicker = pickerSignature(show);
        select.innerHTML = show.Seasons
            .map(s => `<option value="${s.SeasonNumber}">${escapeHtml(optionText(s))}</option>`)
            .join('');
        if (selected != null) select.value = String(selected);
    }

    function renderSeason() {
        const season = selectedSeason();
        drawnSeason = seasonSignature(season, libraryItems);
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

    function stopPolling() {
        if (pollTimer != null) clearInterval(pollTimer);
        pollTimer = null;
    }

    /** Polls while any season is on its way; re-evaluated after every render. */
    function updatePolling() {
        const active = !destroyed && !paused && !!show?.Seasons.some(s => ACTIVE_STATES.has(s.State));
        if (!active) {
            stopPolling();
        } else if (pollTimer == null) {
            pollTimer = setInterval(() => {
                if (fetching === 0) void reload();
            }, POLL_INTERVAL_MS);
        }
    }

    function setGetControlsDisabled(disabled: boolean) {
        container.classList.toggle('showSeasons-getting', disabled);
        container.querySelectorAll<HTMLButtonElement>('[data-action="getSeason"]').forEach(button => {
            button.disabled = disabled;
        });
    }

    async function runGet(target: GetTarget) {
        if (getting) return;
        getting = true;
        setGetControlsDisabled(true);
        try {
            // 'requested' and 'alreadyOnItsWay' (409) both just reload: the server's states say the rest.
            await (target.kind === 'season' ?
                getSeason(apiClient, seriesId, target.season) :
                getAllSeasons(apiClient, seriesId));
        } catch (error) {
            toast(getFailureMessage(target, error));
        }
        try {
            await reload();
            // Personal fork: Home rebuilds its rows the next time it shows
            Events.trigger(homeRowsEvents, 'needsRebuild');
            options.onGet?.();
        } finally {
            getting = false;
            if (!destroyed) setGetControlsDisabled(false);
        }
    }

    async function confirmGetSeries(): Promise<boolean> {
        if (!show) return false;
        try {
            await confirm({ text: getSeriesConfirmation(show), confirmText: 'Get series' });
            return true;
        } catch {
            return false;
        }
    }

    /** A tap on an episode not in the library: the Sharkfin choices (Get season, Get the whole series, Cancel). */
    async function onEpisodeTap(row: HTMLElement) {
        const season = selectedSeason();
        const episode = season?.Episodes[parseInt(row.dataset.episodeIndex ?? '', 10)];
        if (!show || !season || !episode) return;

        const choices = tapChoices(episode, season, show.CanGetSeries);
        if (!choices.length) return;
        if (choices.length === 1 && choices[0].kind === 'note') {
            toast(choices[0].text);
            return;
        }

        let target: GetTarget | null = null;
        choosing = true;
        const releaseGuard = guardSheetAgainstDoubleClick();
        try {
            const picked = await actionSheet.show({
                items: choices.map((choice, index) => ({ name: tapChoiceTitle(choice), id: String(index) })),
                positionTo: row
            }) as string;
            releaseGuard();
            const choice = choices[parseInt(picked, 10)];
            if (choice?.kind === 'getSeason') {
                target = { kind: 'season', season: choice.season };
            } else if (choice?.kind === 'getSeries' && await confirmGetSeries()) {
                target = { kind: 'series' };
            }
        } catch {
            // closed without a choice
        } finally {
            releaseGuard();
            choosing = false;
        }
        if (target) await runGet(target);
    }

    function onClick(event: Event) {
        if (getting || destroyed) return;
        const target = event.target as HTMLElement;
        const pill = target.closest<HTMLButtonElement>('[data-action="getSeason"][data-season]');
        if (pill) {
            if (!pill.disabled) void runGet({ kind: 'season', season: parseInt(pill.dataset.season as string, 10) });
            return;
        }
        const row = target.closest<HTMLElement>('[data-episode-index]');
        if (row && container.contains(row) && !choosing) void onEpisodeTap(row);
    }

    function onPickerChange() {
        if (select) selectSeason(parseInt(select.value, 10));
    }

    function renderSkeleton() {
        // Padded on the right as the Season page pads its episode list (not on mobile, as there)
        const paddedRight = layoutManager.mobile ? '' : ' padded-right';
        container.innerHTML = '<div class="selectContainer showSeasons-pickerContainer">'
            + '<select is="emby-select" label="Season" class="showSeasons-picker"></select>'
            + '</div>'
            + `<div class="showSeasons-status${paddedRight} hide"></div>`
            + `<div is="emby-itemscontainer" class="itemsContainer vertical-list showSeasons-episodes${paddedRight}"></div>`;
        select = container.querySelector('.showSeasons-picker');
        select?.addEventListener('change', onPickerChange);
        container.addEventListener('click', onClick);
    }

    /** Draws only what changed since the last draw: an open picker stays open unless its options changed. */
    function render() {
        if (!select) renderSkeleton();
        if (show && pickerSignature(show) !== drawnPicker) {
            renderPicker();
        } else if (select && selected != null && select.value !== String(selected)) {
            select.value = String(selected);
        }
        if (seasonSignature(selectedSeason(), libraryItems) !== drawnSeason) renderSeason();
    }

    /**
     * Fetches and draws; false when the server didn't answer (nothing is drawn then). `answer` is FullSeasons already
     * fetched (the season redirect's), used instead of asking again.
     */
    async function fetchAndRender(requested: number | null, keepSelected = false, answer: ShowSeasons | null = null): Promise<boolean> {
        const current = ++generation;
        fetching++;
        try {
            let next: ShowSeasons | null = answer;
            if (!next) {
                try {
                    next = await getFullSeasons(apiClient, seriesId);
                } catch (error) {
                    console.error('[ShowSeasons] FullSeasons failed', error);
                    return false;
                }
                if (!next) unavailable = true;
            }
            if (!next || destroyed || current !== generation) return false;

            const items = await loadLibraryItems(next);
            if (destroyed || current !== generation) return false;

            show = next;
            libraryItems = items;
            // A reload keeps whatever is picked now, not what was picked when it started: the user may have switched meanwhile.
            selected = defaultSeasonNumber(next, (keepSelected ? selected : requested) ?? undefined);
            render();
            if (getting) setGetControlsDisabled(true);
            updatePolling();
            return true;
        } finally {
            fetching--;
        }
    }

    async function reload() {
        // Before the first successful load there's nothing to keep or refresh: load() draws the section.
        if (!show) return;
        await fetchAndRender(null, true);
    }

    function selectSeason(seasonNumber: number) {
        if (!show?.Seasons.some(s => s.SeasonNumber === seasonNumber)) return;
        selected = seasonNumber;
        if (select) select.value = String(seasonNumber);
        renderSeason();
    }

    return {
        load: () => fetchAndRender(options.season ?? null, false, takeRedirectAnswer(seriesId)),
        reload,
        selectSeason,
        pause: () => {
            paused = true;
            stopPolling();
        },
        resume: async () => {
            paused = false;
            await reload();
            updatePolling();
        },
        destroy: () => {
            destroyed = true;
            stopPolling();
            container.removeEventListener('click', onClick);
            select?.removeEventListener('change', onPickerChange);
            select = null;
            container.innerHTML = '';
            container.classList.add('hide');
        },
        get show() {
            return show;
        },
        get unavailable() {
            return unavailable;
        },
        get selectedSeasonNumber() {
            return selected;
        }
    };
}
