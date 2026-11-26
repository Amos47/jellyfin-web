/** Wire types for `/Items/{id}/Actions`. Field names mirror the API JSON. */

export interface ItemAction {
    Id: string;
    Label: string;
    Icon: string;
    Kind: 'toggle' | 'request' | 'play-queue' | string;
    State?: string;
    Labels?: Record<string, string>;
    Enabled?: boolean;
}
