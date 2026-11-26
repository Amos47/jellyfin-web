import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';
import escapeHtml from 'escape-html';
import type { ApiClient } from 'jellyfin-apiclient';

import cardBuilder from 'components/cardbuilder/cardBuilder';
import { getBackdropShape, getPortraitShape, getSquareShape } from 'components/cardbuilder/utils/shape';
import { discoveryListUrl } from 'components/discoveryList/discoveryListUrl';
import { loadLibraryButtons } from 'components/homesections/sections/libraryButtons';
import { loadLibraryTiles } from 'components/homesections/sections/libraryTiles';
import globalize from 'lib/globalize';

import { getHomeRowItems, getHomeRowProviders, getHomeRowsConfiguration } from './homeRowsApi';
import type { HomeRowConfiguration, HomeRowInstance, HomeRowItems, HomeRowPresentation, HomeRowProvider } from './homeRowsTypes';

/** Provider names, used only for row titles. Fetched once per server per session. */
const providerCache = new Map<string, Promise<HomeRowProvider[]>>();

/**
 * What each Home element was last drawn with: its shown row ids, and the footer it drew. Emptying the element (the
 * stock destroySections, or the stock renderer drawing over it) removes the footer, so the record no longer applies.
 */
const drawnHomes = new WeakMap<HTMLElement, { rowIds: string[]; footer: Element }>();

interface ItemsContainer extends HTMLElement {
    fetchData?: () => Promise<BaseItemDto[]>;
    getItemsHtml?: (items: BaseItemDto[]) => string;
    parentContainer?: HTMLElement;
    resume?: (options: { refresh: boolean }) => Promise<void>;
}

/** Whether a row takes space on the home screen, as Sharkfin: not disabled, unavailable, failed, erroring or empty. */
export function isRowShown(row: HomeRowInstance, items: HomeRowItems | null): boolean {
    return row.Enabled
        && row.IsAvailable !== false
        && items !== null
        && !items.Error
        && items.Items.length > 0;
}

/** The custom title, else the server's title for the items, else the provider name, else its id. */
export function getHomeRowTitle(row: HomeRowInstance, items: HomeRowItems | null, provider?: HomeRowProvider): string {
    return row.Title?.trim() || items?.Title?.trim() || provider?.Name || row.Provider;
}

/**
 * Card builder options for a row, from the server's presentation hint, as Sharkfin maps it: Poster is portrait,
 * Square is square, and anything else (Thumb and unknown shapes) is landscape. Episodes keep their own images.
 */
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
        case 'Poster':
            return { ...common, shape: getPortraitShape(enableOverflow), preferThumb: false };
        case 'Square':
            return { ...common, shape: getSquareShape(enableOverflow), preferThumb: false };
        default:
            return { ...common, shape: getBackdropShape(enableOverflow), preferThumb: true, inheritThumb: false };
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

/** A row of the user's libraries, which upstream draws as library tiles rather than media cards. */
function isLibraryList(items: BaseItemDto[]) {
    return items.every(item => item.Type === 'CollectionFolder' || item.Type === 'UserView');
}

function getRowHtml(rowId: string) {
    return `<div class="verticalSection homeRow hide" data-rowid="${escapeHtml(rowId)}">`
        + '<h2 class="sectionTitle sectionTitle-cards padded-left"></h2>'
        + '<div is="emby-scroller" class="padded-top-focusscale padded-bottom-focusscale" data-centerfocus="true">'
        + '<div is="emby-itemscontainer" class="itemsContainer scrollSlider focuscontainer-x" data-monitor="videoplayback,audioplayback,markplayed"></div>'
        + '</div>'
        + '</div>';
}

/**
 * Personal fork: a row the server gives a PageListId has a title that opens its list page, in the stock
 * "section title with chevron" markup. Otherwise the title stays plain text.
 */
function setRowTitle(rowElem: HTMLElement, title: string, listUrl: string | null) {
    const titleElem = rowElem.querySelector('.sectionTitle');
    if (!titleElem) return;

    if (!listUrl) {
        titleElem.textContent = title;
        return;
    }

    const html = '<div class="sectionTitleContainer sectionTitleContainer-cards padded-left">'
        + `<a is="emby-linkbutton" href="${escapeHtml(listUrl)}" class="more button-flat button-flat-mini sectionTitleTextButton">`
        + `<h2 class="sectionTitle sectionTitle-cards">${escapeHtml(title)}</h2>`
        + '<span class="material-icons chevron_right" aria-hidden="true"></span>'
        + '</a></div>';
    const link = rowElem.querySelector('a.sectionTitleTextButton');
    if (link) {
        link.setAttribute('href', listUrl);
        titleElem.textContent = title;
    } else {
        titleElem.outerHTML = html;
    }
}

