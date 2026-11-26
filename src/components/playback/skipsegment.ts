import { RepeatMode } from '@jellyfin/sdk/lib/generated-client/models/repeat-mode';
import type { PlaybackManager } from './playbackmanager';
import { TICKS_PER_SECOND } from 'constants/time';
import type { PlaybackStopInfo } from 'types/playbackStopInfo';
import { PlaybackSubscriber } from 'apps/legacy/features/playback/utils/playbackSubscriber';
import { getSkipSegments } from 'apps/legacy/features/playback/utils/mediaSegmentManager';
import { nextButtonLabel, segmentAt, skipButtonState, type SkipButtonState } from './skipButtonState';
import Events, { type Event } from 'utils/events';
import { EventType } from 'constants/eventType';
import './skipbutton.scss';
import dom from 'utils/dom';
import globalize from 'lib/globalize';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import focusManager from 'components/focusManager';
import layoutManager from 'components/layoutManager';

interface ShowOptions {
    animate?: boolean;
    focus?: boolean;
}

function onHideComplete(this: HTMLButtonElement) {
    if (this) {
        // Handle focus after the hide transition completes
        if (document.activeElement === this) {
            this.blur();
            const pauseButton = document.querySelector('.btnPause');
            if (pauseButton && focusManager.isCurrentlyFocusable(pauseButton)) {
                focusManager.focus(pauseButton);
            }
        }

        this.classList.add('hide');
    }
}

// Personal fork: the button follows the playback position, as in Sharkfin and on the Fire TV.
// It shows for the whole ask-to-skip segment (prominent for 8 s, then quieter), credits with a
// next queue item read "Next episode" and play it, and with no outro at all "Next episode" shows
// in the last 30 s. There is no auto-hide.

/**
 * Triggered on the playback manager when "Next episode" (or "Next") appears; the video
 * controller closes an Up Next dialog that is already open, so the two never show together.
 */
export const NEXT_EPISODE_BUTTON_SHOWN = 'nextepisodebuttonshown';

/** The instance whose button the Up Next dialog checks. */
let activeSkipSegment: SkipSegment | null = null;

function isLive(item: { Type?: string | null; RunTimeTicks?: number | null } | null | undefined) {
    return !item || item.Type === 'TvChannel' || item.Type === 'Program';
}

/** Focus the button may take over: Up Next is closing as Next appears, so its focus is about to drop. */
function isUpNextFocus(elem: Element) {
    return !!elem.closest('.upNextDialog');
}

/**
 * With auto-play off the stock Up Next card (static "Next: ..." and Start now) is the user's way
 * to choose the next episode, so this feature stays out of the way: no Next state at all.
 */
class SkipSegment extends PlaybackSubscriber {
    private skipElement: HTMLButtonElement | null;
    /** The user's auto-play setting, read once per item; off until known (the stock-safe default). */
    private autoPlay: { itemId: string | null; enabled: boolean } = { itemId: null, enabled: false };
    private state: SkipButtonState = null;
    private nextLabel = '';
    private shownLabel = '';
    /** Start of the segment playback is in, and where it first entered it. */
    private enteredSegment: { start: number; at: number } | null = null;
    /** Start of a segment whose button was pressed in its last second; hidden until playback leaves it. */
    private dismissedSegmentStart: number | null = null;

    constructor(playbackManager: PlaybackManager) {
        super(playbackManager);

        this.skipElement = null;
        this.onOsdChanged = this.onOsdChanged.bind(this);
    }

    private loadAutoPlay(item: { Id?: string | null; ServerId?: string | null }) {
        const itemId = item.Id ?? null;
        if (this.autoPlay.itemId === itemId) return;
        const entry = { itemId, enabled: false };
        this.autoPlay = entry;
        try {
            ServerConnections.getApiClient(item.ServerId)
                ?.getCurrentUser()
                .then((user: { Configuration?: { EnableNextEpisodeAutoPlay?: boolean } }) => {
                    entry.enabled = !!user?.Configuration?.EnableNextEpisodeAutoPlay;
                })
                .catch(() => { /* stays off */ });
        } catch {
            // No api client: stays off.
        }
    }

    onPlaybackStart() {
        const item = this.playbackManager.currentItem(this.player);
        if (item) this.loadAutoPlay(item);
    }

    isNextButtonShowing() {
        return this.state?.type === 'next';
    }

    createSkipElement() {
        if (!this.skipElement) {
            // FIXME: Move skip button to the video OSD
            const buttonHtml = '<div class="skip-button-container"><button is="emby-button" class="skip-button hide skip-button-hidden"></button></div>';

            document.body.insertAdjacentHTML('beforeend', buttonHtml);

            this.skipElement = document.body.querySelector('.skip-button');
            this.skipElement?.addEventListener('click', () => this.onClick());
        }
    }

    onClick() {
        const state = this.state;
        if (!state) return;

        if (state.type === 'next') {
            this.playbackManager.nextTrack(this.player);
            return;
        }

        const position = this.playbackManager.currentTime(this.player) / 1000;
        if (position < state.to - 1) {
            this.playbackManager.seek(state.to * TICKS_PER_SECOND, this.player);
        } else {
            // Pressed in the segment's last second (the seek did not land): hide it for this segment.
            this.dismissedSegmentStart = this.enteredSegment?.start ?? null;
            this.state = null;
            this.hideSkipButton();
        }
    }

    setButtonText() {
        const state = this.state;
        if (this.skipElement && state) {
            const label = state.type === 'next' ?
                this.nextLabel :
                globalize.translate('MediaSegmentSkipPrompt', globalize.translate(`MediaSegmentType.${state.kind}`));
            // Only touch the DOM when the label changes, not on every time update.
            if (label === this.shownLabel) return;
            this.shownLabel = label;
            this.skipElement.textContent = label;
            this.skipElement.insertAdjacentHTML('beforeend', '<span class="material-icons skip_next" aria-hidden="true"></span>');
        }
    }

