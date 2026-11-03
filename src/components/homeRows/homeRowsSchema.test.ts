import { describe, expect, it } from 'vitest';

import { getEditorRowLabel, getEffectiveValue, getHomeRowFields, validateHomeRowConfig } from './homeRowsSchema';
import type { HomeRowProvider } from './homeRowsTypes';

const provider: HomeRowProvider = {
    Id: 'latest-media',
    Name: 'Recently Added',
    Description: 'The latest items added to a library.',
    Schema: {
        type: 'object',
        properties: {
            showWatched: { type: 'boolean', title: 'Show watched' },
            limit: { type: 'integer', title: 'Limit', minimum: 1, maximum: 50 },
            note: { type: 'string', title: 'Note', maxLength: 200 },
            library: { type: 'string', title: 'Library', enum: [ 'a1', 'b2' ], 'x-enumLabels': [ 'Shows', 'Recordings' ] },
            kinds: { type: 'array', title: 'Kinds', items: { type: 'string', enum: [ 'Movie', 'Series' ] }, 'x-enumLabels': [ 'Movies' ], minItems: 1 },
            cardStyle: { type: 'string', title: 'Card style', enum: [ 'poster', 'thumb' ], 'x-enumLabels': [ 'Poster', 'Thumb' ] }
        },
        required: [ 'library' ]
    },
    Defaults: { showWatched: false, limit: 20, kinds: [ 'Movie' ], cardStyle: 'poster' }
};

const valid = { showWatched: true, limit: 10, note: 'hi', library: 'a1', kinds: [ 'Series' ], cardStyle: 'thumb' };

describe('getHomeRowFields', () => {
    it('returns one field per property, in order, with kinds', () => {
        const fields = getHomeRowFields(provider);

        expect(fields.map(f => [ f.key, f.kind ])).toEqual([
            [ 'showWatched', 'boolean' ],
            [ 'limit', 'integer' ],
            [ 'note', 'string' ],
            [ 'library', 'enum' ],
            [ 'kinds', 'multiEnum' ],
            [ 'cardStyle', 'enum' ]
        ]);
    });

    it('takes labels, bounds, required and defaults from the schema', () => {
        const [ showWatched, limit, note, library, kinds ] = getHomeRowFields(provider);

        expect(showWatched).toMatchObject({ label: 'Show watched', required: false, defaultValue: false });
        expect(limit).toMatchObject({ min: 1, max: 50, defaultValue: 20 });
        expect(note.maxLength).toBe(200);
        expect(library).toMatchObject({ required: true, options: [ { value: 'a1', label: 'Shows' }, { value: 'b2', label: 'Recordings' } ] });
        expect(kinds).toMatchObject({ minItems: 1, options: [ { value: 'Movie', label: 'Movies' }, { value: 'Series', label: 'Series' } ] });
    });

    it('treats unknown types as strings and ignores unknown ui hints', () => {
        const odd: HomeRowProvider = {
            ...provider,
            Schema: { type: 'object', properties: { x: { type: 'number' as 'string', 'x-ui': 'slider' } } },
            Defaults: {}
        };

        expect(getHomeRowFields(odd)).toMatchObject([ { key: 'x', kind: 'string', label: 'x' } ]);
    });
});

describe('getEffectiveValue', () => {
    it('uses the config value, else the default', () => {
        const limit = getHomeRowFields(provider)[1];

        expect(getEffectiveValue(limit, { limit: 5 })).toBe(5);
        expect(getEffectiveValue(limit, {})).toBe(20);
    });
});

describe('validateHomeRowConfig', () => {
    const fields = getHomeRowFields(provider);

    it('accepts a valid config', () => {
        expect(validateHomeRowConfig(fields, valid)).toEqual({});
    });

    it('requires required settings without a default', () => {
        expect(validateHomeRowConfig(fields, { ...valid, library: undefined })).toEqual({ library: 'HomeRowsErrorRequired' });
    });

    it('rejects integers out of range or with fractions', () => {
        expect(validateHomeRowConfig(fields, { ...valid, limit: 0 })).toEqual({ limit: 'HomeRowsErrorOutOfRange' });
        expect(validateHomeRowConfig(fields, { ...valid, limit: 51 })).toEqual({ limit: 'HomeRowsErrorOutOfRange' });
        expect(validateHomeRowConfig(fields, { ...valid, limit: 2.5 })).toEqual({ limit: 'HomeRowsErrorOutOfRange' });
    });

    it('rejects strings over the maximum length', () => {
        expect(validateHomeRowConfig(fields, { ...valid, note: 'a'.repeat(201) })).toEqual({ note: 'HomeRowsErrorTooLong' });
    });

    it('requires at least the minimum number of picks', () => {
        expect(validateHomeRowConfig(fields, { ...valid, kinds: [] })).toEqual({ kinds: 'HomeRowsErrorPickAtLeastOne' });
    });

    it('rejects options the server no longer offers', () => {
        expect(validateHomeRowConfig(fields, { ...valid, library: 'gone' })).toEqual({ library: 'HomeRowsErrorUnknownOption' });
        expect(validateHomeRowConfig(fields, { ...valid, kinds: [ 'Gone' ] })).toEqual({ kinds: 'HomeRowsErrorUnknownOption' });
    });
});

describe('getEditorRowLabel', () => {
    const row = { Id: 'r', Provider: 'latest-media', Title: null, Config: { library: 'a1', cardStyle: 'thumb' }, Enabled: true };

    it('prefers a trimmed custom title', () => {
        expect(getEditorRowLabel({ ...row, Title: '  Kids  ' }, provider)).toBe('Kids');
    });

    it('otherwise shows the provider name and its required choices', () => {
        expect(getEditorRowLabel(row, provider)).toBe('Recently Added · Shows');
    });

    it('shows just the provider name when nothing required is chosen', () => {
        expect(getEditorRowLabel({ ...row, Config: {} }, provider)).toBe('Recently Added');
    });

    it('falls back to the provider id when the provider is unavailable', () => {
        expect(getEditorRowLabel(row, undefined)).toBe('latest-media');
    });
});
