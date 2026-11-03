import escapeHtml from 'escape-html';

import globalize from 'lib/globalize';

import { getEffectiveValue, type HomeRowField } from './homeRowsSchema';
import type { HomeRowInstance } from './homeRowsTypes';

const TITLE_KEY = '__title';
const MAX_TITLE_LENGTH = 100;

function fieldName(rowKey: string, key: string) {
    return `hr-${rowKey}-${key}`;
}

function errorHtml(name: string) {
    return `<div class="fieldDescription homeRowError hide" data-error-for="${name}"></div>`;
}

function checkboxHtml(name: string, label: string, value: unknown) {
    return '<div class="checkboxContainer">'
        + `<label><input type="checkbox" is="emby-checkbox" name="${name}"${value === true ? ' checked' : ''} /><span>${label}</span></label>`
        + `${errorHtml(name)}</div>`;
}

function numberHtml(name: string, label: string, field: HomeRowField, value: unknown) {
    const min = field.min === undefined ? '' : ` min="${field.min}"`;
    const max = field.max === undefined ? '' : ` max="${field.max}"`;
    const current = typeof value === 'number' ? String(value) : '';
    return '<div class="inputContainer">'
        + `<input is="emby-input" type="number" step="1" name="${name}" label="${label}"${min}${max} value="${current}" />`
        + `${errorHtml(name)}</div>`;
}

function selectHtml(name: string, label: string, field: HomeRowField, value: unknown) {
    const empty = field.required ? '' : '<option value=""></option>';
    const options = field.options
        .map(o => `<option value="${escapeHtml(o.value)}"${o.value === value ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
        .join('');
    return '<div class="selectContainer">'
        + `<select is="emby-select" name="${name}" label="${label}">${empty}${options}</select>`
        + `${errorHtml(name)}</div>`;
}

function checkboxListHtml(name: string, label: string, field: HomeRowField, value: unknown) {
    const checked: unknown[] = Array.isArray(value) ? value : [];
    const boxes = field.options.map(o => '<label>'
        + `<input type="checkbox" is="emby-checkbox" name="${name}" value="${escapeHtml(o.value)}"${checked.includes(o.value) ? ' checked' : ''} />`
        + `<span>${escapeHtml(o.label)}</span></label>`).join('');
    return `<div class="verticalSection"><h3 class="checkboxListLabel">${label}</h3>`
        + `<div class="checkboxList">${boxes}</div>${errorHtml(name)}</div>`;
}

function textHtml(name: string, label: string, field: HomeRowField, value: unknown) {
    const maxLength = field.maxLength === undefined ? '' : ` maxlength="${field.maxLength}"`;
    const current = value === undefined || value === null ? '' : escapeHtml(String(value));
    return '<div class="inputContainer">'
        + `<input is="emby-input" type="text" name="${name}" label="${label}"${maxLength} value="${current}" />`
        + `${errorHtml(name)}</div>`;
}

function controlHtml(rowKey: string, field: HomeRowField, value: unknown): string {
    const name = fieldName(rowKey, field.key);
    const label = escapeHtml(field.label);
    switch (field.kind) {
        case 'boolean':
            return checkboxHtml(name, label, value);
        case 'integer':
            return numberHtml(name, label, field, value);
        case 'enum':
            return selectHtml(name, label, field, value);
        case 'multiEnum':
            return checkboxListHtml(name, label, field, value);
        default:
            return textHtml(name, label, field, value);
    }
}

/** The settings form for one row: a custom title, then one control per provider setting. */
export function renderRowSettingsHtml(rowKey: string, fields: HomeRowField[], row: HomeRowInstance): string {
    const titleName = fieldName(rowKey, TITLE_KEY);
    const title = '<div class="inputContainer">'
        + `<input is="emby-input" type="text" name="${titleName}" maxlength="${MAX_TITLE_LENGTH}"`
        + ` label="${escapeHtml(globalize.translate('HomeRowsLabelTitle'))}"`
        + ` placeholder="${escapeHtml(globalize.translate('HomeRowsTitlePlaceholder'))}"`
        + ` value="${escapeHtml(row.Title ?? '')}" />`
        + `${errorHtml(titleName)}</div>`;

    return title + fields.map(field => controlHtml(rowKey, field, getEffectiveValue(field, row.Config ?? {}))).join('');
}

function readValue(container: Element, name: string, field: HomeRowField): unknown {
    const selector = `[name="${name}"]`;
    switch (field.kind) {
        case 'boolean':
            return container.querySelector<HTMLInputElement>(selector)?.checked ?? false;
        case 'integer': {
            const text = container.querySelector<HTMLInputElement>(selector)?.value.trim() ?? '';
            return text === '' ? undefined : Number(text);
        }
        case 'enum':
            return container.querySelector<HTMLSelectElement>(selector)?.value || undefined;
        case 'multiEnum':
            return Array.from(container.querySelectorAll<HTMLInputElement>(selector))
                .filter(box => box.checked)
                .map(box => box.value);
        default:
            return container.querySelector<HTMLInputElement>(selector)?.value || undefined;
    }
}

/** Reads a row's form back. Empty optional values are left out, so the provider default applies. */
export function readRowSettings(
    container: Element,
    rowKey: string,
    fields: HomeRowField[]
): { title: string | null; config: Record<string, unknown> } {
    const config: Record<string, unknown> = {};
    for (const field of fields) {
        const value = readValue(container, fieldName(rowKey, field.key), field);
        if (value !== undefined) {
            config[field.key] = value;
        }
    }

    const title = container.querySelector<HTMLInputElement>(`[name="${fieldName(rowKey, TITLE_KEY)}"]`)?.value.trim();
    return { title: title || null, config };
}

/** Shows each error (setting key → translation key, or a server message) under its control; clears the rest. */
export function showRowSettingErrors(container: Element, rowKey: string, errors: Record<string, string>) {
    const prefix = fieldName(rowKey, '');
    container.querySelectorAll<HTMLElement>(`[data-error-for^="${prefix}"]`).forEach(elem => {
        const key = (elem.dataset.errorFor ?? '').slice(prefix.length);
        const error = errors[key === TITLE_KEY ? 'title' : key];
        // Client checks give translation keys; server messages arrive already worded.
        elem.textContent = error?.startsWith('HomeRows') ? globalize.translate(error) : (error ?? '');
        elem.classList.toggle('hide', !error);
    });
}
