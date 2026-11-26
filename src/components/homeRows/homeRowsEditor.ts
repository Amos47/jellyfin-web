import escapeHtml from 'escape-html';
import type { ApiClient } from 'jellyfin-apiclient';

import confirm from 'components/confirm/confirm';
import loading from 'components/loading/loading';
import toast from 'components/toast/toast';
import globalize from 'lib/globalize';
import Events from 'utils/events';

import {
    getHomeRowProviders,
    getHomeRowsConfiguration,
    homeRowsEvents,
    removeHomeRowsDefault,
    resetHomeRowsConfiguration,
    saveHomeRowsConfiguration,
    saveHomeRowsDefault
} from './homeRowsApi';
import {
    addRow,
    type EditorRow,
    mapSaveErrors,
    MAX_ROWS,
    moveRow,
    removeRow,
    toEditorRows,
    toInstances
} from './homeRowsEditorState';
import { readRowSettings, renderRowSettingsHtml, showRowSettingErrors } from './homeRowsForm';
import { getEditorRowLabel, getEffectiveValue, getHomeRowFields, validateHomeRowConfig } from './homeRowsSchema';
import type { HomeRowLayoutSource, HomeRowProvider, HomeRowSaveErrors } from './homeRowsTypes';

import 'elements/emby-button/emby-button';
import 'elements/emby-button/paper-icon-button-light';
import 'elements/emby-checkbox/emby-checkbox';
import 'elements/emby-input/emby-input';
import 'elements/emby-select/emby-select';

const SOURCE_LABELS: Record<HomeRowLayoutSource, string> = {
    User: 'HomeRowsSourceUser',
    AdminDefault: 'HomeRowsSourceDefault',
    UpstreamSections: 'HomeRowsSourceUpstream',
    StandardDefault: 'HomeRowsSourceStandard'
};

function t(key: string) {
    return escapeHtml(globalize.translate(key));
}

function iconButton(action: string, icon: string, titleKey: string, disabled = false) {
    return `<button type="button" is="paper-icon-button-light" data-action="${action}" title="${t(titleKey)}"${disabled ? ' disabled' : ''}>`
        + `<span class="material-icons ${icon}" aria-hidden="true"></span></button>`;
}

function textButton(action: string, labelKey: string) {
    return `<button type="button" is="emby-button" class="raised button-alt block" data-action="${action}"><span>${t(labelKey)}</span></button>`;
}

/** The Settings → Home rows editor. Edits only the signed-in user's layout (and, for admins, the household default). */
export class HomeRowsEditor {
    private container: HTMLElement | null;
    private readonly apiClient: ApiClient;
    private readonly isAdmin: boolean;
    private rows: EditorRow[] = [];
    private providers: HomeRowProvider[] = [];
    private source: HomeRowLayoutSource = 'StandardDefault';
    /** The rows as last loaded from the server, to tell whether there are unsaved edits. */
    private savedRows = '[]';
    private readonly openPanels = new Set<string>();
    private readonly onClick = (e: Event) => {
        this.handleClick(e).catch((error: unknown) => {
            console.error('[HomeRows] editor action failed', error);
            toast(globalize.translate('HomeRowsActionFailed'));
        });
    };
    private readonly onChange = (e: Event) => this.handleChange(e);
    private readonly onKeyDown = (e: KeyboardEvent) => {
        // Enter in a text or number field would submit the surrounding page form; buttons must keep Enter.
        if (e.key === 'Enter' && (e.target as HTMLElement).matches('input:not([type="checkbox"]):not([type="radio"])')) {
            e.preventDefault();
        }
    };

    constructor(container: HTMLElement, apiClient: ApiClient, isAdmin: boolean) {
        this.container = container;
        this.apiClient = apiClient;
        this.isAdmin = isAdmin;
        container.addEventListener('click', this.onClick);
        container.addEventListener('change', this.onChange);
        container.addEventListener('keydown', this.onKeyDown);
    }

    /** Fetches the layout and the row types, then draws the editor. */
    async load(): Promise<void> {
        const [ configuration, providers ] = await Promise.all([
            getHomeRowsConfiguration(this.apiClient),
            getHomeRowProviders(this.apiClient)
        ]);
        this.providers = providers.Providers;
        this.source = configuration.Source;
        this.rows = toEditorRows(configuration.Rows);
        this.savedRows = this.snapshot();
        this.openPanels.clear();
        this.render();
    }