    showSkipButton(options: ShowOptions) {
        const elem = this.skipElement;
        if (elem) {
            dom.removeEventListener(elem, dom.whichTransitionEvent(), onHideComplete, {
                once: true
            });
            elem.classList.remove('hide');
            if (!options.animate) {
                elem.classList.add('no-transition');
            } else {
                elem.classList.remove('no-transition');
            }

            // eslint-disable-next-line sonarjs/void-use
            void elem.offsetWidth;

            // Personal fork: focus inside a closing Up Next dialog does not count.
            const hasFocus = document.activeElement && focusManager.isCurrentlyFocusable(document.activeElement)
                && !isUpNextFocus(document.activeElement);
            if (options.focus && !hasFocus) {
                focusManager.focus(elem);
            }

            requestAnimationFrame(() => {
                elem.classList.remove('skip-button-hidden');
            });
        }
    }

    hideSkipButton() {
        const elem = this.skipElement;
        if (elem) {
            elem.classList.remove('no-transition');
            // eslint-disable-next-line sonarjs/void-use
            void elem.offsetWidth;

            requestAnimationFrame(() => {
                elem.classList.add('skip-button-hidden');

                dom.addEventListener(elem, dom.whichTransitionEvent(), onHideComplete, {
                    once: true
                });
            });
        }
    }

    removeSkipElement() {
        const elem = this.skipElement;
        if (elem) {
            if (document.activeElement === elem) {
                onHideComplete.call(elem);
            }
            elem.parentElement?.remove();
            this.skipElement = null;
            this.shownLabel = '';
        }
    }

    computeState(): SkipButtonState {
        const player = this.player;
        const segments = getSkipSegments(this.playbackManager);
        if (!player || !segments) return null;

        const item = this.playbackManager.currentItem(player);
        if (!item || isLive(item)) return null;
        // Audio can still ask to skip (chapter segments), but a queued track must not float a Next over the app.
        const isVideo = item.MediaType === 'Video';

        const position = this.playbackManager.currentTime(player) / 1000;
        const current = segmentAt(segments.askSegments, position);
        if (current?.start !== this.enteredSegment?.start) {
            this.enteredSegment = current ? { start: current.start, at: position } : null;
            this.dismissedSegmentStart = null;
        }
        if (current && current.start === this.dismissedSegmentStart) return null;

        this.loadAutoPlay(item);
        // RepeatOne's next item is this one again, so there is no Next. Auto-play off: none either.
        const next = !isVideo || !this.autoPlay.enabled || this.playbackManager.getRepeatMode(player) === RepeatMode.RepeatOne ? null : this.playbackManager.getNextItem();
        this.nextLabel = nextButtonLabel(next?.item?.Type === 'Episode');

        return skipButtonState({
            position,
            runtime: item.RunTimeTicks ? item.RunTimeTicks / TICKS_PER_SECOND : null,
            segments: segments.askSegments,
            hasNextItem: !!next,
            hasAnyOutro: segments.hasAnyOutro,
            isLive: false,
            enteredSegmentAt: this.enteredSegment?.at ?? null
        });
    }

    render(state: SkipButtonState) {
        const previous = this.state;
        this.state = state;

        if (!state) {
            if (previous) this.hideSkipButton();
            return;
        }

        if (state.type === 'next' && previous?.type !== 'next') {
            Events.trigger(this.playbackManager, NEXT_EPISODE_BUTTON_SHOWN);
        }

        this.createSkipElement();
        this.setButtonText();
        this.skipElement?.classList.toggle('skip-button-quiet', !state.prominent);
        if (previous && previous.prominent && !state.prominent && layoutManager.tv
            && this.skipElement && document.activeElement === this.skipElement) {
            // Personal fork: stock's onHideComplete returned focus to pause after the 8 s, so OK pauses.
            const pauseButton = document.querySelector('.btnPause');
            if (pauseButton && focusManager.isCurrentlyFocusable(pauseButton)) {
                focusManager.focus(pauseButton);
            }
        }
        if (!previous) {
            // Focus only when it first appears, not on every time update.
            this.showSkipButton({
                animate: true,
                focus: layoutManager.tv
            });
        }
    }

    onOsdChanged() {
        if (this.state) {
            this.showSkipButton({
                animate: false,
                focus: false
            });
        }
    }

    onPlayerTimeUpdate() {
        this.render(this.computeState());
    }

    onPlayerChange(): void {
        if (this.playbackManager.getCurrentPlayer()) {
            Events.off(document, EventType.SHOW_VIDEO_OSD, this.onOsdChanged);
            Events.on(document, EventType.SHOW_VIDEO_OSD, this.onOsdChanged);
        }
    }

    onPlaybackStop(_e: Event, playbackStopInfo: PlaybackStopInfo) {
        this.state = null;
        this.enteredSegment = null;
        this.dismissedSegmentStart = null;
        this.removeSkipElement();
        if (!playbackStopInfo.nextItem) {
            Events.off(document, EventType.SHOW_VIDEO_OSD, this.onOsdChanged);
        }
    }
}

/** True while this feature's "Next episode" (or "Next") button shows; the Up Next dialog stays closed then. */
export function isNextEpisodeButtonShowing(): boolean {
    return activeSkipSegment?.isNextButtonShowing() ?? false;
}

export const bindSkipSegment = (playbackManager: PlaybackManager) => {
    activeSkipSegment = new SkipSegment(playbackManager);
    return activeSkipSegment;
};
