/** The list page's route; Task 3 registers the same path. */
export function discoveryListUrl(listId: string, serverId: string): string {
    return `#/discoverylist?listId=${encodeURIComponent(listId)}&serverId=${serverId}`;
}

/** A film's details url opened from a list: the list goes along, so the film page can play the list's trailer queue. */
export function withListId(url: string, listId: string): string {
    return `${url}&listId=${encodeURIComponent(listId)}`;
}
