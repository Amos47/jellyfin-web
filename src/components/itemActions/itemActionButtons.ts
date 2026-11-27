import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import type { ApiClient } from 'jellyfin-apiclient';

import confirm from 'components/confirm/confirm';
import { playbackManager } from 'components/playback/playbackmanager';
import { getListActionQueue, getListActions } from 'components/discoveryList/discoveryListApi';
import { getFullSeasons } from 'components/showSeasons/showSeasonsApi';
import { getSeriesConfirmation } from 'components/showSeasons/seasonDisplay';
import toast from 'components/toast/toast';
import { homeRowsEvents } from 'components/homeRows/homeRowsApi';
import Events from 'utils/events';
import 'elements/emby-button/emby-button';

import { getActionQueue, loadItemActions, runItemAction } from './itemActionsApi';
import type { ItemAction } from './itemActionsTypes';
import './itemActions.scss';

export interface ActionButtonModel {
    icon: string;
    label: string;
    disabled: boolean;
    active: boolean;
}

export interface ItemActionsHandle {
    reload: () => Promise<void>;
}

const TRAILER_ACTION_ID = 'watch-trailer';

/** The newest render per container; an answer from an older one is dropped. */
const renderTokens = new WeakMap<HTMLElement, number>();

function iconFor(action: ItemAction): string {
    switch (action.Icon) {
        case 'bookmark':
            return action.State === 'on' ? 'bookmark' : 'bookmark_border';
        case 'download':
            switch (action.State) {
                case 'requested': return 'schedule';
                case 'downloading': return 'downloading';
                default: return 'cloud_download';
            }
        case 'trailer':
            return 'theaters';
        default:
            return action.Kind === 'play-queue' ? 'play_arrow' : 'touch_app';
    }
}

export function actionButtonModel(action: ItemAction): ActionButtonModel {
    return {
        icon: iconFor(action),
        label: action.Label,
        disabled: action.Enabled === false,
        active: action.Kind === 'toggle' && action.State === 'on'
    };
}

function createButton(action: ItemAction): HTMLButtonElement {
    const model = actionButtonModel(action);
    const button = document.createElement('button');
    button.setAttribute('is', 'emby-button');
    button.type = 'button';
    button.className = 'button-flat detailButton itemActionButton';
    button.title = model.label;
    button.disabled = model.disabled;
    button.dataset.actionId = action.Id;
    button.classList.toggle('itemActionButton-active', model.active);

    const content = document.createElement('div');
    content.className = 'detailButton-content';
    const icon = document.createElement('span');
    icon.className = `material-icons detailButton-icon ${model.icon}`;
    icon.setAttribute('aria-hidden', 'true');
    const caption = document.createElement('span');
    caption.className = 'detailButton-text';
    caption.textContent = model.label;
    content.append(icon, caption);
    button.append(content);
    return button;
}

function failureMessage(action: ItemAction, error: unknown): string {
    const label = action.Label.toLowerCase();
    if (error instanceof Response) {
        return `Couldn't ${label}: the server answered ${error.status}. Try again later.`;
    }
    const message = error instanceof Error ? error.message : String(error);
    return `Couldn't ${label}: ${message}`;
}

/** A discovery film or show (virtual) the server offers no trailer for: the page says it isn't in the library. */
export function isNotInLibrary(item: BaseItemDto, actions: ItemAction[]): boolean {
    return item.LocationType === 'Virtual'
        && (item.Type === 'Movie' || item.Type === 'Series')
        && !actions.some(a => a.Id === TRAILER_ACTION_ID);
}

/**
 * Drives the "Not in your library" line. Each `begin` hides the line and returns an `onLoaded` for that page's
 * render; a callback from an older render, or from a failed load (the answer is unknown), changes nothing.
 */
export function createNotInLibraryLine(element: Element | null) {
    let current = 0;
    return {
        begin(item: BaseItemDto) {
            const mine = ++current;
            element?.classList.add('hide');
            return (actions: ItemAction[], status: { failed: boolean }) => {
                if (mine !== current || status.failed) return;
                element?.classList.toggle('hide', !isNotInLibrary(item, actions));
            };
        }
    };
}

