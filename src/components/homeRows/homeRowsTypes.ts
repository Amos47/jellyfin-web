import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

/** Where the effective home row layout comes from (server `HomeRowLayoutSource`). */
export type HomeRowLayoutSource = 'User' | 'AdminDefault' | 'UpstreamSections' | 'StandardDefault';

/** One row of a layout (server `HomeRowInstanceDto`). */
export interface HomeRowInstance {
    Id: string;
    Provider: string;
    Title?: string | null;
    Config: Record<string, unknown>;
    Enabled: boolean;
    IsAvailable?: boolean;
}

/** The user's effective layout (server `HomeRowConfigurationDto`). */
export interface HomeRowConfiguration {
    ApiVersion: number;
    Source: HomeRowLayoutSource;
    IsCustomized: boolean;
    Rows: HomeRowInstance[];
}

/** One setting in a provider schema, as written by the server's `HomeRowSchemaWriter`. */
export interface HomeRowJsonProperty {
    type: 'boolean' | 'integer' | 'string' | 'array';
    title?: string;
    description?: string;
    enum?: string[];
    'x-enumLabels'?: string[];
    items?: { type: 'string'; enum?: string[] };
    uniqueItems?: boolean;
    minimum?: number;
    maximum?: number;
    maxLength?: number;
    minItems?: number;
    default?: unknown;
    'x-ui'?: string;
}

/** A provider's settings schema, a JSON schema subset. */
export interface HomeRowJsonSchema {
    type: 'object';
    properties: Record<string, HomeRowJsonProperty>;
    required?: string[];
}

/** A row type the server offers (server `HomeRowProviderDto`). */
export interface HomeRowProvider {
    Id: string;
    Name: string;
    Description: string;
    Schema: HomeRowJsonSchema;
    Defaults: Record<string, unknown>;
}

export interface HomeRowProviders {
    ApiVersion: number;
    Providers: HomeRowProvider[];
}

export type HomeRowCardShape = 'Poster' | 'Thumb' | 'Square' | 'Button';

/** How a row asks to be drawn (server `HomeRowPresentation`). */
export interface HomeRowPresentation {
    CardShape: HomeRowCardShape;
    PreferredImageType: string;
    FallbackImageType?: string | null;
    Size?: 'Small' | 'Medium' | 'Large' | null;
    /** The discovery list this row shows, when the row title should link to its page. */
    PageListId?: string;
}

/** One page of a row's items (server `HomeRowItemsDto`). */
export interface HomeRowItems {
    RowId: string;
    Title?: string | null;
    Items: BaseItemDto[];
    TotalRecordCount?: number | null;
    StartIndex: number;
    Presentation: HomeRowPresentation;
    Error?: string | null;
}

/** The id sent for new rows; the server assigns a real one on save. */
export const EMPTY_ROW_ID = '00000000-0000-0000-0000-000000000000';

/** Validation errors from a 400 response, keyed like `rows[2].limit`. */
export type HomeRowSaveErrors = Record<string, string[]>;
