import type { HomeRowInstance, HomeRowJsonProperty, HomeRowProvider } from './homeRowsTypes';

export type HomeRowFieldKind = 'boolean' | 'integer' | 'string' | 'enum' | 'multiEnum';

export interface HomeRowOption {
    value: string;
    label: string;
}

/** One setting of a provider, ready to become a form control. */
export interface HomeRowField {
    key: string;
    kind: HomeRowFieldKind;
    label: string;
    required: boolean;
    min?: number;
    max?: number;
    maxLength?: number;
    minItems?: number;
    options: HomeRowOption[];
    defaultValue: unknown;
}

function getKind(property: HomeRowJsonProperty): HomeRowFieldKind {
    switch (property.type) {
        case 'boolean':
            return 'boolean';
        case 'integer':
            return 'integer';
        case 'array':
            return 'multiEnum';
        default:
            return property.enum ? 'enum' : 'string';
    }
}

function getOptions(property: HomeRowJsonProperty): HomeRowOption[] {
    const values = property.type === 'array' ? property.items?.enum : property.enum;
    const labels = property['x-enumLabels'] ?? [];
    return (values ?? []).map((value, i) => ({ value, label: labels[i] ?? value }));
}

/** Turns a provider's schema into fields, in schema property order. Unknown types become strings. */
export function getHomeRowFields(provider: HomeRowProvider): HomeRowField[] {
    const required = provider.Schema.required ?? [];
    return Object.entries(provider.Schema.properties ?? {}).map(([ key, property ]) => ({
        key,
        kind: getKind(property),
        label: property.title ?? key,
        required: required.includes(key),
        min: property.minimum,
        max: property.maximum,
        maxLength: property.maxLength,
        minItems: property.minItems,
        options: getOptions(property),
        defaultValue: provider.Defaults?.[key] ?? property.default
    }));
}

/** The value a setting has for a row: its config value, else the provider default. */
export function getEffectiveValue(field: HomeRowField, config: Record<string, unknown>): unknown {
    const value = config[field.key];
    return value === undefined || value === null ? field.defaultValue : value;
}

function isKnownOption(field: HomeRowField, value: unknown) {
    return field.options.some(o => o.value === value);
}

function validateInteger(field: HomeRowField, value: unknown): string | null {
    const inRange = typeof value === 'number'
        && Number.isInteger(value)
        && (field.min === undefined || value >= field.min)
        && (field.max === undefined || value <= field.max);
    return inRange ? null : 'HomeRowsErrorOutOfRange';
}

function validateMultiEnum(field: HomeRowField, value: unknown): string | null {
    const values: unknown[] = Array.isArray(value) ? value : [];
    if (field.minItems !== undefined && values.length < field.minItems) {
        return 'HomeRowsErrorPickAtLeastOne';
    }
    return values.every(v => isKnownOption(field, v)) ? null : 'HomeRowsErrorUnknownOption';
}

function validateField(field: HomeRowField, value: unknown): string | null {
    if (value === undefined || value === null || value === '') {
        return field.required ? 'HomeRowsErrorRequired' : null;
    }

    switch (field.kind) {
        case 'integer':
            return validateInteger(field, value);
        case 'string':
            return field.maxLength !== undefined && String(value).length > field.maxLength ? 'HomeRowsErrorTooLong' : null;
        case 'enum':
            return isKnownOption(field, value) ? null : 'HomeRowsErrorUnknownOption';
        case 'multiEnum':
            return validateMultiEnum(field, value);
        default:
            return null;
    }
}

/** Checks a row's settings. Returns setting key → translation key of the problem; empty when valid. */
export function validateHomeRowConfig(fields: HomeRowField[], config: Record<string, unknown>): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const field of fields) {
        const error = validateField(field, getEffectiveValue(field, config));
        if (error) {
            errors[field.key] = error;
        }
    }
    return errors;
}

/**
 * The editor's label for a row: its custom title, else the provider name plus the labels of the row's required
 * pick-one settings ("Recently Added · Shows"). Knows nothing about particular providers.
 */
export function getEditorRowLabel(row: HomeRowInstance, provider: HomeRowProvider | undefined): string {
    const title = row.Title?.trim();
    if (title) {
        return title;
    }

    if (!provider) {
        return row.Provider;
    }

    const choices = getHomeRowFields(provider)
        .filter(field => field.kind === 'enum' && field.required)
        .map(field => field.options.find(o => o.value === getEffectiveValue(field, row.Config ?? {}))?.label)
        .filter((label): label is string => !!label);

    return [ provider.Name, ...choices ].join(' · ');
}