function setUpRow(
    rowElem: HTMLElement,
    apiClient: ApiClient,
    row: HomeRowInstance,
    providers: Promise<HomeRowProvider[]>
) {
    const container = rowElem.querySelector<ItemsContainer>('.itemsContainer');
    if (!container || !rowElem.querySelector('.sectionTitle')) return;

    let presentation: HomeRowPresentation | undefined;
    container.parentContainer = rowElem;
    container.fetchData = async () => {
        const [ items, list ] = await Promise.all([ fetchRowItems(apiClient, row.Id), providers ]);
        if (!items || !isRowShown(row, items)) {
            return [];
        }

        presentation = items.Presentation;
        setRowTitle(
            rowElem,
            getHomeRowTitle(row, items, list.find(p => p.Id === row.Provider)),
            presentation.PageListId ? discoveryListUrl(presentation.PageListId, apiClient.serverId()) : null
        );
        if (presentation.CardShape === 'Button' || isLibraryList(items.Items)) {
            // Libraries have their own upstream markup (buttons or tiles); draw it in place of the items container,
            // and detach the container so its empty result doesn't hide the row again.
            container.parentContainer = undefined;
            if (presentation.CardShape === 'Button') {
                loadLibraryButtons(rowElem, items.Items);
            } else {
                loadLibraryTiles(rowElem, items.Items, { enableOverflow: true });
            }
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

function getShownRowIds(configuration: HomeRowConfiguration): string[] {
    return configuration.Rows.filter(row => row.Enabled && row.IsAvailable !== false).map(row => row.Id);
}

/** Whether the Home in `elem` was drawn by `loadHomeRows` and is still there. False for the stock renderer. */
export function isHomeRowsHome(elem: HTMLElement): boolean {
    const drawn = drawnHomes.get(elem);
    return drawn !== undefined && elem.contains(drawn.footer);
}

/**
 * Whether the server's expanded layout now shows different rows, or the same rows in another order, than the Home
 * drawn in `elem`. When it does, Home has to be drawn again; otherwise its rows can refresh in place. False when the
 * layout can't be asked, so Home keeps what it shows.
 */
export async function haveHomeRowsChanged(elem: HTMLElement, apiClient: ApiClient): Promise<boolean> {
    const drawn = drawnHomes.get(elem);
    if (!drawn) return true;

    let rowIds: string[];
    try {
        rowIds = getShownRowIds(await getHomeRowsConfiguration(apiClient, { expand: true }));
    } catch (error) {
        console.warn('[HomeRows] could not check the home layout', error);
        return false;
    }

    return rowIds.length !== drawn.rowIds.length || rowIds.some((id, i) => id !== drawn.rowIds[i]);
}

/** Draws the home screen from the user's HomeRows layout, expanded so every picked list is its own row. */
export async function loadHomeRows(elem: HTMLElement, apiClient: ApiClient): Promise<void> {
    const configuration = await getHomeRowsConfiguration(apiClient, { expand: true });
    const rows = configuration.Rows.filter(row => row.Enabled && row.IsAvailable !== false);
    const providers = getProviders(apiClient);

    elem.innerHTML = rows.map(row => getRowHtml(row.Id)).join('')
        + '<div class="padded-left padded-top padded-bottom-page">'
        + `<a is="emby-linkbutton" class="button-link" href="#/mypreferenceshome">${escapeHtml(globalize.translate('HomeRowsEditHomeScreen'))}</a>`
        + '</div>';
    elem.classList.add('homeSectionsContainer');
    const footer = elem.lastElementChild;
    if (footer) {
        drawnHomes.set(elem, { rowIds: rows.map(row => row.Id), footer });
    }

    const rowElems = elem.querySelectorAll<HTMLElement>('.homeRow');
    rows.forEach((row, i) => {
        setUpRow(rowElems[i], apiClient, row, providers);
    });

    // Same as homesections.js: wait a tick so the polyfilled custom elements are upgraded and have resume(), then
    // let each items container load itself, in parallel.
    await new Promise(resolve => setTimeout(resolve, 0));
    await Promise.all(Array.from(elem.querySelectorAll<ItemsContainer>('.itemsContainer'))
        .map(container => {
            if (!container.resume) {
                console.error('[HomeRows] items container was not upgraded; row will not load');
                return Promise.resolve();
            }
            return container.resume({ refresh: true });
        }));
}
