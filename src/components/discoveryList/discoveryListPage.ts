import type { ApiClient } from 'jellyfin-apiclient';

import imageLoader from 'components/images/imageLoader';
import { renderListActions } from 'components/itemActions/itemActionButtons';
import layoutManager from 'components/layoutManager';
import listView from 'components/listview/listview';
import 'elements/emby-itemscontainer/emby-itemscontainer';

import { getListPage } from './discoveryListApi';
import type { DiscoveryListPage } from './discoveryListTypes';
import './discoveryList.scss';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    el.className = className;
    if (text != null) el.textContent = text;
    return el;
}

/** The header's backdrop: the list's backdrop film, else its poster film's backdrop, else none. */
function backdropUrl(page: DiscoveryListPage, apiClient: ApiClient): string | null {
    const id = page.BackdropItemId ?? page.PrimaryItemId;
    return id ? apiClient.getScaledImageUrl(id, { type: 'Backdrop', maxWidth: 1920 }) : null;
}

function renderHeader(page: DiscoveryListPage, apiClient: ApiClient): HTMLElement {
    const header = element('div', 'discoveryList-header');
    const url = backdropUrl(page, apiClient);
    if (url) {
        const backdrop = element('div', 'discoveryList-backdrop');
        backdrop.style.backgroundImage = `url("${url}")`;
        header.append(backdrop);
    }
    header.append(element('h1', 'discoveryList-title padded-left padded-right', page.Title ?? ''));
    return header;
}

/** The films as series-style rows (the Season page's list options, without the episode-only ones). */
function renderFilms(page: DiscoveryListPage, listId: string): HTMLElement {
    if (!page.Items.length) {
        return element('div', 'discoveryList-empty padded-left padded-right', 'No items');
    }

    // Parsed from markup, as other pages do, so the items container is upgraded and handles the films' clicks
    const wrapper = document.createElement('div');
    wrapper.innerHTML = '<div is="emby-itemscontainer" class="discoveryList-films vertical-list padded-left padded-right"></div>';
    const films = wrapper.firstElementChild as HTMLElement;
    films.innerHTML = listView.getListViewHtml({
        items: page.Items,
        enableOverview: true,
        imageSize: 'large',
        enablePlayedButton: !layoutManager.mobile,
        infoButton: !layoutManager.mobile,
        enableSideMediaInfo: false,
        highlight: false
    });
    // itemShortcuts opens a film from its data-id element; the list id goes along to the film's page
    for (const el of films.querySelectorAll<HTMLElement>('[data-id]')) {
        el.dataset.listid = listId;
    }
    return films;
}

export type DiscoveryListResult = 'ok' | 'missing' | 'error';

/**
 * Draws a discovery list's page into `view`: header (backdrop and title), overview, the list's actions, then its
 * films. Everything on it comes from the server. 'missing' when the server doesn't know the list, 'error' when the
 * page couldn't be loaded (a short message is drawn instead).
 */
export async function renderDiscoveryListPage(
    view: HTMLElement,
    listId: string,
    serverId: string,
    apiClient: ApiClient
): Promise<DiscoveryListResult> {
    let root = view.querySelector<HTMLElement>('.discoveryList');
    if (!root) {
        root = element('div', 'discoveryList');
        view.append(root);
    }

    let page: DiscoveryListPage | null;
    try {
        page = await getListPage(apiClient, listId);
    } catch (error) {
        console.error('[DiscoveryList] could not load list', listId, error);
        root.innerHTML = '';
        root.append(element('div', 'discoveryList-error padded-left padded-right', 'Couldn\'t load this list'));
        return 'error';
    }
    if (!page) {
        root.innerHTML = '';
        root.append(element('div', 'discoveryList-missing padded-left padded-right', 'This list isn\'t available any more'));
        return 'missing';
    }

    const actions = element('div', 'discoveryList-actions padded-left padded-right focuscontainer-x');
    root.innerHTML = '';
    root.append(renderHeader(page, apiClient));
    if (page.Overview) {
        root.append(element('p', 'discoveryList-overview padded-left padded-right', page.Overview));
    }
    const films = renderFilms(page, listId);
    root.append(actions, films);
    // listView's images are lazy: they load once handed to the image loader
    imageLoader.lazyChildren(films);
    await renderListActions(actions, listId, serverId, apiClient);
    return 'ok';
}

/**
 * The list page's show logic for its controller: the first show draws the page; a restored show (Back from a film)
 * keeps what's drawn, with its scroll position ('kept'), unless the last draw failed, in which case it tries again.
 */
export function createDiscoveryListLoader(view: HTMLElement, listId: string, serverId: string, apiClient: ApiClient) {
    let last: DiscoveryListResult | null = null;
    return {
        async show(isRestored: boolean): Promise<DiscoveryListResult | 'kept'> {
            if (isRestored && last && last !== 'error') return 'kept';
            last = await renderDiscoveryListPage(view, listId, serverId, apiClient);
            return last;
        }
    };
}
