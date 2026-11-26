import { describe, expect, it } from 'vitest';

import { nextButtonLabel, skipButtonState, type SkipButtonState, type SkipSegmentInput } from './skipButtonState';

const intro: SkipSegmentInput = { kind: 'Intro', start: 60, end: 100 };
const outro: SkipSegmentInput = { kind: 'Outro', start: 1250, end: 1300 };

function button(
    position: number,
    segments: SkipSegmentInput[],
    opts: {
        runtime?: number | null;
        hasNextItem?: boolean;
        hasAnyOutro?: boolean;
        isLive?: boolean;
        enteredSegmentAt?: number | null;
    } = {}
): SkipButtonState {
    return skipButtonState({
        position,
        runtime: opts.runtime === undefined ? 1300 : opts.runtime,
        segments,
        hasNextItem: opts.hasNextItem ?? false,
        hasAnyOutro: opts.hasAnyOutro ?? segments.some(s => s.kind === 'Outro'),
        isLive: opts.isLive ?? false,
        enteredSegmentAt: opts.enteredSegmentAt ?? null
    });
}

describe('skipButtonState', () => {
    it('inside intro shows skip intro to the end', () => {
        expect(button(70, [intro], { enteredSegmentAt: 70 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: true });
    });

    it('resumed mid intro still shows', () => {
        expect(button(95, [intro], { enteredSegmentAt: 95 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: true });
    });

    it('just entered without an entry time is prominent', () => {
        expect(button(95, [intro])).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: true });
    });

    it('shows mid-segment', () => {
        const seg = { kind: 'Intro' as const, start: 90, end: 120 };
        expect(button(100, [seg])).toEqual({ type: 'skip', kind: 'Intro', to: 120, prominent: true });
    });

    it('prominence ends after 8 seconds', () => {
        expect(button(79, [intro], { enteredSegmentAt: 70 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: false });
    });

    it('quiet after 8 s', () => {
        expect(button(78, [intro], { enteredSegmentAt: 70 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: false });
        expect(button(77.9, [intro], { enteredSegmentAt: 70 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: true });
    });

    it('outside segments no button', () => {
        expect(button(120, [intro])).toBeNull();
    });

    it('segment end is exclusive', () => {
        expect(button(100, [intro], { enteredSegmentAt: 60 })).toBeNull();
    });

    it('outro with next becomes next episode', () => {
        expect(button(1260, [outro], { hasNextItem: true, enteredSegmentAt: 1260 })).toEqual({ type: 'next', prominent: true });
    });

    it('outro without next is skip credits', () => {
        expect(button(1260, [outro], { enteredSegmentAt: 1260 })).toEqual({ type: 'skip', kind: 'Outro', to: 1300, prominent: true });
    });

    it('credits without a next item skip', () => {
        expect(button(1270, [outro], { hasNextItem: false })).toEqual({ type: 'skip', kind: 'Outro', to: 1300, prominent: true });
    });

    it('last 30s without outro shows next episode', () => {
        expect(button(1275, [], { hasNextItem: true })).toEqual({ type: 'next', prominent: true });
    });

    it('last 30s without next shows nothing', () => {
        expect(button(1275, [])).toBeNull();
    });

    it('before last 30s no next episode', () => {
        expect(button(1260, [], { hasNextItem: true })).toBeNull();
    });

    it('unknown runtime never falls back', () => {
        expect(button(1275, [], { hasNextItem: true, runtime: null })).toBeNull();
    });

    it('any outro suppresses the fallback', () => {
        expect(button(1290, [], { hasNextItem: true, hasAnyOutro: true })).toBeNull();
    });

    it('live shows nothing', () => {
        expect(button(70, [intro], { isLive: true, enteredSegmentAt: 70 })).toBeNull();
    });

    it('preview shows skip preview', () => {
        const preview: SkipSegmentInput = { kind: 'Preview', start: 1200, end: 1240 };
        expect(button(1210, [preview], { enteredSegmentAt: 1210 })).toEqual({ type: 'skip', kind: 'Preview', to: 1240, prominent: true });
    });

    it('recap shows skip recap', () => {
        const recap: SkipSegmentInput = { kind: 'Recap', start: 0, end: 45 };
        expect(button(3, [recap], { enteredSegmentAt: 3 })).toEqual({ type: 'skip', kind: 'Recap', to: 45, prominent: true });
    });

    it('overlapping segments prefer the latest start', () => {
        const recap: SkipSegmentInput = { kind: 'Recap', start: 0, end: 80 };
        expect(button(70, [recap, intro], { enteredSegmentAt: 70 })).toEqual({ type: 'skip', kind: 'Intro', to: 100, prominent: true });
    });
});

describe('nextButtonLabel', () => {
    it('episode next says Next episode', () => {
        expect(nextButtonLabel(true)).toBe('Next episode');
    });

    it('other next says Next', () => {
        expect(nextButtonLabel(false)).toBe('Next');
    });
});
