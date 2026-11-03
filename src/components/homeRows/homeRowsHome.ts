import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import escapeHtml from 'escape-html';
import type { ApiClient } from 'jellyfin-apiclient';

import cardBuilder from 'components/cardbuilder/cardBuilder';
import { getBackdropShape, getPortraitShape, getSquareShape } from 'components/cardbuilder/utils/shape';
import { loadLibraryButtons } from 'components/homesections/sections/libraryButtons';
import globalize from 'lib/globalize';

import { getHomeRowItems, getHomeRowProviders, getHomeRowsConfiguration } from './homeRowsApi';
import type { HomeRowInstance, HomeRowItems, HomeRowPresentation, HomeRowProvider } from './homeRowsTypes';

const NEEDS_CONFIGURATION = 'needs-configuration';

/** Provider names, used only for row titles. Fetched once per server per session. */
const providerCache = new Map<string, Promise<HomeRowProvider[]>>();

interface ItemsContainer extends HTMLElement {
    fetchData?: () => Promise<BaseItemDto[]>;
    getItemsHtml?: (items: BaseItemDto[]) => string;
    parentContainer?: HTMLElement;
    resume?: (options: { refresh: boolean }) => Promise<void>;
}

/** Whether a row takes space on the home screen. Hidden rows show nothing at all. */
export function isRowShown(row: HomeRowInstance, items: HomeRowItems | null): boolean {
    return row.Enabled
        && row.IsAvailable !== false
        && items !== null
        && items.Error !== NEEDS_CONFIGURATION
        && items.Items.length > 0;
}

/** The custom title, else the server's title for the items, else the provider name, else its id. */
export function getHomeRowTitle(row: HomeRowInstance, items: HomeRowItems | null, provider?: HomeRowProvider): string {
    return row.Title?.trim() || items?.Title?.trim() || provider?.Name || row.Provider;
}

/** Card builder options for a row, from the server's presentation hint. Episodes keep their own images. */
export function getRowCardOptions(presentation: HomeRowPresentation, enableOverflow: boolean): Record<string, unknown> {
    const common = {
        showTitle: true,
        showParentTitle: true,
        overlayText: false,
        overlayPlayButton: true,
        showDetailsMenu: true,
        context: 'home',
        lazy: true,
        lines: 2,
        centerText: true,
        allowBottomPadding: !enableOverflow
    };

    switch (presentation.CardShape) {
        case 'Thumb':
            return { ...common, shape: getBackdropShape(enableOverflow), preferThumb: true, inheritThumb: false };
        case 'Square':
            return { ...common, shape: getSquareShape(enableOverflow), preferThumb: false };
        default:
            return { ...common, shape: getPortraitShape(enableOverflow), preferThumb: false };
    }
}

/** One row's first page of items, or null when the request fails for any reason. */
export function fetchRowItems(apiClient: ApiClient, rowId: string): Promise<HomeRowItems | null> {
    return getHomeRowItems(apiClient, rowId, {}).catch(error => {
        console.warn('[HomeRows] could not load row', rowId, error);
        return null;
    });
}

function getProviders(apiClient: ApiClient): Promise<HomeRowProvider[]> {
    const serverId = apiClient.serverId();
    let providers = providerCache.get(serverId);
    if (!providers) {
        providers = getHomeRowProviders(apiClient)
            .then(result => result.Providers)
            .catch(() => {
                providerCache.delete(serverId);
                return [];
            });
        providerCache.set(serverId, providers);
    }
    return providers;
}

function getRowHtml(rowId: string) {
    return `<div class="verticalSection homeRow hide" data-rowid="${escapeHtml(rowId)}">`
        + '<h2 class="sectionTitle sectionTitle-cards padded-left"></h2>'
        + '<div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale" data-centerfocus="true">'
        + '<div is="emby-itemscontainer" class="itemsContainer scrollSlider focuscontainer-x" data-monitor="videoplayback,audioplayback,markplayed"></div>'
        + '</div>'
        + '</div>';
}

function setUpRow(
    rowElem: HTMLElement,
    apiClient: ApiClient,
    row: HomeRowInstance,
    providers: Promise<HomeRowProvider[]>
) {
    const container = rowElem.querySelector<ItemsContainer>('.itemsContainer');
    const titleElem = rowElem.querySelector('.sectionTitle');
    if (!container || !titleElem) return;

    let presentation: HomeRowPresentation | undefined;
    container.parentContainer = rowElem;
    container.fetchData = async () => {
        const [ items, list ] = await Promise.all([ fetchRowItems(apiClient, row.Id), providers ]);
        if (!items || !isRowShown(row, items)) {
            return [];
        }

        presentation = items.Presentation;
        titleElem.textContent = getHomeRowTitle(row, items, list.find(p => p.Id === row.Provider));
        if (presentation.CardShape === 'Button') {
            // Library buttons have their own markup; draw them in place of the items container, and detach the
            // container so its empty result doesn't hide the row again.
            container.parentContainer = undefined;
            loadLibraryButtons(rowElem, items.Items);
            rowElem.classList.remove('hide');
            return [];
        }

        return items.Items;
    };
    container.getItemsHtml = items => cardBuilder.getCardsHtml({
        items,
        ...getRowCardOptions(presentation ?? { CardShape: 'Poster', PreferredImageType: 'Primary' }, true)
    });
}

/** Draws the home screen from the user's HomeRows layout. */
export async function loadHomeRows(elem: HTMLElement, apiClient: ApiClient): Promise<void> {
    const configuration = await getHomeRowsConfiguration(apiClient);
    const rows = configuration.Rows.filter(row => row.Enabled && row.IsAvailable !== false);
    const providers = getProviders(apiClient);

    elem.innerHTML = rows.map(row => getRowHtml(row.Id)).join('')
        + '<div class="padded-left padded-top padded-bottom-page">'
        + `<a is="emby-linkbutton" class="button-link" href="#/mypreferenceshome">${escapeHtml(globalize.translate('HomeRowsEditHomeScreen'))}</a>`
        + '</div>';
    elem.classList.add('homeSectionsContainer');

    const rowElems = elem.querySelectorAll<HTMLElement>('.homeRow');
    rows.forEach((row, i) => {
        setUpRow(rowElems[i], apiClient, row, providers);
    });

    // Same as homesections.js#resume: each items container loads itself, in parallel.
    await Promise.all(Array.from(elem.querySelectorAll<ItemsContainer>('.itemsContainer'))
        .map(container => container.resume?.({ refresh: true })));
}
