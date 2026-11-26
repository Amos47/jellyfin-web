import type { Api } from '@jellyfin/sdk/lib/api';
import type { MediaSegmentDto } from '@jellyfin/sdk/lib/generated-client/models/media-segment-dto';
import { MediaSegmentType } from '@jellyfin/sdk/lib/generated-client/models/media-segment-type';
import { getMediaSegmentApi } from '@jellyfin/sdk/lib/utils/api/media-segment-api';

import type { PlaybackManager } from 'components/playback/playbackmanager';
import type { SkipKind, SkipSegmentInput } from 'components/playback/skipButtonState';
import { TICKS_PER_MILLISECOND, TICKS_PER_SECOND } from 'constants/time';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import { currentSettings as userSettings } from 'scripts/settings/userSettings';
import type { PlayerState } from 'types/playbackStopInfo';
import type { Event } from 'utils/events';

import { getMediaSegmentAction } from './mediaSegmentSettings';
import { findCurrentSegment } from './mediaSegments';
import { PlaybackSubscriber } from './playbackSubscriber';
import { MediaSegmentAction } from '../constants/mediaSegmentAction';

// Personal fork: the skip button (skipsegment.ts) reads the item's segments from here.
export interface SkipSegments {
    /** The ask-to-skip segments, in seconds. */
    askSegments: SkipSegmentInput[];
    /** True when the item has any Outro segment, whatever its action. */
    hasAnyOutro: boolean;
}

const NO_SKIP_SEGMENTS: SkipSegments = { askSegments: [], hasAnyOutro: false };

/** Ask-to-skip segments shorter than this are not offered (as before). */
const MIN_PROMPT_DURATION_TICKS = TICKS_PER_SECOND * 3;

export function toSkipSegments(
    segments: MediaSegmentDto[],
    actions: Partial<Record<MediaSegmentType, MediaSegmentAction>>,
    runtimeTicks: number | null | undefined
): SkipSegments {
    const askSegments: SkipSegmentInput[] = [];
    for (const segment of segments) {
        const end = segment.EndTicks ?? runtimeTicks;
        if (
            !segment.Type
            || actions[segment.Type] !== MediaSegmentAction.AskToSkip
            || segment.StartTicks == null
            || end == null
            || end - segment.StartTicks < MIN_PROMPT_DURATION_TICKS
        ) continue;
        askSegments.push({
            kind: segment.Type as SkipKind,
            start: segment.StartTicks / TICKS_PER_SECOND,
            end: end / TICKS_PER_SECOND
        });
    }
    return {
        askSegments,
        hasAnyOutro: segments.some(segment => segment.Type === MediaSegmentType.Outro)
    };
}

const managers = new WeakMap<PlaybackManager, MediaSegmentManager>();

/** The current item's segments for the skip button; null while they are still loading. */
export function getSkipSegments(playbackManager: PlaybackManager): SkipSegments | null {
    return managers.get(playbackManager)?.skipSegments ?? null;
}

class MediaSegmentManager extends PlaybackSubscriber {
    private hasSegments = false;
    private isLastSegmentIgnored = false;
    private lastSegmentIndex = 0;
    private lastTime = -1;
    private mediaSegmentTypeActions: Record<Partial<MediaSegmentType>, MediaSegmentAction> | undefined;
    private mediaSegments: MediaSegmentDto[] = [];
    // Personal fork: what the skip button reads; null while loading.
    skipSegments: SkipSegments | null = null;
    // Personal fork: drops a fetch that resolves after the next item started.
    private loadingItemId: string | undefined;

    // Personal fork: fetches every type, so the skip button knows whether there is an outro
    // whatever its action; only the types with an action are acted on, as before.
    private async fetchMediaSegments(api: Api, itemId: string, runtimeTicks: number | null | undefined) {
        const actions: Partial<Record<MediaSegmentType, MediaSegmentAction>> = this.mediaSegmentTypeActions || {};
        let segments: MediaSegmentDto[] = [];
        try {
            const { data: mediaSegments } = await getMediaSegmentApi(api)
                .getItemSegments({ itemId });
            segments = mediaSegments.Items || [];
        } catch (err) {
            console.error('[MediaSegmentManager] failed to fetch segments', err);
        }
        if (this.loadingItemId !== itemId) return;
        this.mediaSegments = segments.filter(segment => !!segment.Type && !!actions[segment.Type]);
        this.skipSegments = toSkipSegments(segments, actions, runtimeTicks);
    }