    /** Whether the rows differ from the saved layout, including values typed into open settings panels. */
    hasPendingEdits(): boolean {
        if (!this.container) return false;
        this.capturePanels();
        return this.snapshot() !== this.savedRows;
    }

    /** Saves the user's layout, as the Save button does. Resolves true when it was saved. */
    saveLayout(): Promise<boolean> {
        return this.save(rows => saveHomeRowsConfiguration(this.apiClient, rows), 'HomeRowsSaved');
    }

    /**
     * The rows as a comparable string. Settings are compared by their effective values, so a settings panel that shows
     * and writes back a default doesn't count as an edit.
     */
    private snapshot(): string {
        return JSON.stringify(toInstances(this.rows).map(row => {
            const provider = this.provider(row.Provider);
            const config: Record<string, unknown> = { ...row.Config };
            for (const field of provider ? getHomeRowFields(provider) : []) {
                const value = getEffectiveValue(field, row.Config ?? {});
                config[field.key] = field.kind === 'boolean' ? value === true : value;
            }
            const sorted = Object.fromEntries(Object.entries(config)
                .filter(([ , value ]) => value !== undefined && value !== null && value !== '')
                .sort(([ a ], [ b ]) => a.localeCompare(b)));
            return { ...row, Title: row.Title || null, Config: sorted };
        }));
    }

    destroy() {
        this.container?.removeEventListener('click', this.onClick);
        this.container?.removeEventListener('change', this.onChange);
        this.container?.removeEventListener('keydown', this.onKeyDown);
        this.container = null;
    }

    private provider(id: string) {
        return this.providers.find(p => p.Id === id);
    }

    private rowHtml(editorRow: EditorRow, index: number) {
        const { key, row } = editorRow;
        const provider = row.IsAvailable === false ? undefined : this.provider(row.Provider);
        const fields = provider ? getHomeRowFields(provider) : [];
        const badges: string[] = [];
        if (!provider) {
            badges.push(t('HomeRowsUnavailable'));
        } else if (Object.keys(validateHomeRowConfig(fields, row.Config ?? {})).length) {
            badges.push(t('HomeRowsNeedsSettings'));
        }
        if (row.Enabled === false) {
            badges.push(t('HomeRowsHidden'));
        }
        const badge = badges.join(' · ');

        const open = provider && this.openPanels.has(key);
        return `<div class="homeRowItem" data-key="${key}">`
            + '<div class="listItem listItem-border">'
            + '<label class="checkboxContainer homeRowEnabled" style="margin:0 .5em 0 0">'
            + `<input type="checkbox" is="emby-checkbox" data-action="enabled" title="${t('HomeRowsEnabled')}"${row.Enabled ? ' checked' : ''} /><span></span></label>`
            + '<div class="listItemBody">'
            + `<div class="listItemBodyText homeRowLabel">${escapeHtml(getEditorRowLabel(row, provider))}</div>`
            + (badge ? `<div class="listItemBodyText secondary">${badge}</div>` : '')
            + '</div>'
            + iconButton('up', 'keyboard_arrow_up', 'HomeRowsMoveUp', index === 0)
            + iconButton('down', 'keyboard_arrow_down', 'HomeRowsMoveDown', index === this.rows.length - 1)
            + (provider ? iconButton('settings', 'settings', 'HomeRowsSettings') : '')
            + iconButton('remove', 'delete', 'HomeRowsRemove')
            + '</div>'
            + `<div class="homeRowPanel padded-left padded-right${open ? '' : ' hide'}" data-panel-for="${key}">`
            + (open ? renderRowSettingsHtml(key, fields, row) : '')
            + '</div>'
            + '</div>';
    }

