import type { EpisodeInfo, SeasonInfo, ShowSeasons } from './showSeasonsTypes';

// Personal fork: what the show page shows for a season or episode state. The server decides the state; these only
// map it to icons and copy. Ported from Sharkfin's SeasonDisplay.swift, with Material Icons for SF Symbols.

/** A colour role: `showSeasons-grey` / `showSeasons-orange` classes, or none for primary. */
export type Tint = 'primary' | 'grey' | 'orange';

/** A season's mark in the dropdown list. `icon` and `text` are null for a state this client doesn't know. */
export function menuStatus(season: SeasonInfo): { icon: string | null; text: string | null; tint: Tint } {
    const count = `${season.OnServer} of ${season.Aired}`;
    switch (season.State) {
        case 'notOnServer': return { icon: 'radio_button_unchecked', text: null, tint: 'grey' };
        case 'requested': return { icon: 'schedule', text: 'Requested', tint: 'orange' };
        case 'downloading': return { icon: 'contrast', text: count, tint: 'orange' };
        case 'onServer': return { icon: 'circle', text: 'On server', tint: 'primary' };
        case 'partly': return { icon: 'contrast', text: count, tint: 'grey' };
        default: return { icon: null, text: null, tint: 'grey' };
    }
}

/** The line under the season header. */
export interface StatusLine {
    icon: string;
    /** The bold part. */
    title: string;
    /** The rest, after " · ". */
    detail: string | null;
    /** The pill on the right ("Get season 4", "Get missing 4"); null when the season can't be got. */
    getLabel: string | null;
}

const episodeCount = (count: number) => count === 1 ? '1 episode' : `${count} episodes`;

/** The season's status line; null when hidden (on the server, or a state this client doesn't know). */
export function statusLine(season: SeasonInfo): StatusLine | null {
    switch (season.State) {
        case 'notOnServer':
            return {
                icon: 'radio_button_unchecked',
                title: 'Not on your server',
                detail: episodeCount(season.Total),
                getLabel: season.CanGet ? `Get season ${season.SeasonNumber}` : null
            };
        case 'requested':
            return {
                icon: 'schedule',
                title: 'Requested',
                detail: `searching for season ${season.SeasonNumber}`,
                getLabel: null
            };
        case 'downloading':
            return {
                icon: 'contrast',
                title: 'Downloading',
                detail: `${season.OnServer} of ${season.Aired} on the server`,
                getLabel: null
            };
        case 'partly':
            return {
                icon: 'contrast',
                title: `${season.OnServer} of ${season.Aired} on your server`,
                detail: null,
                getLabel: season.CanGet ? `Get missing ${Math.max(season.Aired - season.OnServer, 0)}` : null
            };
        default:
            return null;
    }
}

function runtime(minutes: number): string {
    if (minutes < 60) return `${minutes} min`;
    return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** "Airs Mar 3" from a `yyyy-MM-dd` date; null when it doesn't parse. */
function airsText(airDate: string, locale?: string): string | null {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(airDate);
    if (!match) return null;
    const date = new Date(`${match[1]}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return null;
    return `Airs ${date.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/**
 * How an episode row looks. For an `onServer` (or unknown) episode the row is today's: `bottom` is empty and
 * `rightIcon` null, so the page keeps its own run time, icons and watched state.
 */
export function episodeRow(
    episode: EpisodeInfo,
    locale?: string
): { muted: boolean; bottom: string; rightIcon: string | null; tint: Tint } {
    switch (episode.State) {
        case 'notOnServer':
            return {
                muted: true,
                bottom: episode.RuntimeMinutes != null ? runtime(episode.RuntimeMinutes) : '',
                rightIcon: 'cloud_queue',
                tint: 'grey'
            };
        case 'coming':
            return { muted: true, bottom: 'Coming soon', rightIcon: 'schedule', tint: 'orange' };
        case 'notAired':
            return {
                muted: true,
                bottom: (episode.AirDate && airsText(episode.AirDate, locale)) || 'Not aired yet',
                rightIcon: null,
                tint: 'grey'
            };
        default:
            return { muted: false, bottom: '', rightIcon: null, tint: 'primary' };
    }
}

/**
 * The question before Get series: "Get season 4?" when one season would be got, "Get all N seasons?" when none of
 * the show is on the server yet, "Get N missing seasons?" when some of it is. N is the server's count.
 */
export function getSeriesConfirmation(show: ShowSeasons): string {
    const gettable = show.Seasons.filter(s => s.CanGet);
    const count = show.GetSeriesSeasonCount > 0 ? show.GetSeriesSeasonCount : gettable.length;
    if (count === 1 && gettable.length === 1) {
        return `Get season ${gettable[0].SeasonNumber}?`;
    }
    const someOnServer = show.Seasons.some(s => s.OnServer > 0);
    return someOnServer ? `Get ${count} missing seasons?` : `Get all ${count} seasons?`;
}

/** One choice in the sheet a tap on a muted episode opens. */
export type TapChoice =
    | { kind: 'getSeason'; season: number }
    | { kind: 'getSeries' }
    | { kind: 'cancel' }
    /** Only a message, no action ("Downloading to your server"). */
    | { kind: 'note'; text: string };

export function tapChoiceTitle(choice: TapChoice): string {
    switch (choice.kind) {
        case 'getSeason': return `Get season ${choice.season}`;
        case 'getSeries': return 'Get the whole series';
        case 'cancel': return 'Cancel';
        case 'note': return choice.text;
    }
}

/**
 * What a tap on the episode offers: for one not on the server, "Get season N" (when the season can be got), "Get the
 * whole series" (when `canGetSeries`) and "Cancel", or nothing when neither can be got; for a coming one a note;
 * otherwise nothing (an episode on the server plays; one not aired does nothing).
 */
export function tapChoices(episode: EpisodeInfo, season: SeasonInfo, canGetSeries: boolean): TapChoice[] {
    switch (episode.State) {
        case 'notOnServer': {
            const choices: TapChoice[] = [];
            if (season.CanGet) choices.push({ kind: 'getSeason', season: season.SeasonNumber });
            if (canGetSeries) choices.push({ kind: 'getSeries' });
            return choices.length ? [...choices, { kind: 'cancel' }] : [];
        }
        case 'coming':
            return [{ kind: 'note', text: 'Downloading to your server' }];
        default:
            return [];
    }
}

/**
 * The season to open on: `requested` when that season is listed; else the lowest season >= 1 with episodes on the
 * server; else the lowest season >= 1; else the first listed (specials only); null with no seasons.
 * (Web addition; Sharkfin opens on its library season.)
 */
export function defaultSeasonNumber(show: ShowSeasons, requested?: number): number | null {
    const numbers = show.Seasons.map(s => s.SeasonNumber);
    if (!numbers.length) return null;
    if (requested != null && numbers.includes(requested)) return requested;
    const regular = show.Seasons.filter(s => s.SeasonNumber >= 1);
    const lowest = (list: SeasonInfo[]) => Math.min(...list.map(s => s.SeasonNumber));
    const onServer = regular.filter(s => s.OnServer > 0);
    if (onServer.length) return lowest(onServer);
    if (regular.length) return lowest(regular);
    return numbers[0];
}
