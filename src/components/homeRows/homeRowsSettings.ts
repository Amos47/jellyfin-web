import escapeHtml from 'escape-html';
import type { UserDto } from '@jellyfin/sdk/lib/generated-client/models/user-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import globalize from 'lib/globalize';
import { history } from 'RootAppRouter';

import 'elements/emby-button/emby-button';

import { getHomeRowsSupport } from './homeRowsApi';
import { HomeRowsEditor } from './homeRowsEditor';
import { installLeaveGuard, type LeaveGuardRouter } from './homeRowsLeaveGuard';

const SELECTS = '.homeSectionSelects';
const EDITOR = '.homeRowsEditorContainer';

/**
 * Replaces the section dropdowns with the rows editor when it applies. HomeRows only edits the signed-in user, so an
 * admin editing someone else's settings keeps the dropdowns. Returns null and shows the dropdowns when it doesn't.
 * When the server has HomeRows, or can't be told, but the rows can't be loaded, the dropdowns are replaced by a
 * failure message with Retry and this also returns null.
 */
export async function mountRowsEditor(
    context: HTMLElement,
    apiClient: ApiClient,
    user: Pick<UserDto, 'Id' | 'Policy'>
): Promise<HomeRowsEditor | null> {
    const selects = context.querySelector(SELECTS);
    const container = context.querySelector<HTMLElement>(EDITOR);
    if (!selects || !container) {
        return null;
    }
    if (!user.Id || user.Id !== apiClient.getCurrentUserId()) {
        showLegacySelects(container, selects);
        return null;
    }

    const support = await getHomeRowsSupport(apiClient);
    if (support === 'unsupported') {
        // A Retry, or a remount, may find a stock server after a failure was shown: bring the dropdowns back.
        showLegacySelects(container, selects);
        return null;
    }

    const retry = () => remountRowsEditor(context, apiClient, user);
    if (support === 'unknown') {
        showLoadFailure(container, selects, retry);
        return null;
    }

    const editor = new HomeRowsEditor(container, apiClient, user.Policy?.IsAdministrator === true);
    try {
        await editor.load();
    } catch (error) {
        // The server supports HomeRows, so the legacy dropdowns would edit the wrong thing: say it failed instead.
        console.error('[HomeRows] could not load the rows editor', error);
        editor.destroy();
        showLoadFailure(container, selects, retry);
        return null;
    }

    selects.classList.add('hide');
    container.classList.remove('hide');
    return editor;
}

/** The legacy section dropdowns, with no editor or failure message over them. */
function showLegacySelects(container: HTMLElement, selects: Element) {
    selects.classList.remove('hide');
    container.classList.add('hide');
    container.innerHTML = '';
}

function showLoadFailure(container: HTMLElement, selects: Element, retry: () => Promise<void>) {
    selects.classList.add('hide');
    container.classList.remove('hide');
    container.innerHTML = '<div class="verticalSection verticalSection-extrabottompadding homeRowsEditor">'
        + `<div class="fieldDescription homeRowsLoadFailed">${escapeHtml(globalize.translate('HomeRowsLoadFailed'))}</div>`
        + '<button type="button" is="emby-button" class="raised button-alt block" data-action="retry">'
        + `<span>${escapeHtml(globalize.translate('HomeRowsRetry'))}</span></button>`
        + '</div>';
    const button = container.querySelector<HTMLButtonElement>('[data-action="retry"]');
    button?.addEventListener('click', () => {
        // One remount at a time: a second one would leak the first one's editor and leave guard.
        if (button.disabled) return;
        button.disabled = true;
        void retry().finally(() => {
            button.disabled = false;
        });
    });
}

/** True when the rows editor owns the home layout, so the page's Save must not write the legacy home sections. */
export function getHomeSectionSaveGuard(context: HTMLElement): boolean {
    return context.querySelector(SELECTS)?.classList.contains('hide') === true;
}

const editors = new WeakMap<HTMLElement, { editor: HomeRowsEditor; uninstallGuard: () => void }>();

/** The data router behind the app's history (`RouterHistory` keeps it in `_router`). */
function getRouter(): LeaveGuardRouter {
    return (history as unknown as { _router: LeaveGuardRouter })._router;
}

/** Mounts the rows editor for a Settings → Home page, destroying the page's previous editor first. */
export async function remountRowsEditor(context: HTMLElement, apiClient: ApiClient, user: Pick<UserDto, 'Id' | 'Policy'>) {
    destroyRowsEditor(context);
    try {
        const editor = await mountRowsEditor(context, apiClient, user);
        if (editor) {
            const uninstallGuard = installLeaveGuard({
                isDirty: () => editor.hasPendingEdits(),
                save: () => editor.saveLayout(),
                discard: () => {
                    editor.load().catch(error => console.error('[HomeRows] could not reload the rows editor', error));
                },
                router: getRouter(),
                pagePath: history.location.pathname,
                getPath: () => history.location.pathname
            });
            editors.set(context, { editor, uninstallGuard });
        }
    } catch (error) {
        console.error('[HomeRows] could not load the rows editor', error);
    }
}

/** Destroys the page's rows editor, if any. */
export function destroyRowsEditor(context: HTMLElement | null | undefined) {
    if (!context) return;
    const mounted = editors.get(context);
    mounted?.uninstallGuard();
    mounted?.editor.destroy();
    editors.delete(context);
}
