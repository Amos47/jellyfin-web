import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

import { applySeriesStart, resolveSeriesStart } from './seriesPlaybackStart';

function result(items: unknown[]) {
    return Promise.resolve({ Items: items, TotalRecordCount: items.length });
}

function createApiClient(
    nextUp: () => Promise<unknown>,
    resume: () => Promise<unknown> = () => result([])
) {
    const fake = {
        getNextUpEpisodes: vi.fn(nextUp),
        getResumableItems: vi.fn(resume)
    };
    return { apiClient: fake as unknown as ApiClient, ...fake };
}

describe('resolveSeriesStart', () => {
    it('uses next up', async () => {
        const { apiClient, getNextUpEpisodes, getResumableItems } = createApiClient(
            () => result([{ Id: 'e5', UserData: { PlaybackPositionTicks: 0 } }]),
            () => result([{ Id: 'e9', UserData: { PlaybackPositionTicks: 7 } }])
        );

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toEqual({ itemId: 'e5', positionTicks: 0 });
        expect(getNextUpEpisodes).toHaveBeenCalledWith({ SeriesId: 's1', UserId: 'u1' });
        expect(getResumableItems).not.toHaveBeenCalled();
    });

    it('starts at a played next-up episode', async () => {
        const { apiClient } = createApiClient(
            () => result([{ Id: 'e2', UserData: { Played: true, PlaybackPositionTicks: 0 } }])
        );

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toEqual({ itemId: 'e2', positionTicks: 0 });
    });

    it("uses the episode's saved position", async () => {
        const { apiClient } = createApiClient(
            () => result([{ Id: 'e5', UserData: { PlaybackPositionTicks: 12_000_000_000 } }])
        );

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toEqual({ itemId: 'e5', positionTicks: 12_000_000_000 });
    });

    it('skips a virtual next-up episode', async () => {
        const { apiClient } = createApiClient(
            () => result([{ Id: 'missing', LocationType: 'Virtual' }]),
            () => result([{ Id: 'e3', UserData: { PlaybackPositionTicks: 40 } }])
        );

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toEqual({ itemId: 'e3', positionTicks: 40 });
    });

    it('falls back to the episode in progress', async () => {
        const { apiClient, getResumableItems } = createApiClient(
            () => result([]),
            () => result([{ Id: 'e3', UserData: { PlaybackPositionTicks: 40 } }])
        );

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toEqual({ itemId: 'e3', positionTicks: 40 });
        expect(getResumableItems).toHaveBeenCalledWith('u1', { ParentId: 's1', Limit: 1, MediaTypes: 'Video' });
    });

    it('answers null with neither', async () => {
        const { apiClient } = createApiClient(() => result([]), () => result([]));

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toBeNull();
    });

    it('falls back on failure', async () => {
        const { apiClient } = createApiClient(() => Promise.reject(new Error('offline')));

        await expect(resolveSeriesStart(apiClient, 's1', 'u1')).resolves.toBeNull();
    });
});

describe('applySeriesStart', () => {
    const episodes = { Items: [{ Id: 'e5' }, { Id: 'e6' }] as BaseItemDto[] };

    it('starts at the first episode with its saved position', () => {
        const options: { startPositionTicks?: number } = {};

        expect(applySeriesStart(episodes, { itemId: 'e5', positionTicks: 90 }, options)).toBe(0);
        expect(options.startPositionTicks).toBe(90);
    });

    it('uses the saved position when the series asked for 0', () => {
        const options = { startPositionTicks: 0 };

        expect(applySeriesStart(episodes, { itemId: 'e5', positionTicks: 90 }, options)).toBe(0);
        expect(options.startPositionTicks).toBe(90);
    });

    it('keeps an explicit start position', () => {
        const options = { startPositionTicks: 55 };

        expect(applySeriesStart(episodes, { itemId: 'e5', positionTicks: 90 }, options)).toBe(0);
        expect(options.startPositionTicks).toBe(55);
    });

    it('stock logic when no start', () => {
        const options: { startPositionTicks?: number } = {};

        expect(applySeriesStart(episodes, null, options)).toBeUndefined();
        expect(options).toEqual({});
    });

    it('matches an alternate version and plays that version', () => {
        const withVersions = { Items: [{ Id: 'e5', MediaSources: [{ Id: 'e5' }, { Id: 'e5-4k' }] }, { Id: 'e6' }] as BaseItemDto[] };
        const options: { startPositionTicks?: number; mediaSourceId?: string } = {};

        expect(applySeriesStart(withVersions, { itemId: 'e5-4k', positionTicks: 90 }, options)).toBe(0);
        expect(options).toEqual({ startPositionTicks: 90, mediaSourceId: 'e5-4k' });
    });

    it("keeps the caller's version", () => {
        const withVersions = { Items: [{ Id: 'e5', MediaSources: [{ Id: 'e5' }, { Id: 'e5-4k' }] }] as BaseItemDto[] };
        const options: { startPositionTicks?: number; mediaSourceId?: string } = { mediaSourceId: 'e5' };

        expect(applySeriesStart(withVersions, { itemId: 'e5-4k', positionTicks: 90 }, options)).toBe(0);
        expect(options).toEqual({ startPositionTicks: 90, mediaSourceId: 'e5' });
    });

    it('does not set a version for the primary episode', () => {
        const withVersions = { Items: [{ Id: 'e5', MediaSources: [{ Id: 'e5' }, { Id: 'e5-4k' }] }] as BaseItemDto[] };
        const options: { startPositionTicks?: number; mediaSourceId?: string } = {};

        expect(applySeriesStart(withVersions, { itemId: 'e5', positionTicks: 90 }, options)).toBe(0);
        expect(options).toEqual({ startPositionTicks: 90 });
    });

    it('stock logic when the start is not the first episode', () => {
        const withVersions = { Items: [{ Id: 'e5', MediaSources: [{ Id: 'e5' }, { Id: 'e5-4k' }] }, { Id: 'e6' }] as BaseItemDto[] };
        const options: { startPositionTicks?: number } = {};

        expect(applySeriesStart(episodes, { itemId: 'e6', positionTicks: 90 }, options)).toBeUndefined();
        expect(applySeriesStart(withVersions, { itemId: 'e6', positionTicks: 90 }, options)).toBeUndefined();
        expect(options).toEqual({});
    });
});
