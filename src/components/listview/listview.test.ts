import { describe, expect, it, vi } from 'vitest';

import { lastPlayedText } from '../showSeasons/lastPlayed';
import { getListViewHtml } from './listview';

vi.mock('../showSeasons/lastPlayed', async importOriginal => {
    const actual = await importOriginal<typeof import('../showSeasons/lastPlayed')>();
    return { lastPlayedText: vi.fn(actual.lastPlayedText) };
});

vi.mock('../../lib/globalize', () => ({
    default: { getCurrentDateTimeLocale: () => 'en-US', translate: (k: string) => k }
}));
vi.mock('../mediainfo/mediainfo', () => ({
    default: { getPrimaryMediaInfoHtml: () => '<div class="mediaInfoItem">42m</div>' }
}));
vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { getApiClient: () => ({ getScaledImageUrl: () => '' }) } }));
vi.mock('../itemHelper', () => ({ default: { isLocalItem: () => false, getDisplayName: (i: { Name: string }) => i.Name, canMarkPlayed: () => false, canRate: () => false, enableDateAddedDisplay: () => false, supportsAddingToPlaylist: () => false } }));
vi.mock('../indicators/indicators', () => ({ default: { getPlayedIndicatorHtml: () => '', getProgressBarHtml: () => '', getChildCountIndicatorHtml: () => '', getTimerIndicator: () => '', getSyncIndicator: () => '' } }));
vi.mock('../layoutManager', () => ({ default: { tv: false, mobile: false, desktop: true } }));
vi.mock('../../scripts/datetime', () => ({ default: {} }));
vi.mock('../cardbuilder/cardBuilder', () => ({ default: { getDefaultText: () => '' } }));
vi.mock('./listview.scss', () => ({}));
vi.mock('../../elements/emby-ratingbutton/emby-ratingbutton', () => ({}));
vi.mock('../../elements/emby-playstatebutton/emby-playstatebutton', () => ({}));

const item = (userData: object) => ({ Id: 'e1', ServerId: 'srv', Type: 'Episode', Name: 'One', UserData: userData });
const render = (options: object) => {
    const div = document.createElement('div');
    div.innerHTML = getListViewHtml({ items: [item({ Played: true, LastPlayedDate: '2026-11-06T12:00:00Z' })], enableSideMediaInfo: false, ...options });
    return div;
};

describe('getListViewHtml showLastPlayed', () => {
    it('leaves the row unchanged when the option is unset', () => {
        expect(render({}).textContent).not.toContain('Last played');
    });

    it('adds a Last played mediaInfoItem for a played item with a date', () => {
        const info = render({ showLastPlayed: true }).querySelectorAll('.listItemMediaInfo > .mediaInfoItem');
        expect(info).toHaveLength(2);
        expect(info[1].textContent).toMatch(/^Last played \d+\/\d+\/\d+$/);
        expect(info[1].classList.contains('mediaInfoText')).toBe(false);
        expect(info[1].className).toBe('mediaInfoItem');
    });

    it('adds nothing for an unplayed item', () => {
        const div = document.createElement('div');
        div.innerHTML = getListViewHtml({ items: [item({ Played: false })], enableSideMediaInfo: false, showLastPlayed: true });
        expect(div.textContent).not.toContain('Last played');
    });

    it('escapes the text', () => {
        vi.mocked(lastPlayedText).mockReturnValueOnce('Last played <b>x</b>');
        const info = render({ showLastPlayed: true }).querySelectorAll('.listItemMediaInfo > .mediaInfoItem');
        expect(info[1].querySelector('b')).toBeNull();
        expect(info[1].textContent).toBe('Last played <b>x</b>');
    });
});