    skipSegment(mediaSegment: MediaSegmentDto) {
        // Ignore segment if playback progress has passed the segment's start time
        if (mediaSegment.StartTicks !== undefined && this.lastTime > mediaSegment.StartTicks) {
            console.info('[MediaSegmentManager] ignoring skipping segment that has been seeked back into', mediaSegment);
            this.isLastSegmentIgnored = true;
        } else if (mediaSegment.EndTicks) {
            // If there is an end time, seek to it
            // Do not skip if duration < 1s to avoid slow stream changes
            if (mediaSegment.StartTicks && mediaSegment.EndTicks - mediaSegment.StartTicks < TICKS_PER_SECOND) {
                console.info('[MediaSegmentManager] ignoring skipping segment with duration <1s', mediaSegment);
                this.isLastSegmentIgnored = true;
                return;
            }
            console.debug('[MediaSegmentManager] skipping to %s ms', mediaSegment.EndTicks / TICKS_PER_MILLISECOND);
            this.playbackManager.seek(mediaSegment.EndTicks, this.player);
        } else {
            // If there is no end time, skip to the next track
            console.debug('[MediaSegmentManager] skipping to next item in queue');
            this.playbackManager.nextTrack(this.player);
        }
    }

    promptToSkip(mediaSegment: MediaSegmentDto) {
        if (mediaSegment.StartTicks && mediaSegment.EndTicks
            && mediaSegment.EndTicks - mediaSegment.StartTicks < TICKS_PER_SECOND * 3) {
            console.info('[MediaSegmentManager] ignoring segment prompt with duration <3s', mediaSegment);
            this.isLastSegmentIgnored = true;
            return;
        }
        this.playbackManager.promptToSkip(mediaSegment);
    }

    private performAction(mediaSegment: MediaSegmentDto) {
        if (!this.mediaSegmentTypeActions || !mediaSegment.Type || !this.mediaSegmentTypeActions[mediaSegment.Type]) {
            console.error('[MediaSegmentManager] segment type missing from action map', mediaSegment, this.mediaSegmentTypeActions);
            return;
        }

        const action = this.mediaSegmentTypeActions[mediaSegment.Type];
        if (action === MediaSegmentAction.Skip) {
            this.skipSegment(mediaSegment);
        } else if (action === MediaSegmentAction.AskToSkip) {
            this.promptToSkip(mediaSegment);
        }
    }

    onPlayerPlaybackStart(_e: Event, state: PlayerState) {
        this.isLastSegmentIgnored = false;
        this.lastSegmentIndex = 0;
        this.lastTime = -1;
        this.hasSegments = !!state.MediaSource?.HasSegments;
        // Personal fork: reset for the skip button; an item without segments has none to wait for.
        this.mediaSegments = [];
        this.mediaSegmentTypeActions = undefined;
        this.skipSegments = NO_SKIP_SEGMENTS;

        const itemId = state.MediaSource?.Id;
        const serverId = state.NowPlayingItem?.ServerId || ServerConnections.currentApiClient()?.serverId();
        this.loadingItemId = itemId ?? undefined;

        if (!this.hasSegments || !serverId || !itemId) return;

        // Get the user settings for media segment actions
        this.mediaSegmentTypeActions = Object.values(MediaSegmentType)
            .map(type => ({
                type,
                action: getMediaSegmentAction(userSettings, type)
            }))
            .filter(({ action }) => !!action && action !== MediaSegmentAction.None)
            .reduce((acc, { type, action }) => {
                if (action) acc[type] = action;
                return acc;
            }, {} as Record<Partial<MediaSegmentType>, MediaSegmentAction>);

        if (!Object.keys(this.mediaSegmentTypeActions).length) {
            // Personal fork: still load them; the skip button needs to know whether there is an outro.
            console.info('[MediaSegmentManager] user has no media segment actions enabled');
        }

        const api = ServerConnections.getApi(serverId);
        if (!api) {
            console.error('[MediaSegmentManager] no api instance available for server', serverId);
            return;
        }

        // Personal fork: loading.
        this.skipSegments = null;
        void this.fetchMediaSegments(api, itemId, state.NowPlayingItem?.RunTimeTicks);
    }

    onPlayerTimeUpdate() {
        if (this.hasSegments && this.mediaSegments.length) {
            const time = this.playbackManager.currentTime(this.player) * TICKS_PER_MILLISECOND;
            const currentSegmentDetails = findCurrentSegment(this.mediaSegments, time, this.lastSegmentIndex);
            if (
                // The current time falls within a segment
                currentSegmentDetails
                // and the last segment is not ignored or the segment index has changed
                && (!this.isLastSegmentIgnored || this.lastSegmentIndex !== currentSegmentDetails.index)
            ) {
                console.debug(
                    '[MediaSegmentManager] found %s segment at %s ms',
                    currentSegmentDetails.segment.Type,
                    time / TICKS_PER_MILLISECOND,
                    currentSegmentDetails);
                this.isLastSegmentIgnored = false;
                this.performAction(currentSegmentDetails.segment);
                this.lastSegmentIndex = currentSegmentDetails.index;
            }
            this.lastTime = time;
        }
    }
}

// Personal fork: registers the manager for getSkipSegments.
export const bindMediaSegmentManager = (playbackManager: PlaybackManager) => {
    const manager = new MediaSegmentManager(playbackManager);
    managers.set(playbackManager, manager);
    return manager;
};
