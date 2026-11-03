import { beforeEach, describe, expect, it, vi } from 'vitest';

import { readRowSettings, renderRowSettingsHtml, showRowSettingErrors } from './homeRowsForm';
import type { HomeRowField } from './homeRowsSchema';
import type { HomeRowInstance } from './homeRowsTypes';

vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => `t:${key}` } }));

const fields: HomeRowField[] = [
    { key: 'watched', kind: 'boolean', label: 'Show watched', required: false, options: [], defaultValue: false },
    { key: 'limit', kind: 'integer', label: 'Limit', required: false, min: 1, max: 50, options: [], defaultValue: 20 },
    { key: 'note', kind: 'string', label: 'Note <b>', required: false, maxLength: 200, options: [], defaultValue: undefined },
    { key: 'library', kind: 'enum', label: 'Library', required: true, options: [ { value: 'a', label: 'Shows' }, { value: 'b', label: 'Recordings' } ], defaultValue: undefined },
    { key: 'kinds', kind: 'multiEnum', label: 'Kinds', required: false, minItems: 1, options: [ { value: 'Movie', label: 'Movies' }, { value: 'Series', label: 'Series' } ], defaultValue: [ 'Movie' ] }
];

const row: HomeRowInstance = { Id: 'x', Provider: 'p', Title: null, Config: { watched: true, library: 'b' }, Enabled: true };

function render(r = row) {
    const container = document.createElement('div');
    container.innerHTML = renderRowSettingsHtml('r0', fields, r);
    return container;
}

function input(container: Element, name: string) {
    return container.querySelector<HTMLInputElement>(`[name="${name}"]`);
}

describe('renderRowSettingsHtml', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = render();
    });

    it('starts with a title field limited to 100 characters', () => {
        const title = input(container, 'hr-r0-__title');
        expect(title?.getAttribute('maxlength')).toBe('100');
        expect(title?.value).toBe('');
    });

    it('renders one control per kind, filled with the effective value', () => {
        expect(input(container, 'hr-r0-watched')?.type).toBe('checkbox');
        expect(input(container, 'hr-r0-watched')?.checked).toBe(true);
        expect(input(container, 'hr-r0-limit')?.type).toBe('number');
        expect(input(container, 'hr-r0-limit')?.value).toBe('20');
        expect(input(container, 'hr-r0-limit')?.getAttribute('min')).toBe('1');
        expect(input(container, 'hr-r0-limit')?.getAttribute('max')).toBe('50');
        expect(input(container, 'hr-r0-note')?.getAttribute('maxlength')).toBe('200');
        expect(container.querySelector<HTMLSelectElement>('select[name="hr-r0-library"]')?.value).toBe('b');
        const kinds = container.querySelectorAll<HTMLInputElement>('input[name="hr-r0-kinds"]');
        expect(Array.from(kinds).map(k => [ k.value, k.checked ])).toEqual([ [ 'Movie', true ], [ 'Series', false ] ]);
    });

    it('escapes labels', () => {
        expect(container.querySelector('b')).toBeNull();
        expect(input(container, 'hr-r0-note')?.getAttribute('label')).toBe('Note <b>');
    });
});

describe('readRowSettings', () => {
    it('reads typed values back', () => {
        const container = render();
        input(container, 'hr-r0-limit')!.value = '7';
        input(container, 'hr-r0-__title')!.value = '  Mine ';
        container.querySelectorAll<HTMLInputElement>('input[name="hr-r0-kinds"]')[1].checked = true;

        expect(readRowSettings(container, 'r0', fields)).toEqual({
            title: 'Mine',
            config: { watched: true, limit: 7, library: 'b', kinds: [ 'Movie', 'Series' ] }
        });
    });

    it('returns a null title when it is empty', () => {
        expect(readRowSettings(render(), 'r0', fields).title).toBeNull();
    });
});

describe('showRowSettingErrors', () => {
    it('shows translated messages under the right control and clears them', () => {
        const container = render();

        showRowSettingErrors(container, 'r0', { limit: 'HomeRowsErrorOutOfRange' });
        const message = container.querySelector('[data-error-for="hr-r0-limit"]');
        expect(message?.textContent).toBe('t:HomeRowsErrorOutOfRange');
        expect(message?.classList.contains('hide')).toBe(false);

        showRowSettingErrors(container, 'r0', {});
        expect(container.querySelector('[data-error-for="hr-r0-limit"]')?.classList.contains('hide')).toBe(true);
    });
});