    private render() {
        const container = this.container;
        if (!container) return;

        const options = this.providers.map(p => `<option value="${escapeHtml(p.Id)}">${escapeHtml(p.Name)}</option>`).join('');
        const full = this.rows.length >= MAX_ROWS;
        container.innerHTML = '<div class="verticalSection verticalSection-extrabottompadding homeRowsEditor">'
            + `<h2 class="sectionTitle">${t('HomeRowsHeader')}</h2>`
            + `<div class="fieldDescription homeRowsSource">${t(SOURCE_LABELS[this.source] ?? 'HomeRowsSourceStandard')}</div>`
            + '<div class="fieldDescription homeRowError homeRowsGlobalError hide"></div>'
            + `<div class="paperList homeRowsList">${this.rows.map((r, i) => this.rowHtml(r, i)).join('')}</div>`
            + '<div class="selectContainer" style="margin-top:1.5em">'
            + `<select is="emby-select" class="homeRowsAddSelect" label="${t('HomeRowsAddLabel')}">${options}</select>`
            + '<div class="fieldDescription homeRowsAddDescription"></div>'
            + '</div>'
            + `<button type="button" is="emby-button" class="raised button-alt block" data-action="add"${full ? ' disabled' : ''}><span>${t('HomeRowsAdd')}</span></button>`
            + (full ? `<div class="fieldDescription">${t('HomeRowsMaxRows')}</div>` : '')
            + '<div style="margin-top:1.5em">'
            + `<button type="button" is="emby-button" class="raised button-submit block" data-action="save"><span>${t('HomeRowsSave')}</span></button>`
            + textButton('reset', 'HomeRowsReset')
            + (this.isAdmin ? textButton('save-default', 'HomeRowsSaveDefault') + textButton('remove-default', 'HomeRowsRemoveDefault') : '')
            + '</div>'
            + '</div>';
        this.updateAddDescription();
    }

    private updateAddDescription() {
        const select = this.container?.querySelector<HTMLSelectElement>('.homeRowsAddSelect');
        const description = this.container?.querySelector('.homeRowsAddDescription');
        if (select && description) {
            description.textContent = this.provider(select.value)?.Description ?? '';
        }
    }

    /** Copies values from open settings panels into the rows, so a re-render keeps unsaved edits. */
    private capturePanels() {
        const container = this.container;
        if (!container) return;

        for (const editorRow of this.rows) {
            const provider = this.provider(editorRow.row.Provider);
            if (!provider || !this.openPanels.has(editorRow.key)) continue;
            const panel = container.querySelector(`[data-panel-for="${editorRow.key}"]`);
            if (!panel) continue;
            const { title, config } = readRowSettings(panel, editorRow.key, getHomeRowFields(provider));
            editorRow.row = { ...editorRow.row, Title: title, Config: config };
        }
    }

    private update(rows: EditorRow[]) {
        this.capturePanels();
        this.rows = rows;
        this.render();
    }

    private handleChange(e: Event) {
        const target = e.target as HTMLElement;
        if (target.matches('.homeRowsAddSelect')) {
            this.updateAddDescription();
            return;
        }

        if (target.matches('[data-action="enabled"]')) {
            const key = target.closest<HTMLElement>('.homeRowItem')?.dataset.key;
            const editorRow = this.rows.find(r => r.key === key);
            if (editorRow) {
                editorRow.row = { ...editorRow.row, Enabled: (target as HTMLInputElement).checked };
            }
        }
    }

    private async handleClick(e: Event) {
        const button = (e.target as HTMLElement).closest<HTMLElement>('button[data-action]');
        if (!button || button.hasAttribute('disabled')) return;

        const key = button.closest<HTMLElement>('.homeRowItem')?.dataset.key ?? '';
        switch (button.dataset.action) {
            case 'up':
                this.update(moveRow(this.rows, key, -1));
                break;
            case 'down':
                this.update(moveRow(this.rows, key, 1));
                break;
            case 'remove':
                this.openPanels.delete(key);
                this.update(removeRow(this.rows, key));
                break;
            case 'settings':
                this.capturePanels();
                if (this.openPanels.has(key)) {
                    this.openPanels.delete(key);
                } else {
                    this.openPanels.add(key);
                }
                this.render();
                break;
            case 'add':
                this.addSelectedProvider();
                break;
            case 'save':
                await this.saveLayout();
                break;
            case 'reset':
                if (!await this.ask('HomeRowsConfirmReset', 'HomeRowsConfirmResetButton', true)) break;
                await this.run(() => resetHomeRowsConfiguration(this.apiClient), null);
                break;
            case 'save-default':
                if (!await this.ask('HomeRowsConfirmSaveDefault', 'HomeRowsConfirmSaveDefaultButton')) break;
                await this.save(rows => saveHomeRowsDefault(this.apiClient, rows), 'HomeRowsDefaultSaved');
                break;
            case 'remove-default':
                if (!await this.ask('HomeRowsConfirmRemoveDefault', 'HomeRowsRemove', true)) break;
                await this.run(() => removeHomeRowsDefault(this.apiClient), 'HomeRowsDefaultRemoved');
                break;
            default:
                break;
        }
    }

