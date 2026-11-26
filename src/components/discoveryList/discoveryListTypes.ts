import type { BaseItemDto } from '@jellyfin/sdk/lib/generated-client/models/base-item-dto';

/** A discovery list page (server `Discovery/Lists/{listId}/Page`). Field names mirror the API JSON. */
export interface DiscoveryListPage {
    Id: string;
    Title?: string;
    Overview?: string;
    BackdropItemId?: string;
    PrimaryItemId?: string;
    Items: BaseItemDto[];
}
