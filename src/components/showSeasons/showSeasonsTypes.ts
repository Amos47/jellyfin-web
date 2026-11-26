/** Wire types for `GET /Shows/{id}/FullSeasons`. Field names mirror the API JSON. */

export type SeasonState = 'notOnServer' | 'requested' | 'downloading' | 'onServer' | 'partly' | string;

export type EpisodeState = 'onServer' | 'notOnServer' | 'coming' | 'notAired' | string;

export interface EpisodeInfo {
    SeasonNumber?: number;
    EpisodeNumber?: number;
    Name?: string;
    Overview?: string;
    AirDate?: string;
    RuntimeMinutes?: number;
    StillUrl?: string;
    ItemId?: string;
    State: EpisodeState;
}

export interface SeasonInfo {
    SeasonNumber: number;
    Name?: string;
    State: SeasonState;
    OnServer: number;
    Aired: number;
    Total: number;
    CanGet: boolean;
    Episodes: EpisodeInfo[];
}

export interface ShowSeasons {
    SeriesTmdbId?: number;
    CanGetSeries: boolean;
    GetSeriesSeasonCount: number;
    Seasons: SeasonInfo[];
}

/** The server's answer to a Get: 204 is `requested`, 409 is `alreadyOnItsWay`. */
export type GetResult = 'requested' | 'alreadyOnItsWay';
