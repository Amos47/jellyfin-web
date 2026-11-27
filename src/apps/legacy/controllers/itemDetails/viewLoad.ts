// Personal fork: small pure helpers for the item details page's load and render races.

/**
 * Whether a viewshow should load the item. A fresh view always loads. A restored view loads only when it was
 * never drawn (a Season URL whose first load redirected to the show leaves its view cached and empty) and no
 * load is still running for it (so returning to a page whose first load is under way doesn't load it twice).
 */
export function viewShowNeedsReload(isRestored: boolean, hasItem: boolean, loading: boolean): boolean {
    if (!isRestored) return true;
    return !hasItem && !loading;
}

/**
 * Starts a render on the holder and returns a check that is true only while it is still the newest render, so
 * a slower, older answer can't overwrite a newer one.
 */
export function startLatest(holder: { renderCount?: number }): () => boolean {
    const render = (holder.renderCount ?? 0) + 1;
    holder.renderCount = render;
    return () => holder.renderCount === render;
}