/** Renders the server's action buttons for an item into `container`. Stock servers answer 404, so nothing is drawn. */
export async function renderItemActions(
    container: HTMLElement,
    item: BaseItemDto,
    apiClient: ApiClient,
    hooks: { onChanged?: () => void; listId?: string; onLoaded?: (actions: ItemAction[], status: { failed: boolean }) => void; onSettled?: () => void } = {}
): Promise<ItemActionsHandle> {
    const itemId = item.Id as string;

    const stockTrailer = container.closest('.mainDetailButtons')?.querySelector('.btnPlayTrailer');

    // Personal fork: a reload of the same item keeps its buttons until the answer (no flicker); another item starts clean
    const sameItem = container.dataset.itemId === itemId;
    container.dataset.itemId = itemId;
    const token = (renderTokens.get(container) ?? 0) + 1;
    renderTokens.set(container, token);
    if (!sameItem) {
        container.innerHTML = '';
        // Hold the stock trailer button hidden until the actions answer, so it doesn't flash
        stockTrailer?.classList.add('hide');
    }

    const settleStockTrailer = (actions: ItemAction[]) => {
        if (actions.some(a => a.Id === TRAILER_ACTION_ID)) {
            stockTrailer?.classList.add('hide');
        } else if (hooks.onSettled) {
            // No server trailer (or a stock server, or a failed call): the page's stock logic decides
            hooks.onSettled();
        } else {
            stockTrailer?.classList.remove('hide');
        }
    };

    const attach = (action: ItemAction, button: HTMLButtonElement) => {
        button.addEventListener('click', () => {
            if (button.disabled) return;
            button.disabled = true;
            void handleClick(action, button);
        });
    };

    const place = (action: ItemAction, replacing?: HTMLButtonElement) => {
        const button = createButton(action);
        attach(action, button);
        if (replacing) {
            replacing.replaceWith(button);
        } else {
            container.append(button);
        }
    };

    const reload = async () => {
        const { actions, failed } = await loadItemActions(apiClient, itemId);
        if (renderTokens.get(container) !== token) return;
        container.innerHTML = '';
        for (const action of actions) place(action);
        settleStockTrailer(actions);
        hooks.onLoaded?.(actions, { failed });
    };

    const handleClick = async (action: ItemAction, button: HTMLButtonElement) => {
        try {
            if (action.Kind === 'play-queue') {
                const ids = await getActionQueue(apiClient, itemId, action.Id, hooks.listId);
                await playbackManager.play({ ids, serverId: item.ServerId });
                button.disabled = actionButtonModel(action).disabled;
                return;
            }

            if (action.Id === 'download' && item.Type === 'Series') {
                const show = await getFullSeasons(apiClient, itemId);
                try {
                    await confirm({ text: show ? getSeriesConfirmation(show) : 'Get the whole series?', confirmText: 'Get series' });
                } catch {
                    button.disabled = actionButtonModel(action).disabled;
                    return;
                }
            }

            const answered = await runItemAction(apiClient, itemId, action.Id);
            place(answered, button);
            // Personal fork: Home rebuilds its rows the next time it shows
            Events.trigger(homeRowsEvents, 'needsRebuild');
            hooks.onChanged?.();
        } catch (error) {
            toast(failureMessage(action, error));
            await reload();
        }
    };

    await reload();
    return { reload };
}

/**
 * Renders a discovery list's actions into `container`: the first play-queue action as the wide primary button
 * (Sharkfin's Play spot), the rest as detail buttons. Only play-queue actions run on a list; others are drawn disabled.
 * Stock servers answer 404, so nothing is drawn.
 */
export async function renderListActions(
    container: HTMLElement,
    listId: string,
    serverId: string,
    apiClient: ApiClient
): Promise<void> {
    const actions = await getListActions(apiClient, listId);
    const primary = actions.find(a => a.Kind === 'play-queue');
    container.innerHTML = '';

    for (const action of actions) {
        const button = createButton(action);
        if (action === primary) {
            button.classList.replace('button-flat', 'raised');
            button.classList.add('button-submit', 'itemActionButton-primary');
        }
        if (action.Kind !== 'play-queue') {
            button.disabled = true;
        } else {
            button.addEventListener('click', () => {
                if (button.disabled) return;
                button.disabled = true;
                void (async () => {
                    try {
                        const ids = await getListActionQueue(apiClient, listId, action.Id);
                        await playbackManager.play({ ids, serverId });
                    } catch (error) {
                        toast(failureMessage(action, error));
                    } finally {
                        button.disabled = actionButtonModel(action).disabled;
                    }
                })();
            });
        }
        container.append(button);
    }
}
