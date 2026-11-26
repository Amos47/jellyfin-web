import { describe, expect, it } from 'vitest';

import { discoveryListUrl } from './discoveryListUrl';

describe('discoveryListUrl', () => {
    it('encodes user:… ids', () => {
        expect(discoveryListUrl('user:a b/1', 'srv')).toBe('#/discoverylist?listId=user%3Aa%20b%2F1&serverId=srv');
    });
});
