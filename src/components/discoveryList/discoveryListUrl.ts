/** The list page's route; Task 3 registers the same path. */
export function discoveryListUrl(listId: string, serverId: string): string {
    return `#/discoverylist?listId=${encodeURIComponent(listId)}&serverId=${serverId}`;
}
