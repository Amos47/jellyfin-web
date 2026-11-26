import { describe, expect, it } from 'vitest';

import { shouldReloadHome } from './homeRowsRefresh';

describe('shouldReloadHome', () => {
    it('reloads when something needs a rebuild, even on a quick return', () => {
        expect(shouldReloadHome(1000, 2000, true)).toBe(true);
    });
    it('reloads after more than 60 s away', () => {
        expect(shouldReloadHome(0, 61_000, false)).toBe(true);
    });
    it('does not reload after 30 s away', () => {
        expect(shouldReloadHome(0, 30_000, false)).toBe(false);
    });
    it('does not reload at exactly 60 s', () => {
        expect(shouldReloadHome(0, 60_000, false)).toBe(false);
    });
    it('does not reload on the first show', () => {
        expect(shouldReloadHome(null, 5_000_000, false)).toBe(false);
    });
});
