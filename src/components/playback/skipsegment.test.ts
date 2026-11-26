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
const focusManager = vi.hoisted(() => ({ focus: vi.fn(), isCurrentlyFocusable: vi.fn(() => false) }));
const layoutManager = vi.hoisted(() => ({ tv: false }));
const autoPlay = vi.hoisted(() => ({ on: true, rejects: false }));
vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApiClient: () => ({
            getCurrentUser: () => (autoPlay.rejects ?
                Promise.reject(new Error('offline')) :
                Promise.resolve({ Configuration: { EnableNextEpisodeAutoPlay: autoPlay.on } }))
        })
    }
}));
vi.mock('components/focusManager', () => ({ default: focusManager }));
vi.mock('components/layoutManager', () => ({ default: layoutManager }));

const intro: SkipSegmentInput = { kind: 'Intro', start: 60, end: 100 };
const outro: SkipSegmentInput = { kind: 'Outro', start: 1250, end: 1300 };

async function setup(opts: {
    segments: SkipSegmentInput[];
    hasAnyOutro?: boolean;
    next?: { Type: string } | null;
    mediaType?: string;
    repeatMode?: string;
    noRuntime?: boolean;
    autoPlay?: boolean;
}) {
    autoPlay.on = opts.autoPlay ?? true;
    skipSegments = {
        askSegments: opts.segments,
        hasAnyOutro: opts.hasAnyOutro ?? opts.segments.some(s => s.kind === 'Outro')
    };
    const player = {};
    let timeMs = 0;
    const playbackManager = {
        getCurrentPlayer: () => player,
        currentTime: () => timeMs,
        currentItem: () => ({
            Type: opts.mediaType === 'Audio' ? 'Audio' : 'Episode',
            MediaType: opts.mediaType ?? 'Video',
            Id: 'item-1',
            ServerId: 'server-1',
            RunTimeTicks: opts.noRuntime ? undefined : 1300 * TICKS_PER_SECOND
        }),
        getRepeatMode: () => opts.repeatMode ?? 'RepeatNone',
        getNextItem: () => (opts.next ? { item: opts.next, index: 1 } : null),
        seek: vi.fn(),
        nextTrack: vi.fn()
    };
    bindSkipSegment(playbackManager as unknown as PlaybackManager);
    // Playback start reads the user's auto-play setting once for the item.
    Events.trigger(playbackManager, 'playbackstart', [player, {}]);
    await new Promise(resolve => setTimeout(resolve, 0));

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
        layoutManager.tv = false;
        focusManager.isCurrentlyFocusable.mockImplementation(() => false);
        document.body.innerHTML = '';
        skipSegments = null;
        vi.unstubAllGlobals();
    });

    it('shows the skip for the whole intro', async () => {
        const { at, playbackManager } = await setup({ segments: [intro] });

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

    it('a press in the last second of the segment hides it for that segment', async () => {
        const { at, playbackManager } = await setup({ segments: [intro, outro] });

        at(99.5);
        button()?.click();
        expect(playbackManager.seek).not.toHaveBeenCalled();
        expect(isShown()).toBe(false);

        at(99.8);
        expect(isShown()).toBe(false);

        at(1260);
        expect(isShown()).toBe(true);
    });

    it('turns quiet after 8 s', async () => {
        const { at } = await setup({ segments: [intro] });

        at(60);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(false);
        at(67);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(false);
        at(68.5);
        expect(isShown()).toBe(true);
        expect(button()?.classList.contains('skip-button-quiet')).toBe(true);
    });

    it('credits with a next episode say Next episode and play it', async () => {
        const { at, player, playbackManager } = await setup({ segments: [intro, outro], next: { Type: 'Episode' } });

        at(1260);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Next episode');

        button()?.click();
        expect(playbackManager.nextTrack).toHaveBeenCalledWith(player);
        expect(playbackManager.seek).not.toHaveBeenCalled();
    });

    it('a next item that is not an episode says Next', async () => {
        const { at } = await setup({ segments: [outro], next: { Type: 'Movie' } });

        at(1260);
        expect(button()?.textContent).toContain('Next');
        expect(button()?.textContent).not.toContain('Next episode');
    });

    it('credits without a next item seek', async () => {
        const { at, playbackManager } = await setup({ segments: [outro], next: null });

        at(1260);
        expect(button()?.textContent).toContain('Skip Outro');

        button()?.click();
        expect(playbackManager.seek).toHaveBeenCalledWith(1300 * TICKS_PER_SECOND, expect.anything());
        expect(playbackManager.nextTrack).not.toHaveBeenCalled();
    });

    it('Next episode in the last 30 s without credits', async () => {
        const { at } = await setup({ segments: [intro], next: { Type: 'Episode' } });

        at(1200);
        expect(isShown()).toBe(false);

        at(1275);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Next episode');
    });

    it('an audio item shows nothing in its last 30 s', async () => {
        const { at } = await setup({ segments: [], mediaType: 'Audio', next: { Type: 'Audio' } });

        at(1275);
        expect(isShown()).toBe(false);
        expect(isNextEpisodeButtonShowing()).toBe(false);
    });

    it('an audio intro still shows Skip', async () => {
        const { at } = await setup({ segments: [intro], mediaType: 'Audio', next: { Type: 'Audio' } });

        at(70);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Skip Intro');
    });

    it('a video with no runtime still shows Skip, with no fallback', async () => {
        const { at } = await setup({ segments: [intro], noRuntime: true, next: { Type: 'Episode' } });

        at(70);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Skip Intro');

        at(1275);
        expect(isShown()).toBe(false);
    });

    it('on TV, focus returns to pause when the button turns quiet', async () => {
        layoutManager.tv = true;
        focusManager.isCurrentlyFocusable.mockImplementation(() => true);
        document.body.insertAdjacentHTML('beforeend', '<button class="btnPause"></button>');
        const { at } = await setup({ segments: [intro] });

        at(60);
        button()?.focus();
        focusManager.focus.mockClear();
        at(67);
        expect(focusManager.focus).not.toHaveBeenCalled();
        at(68.5);
        expect(focusManager.focus).toHaveBeenCalledWith(document.querySelector('.btnPause'));
    });

    it('RepeatOne shows no Next', async () => {
        const { at } = await setup({ segments: [intro, outro], next: { Type: 'Episode' }, repeatMode: 'RepeatOne' });

        at(1260);
        expect(button()?.textContent).toContain('Skip Outro');
        expect(isNextEpisodeButtonShowing()).toBe(false);
    });

    it('on TV, Next takes focus from the Up Next dialog it replaces', async () => {
        layoutManager.tv = true;
        focusManager.isCurrentlyFocusable.mockImplementation(() => true);
        document.body.insertAdjacentHTML('beforeend', '<div class="upNextDialog"><button class="btnStartNow"></button></div>');
        document.querySelector<HTMLButtonElement>('.btnStartNow')?.focus();
        const { at } = await setup({ segments: [outro], next: { Type: 'Episode' } });

        at(1260);
        expect(focusManager.focus).toHaveBeenCalledWith(button());
    });

    it('on TV, Next leaves focus elsewhere alone', async () => {
        layoutManager.tv = true;
        focusManager.isCurrentlyFocusable.mockImplementation(() => true);
        document.body.insertAdjacentHTML('beforeend', '<button class="btnPause"></button>');
        document.querySelector<HTMLButtonElement>('.btnPause')?.focus();
        const { at } = await setup({ segments: [outro], next: { Type: 'Episode' } });

        at(1260);
        expect(focusManager.focus).not.toHaveBeenCalled();
    });

    it('waits for the segments before offering the fallback Next episode', async () => {
        const { at } = await setup({ segments: [], next: { Type: 'Episode' } });
        skipSegments = null;

        at(1275);
        expect(isShown()).toBe(false);
    });

    it('clears on stop', async () => {
        const { at, stop } = await setup({ segments: [intro] });

        at(70);
        expect(isShown()).toBe(true);

        stop();
        expect(button()).toBeNull();
    });

    it('an open Up Next closes when Next episode appears', async () => {
        const { at, playbackManager } = await setup({ segments: [intro, outro], next: { Type: 'Episode' } });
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

    it('Up Next is suppressed while Next episode shows', async () => {
        const { at, stop } = await setup({ segments: [intro, outro], next: { Type: 'Episode' } });

        at(70);
        expect(isNextEpisodeButtonShowing()).toBe(false);

        at(1260);
        expect(isNextEpisodeButtonShowing()).toBe(true);

        stop();
        expect(isNextEpisodeButtonShowing()).toBe(false);
    });

    it('auto-play off: credits show Skip, not Next', async () => {
        const { at, playbackManager } = await setup({ segments: [intro, outro], next: { Type: 'Episode' }, autoPlay: false });

        at(1260);
        expect(isShown()).toBe(true);
        expect(button()?.textContent).toContain('Skip Outro');
        expect(isNextEpisodeButtonShowing()).toBe(false);

        button()?.click();
        expect(playbackManager.seek).toHaveBeenCalledWith(1300 * TICKS_PER_SECOND, expect.anything());
        expect(playbackManager.nextTrack).not.toHaveBeenCalled();
    });

    it('auto-play off: no Next in the last 30 s', async () => {
        const { at } = await setup({ segments: [intro], next: { Type: 'Episode' }, autoPlay: false });

        at(1275);
        expect(isShown()).toBe(false);
        expect(isNextEpisodeButtonShowing()).toBe(false);
    });

    it('auto-play off: Up Next is not suppressed', async () => {
        const { at, playbackManager } = await setup({ segments: [intro, outro], next: { Type: 'Episode' }, autoPlay: false });
        const upNext = { hide: vi.fn() };
        Events.on(playbackManager, NEXT_EPISODE_BUTTON_SHOWN, () => upNext.hide());

        for (const t of [70, 1240, 1260, 1275, 1290]) {
            at(t);
            expect(isNextEpisodeButtonShowing()).toBe(false);
        }
        expect(upNext.hide).not.toHaveBeenCalled();
    });

    it('auto-play off until the setting is known or when it cannot be read', async () => {
        autoPlay.rejects = true;
        try {
            const { at } = await setup({ segments: [outro], next: { Type: 'Episode' } });

            at(1260);
            expect(button()?.textContent).toContain('Skip Outro');
            expect(isNextEpisodeButtonShowing()).toBe(false);
        } finally {
            autoPlay.rejects = false;
        }
    });
});
