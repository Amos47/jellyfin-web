import { describe, expect, it } from 'vitest';

import { addRow, mapSaveErrors, moveRow, removeRow, toEditorRows, toInstances } from './homeRowsEditorState';
import { EMPTY_ROW_ID, type HomeRowInstance, type HomeRowProvider } from './homeRowsTypes';

function rowOf(id: string, extra: Partial<HomeRowInstance> = {}): HomeRowInstance {
    return { Id: id, Provider: 'next-up', Title: null, Config: {}, Enabled: true, ...extra };
}

const provider: HomeRowProvider = {
    Id: 'genre',
    Name: 'Genre',
    Description: '',
    Schema: { type: 'object', properties: {} },
    Defaults: { kinds: [ 'Movie' ], limit: 20 }
};

describe('homeRowsEditorState', () => {
    it('gives every row a distinct client key', () => {
        const rows = toEditorRows([ rowOf('a'), rowOf('b') ]);

        expect(new Set(rows.map(r => r.key)).size).toBe(2);
    });

    it('moves rows and does nothing at either end', () => {
        const rows = toEditorRows([ rowOf('a'), rowOf('b'), rowOf('c') ]);

        expect(moveRow(rows, rows[0].key, 1).map(r => r.row.Id)).toEqual([ 'b', 'a', 'c' ]);
        expect(moveRow(rows, rows[2].key, -1).map(r => r.row.Id)).toEqual([ 'a', 'c', 'b' ]);
        expect(moveRow(rows, rows[0].key, -1).map(r => r.row.Id)).toEqual([ 'a', 'b', 'c' ]);
        expect(moveRow(rows, rows[2].key, 1).map(r => r.row.Id)).toEqual([ 'a', 'b', 'c' ]);
    });

    it('removes a row by key', () => {
        const rows = toEditorRows([ rowOf('a'), rowOf('b') ]);

        expect(removeRow(rows, rows[0].key).map(r => r.row.Id)).toEqual([ 'b' ]);
    });

    it('adds a new row with an empty id and a copy of the defaults', () => {
        const rows = addRow(toEditorRows([ rowOf('a') ]), provider);
        const added = rows[1].row;

        expect(added).toMatchObject({ Id: EMPTY_ROW_ID, Provider: 'genre', Title: null, Enabled: true, Config: { kinds: [ 'Movie' ], limit: 20 } });
        (added.Config.kinds as string[]).push('Series');
        expect(provider.Defaults.kinds).toEqual([ 'Movie' ]);
    });

    it('refuses to add a 21st row', () => {
        const rows = toEditorRows(Array.from({ length: 20 }, (_, i) => rowOf(String(i))));

        expect(addRow(rows, provider)).toBe(rows);
    });

    it('converts back to instances in order without IsAvailable', () => {
        const rows = toEditorRows([ rowOf('a', { IsAvailable: false }), rowOf('b', { IsAvailable: true }) ]);

        expect(toInstances(rows)).toEqual([ rowOf('a'), rowOf('b') ]);
    });

    it('maps server errors to row keys', () => {
        const rows = toEditorRows([ rowOf('a'), rowOf('b') ]);
        const errors: Record<string, string[]> = {};
        errors['rows[1].limit'] = [ 'Must be at most 50.' ];
        errors['Rows[0].Config'] = [ 'The Config field is required.' ];
        errors.rows = [ 'A layout has at most 20 rows.' ];

        const mapped = mapSaveErrors(rows, errors);

        expect(mapped.get(rows[1].key)).toEqual({ limit: 'Must be at most 50.' });
        expect(mapped.get(rows[0].key)).toEqual({ config: 'The Config field is required.' });
        expect(mapped.get('*')).toEqual({ rows: 'A layout has at most 20 rows.' });
    });
});
