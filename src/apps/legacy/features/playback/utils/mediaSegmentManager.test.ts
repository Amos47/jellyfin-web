import { describe, expect, it, vi } from 'vitest';
import { MediaSegmentType } from '@jellyfin/sdk/lib/generated-client/models/media-segment-type';

import { TICKS_PER_SECOND } from 'constants/time';

import { toSkipSegments } from './mediaSegmentManager';
import { MediaSegmentAction } from '../constants/mediaSegmentAction';

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: {} }));
vi.mock('scripts/settings/userSettings', () => ({ currentSettings: {} }));

const s = (Type: MediaSegmentType, start: number, end?: number) => ({
    Type,
    StartTicks: start * TICKS_PER_SECOND,
    EndTicks: end === undefined ? undefined : end * TICKS_PER_SECOND
});

describe('toSkipSegments', () => {
    it('keeps only ask-to-skip segments, in seconds', () => {
        const result = toSkipSegments(
            [s(MediaSegmentType.Intro, 60, 100), s(MediaSegmentType.Recap, 0, 30)],
            { [MediaSegmentType.Intro]: MediaSegmentAction.AskToSkip, [MediaSegmentType.Recap]: MediaSegmentAction.Skip },
            1300 * TICKS_PER_SECOND
        );
        expect(result.askSegments).toEqual([{ kind: 'Intro', start: 60, end: 100 }]);
    });

    it('knows about an outro whatever its action', () => {
        const result = toSkipSegments([s(MediaSegmentType.Outro, 1250, 1300)], {}, 1300 * TICKS_PER_SECOND);
        expect(result).toEqual({ askSegments: [], hasAnyOutro: true });
    });

    it('drops segments under 3 s and ends an open segment at the runtime', () => {
        const ask = { [MediaSegmentType.Intro]: MediaSegmentAction.AskToSkip, [MediaSegmentType.Outro]: MediaSegmentAction.AskToSkip };
        const result = toSkipSegments(
            [s(MediaSegmentType.Intro, 60, 62), s(MediaSegmentType.Outro, 1250)],
            ask,
            1300 * TICKS_PER_SECOND
        );
        expect(result.askSegments).toEqual([{ kind: 'Outro', start: 1250, end: 1300 }]);
    });
});
