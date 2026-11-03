import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { getBackdropShape, getPortraitShape, getSquareShape } from 'components/cardbuilder/utils/shape';

import { fetchRowItems, getHomeRowTitle, getRowCardOptions, isRowShown } from './homeRowsHome';
import type { HomeRowInstance, HomeRowItems } from './homeRowsTypes';

vi.mock('components/cardbuilder/cardBuilder', () => ({ default: { getCardsHtml: vi.fn() } }));
vi.mock('components/homesections/sections/libraryButtons', () => ({ loadLibraryButtons: vi.fn() }));
vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));

const row: HomeRowInstance = { Id: 'r1', Provider: 'next-up', Title: null, Config: {}, Enabled: true, IsAvailable: true };
const items: HomeRowItems = {
    RowId: 'r1',
    Title: 'Next Up',
    Items: [ { Id: 'i1' } ],
    TotalRecordCount: 1,
    StartIndex: 0,
    Presentation: { CardShape: 'Thumb', PreferredImageType: 'Thumb' },
    Error: null
};

describe('isRowShown', () => {
    it('shows an enabled, available row with items', () => {
        expect(isRowShown(row, items)).toBe(true);
    });

    it.each([
        [ 'disabled', { ...row, Enabled: false }, items ],
        [ 'unavailable', { ...row, IsAvailable: false }, items ],
        [ 'failed to load', row, null ],
        [ 'needing configuration', row, { ...items, Error: 'needs-configuration' } ],
        [ 'empty', row, { ...items, Items: [] } ]
    ])('hides a row that is %s', (_, r, i) => {
        expect(isRowShown(r, i)).toBe(false);
    });
});

describe('getHomeRowTitle', () => {
    const provider = { Id: 'next-up', Name: 'Next Up (provider)', Description: '', Schema: { type: 'object' as const, properties: {} }, Defaults: {} };

    it('prefers the trimmed custom title', () => {
        expect(getHomeRowTitle({ ...row, Title: '  Mine ' }, items, provider)).toBe('Mine');
    });

    it('then the items title, the provider name, and the provider id', () => {
        expect(getHomeRowTitle(row, items, provider)).toBe('Next Up');
        expect(getHomeRowTitle(row, { ...items, Title: null }, provider)).toBe('Next Up (provider)');
        expect(getHomeRowTitle(row, null)).toBe('next-up');
    });
});

describe('getRowCardOptions', () => {
    const common = {
        showTitle: true,
        showParentTitle: true,
        overlayPlayButton: true,
        context: 'home',
        lazy: true,
        lines: 2,
        showDetailsMenu: true
    };

    it('uses wide cards with the episode image for thumb rows', () => {
        expect(getRowCardOptions({ CardShape: 'Thumb', PreferredImageType: 'Thumb' }, true)).toMatchObject({
            ...common,
            shape: getBackdropShape(true),
            preferThumb: true,
            inheritThumb: false
        });
    });

    it('uses posters for poster rows', () => {
        expect(getRowCardOptions({ CardShape: 'Poster', PreferredImageType: 'Primary' }, true)).toMatchObject({
            ...common,
            shape: getPortraitShape(true),
            preferThumb: false
        });
    });

    it('uses squares for square rows', () => {
        expect(getRowCardOptions({ CardShape: 'Square', PreferredImageType: 'Primary' }, false)).toMatchObject({
            ...common,
            shape: getSquareShape(false)
        });
    });
});

describe('fetchRowItems', () => {
    it('resolves null when the request fails', async () => {
        const apiClient = {
            getUrl: (path: string) => path,
            ajax: () => Promise.reject(new Response(null, { status: 500 }))
        } as unknown as ApiClient;

        await expect(fetchRowItems(apiClient, 'r1')).resolves.toBeNull();
    });
});
