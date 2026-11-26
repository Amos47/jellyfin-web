import { describe, expect, it } from 'vitest';

import {
    defaultSeasonNumber,
    episodeRow,
    getSeriesConfirmation,
    menuStatus,
    statusLine,
    tapChoices,
    tapChoiceTitle
} from './seasonDisplay';
import type { EpisodeInfo, EpisodeState, SeasonInfo, SeasonState, ShowSeasons } from './showSeasonsTypes';

const season = (
    State: SeasonState,
    o: Partial<SeasonInfo> = {}
): SeasonInfo => ({
    SeasonNumber: 4,
    Name: 'Season 4',
    State,
    OnServer: 0,
    Aired: 22,
    Total: 22,
    CanGet: false,
    Episodes: [],
    ...o
});

const episode = (State: EpisodeState, o: Partial<EpisodeInfo> = {}): EpisodeInfo => ({
    SeasonNumber: 4,
    EpisodeNumber: 1,
    Name: 'E',
    State,
    ...o
});

const show = (Seasons: SeasonInfo[], o: Partial<ShowSeasons> = {}): ShowSeasons => ({
    CanGetSeries: true,
    GetSeriesSeasonCount: 0,
    Seasons,
    ...o
});

describe('menuStatus', () => {
    it('notOnServer', () => {
        expect(menuStatus(season('notOnServer', { CanGet: true }))).toEqual({ icon: 'radio_button_unchecked', text: null, tint: 'grey' });
    });
    it('requested', () => {
        expect(menuStatus(season('requested'))).toEqual({ icon: 'schedule', text: 'Requested', tint: 'orange' });
    });
    it('downloading', () => {
        expect(menuStatus(season('downloading', { OnServer: 9 }))).toEqual({ icon: 'contrast', text: '9 of 22', tint: 'orange' });
    });
    it('onServer', () => {
        expect(menuStatus(season('onServer', { OnServer: 22 }))).toEqual({ icon: 'circle', text: 'On server', tint: 'primary' });
    });
    it('partly', () => {
        expect(menuStatus(season('partly', { OnServer: 18 }))).toEqual({ icon: 'contrast', text: '18 of 22', tint: 'grey' });
    });
    it('unknown state has no icon or text', () => {
        expect(menuStatus(season('mystery'))).toEqual({ icon: null, text: null, tint: 'grey' });
    });
});

describe('statusLine', () => {
    it('notOnServer with Get season 4', () => {
        expect(statusLine(season('notOnServer', { CanGet: true }))).toEqual({
            icon: 'radio_button_unchecked',
            title: 'Not on your server',
            detail: '22 episodes',
            getLabel: 'Get season 4'
        });
    });
    it('notOnServer cannot get has no button', () => {
        expect(statusLine(season('notOnServer'))?.getLabel).toBeNull();
    });
    it('requested', () => {
        expect(statusLine(season('requested'))).toEqual({
            icon: 'schedule',
            title: 'Requested',
            detail: 'searching for season 4',
            getLabel: null
        });
    });
    it('downloading is 9 of 22', () => {
        expect(statusLine(season('downloading', { OnServer: 9 }))).toEqual({
            icon: 'contrast',
            title: 'Downloading',
            detail: '9 of 22 on the server',
            getLabel: null
        });
    });
    it('onServer is hidden', () => {
        expect(statusLine(season('onServer', { OnServer: 22 }))).toBeNull();
    });
    it('unknown state is hidden', () => {
        expect(statusLine(season('mystery'))).toBeNull();
    });
    it('partly with Get missing 4', () => {
        expect(statusLine(season('partly', { OnServer: 18, CanGet: true }))).toEqual({
            icon: 'contrast',
            title: '18 of 22 on your server',
            detail: null,
            getLabel: 'Get missing 4'
        });
    });
    it('partly cannot get has no button', () => {
        expect(statusLine(season('partly', { OnServer: 18 }))?.getLabel).toBeNull();
    });
    it('singular episode', () => {
        expect(statusLine(season('notOnServer', { Aired: 1, Total: 1 }))?.detail).toBe('1 episode');
    });
});

