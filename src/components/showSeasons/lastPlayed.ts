// Personal fork: the "Last played <date>" text on a watched episode row, ported from Sharkfin's
// EpisodeRowText.swift, so a rewatch can be found on the show page. English copy, not through globalize.

export interface LastPlayedUserData {
    Played?: boolean;
    LastPlayedDate?: string | null;
}

/** "Last played <short date>" in the viewer's locale; null unless the item is played and has a date. */
export function lastPlayedText(
    userData: LastPlayedUserData | undefined,
    locale?: string,
    timeZone?: string
): string | null {
    if (!userData?.Played || !userData.LastPlayedDate) return null;
    const date = new Date(userData.LastPlayedDate);
    if (Number.isNaN(date.getTime())) return null;
    return `Last played ${date.toLocaleDateString(locale, { dateStyle: 'short', timeZone })}`;
}
