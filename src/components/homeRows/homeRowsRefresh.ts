/** How long Home can be hidden before showing it again reloads its rows (Sharkfin's rule). */
export const HOME_STALE_AFTER_MS = 60_000;

/**
 * Whether Home reloads its rows when it shows: after a Save, Download or Get (`needsRebuild`), or once it has been
 * hidden for more than 60 s. `lastShownAt` is when Home was last hidden, or null on its first show.
 */
export function shouldReloadHome(lastShownAt: number | null, now: number, needsRebuild: boolean): boolean {
    if (needsRebuild) return true;
    if (lastShownAt == null) return false;
    return now - lastShownAt > HOME_STALE_AFTER_MS;
}
