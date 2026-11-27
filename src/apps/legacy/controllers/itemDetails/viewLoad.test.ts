import { describe, expect, it } from 'vitest';

import { startLatest, viewShowNeedsReload } from './viewLoad';

describe('viewShowNeedsReload', () => {
    it('loads a fresh view', () => {
        expect(viewShowNeedsReload(false, false, false)).toBe(true);
    });

    it('loads a fresh view even with an item and a load running', () => {
        expect(viewShowNeedsReload(false, true, true)).toBe(true);
    });

    it('keeps a restored view that is drawn', () => {
        expect(viewShowNeedsReload(true, true, false)).toBe(false);
    });

    it('loads a restored view that was never drawn (a redirected Season URL)', () => {
        expect(viewShowNeedsReload(true, false, false)).toBe(true);
    });

    it('does not load a restored, undrawn view twice while its first load runs', () => {
        expect(viewShowNeedsReload(true, false, true)).toBe(false);
    });
});

describe('startLatest', () => {
    it('the only render is the newest', () => {
        const holder = {};
        const isLatest = startLatest(holder);
        expect(isLatest()).toBe(true);
    });

    it('an older render loses once a newer one starts', () => {
        const holder = {};
        const first = startLatest(holder);
        const second = startLatest(holder);
        expect(first()).toBe(false);
        expect(second()).toBe(true);
    });

    it('a stale answer arriving last does not win', async () => {
        const holder: { renderCount?: number; handle?: string } = {};
        const settle: Record<string, (v: string) => void> = {};
        const render = (name: string) => {
            const isLatest = startLatest(holder);
            return new Promise<string>(resolve => {
                settle[name] = resolve;
            }).then(handle => {
                if (isLatest()) holder.handle = handle;
            });
        };
        const older = render('older');
        const newer = render('newer');
        settle.newer('newer');
        await newer;
        settle.older('older');
        await older;
        expect(holder.handle).toBe('newer');
    });

    it('renders on separate holders do not affect each other', () => {
        const a = {};
        const b = {};
        const isLatestA = startLatest(a);
        startLatest(b);
        expect(isLatestA()).toBe(true);
    });
});
