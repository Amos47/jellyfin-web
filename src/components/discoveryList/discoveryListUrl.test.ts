import { describe, expect, it } from 'vitest';

import { discoveryListUrl, withListId } from './discoveryListUrl';

describe('discoveryListUrl', () => {
    it('encodes user:… ids', () => {
        expect(discoveryListUrl('user:a b/1', 'srv')).toBe('#/discoverylist?listId=user%3Aa%20b%2F1&serverId=srv');
    });
});

describe('withListId', () => {
    it('appends the encoded list id to a details url', () => {
        expect(withListId('#/details?id=f1&serverId=srv', 'user:abc')).toBe('#/details?id=f1&serverId=srv&listId=user%3Aabc');
    });
});
