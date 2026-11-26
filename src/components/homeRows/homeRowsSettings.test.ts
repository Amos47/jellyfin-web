import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserPolicy } from '@jellyfin/sdk/lib/generated-client/models/user-policy';
import type { ApiClient } from 'jellyfin-apiclient';

import { destroyRowsEditor, getHomeSectionSaveGuard, mountRowsEditor, remountRowsEditor, shouldUseRowsEditor } from './homeRowsSettings';

vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('elements/emby-button/emby-button', () => ({}));

const mocks = vi.hoisted(() => ({
    isHomeRowsSupported: vi.fn(),
    load: vi.fn(),
    destroy: vi.fn(),
    uninstallGuard: vi.fn()
}));

vi.mock('./homeRowsApi', () => ({ isHomeRowsSupported: mocks.isHomeRowsSupported }));
vi.mock('RootAppRouter', () => ({ history: { _router: {}, location: { pathname: '/mypreferenceshome' } } }));
vi.mock('./homeRowsLeaveGuard', () => ({ installLeaveGuard: () => mocks.uninstallGuard }));
vi.mock('./homeRowsEditor', () => ({
    HomeRowsEditor: class {
        load = mocks.load;
        destroy = mocks.destroy;
    }
}));

const apiClient = { getCurrentUserId: () => 'me' } as unknown as ApiClient;

function page() {
    const context = document.createElement('div');
    context.innerHTML = '<div class="homeSectionSelects"></div><div class="homeRowsEditorContainer hide"></div>';
    return context;
}

describe('homeRowsSettings', () => {
    beforeEach(() => {
        mocks.load.mockResolvedValue(undefined);
    });

    describe('shouldUseRowsEditor', () => {
        it('is false for another user without asking the server', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);

            await expect(shouldUseRowsEditor(apiClient, 'someone-else')).resolves.toBe(false);
            expect(mocks.isHomeRowsSupported).not.toHaveBeenCalled();
        });

        it('is false on a server without HomeRows', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(false);

            await expect(shouldUseRowsEditor(apiClient, 'me')).resolves.toBe(false);
        });

        it('is true for the signed-in user on a supported server', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);

            await expect(shouldUseRowsEditor(apiClient, 'me')).resolves.toBe(true);
        });
    });

    describe('mountRowsEditor', () => {
        it('swaps the section dropdowns for the editor on a supported server', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);
            const context = page();

            const editor = await mountRowsEditor(context, apiClient, { Id: 'me', Policy: { IsAdministrator: false } as UserPolicy });

            expect(editor).not.toBeNull();
            expect(context.querySelector('.homeSectionSelects')?.classList.contains('hide')).toBe(true);
            expect(context.querySelector('.homeRowsEditorContainer')?.classList.contains('hide')).toBe(false);
            expect(getHomeSectionSaveGuard(context)).toBe(true);
        });

        it('leaves the page alone on a stock server', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(false);
            const context = page();

            await expect(mountRowsEditor(context, apiClient, { Id: 'me' })).resolves.toBeNull();
            expect(context.querySelector('.homeSectionSelects')?.classList.contains('hide')).toBe(false);
            expect(context.querySelector('.homeRowsEditorContainer')?.classList.contains('hide')).toBe(true);
            expect(getHomeSectionSaveGuard(context)).toBe(false);
        });

        it('leaves the page alone when editing another user', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);
            const context = page();

            await expect(mountRowsEditor(context, apiClient, { Id: 'someone-else' })).resolves.toBeNull();
            expect(getHomeSectionSaveGuard(context)).toBe(false);
        });
    });

    describe('a failed load on a supported server', () => {
        it('a failed load shows Retry and Retry loads', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);
            mocks.load.mockRejectedValueOnce(new Error('boom'));
            const context = page();
            const user = { Id: 'me' };
            vi.spyOn(console, 'error').mockImplementation(() => undefined);

            await remountRowsEditor(context, apiClient, user);

            const container = context.querySelector('.homeRowsEditorContainer')!;
            expect(container.classList.contains('hide')).toBe(false);
            expect(context.querySelector('.homeSectionSelects')?.classList.contains('hide')).toBe(true);
            expect(container.textContent).toContain('HomeRowsLoadFailed');
            expect(getHomeSectionSaveGuard(context)).toBe(true);

            container.querySelector<HTMLElement>('[data-action="retry"]')?.click();
            await new Promise(resolve => setTimeout(resolve, 0));

            expect(mocks.load).toHaveBeenCalledTimes(2);
        });

        it('a server without HomeRows keeps the legacy settings', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(false);
            const context = page();

            await remountRowsEditor(context, apiClient, { Id: 'me' });

            expect(context.querySelector('.homeSectionSelects')?.classList.contains('hide')).toBe(false);
            expect(context.querySelector('.homeRowsEditorContainer')?.classList.contains('hide')).toBe(true);
            expect(context.querySelector('[data-action="retry"]')).toBeNull();
        });
    });

    describe('remountRowsEditor', () => {
        it('destroys the previous editor of the page before mounting again', async () => {
            mocks.isHomeRowsSupported.mockResolvedValue(true);
            const context = page();
            const user = { Id: 'me' };

            await remountRowsEditor(context, apiClient, user);
            await remountRowsEditor(context, apiClient, user);
            expect(mocks.destroy).toHaveBeenCalledTimes(1);

            destroyRowsEditor(context);
            expect(mocks.destroy).toHaveBeenCalledTimes(2);
            expect(mocks.uninstallGuard).toHaveBeenCalledTimes(2);
        });
    });
});
