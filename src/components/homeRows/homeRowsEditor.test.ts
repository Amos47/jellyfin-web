import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from 'jellyfin-apiclient';

import { HomeRowsEditor } from './homeRowsEditor';
import type { HomeRowConfiguration, HomeRowProviders } from './homeRowsTypes';
import confirm from 'components/confirm/confirm';
import toast from 'components/toast/toast';
import Events from 'utils/events';
import { homeRowsEvents } from './homeRowsApi';

vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/loading/loading', () => ({ default: { show: vi.fn(), hide: vi.fn() } }));
vi.mock('components/confirm/confirm', () => ({ default: vi.fn() }));
vi.mock('components/toast/toast', () => ({ default: vi.fn() }));
vi.mock('elements/emby-button/emby-button', () => ({}));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));
vi.mock('elements/emby-checkbox/emby-checkbox', () => ({}));
vi.mock('elements/emby-input/emby-input', () => ({}));
vi.mock('elements/emby-select/emby-select', () => ({}));

const configuration: HomeRowConfiguration = {
    ApiVersion: 1,
    Source: 'User',
    IsCustomized: true,
    Rows: [
        { Id: '11111111-1111-1111-1111-111111111111', Provider: 'next-up', Title: null, Config: {}, Enabled: true, IsAvailable: true },
        { Id: '22222222-2222-2222-2222-222222222222', Provider: 'genre', Title: null, Config: { genre: 'Comedy', limit: 20 }, Enabled: true, IsAvailable: true }
    ]
};

const providers: HomeRowProviders = {
    ApiVersion: 1,
    Providers: [
        { Id: 'next-up', Name: 'Next Up', Description: 'Next episodes.', Schema: { type: 'object', properties: {} }, Defaults: {} },
        {
            Id: 'genre',
            Name: 'Genre',
            Description: 'Items in a genre.',
            Schema: {
                type: 'object',
                properties: {
                    genre: { type: 'string', title: 'Genre', enum: [ 'Comedy' ], 'x-enumLabels': [ 'Comedy' ] },
                    limit: { type: 'integer', title: 'Limit', minimum: 1, maximum: 50 }
                },
                required: [ 'genre' ]
            },
            Defaults: { limit: 20 }
        }
    ]
};

interface Request { type: string; url: string; data?: string }

function createApiClient(onPut: (request: Request) => Promise<unknown> = () => Promise.resolve(new Response(null, { status: 204 }))) {
    const requests: Request[] = [];
    const apiClient = {
        serverId: () => 's',
        getUrl: (path: string, query?: Record<string, unknown>) => (query ?
            `${path}?${new URLSearchParams(Object.entries(query).map(([ k, v ]) => [ k, String(v) ])).toString()}` :
            path),
        ajax: vi.fn((request: Request) => {
            requests.push(request);
            if (request.type === 'PUT') return onPut(request);
            if (request.url === 'HomeRows/Configuration') return Promise.resolve(structuredClone(configuration));
            if (request.url === 'HomeRows/Providers') return Promise.resolve(providers);
            return Promise.resolve(new Response(null, { status: 204 }));
        })
    } as unknown as ApiClient;
    return { apiClient, requests };
}

async function mount(isAdmin = false, onPut?: (request: Request) => Promise<unknown>) {
    const form = document.createElement('form');
    const container = document.createElement('div');
    form.appendChild(container);
    document.body.appendChild(form);
    const { apiClient, requests } = createApiClient(onPut);
    const editor = new HomeRowsEditor(container, apiClient, isAdmin);
    await editor.load();
    return { form, container, requests, editor };
}

function labels(container: HTMLElement) {
    return Array.from(container.querySelectorAll('.homeRowLabel')).map(e => e.textContent);
}

