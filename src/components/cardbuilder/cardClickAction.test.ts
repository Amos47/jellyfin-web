import { describe, expect, it } from 'vitest';

import { cardClickPlays, isWideShape } from './cardClickAction';

// Ported from Sharkfin's CardActionsTests (cardTap cases).
describe('cardClickPlays', () => {
    it('plays wide episodes and movies', () => {
        expect(cardClickPlays({ Type: 'Episode' }, 'overflowBackdrop', true)).toBe(true);
        expect(cardClickPlays({ Type: 'Movie' }, 'backdrop', true)).toBe(true);
    });

    it('opens a wide series page', () => {
        expect(cardClickPlays({ Type: 'Series' }, 'overflowBackdrop', true)).toBe(false);
    });

    it('opens a wide season and other kinds', () => {
        for (const Type of ['Season', 'BoxSet', 'Folder', 'MusicAlbum', 'Audio', 'TvChannel', 'Program', 'Person']) {
            expect(cardClickPlays({ Type }, 'overflowBackdrop', true)).toBe(false);
        }
    });

    it('opens posters', () => {
        expect(cardClickPlays({ Type: 'Episode' }, 'overflowPortrait', true)).toBe(false);
        expect(cardClickPlays({ Type: 'Movie' }, 'portrait', true)).toBe(false);
        expect(cardClickPlays({ Type: 'Series' }, 'portrait', true)).toBe(false);
    });

    it('opens square and banner cards', () => {
        expect(cardClickPlays({ Type: 'Movie' }, 'square', true)).toBe(false);
        expect(cardClickPlays({ Type: 'Episode' }, 'banner', true)).toBe(false);
    });

    it("virtual film doesn't play", () => {
        expect(cardClickPlays({ Type: 'Movie', LocationType: 'Virtual' }, 'overflowBackdrop', false)).toBe(false);
    });

    it("missing episode doesn't play", () => {
        expect(cardClickPlays({ Type: 'Episode', LocationType: 'Virtual' }, 'backdrop', false)).toBe(false);
    });

    it("a placeholder doesn't play", () => {
        expect(cardClickPlays({ Type: 'Movie', IsPlaceHolder: true }, 'overflowBackdrop', true)).toBe(false);
        expect(cardClickPlays({ Type: 'Episode', IsPlaceHolder: true }, 'backdrop', true)).toBe(false);
    });

    it('opens when the item has no type or the card no shape', () => {
        expect(cardClickPlays({}, 'backdrop', true)).toBe(false);
        expect(cardClickPlays({ Type: 'Movie' }, undefined, true)).toBe(false);
    });
});

describe('isWideShape', () => {
    it('treats every landscape shape cardBuilder uses as wide', () => {
        for (const shape of ['backdrop', 'overflowBackdrop', 'smallBackdrop', 'overflowSmallBackdrop', 'mixedBackdrop']) {
            expect(isWideShape(shape)).toBe(true);
        }
    });

    it('treats portrait, square and banner shapes as not wide', () => {
        for (const shape of ['portrait', 'overflowPortrait', 'mixedPortrait', 'square', 'overflowSquare', 'mixedSquare', 'banner']) {
            expect(isWideShape(shape)).toBe(false);
        }
    });

    it('treats a missing or unresolved shape as not wide', () => {
        expect(isWideShape(undefined)).toBe(false);
        expect(isWideShape('')).toBe(false);
        expect(isWideShape('auto')).toBe(false);
        expect(isWideShape('mixed')).toBe(false);
    });
});
