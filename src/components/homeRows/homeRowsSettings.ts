import type { UserDto } from '@jellyfin/sdk/lib/generated-client/models/user-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import { history } from 'RootAppRouter';

import { isHomeRowsSupported } from './homeRowsApi';
import { HomeRowsEditor } from './homeRowsEditor';
import { installLeaveGuard, type LeaveGuardRouter } from './homeRowsLeaveGuard';

const SELECTS = '.homeSectionSelects';
const EDITOR = '.homeRowsEditorContainer';

/**
 * Whether Settings → Home should show the rows editor. HomeRows only edits the signed-in user, so an admin editing
 * someone else's settings keeps the legacy section dropdowns.
 */
export async function shouldUseRowsEditor(apiClient: ApiClient, editedUserId: string | null | undefined): Promise<boolean> {
    if (!editedUserId || editedUserId !== apiClient.getCurrentUserId()) {
        return false;
    }

    return isHomeRowsSupported(apiClient);
}

/** Replaces the section dropdowns with the rows editor when it applies. Returns null and changes nothing otherwise. */
export async function mountRowsEditor(
    context: HTMLElement,
    apiClient: ApiClient,
    user: Pick<UserDto, 'Id' | 'Policy'>
): Promise<HomeRowsEditor | null> {
    const selects = context.querySelector(SELECTS);
    const container = context.querySelector<HTMLElement>(EDITOR);
    if (!selects || !container || !(await shouldUseRowsEditor(apiClient, user.Id))) {
        return null;
    }

    // Load before swapping, so a failed load leaves the legacy dropdowns in charge.
    const editor = new HomeRowsEditor(container, apiClient, user.Policy?.IsAdministrator === true);
    try {
        await editor.load();
    } catch (error) {
        editor.destroy();
        throw error;
    }

    selects.classList.add('hide');
    container.classList.remove('hide');
    return editor;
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