function click(container: HTMLElement, selector: string) {
    container.querySelector<HTMLElement>(selector)?.click();
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('HomeRowsEditor', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        vi.mocked(confirm).mockReset();
        vi.mocked(confirm).mockResolvedValue(undefined);
    });

    it('the editor loads without expand', async () => {
        const { requests } = await mount();

        const loads = requests.filter(r => r.type === 'GET' && r.url.startsWith('HomeRows/Configuration'));
        expect(loads.map(r => r.url)).toEqual([ 'HomeRows/Configuration' ]);
    });

    it('lists the rows with their labels', async () => {
        const { container } = await mount();

        expect(labels(container)).toEqual([ 'Next Up', 'Genre · Comedy' ]);
    });

    it('moves a row down', async () => {
        const { container } = await mount();

        click(container, '.homeRowItem [data-action="down"]');

        expect(labels(container)).toEqual([ 'Genre · Comedy', 'Next Up' ]);
    });

    it('never submits the surrounding form', async () => {
        const { form, container } = await mount(true);
        const submit = vi.fn((e: Event) => e.preventDefault());
        form.addEventListener('submit', submit);

        for (const button of Array.from(container.querySelectorAll('button'))) {
            expect(button.getAttribute('type')).toBe('button');
            button.click();
        }
        await flush();

        expect(submit).not.toHaveBeenCalled();
    });

    it('swallows Enter inside the editor', async () => {
        const { container } = await mount();
        click(container, '.homeRowItem [data-action="settings"]');
        const input = container.querySelector('input[type="text"]')!;
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

        input.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(true);
    });

    it('shows the admin buttons only to admins', async () => {
        expect((await mount(false)).container.querySelector('[data-action="save-default"]')).toBeNull();
        expect((await mount(true)).container.querySelector('[data-action="save-default"]')).not.toBeNull();
    });

    it('saves the reordered rows', async () => {
        const { container, requests } = await mount();

        click(container, '.homeRowItem [data-action="down"]');
        click(container, '[data-action="save"]');
        await flush();

        const put = requests.find(r => r.type === 'PUT');
        expect(put?.url).toBe('HomeRows/Configuration');
        expect(JSON.parse(put?.data ?? '{}').Rows.map((r: { Provider: string }) => r.Provider)).toEqual([ 'genre', 'next-up' ]);
    });

    it('shows server validation errors in the row', async () => {
        const errors: Record<string, string[]> = {};
        errors['rows[1].limit'] = [ 'Must be at most 50.' ];
        const { container } = await mount(false, () => Promise.reject(new Response(JSON.stringify({ errors }), { status: 400 })));

        click(container, '[data-action="save"]');
        await flush();
        await flush();

        const message = Array.from(container.querySelectorAll('.homeRowError')).find(e => e.textContent === 'Must be at most 50.');
        expect(message).toBeDefined();
        expect(message?.classList.contains('hide')).toBe(false);
    });

    it('blocks saving a row that fails client checks and opens it', async () => {
        const { container, requests } = await mount();
        click(container, '.homeRowItem:nth-of-type(2) [data-action="settings"]');
        const limit = container.querySelector<HTMLInputElement>('input[type="number"]')!;
        limit.value = '99';

        click(container, '[data-action="save"]');
        await flush();

        expect(requests.some(r => r.type === 'PUT')).toBe(false);
        expect(Array.from(container.querySelectorAll('.homeRowError')).some(e => e.textContent === 'HomeRowsErrorOutOfRange')).toBe(true);
    });

    it('lets Enter press editor buttons', async () => {
        const { container } = await mount();
        const save = container.querySelector('[data-action="save"]')!;
        const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

        save.dispatchEvent(event);

        expect(event.defaultPrevented).toBe(false);
    });

    it('tells the user when a save fails', async () => {
        const { container } = await mount(false, () => Promise.reject(new Response(null, { status: 500 })));

        click(container, '[data-action="save"]');
        await flush();
        await flush();

        expect(toast).toHaveBeenCalledWith('HomeRowsActionFailed');
    });

    it('shows server errors that have no control in the page-level message', async () => {
        const errors: Record<string, string[]> = {};
        errors['rows[0].provider'] = [ 'Unknown row type.' ];
        const { container } = await mount(false, () => Promise.reject(new Response(JSON.stringify({ errors }), { status: 400 })));

        click(container, '[data-action="save"]');
        await flush();
        await flush();

        const global = container.querySelector('.homeRowsGlobalError');
        expect(global?.classList.contains('hide')).toBe(false);
        expect(global?.textContent).toContain('Next Up');
        expect(global?.textContent).toContain('Unknown row type.');
    });

    it('refreshes the home screen after a save even if reloading the editor fails', async () => {
        const { container, editor } = await mount();
        const changed = vi.fn();
        Events.on(homeRowsEvents, 'changed', changed);
        vi.spyOn(editor, 'load').mockRejectedValue(new Error('offline'));

        click(container, '[data-action="save"]');
        await flush();
        await flush();

        Events.off(homeRowsEvents, 'changed', changed);
        expect(changed).toHaveBeenCalled();
    });
});