describe('episodeRow', () => {
    it('notOnServer is muted with runtime and cloud', () => {
        expect(episodeRow(episode('notOnServer', { RuntimeMinutes: 23 }), 'en-US')).toEqual({
            muted: true, bottom: '23 min', rightIcon: 'cloud_queue', tint: 'grey'
        });
    });
    it('notOnServer without runtime is empty', () => {
        expect(episodeRow(episode('notOnServer'), 'en-US').bottom).toBe('');
    });
    it('formats runtimes over an hour', () => {
        expect(episodeRow(episode('notOnServer', { RuntimeMinutes: 60 })).bottom).toBe('1 h');
        expect(episodeRow(episode('notOnServer', { RuntimeMinutes: 65 })).bottom).toBe('1 h 5 min');
    });
    it('coming shows Coming soon with an orange clock', () => {
        expect(episodeRow(episode('coming'), 'en-US')).toEqual({
            muted: true, bottom: 'Coming soon', rightIcon: 'schedule', tint: 'orange'
        });
    });
    it('notAired shows the air date', () => {
        expect(episodeRow(episode('notAired', { AirDate: '2027-03-03' }), 'en-US')).toEqual({
            muted: true, bottom: 'Airs Mar 3', rightIcon: null, tint: 'grey'
        });
    });
    it('notAired with no or bad date', () => {
        expect(episodeRow(episode('notAired'), 'en-US').bottom).toBe('Not aired yet');
        expect(episodeRow(episode('notAired', { AirDate: 'soon' }), 'en-US').bottom).toBe('Not aired yet');
    });
    it('onServer is not muted; the app keeps today\'s row', () => {
        expect(episodeRow(episode('onServer', { RuntimeMinutes: 23 }), 'en-US')).toEqual({
            muted: false, bottom: '', rightIcon: null, tint: 'primary'
        });
    });
    it('unknown state is unmuted', () => {
        expect(episodeRow(episode('mystery'), 'en-US')).toEqual({
            muted: false, bottom: '', rightIcon: null, tint: 'primary'
        });
    });
});

describe('tapChoices', () => {
    it('notOnServer offers Get season, Get series, Cancel', () => {
        const choices = tapChoices(episode('notOnServer'), season('notOnServer', { CanGet: true }), true);
        expect(choices).toEqual([{ kind: 'getSeason', season: 4 }, { kind: 'getSeries' }, { kind: 'cancel' }]);
        expect(choices.map(tapChoiceTitle)).toEqual(['Get season 4', 'Get the whole series', 'Cancel']);
    });
    it('season not gettable offers no Get season', () => {
        expect(tapChoices(episode('notOnServer'), season('notOnServer'), true))
            .toEqual([{ kind: 'getSeries' }, { kind: 'cancel' }]);
    });
    it('series not gettable', () => {
        expect(tapChoices(episode('notOnServer'), season('notOnServer', { CanGet: true }), false))
            .toEqual([{ kind: 'getSeason', season: 4 }, { kind: 'cancel' }]);
    });
    it('nothing gettable offers nothing', () => {
        expect(tapChoices(episode('notOnServer'), season('notOnServer'), false)).toEqual([]);
    });
    it('coming is a note', () => {
        const choices = tapChoices(episode('coming'), season('requested'), true);
        expect(choices).toEqual([{ kind: 'note', text: 'Downloading to your server' }]);
        expect(tapChoiceTitle(choices[0])).toBe('Downloading to your server');
    });
    it('notAired, onServer and unknown have no choices', () => {
        expect(tapChoices(episode('notAired'), season('notOnServer'), true)).toEqual([]);
        expect(tapChoices(episode('onServer'), season('onServer'), true)).toEqual([]);
        expect(tapChoices(episode('mystery'), season('onServer'), true)).toEqual([]);
    });
});

describe('getSeriesConfirmation', () => {
    it('one gettable season names it', () => {
        expect(getSeriesConfirmation(show([season('notOnServer', { CanGet: true })], { GetSeriesSeasonCount: 1 })))
            .toBe('Get season 4?');
    });
    it('none on the server gets all', () => {
        const seasons = [1, 2, 3, 4, 5].map(n => season('notOnServer', { SeasonNumber: n, CanGet: true }));
        expect(getSeriesConfirmation(show(seasons, { GetSeriesSeasonCount: 5 }))).toBe('Get all 5 seasons?');
    });
    it('some on the server gets missing', () => {
        const seasons = [
            season('onServer', { SeasonNumber: 1, OnServer: 10 }),
            ...[2, 3, 4].map(n => season('notOnServer', { SeasonNumber: n, CanGet: true }))
        ];
        expect(getSeriesConfirmation(show(seasons, { GetSeriesSeasonCount: 3 }))).toBe('Get 3 missing seasons?');
    });
    it('falls back to the gettable count', () => {
        const seasons = [1, 2].map(n => season('notOnServer', { SeasonNumber: n, CanGet: true }));
        expect(getSeriesConfirmation(show(seasons))).toBe('Get all 2 seasons?');
    });
});

describe('defaultSeasonNumber', () => {
    const s = (n: number, OnServer = 0) => season('partly', { SeasonNumber: n, OnServer });
    it('uses the requested season when listed', () => {
        expect(defaultSeasonNumber(show([s(0), s(1, 5), s(4)]), 4)).toBe(4);
    });
    it('falls back when the requested season is not listed', () => {
        expect(defaultSeasonNumber(show([s(0), s(1), s(2, 3)]), 99)).toBe(2);
    });
    it('lowest season with episodes on the server, skipping specials', () => {
        expect(defaultSeasonNumber(show([s(0, 2), s(3, 1), s(2, 4)]))).toBe(2);
    });
    it('lowest season >= 1 when none on the server', () => {
        expect(defaultSeasonNumber(show([s(0), s(3), s(2)]))).toBe(2);
    });
    it('specials only gives 0', () => {
        expect(defaultSeasonNumber(show([s(0, 2)]))).toBe(0);
    });
    it('no seasons gives null', () => {
        expect(defaultSeasonNumber(show([]))).toBeNull();
    });
});
