/**
 * Which skip or Next button the player shows. Ported from Sharkfin's `skipButton`.
 * All times are seconds.
 */

/** The media segment types; the web also prompts for Commercial and Unknown when set to ask. */
export type SkipKind = 'Intro' | 'Recap' | 'Outro' | 'Preview' | 'Commercial' | 'Unknown';

export interface SkipSegmentInput {
    kind: SkipKind;
    start: number;
    end: number;
}

export type SkipButtonState =
    | { type: 'skip'; kind: SkipKind; to: number; prominent: boolean }
    | { type: 'next'; prominent: boolean }
    | null;

export interface SkipButtonInput {
    position: number;
    runtime: number | null;
    /** Only the ask-to-skip segments. */
    segments: SkipSegmentInput[];
    hasNextItem: boolean;
    /** True when the item has any Outro segment, whatever its skip action. */
    hasAnyOutro: boolean;
    isLive: boolean;
    /** Where playback first entered the current segment; null means it just did. */
    enteredSegmentAt: number | null;
}

/** How long a button stays prominent after playback enters its segment. */
export const SKIP_PROMINENT_DURATION = 8;

/** Without an outro segment, Next episode shows this close to the end. */
export const NEXT_EPISODE_FALLBACK_WINDOW = 30;

/** The segment playback is in at `position`; the latest-starting one when they overlap. */
export function segmentAt(segments: SkipSegmentInput[], position: number): SkipSegmentInput | undefined {
    let current: SkipSegmentInput | undefined;
    for (const segment of segments) {
        if (segment.start <= position && position < segment.end && (!current || segment.start >= current.start)) {
            current = segment;
        }
    }
    return current;
}

/** The button to show at `position`. It shows anywhere inside a segment. */
export function skipButtonState(input: SkipButtonInput): SkipButtonState {
    const { position, runtime, segments, hasNextItem, hasAnyOutro, isLive, enteredSegmentAt } = input;

    if (isLive) return null;

    const current = segmentAt(segments, position);
    if (current) {
        const prominent = position - (enteredSegmentAt ?? position) < SKIP_PROMINENT_DURATION;
        if (current.kind === 'Outro' && hasNextItem) {
            return { type: 'next', prominent };
        }
        return { type: 'skip', kind: current.kind, to: current.end, prominent };
    }

    if (hasNextItem && !hasAnyOutro && runtime != null && runtime - position <= NEXT_EPISODE_FALLBACK_WINDOW) {
        return { type: 'next', prominent: true };
    }

    return null;
}

/** "Next episode" only when the next queue item is an episode. */
export function nextButtonLabel(nextItemIsEpisode: boolean): 'Next episode' | 'Next' {
    return nextItemIsEpisode ? 'Next episode' : 'Next';
}
