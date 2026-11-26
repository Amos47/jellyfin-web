import type { ApiClient } from 'jellyfin-apiclient';
import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

/** The episode a show's Play starts at, and where in it. */
export interface SeriesStart {
    itemId: string;
    positionTicks: number;
}

function toStart(item: BaseItemDto | undefined): SeriesStart | null {
    if (!item?.Id) return null;
    return { itemId: item.Id, positionTicks: item.UserData?.PlaybackPositionTicks ?? 0 };
}

/**
 * Personal fork: where a show's Play starts, decided by the server. The server's Next Up episode comes first (the
 * rewatch spot when the viewer is caught up), else the episode in progress. Null when there is neither, or a request
 * fails; the caller then keeps its own logic.
 */
export async function resolveSeriesStart(apiClient: ApiClient, seriesId: string, userId: string): Promise<SeriesStart | null> {
    try {
        const nextUp = await apiClient.getNextUpEpisodes({ SeriesId: seriesId, UserId: userId });
        const nextUpItem = nextUp?.Items?.[0];
        if (nextUpItem && nextUpItem.LocationType !== 'Virtual') {
            const start = toStart(nextUpItem);
            if (start) return start;
        }

        const resume = await apiClient.getResumableItems(userId, { ParentId: seriesId, Limit: 1, MediaTypes: 'Video' });
        return toStart(resume?.Items?.[0]);
    } catch {
        return null;
    }
}

/**
 * Personal fork: applies a resolved show start to the episode queue. Answers the start index (0 when the queue begins
 * at the start's episode) and, unless the caller asked for a position, starts at the episode's saved position.
 * Undefined keeps the stock "first unplayed" logic.
 *
 * The start can be an alternate version of the first episode (Resume answers the version in progress, while the
 * episode list is headed by the primary). An alternate's media source Id equals its item Id, so that version is
 * matched through the first episode's media sources and played, unless the caller chose a version.
 */
export function applySeriesStart(
    episodes: { Items?: BaseItemDto[] | null },
    start: SeriesStart | null,
    options: { startPositionTicks?: number; mediaSourceId?: string }
): number | undefined {
    const first = episodes.Items?.[0];
    if (!start || !first) return undefined;

    const isPrimary = first.Id === start.itemId;
    const isAlternate = !isPrimary && !!first.MediaSources?.some(source => source.Id === start.itemId);
    if (!isPrimary && !isAlternate) return undefined;

    if (!options.startPositionTicks) {
        options.startPositionTicks = start.positionTicks;
    }
    if (isAlternate && !options.mediaSourceId) {
        options.mediaSourceId = start.itemId;
    }
    return 0;
}
