import { EMPTY_ROW_ID, type HomeRowInstance, type HomeRowProvider, type HomeRowSaveErrors } from './homeRowsTypes';

export const MAX_ROWS = 20;

/** A row in the editor. `key` is client-only and stable while editing; new rows all share the empty server id. */
export interface EditorRow {
    key: string;
    row: HomeRowInstance;
}

let nextKey = 0;

function newKey() {
    nextKey += 1;
    return `r${nextKey}`;
}

export function toEditorRows(rows: HomeRowInstance[]): EditorRow[] {
    return rows.map(row => ({ key: newKey(), row }));
}

/** Moves a row one place up (-1) or down (1). No-op at the ends. */
export function moveRow(rows: EditorRow[], key: string, delta: -1 | 1): EditorRow[] {
    const from = rows.findIndex(r => r.key === key);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= rows.length) {
        return rows;
    }

    const moved = [ ...rows ];
    [ moved[from], moved[to] ] = [ moved[to], moved[from] ];
    return moved;
}

export function removeRow(rows: EditorRow[], key: string): EditorRow[] {
    return rows.filter(r => r.key !== key);
}

/** Appends a new row of the provider with its defaults. Returns the same array when the layout is full. */
export function addRow(rows: EditorRow[], provider: HomeRowProvider): EditorRow[] {
    if (rows.length >= MAX_ROWS) {
        return rows;
    }

    return [
        ...rows,
        {
            key: newKey(),
            row: {
                Id: EMPTY_ROW_ID,
                Provider: provider.Id,
                Title: null,
                // Defaults are plain JSON from the server; a JSON round trip is a deep copy on every browser.
                Config: JSON.parse(JSON.stringify(provider.Defaults ?? {})) as Record<string, unknown>,
                Enabled: true
            }
        }
    ];
}

/** The rows to send to the server, in order. */
export function toInstances(rows: EditorRow[]): HomeRowInstance[] {
    return rows.map(({ row }) => ({
        Id: row.Id,
        Provider: row.Provider,
        Title: row.Title ?? null,
        Config: row.Config,
        Enabled: row.Enabled
    }));
}

const INDEXED_KEY = /^rows\[(\d+)\]\.(.+)$/i;

/**
 * Maps a 400 response's errors to rows: "rows[2].limit" → the third row's key → { limit: message }.
 * Errors that name no row go under the key "*".
 */
export function mapSaveErrors(rows: EditorRow[], errors: HomeRowSaveErrors): Map<string, Record<string, string>> {
    const mapped = new Map<string, Record<string, string>>();
    const add = (rowKey: string, key: string, message: string) => {
        mapped.set(rowKey, { ...mapped.get(rowKey), [key]: message });
    };

    for (const [ name, messages ] of Object.entries(errors)) {
        const message = messages[0] ?? '';
        const match = INDEXED_KEY.exec(name);
        const row = match ? rows[Number(match[1])] : undefined;
        if (match && row) {
            const key = match[2];
            add(row.key, key.charAt(0).toLowerCase() + key.slice(1), message);
        } else {
            add('*', name, message);
        }
    }

    return mapped;
}
