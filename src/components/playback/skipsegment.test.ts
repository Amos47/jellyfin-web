/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlaybackManager } from './playbackmanager';
import type { SkipSegmentInput } from './skipButtonState';
import { TICKS_PER_SECOND } from 'constants/time';
import Events from 'utils/events';

import { bindSkipSegment, isNextEpisodeButtonShowing, NEXT_EPISODE_BUTTON_SHOWN } from './skipsegment';

let skipSegments: { askSegments: SkipSegmentInput[]; hasAnyOutro: boolean } | null = null;

vi.mock('apps/legacy/features/playback/utils/mediaSegmentManager', () => ({
    getSkipSegments: () => skipSegments
}));
vi.mock('lib/globalize', () => ({
    default: {
        translate: (key: string, arg?: string) => (arg === undefined ? key.replace('MediaSegmentType.', '') : `Skip ${arg}`)
    }
}));
vi.mock('components/focusManager', () => ({
    default: { focus: vi.fn(), isCurrentlyFocusable: () => false }
}));
vi.mock('components/layoutManager', () => ({ default: { tv: false } }));

const intro: SkipSegmentInput = { kind: 'Intro', start: 60, end: 100 };
const outro: SkipSegmentInput = { kind: 'Outro', start: 1250, end: 1300 };

function setup(opts: {
    segments: SkipSegmentInput[];
    hasAnyOutro?: boolean;
    next?: { Type: string } | null;
}) {
    skipSegments = {
        askSegments: opts.segments,
        hasAnyOutro: opts.hasAnyOutro ?? opts.segments.some(s => s.kind === 'Outro')
    };
    const player = {};
    let timeMs = 0;
    const playbackManager = {
        getCurrentPlayer: () => player,
        currentTime: () => timeMs,
        currentItem: () => ({ Type: 'Episode', RunTimeTicks: 1300 * TICKS_PER_SECOND }),
        getNextItem: () => (opts.next ? { item: opts.next, index: 1 } : null),
        seek: vi.fn(),
        nextTrack: vi.fn()
    };
    bindSkipSegment(playbackManager as unknown as PlaybackManager);

    const at = (seconds: number) => {
        timeMs = seconds * 1000;
        Events.trigger(player, 'timeupdate');
    };
    const stop = () => Events.trigger(playbackManager, 'playbackstop', [{ nextItem: null }]);
    return { player, playbackManager, at, stop };
}

const button = () => document.querySelector<HTMLButtonElement>('.skip-button');
const isShown = () => {
    const elem = button();
    return !!elem && !elem.classList.contains('hide') && !elem.classList.contains('skip-button-hidden');
};

describe('SkipSegment', () => {
    beforeEach(() => {
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            cb(0);
            return 0;
        });
    });

    afterEach(() => {
        document.body.innerHTML = '';
        skipSegments = null;
        vi.unstubAllGlobals();
    });

    it('shows the skip for the whole intro', () => {
        const { at, playbackManager } = setup({ segments: [intro] });

        at(30);
        expect(isShown()).toBe(false);

        for (const t of [60, 75, 90, 99]) {
            at(t);
            expect(isShown()).toBe(true);
            expect(button()?.textContent).toContain('Skip Intro');
        }

        at(90);
        button()?.click();
        expect(playbackManager.seek).toHaveBeenCalledWith(100 * TICKS_PER_SECOND, expect.anything());

        at(100);
        expect(isShown()).toBe(false);
    });

    it('a press in the last second of the segment hides it for that segment', () => {
        const { at, playbackManager } = setup({ segments: [intro, outro] });

        at(99.5);
        button()?.click();
        expect(playbackManager.seek).not.toHaveBeenCalled();
        expect(isShown()).toBe(false);

        at(99.8);
        expect(isShown()).toBe(false);

        at(1260);
        expect(isShown()).toBe(true);
    });

    it('turns quiet after 8 s', () => {
        const { at } = setup({ segments: [intro] });

        at(60);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(false);
        at(67);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(false);
        at(68.5);
        expect(isShown()).toBe(true);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(true);
    });

    it('credits with a next episode say Next episode and play it', () => {
        const { at, player, playbackManager } = setup({ segments: [intro, outro], next: { Type: 'Episode' } });

        at(1260);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Next episode');

        button()?.click();
        expect(playbackManager.nextTrack).toHaveBeenCalledWith(player);
        expect(playbackManager.seek).not.toHaveBeenCalled();
    });

    it('a next item that is not an episode says Next', () => {
        const { at } = setup({ segments: [outro], next: { Type: 'Movie' } });

        at(1260);
        expect(button()?.textContent).toContain('Next');
        expect(button()?.textContent).not.toContain('Next episode');
    });

    it('credits without a next item seek', () => {
        const { at, playbackManager } = setup({ segments: [outro], next: null });

        at(1260);
        expect(button()?.textContent).toContain('Skip Outro');

        button()?.click();
        expect(playbackManager.seek).toHaveBeenCalledWith(1300 * TICKS_PER_SECOND, expect.anything());
        expect(playbackManager.nextTrack).not.toHaveBeenCalled();
    });

    it('Next episode in the last 30 s without credits', () => {
        const { at } = setup({ segments: [intro], next: { Type: 'Episode' } });

        at(1200);
        expect(isShown()).toBe(false);

        at(1275);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Next episode');
    });

    it('waits for the segments before offering the fallback Next episode', () => {
        const { at } = setup({ segments: [], next: { Type: 'Episode' } });
        skipSegments = null;

        at(1275);
        expect(isShown()).toBe(false);
    });

    it('clears on stop', () => {
        const { at, stop } = setup({ segments: [intro] });

        at(70);
        expect(isShown()).toBe(true);

        stop();
        expect(button()).toBeNull();
    });

    it('an open Up Next closes when Next episode appears', () => {
        const { at, playbackManager } = setup({ segments: [intro, outro], next: { Type: 'Episode' } });
        // The video controller closes its open Up Next dialog on this event.
        const upNext = { hide: vi.fn() };
        Events.on(playbackManager, NEXT_EPISODE_BUTTON_SHOWN, () => upNext.hide());

        at(70);
        at(1240);
        expect(upNext.hide).not.toHaveBeenCalled();

        at(1260);
        expect(upNext.hide).toHaveBeenCalledTimes(1);

        at(1265);
        at(1275);
        expect(upNext.hide).toHaveBeenCalledTimes(1);
    });

    it('Up Next is suppressed while Next episode shows', () => {
        const { at, stop } = setup({ segments: [intro, outro], next: { Type: 'Episode' } });

        at(70);
        expect(isNextEpisodeButtonShowing()).toBe(false);

        at(1260);
        expect(isNextEpisodeButtonShowing()).toBe(true);

        stop();
        expect(isNextEpisodeButtonShowing()).toBe(false);
    });
});