    /** Asks the user to confirm; false when they cancel. A destructive confirm styles its button as delete (Sharkfin). */
    private async ask(textKey: string, confirmKey: string, destructive = false): Promise<boolean> {
        try {
            await confirm({
                text: globalize.translate(textKey),
                confirmText: globalize.translate(confirmKey),
                ...(destructive && { primary: 'delete' })
            });
            return true;
        } catch {
            return false;
        }
    }

    private addSelectedProvider() {
        const id = this.container?.querySelector<HTMLSelectElement>('.homeRowsAddSelect')?.value;
        const provider = id ? this.provider(id) : undefined;
        if (!provider) return;

        const rows = addRow(this.rows, provider);
        if (rows !== this.rows) {
            this.openPanels.add(rows[rows.length - 1].key);
        }
        this.update(rows);
    }

    /** Client checks for every row; opens and marks the rows with problems. True when everything is valid. */
    private validate(): boolean {
        const problems = new Map<string, Record<string, string>>();
        for (const { key, row } of this.rows) {
            const provider = row.IsAvailable === false ? undefined : this.provider(row.Provider);
            if (!provider) continue;
            const errors = validateHomeRowConfig(getHomeRowFields(provider), row.Config ?? {});
            if (Object.keys(errors).length) {
                problems.set(key, errors);
            }
        }

        this.showErrors(problems);
        return problems.size === 0;
    }

    private showErrors(errors: Map<string, Record<string, string>>) {
        for (const key of errors.keys()) {
            if (key !== '*') this.openPanels.add(key);
        }
        this.render();

        const container = this.container;
        if (!container) return;
        for (const [ key, rowErrors ] of errors) {
            const panel = container.querySelector(`[data-panel-for="${key}"]`);
            if (panel) showRowSettingErrors(panel, key, rowErrors);
        }

        const global = container.querySelector('.homeRowsGlobalError');
        const messages = [ ...Object.values(errors.get('*') ?? {}), ...this.getUnplacedErrors(errors) ];
        if (global) {
            global.textContent = messages.join(' ');
            global.classList.toggle('hide', messages.length === 0);
        }
    }

    /** Row errors with no control to show them under (e.g. the row type or id), worded with the row's label. */
    private getUnplacedErrors(errors: Map<string, Record<string, string>>): string[] {
        const messages: string[] = [];
        for (const [ key, rowErrors ] of errors) {
            const editorRow = this.rows.find(r => r.key === key);
            if (!editorRow) continue;
            const label = getEditorRowLabel(editorRow.row, this.provider(editorRow.row.Provider));
            for (const [ setting, message ] of Object.entries(rowErrors)) {
                const name = `hr-${key}-${setting === 'title' ? '__title' : setting}`;
                if (!this.container?.querySelector(`[data-error-for="${name}"]`)) {
                    messages.push(`${label}: ${message}`);
                }
            }
        }
        return messages;
    }

    private async save(send: (rows: ReturnType<typeof toInstances>) => Promise<HomeRowSaveErrors | null>, savedKey: string): Promise<boolean> {
        this.capturePanels();
        if (!this.validate()) return false;

        loading.show();
        try {
            const errors = await send(toInstances(this.rows));
            if (errors) {
                this.showErrors(mapSaveErrors(this.rows, errors));
                return false;
            }

            toast(globalize.translate(savedKey));
            Events.trigger(homeRowsEvents, 'changed');
            await this.load();
            return true;
        } finally {
            loading.hide();
        }
    }

    private async run(action: () => Promise<void>, doneKey: string | null) {
        loading.show();
        try {
            await action();
            if (doneKey) toast(globalize.translate(doneKey));
            Events.trigger(homeRowsEvents, 'changed');
            await this.load();
        } finally {
            loading.hide();
        }
    }
}
