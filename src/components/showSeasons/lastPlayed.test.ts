import { describe, expect, it } from 'vitest';

import { lastPlayedText } from './lastPlayed';

const played = { Played: true, LastPlayedDate: '2026-11-06T12:00:00Z' };

describe('lastPlayedText', () => {
    it('says Last played with the short date in the US locale', () => {
        expect(lastPlayedText(played, 'en-US', 'UTC')).toBe('Last played 11/6/26');
    });

    it('says Last played with the short date in the UK locale', () => {
        expect(lastPlayedText(played, 'en-GB', 'UTC')).toBe('Last played 06/11/2026');
    });

    it('is null for an unplayed item', () => {
        expect(lastPlayedText({ ...played, Played: false }, 'en-US', 'UTC')).toBeNull();
    });

    it('is null for a played item without a date', () => {
        expect(lastPlayedText({ Played: true }, 'en-US', 'UTC')).toBeNull();
        expect(lastPlayedText({ Played: true, LastPlayedDate: null }, 'en-US', 'UTC')).toBeNull();
        expect(lastPlayedText(undefined, 'en-US', 'UTC')).toBeNull();
    });
});