describe('HomeRowsEditor confirmations and badges', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        vi.mocked(confirm).mockReset();
        vi.mocked(confirm).mockResolvedValue(undefined);
    });

    const writes = (requests: Request[]) => requests.filter(r => r.type !== 'GET');

    it('reset asks first with a destructive button, and cancel sends nothing', async () => {
        const { container, requests } = await mount();
        vi.mocked(confirm).mockRejectedValueOnce(new Error('Confirm dialog rejected'));

        click(container, '[data-action="reset"]');
        await flush();

        expect(confirm).toHaveBeenCalledWith({ text: 'HomeRowsConfirmReset', confirmText: 'HomeRowsConfirmResetButton', primary: 'delete' });
        expect(writes(requests)).toEqual([]);

        click(container, '[data-action="reset"]');
        await flush();
        await flush();
        expect(writes(requests).length).toBe(1);
    });

    it('save as default asks first, with a plain (not destructive) button', async () => {
        const { container, requests } = await mount(true);
        vi.mocked(confirm).mockRejectedValueOnce(new Error('Confirm dialog rejected'));

        click(container, '[data-action="save-default"]');
        await flush();

        expect(confirm).toHaveBeenCalledWith({ text: 'HomeRowsConfirmSaveDefault', confirmText: 'HomeRowsConfirmSaveDefaultButton' });
        expect(writes(requests)).toEqual([]);

        click(container, '[data-action="save-default"]');
        await flush();
        await flush();
        expect(writes(requests).length).toBe(1);
    });

    it('remove default asks first with a destructive button', async () => {
        const { container, requests } = await mount(true);
        vi.mocked(confirm).mockRejectedValueOnce(new Error('Confirm dialog rejected'));

        click(container, '[data-action="remove-default"]');
        await flush();

        expect(confirm).toHaveBeenCalledWith({ text: 'HomeRowsConfirmRemoveDefault', confirmText: 'HomeRowsRemove', primary: 'delete' });
        expect(writes(requests)).toEqual([]);

        click(container, '[data-action="remove-default"]');
        await flush();
        await flush();
        expect(writes(requests).length).toBe(1);
    });

    it('a hidden row shows Hidden', async () => {
        configuration.Rows[1].Enabled = false;
        const { container } = await mount();
        configuration.Rows[1].Enabled = true;

        const items = container.querySelectorAll('.homeRowItem');
        expect(items[0].textContent).not.toContain('HomeRowsHidden');
        expect(items[1].textContent).toContain('HomeRowsHidden');
    });
});

describe('HomeRowsEditor.hasPendingEdits', () => {
    it('hasPendingEdits after a move, false after save', async () => {
        const { container, editor } = await mount();
        expect(editor.hasPendingEdits()).toBe(false);

        click(container, '.homeRowItem [data-action="down"]');
        expect(editor.hasPendingEdits()).toBe(true);

        await expect(editor.saveLayout()).resolves.toBe(true);
        expect(editor.hasPendingEdits()).toBe(false);
    });

    it('opening a row\'s settings is not an edit', async () => {
        // A stored row without its defaulted setting: the panel shows the default, which must not count as a change.
        const stored = configuration.Rows[1].Config;
        configuration.Rows[1].Config = { genre: 'Comedy' };
        const { container, editor } = await mount();
        configuration.Rows[1].Config = stored;

        click(container, '.homeRowItem:nth-of-type(2) [data-action="settings"]');

        expect(editor.hasPendingEdits()).toBe(false);
    });
});
