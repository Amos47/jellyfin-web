import * as userSettings from 'scripts/settings/userSettings';
import focusManager from 'components/focusManager';
// Personal fork: HomeRows Home refreshes in place on the TV/legacy layout
import layoutManager from 'components/layoutManager';
import homeSections from 'components/homesections/homesections';
import { ServerConnections } from 'lib/jellyfin-apiclient';
import { homeRowsEvents } from 'components/homeRows/homeRowsApi';
import { shouldReloadHome } from 'components/homeRows/homeRowsRefresh';
import { haveHomeRowsChanged, isHomeRowsHome } from 'components/homeRows/homeRowsHome';
import Events from 'utils/events';

import 'elements/emby-itemscontainer/emby-itemscontainer';

class HomeTab {
    constructor(view, params) {
        this.view = view;
        this.params = params;
        this.apiClient = ServerConnections.currentApiClient();
        this.sectionsContainer = view.querySelector('.sections');
        view.querySelector('.sections').addEventListener('settingschange', onHomeScreenSettingsChanged.bind(this));
        this.onHomeRowsChanged = onHomeScreenSettingsChanged.bind(this);
        Events.on(homeRowsEvents, 'changed', this.onHomeRowsChanged);
        // Personal fork: a Save, Download or Get elsewhere marks Home stale; it rebuilds when it next shows
        this.needsRebuild = false;
        this.lastShownAt = null;
        this.onNeedsRebuild = () => {
            this.needsRebuild = true;
        };
        Events.on(homeRowsEvents, 'needsRebuild', this.onNeedsRebuild);
    }
    onResume(options) {
        // Personal fork: a layout change while hidden waits for this show (stock read `paused` but never set it)
        this.paused = false;
        // Personal fork: a Home drawn by HomeRows refetches its rows in place after a Save/Download/Get, or after
        // more than 60 s away, keeping scroll and focus. It's drawn again only when its rows changed. Stock Homes
        // resume as before.
        const sectionsContainer = this.sectionsContainer;
        const refreshHomeRows = this.sectionsRendered && sectionsContainer && isHomeRowsHome(sectionsContainer)
            && shouldReloadHome(this.lastShownAt, Date.now(), this.needsRebuild);
        this.needsRebuild = false;
        if (refreshHomeRows) {
            return haveHomeRowsChanged(sectionsContainer, this.apiClient).then(changed => {
                if (this.paused || !this.view) {
                    // Hidden or destroyed while asking: refresh on the next show instead.
                    this.needsRebuild = true;
                    return;
                }
                if (!changed) {
                    return homeSections.resume(sectionsContainer, { ...options, refresh: true });
                }

                this.sectionsRendered = false;
                return this.loadHomeSections({ ...options, autoFocus: options.autoFocus || layoutManager.tv });
            }).catch(err => {
                console.error(err);
            });
        }

        if (this.sectionsRendered) {
            if (sectionsContainer) {
                return homeSections.resume(sectionsContainer, options);
            }

            return Promise.resolve();
        }

        return this.loadHomeSections(options);
    }
    // Personal fork: the stock full load, split out of onResume so a changed HomeRows layout can use it
    loadHomeSections(options) {
        const view = this.view;
        const apiClient = this.apiClient;
        this.destroyHomeSections();
        this.sectionsRendered = true;
        return apiClient.getCurrentUser()
            .then(user => homeSections.loadSections(view.querySelector('.sections'), apiClient, user, userSettings))
            .then(() => {
                if (options.autoFocus) {
                    focusManager.autoFocus(view);
                }
            }).catch(err => {
                console.error(err);
            });
    }
    onPause() {
        // Personal fork: remember that Home is hidden, and since when (for the 60 s reload rule)
        this.paused = true;
        this.lastShownAt = Date.now();
        const sectionsContainer = this.sectionsContainer;

        if (sectionsContainer) {
            homeSections.pause(sectionsContainer);
        }
    }
    destroy() {
        Events.off(homeRowsEvents, 'changed', this.onHomeRowsChanged);
        Events.off(homeRowsEvents, 'needsRebuild', this.onNeedsRebuild);
        this.view = null;
        this.params = null;
        this.apiClient = null;
        this.destroyHomeSections();
        this.sectionsContainer = null;
    }
    destroyHomeSections() {
        const sectionsContainer = this.sectionsContainer;

        if (sectionsContainer) {
            homeSections.destroySections(sectionsContainer);
        }
    }
}

function onHomeScreenSettingsChanged() {
    this.sectionsRendered = false;

    if (!this.paused) {
        this.onResume({
            refresh: true
        });
    }
}

export default HomeTab;
