/**
 * Personal fork: what a click on a card does, ported from Sharkfin's `cardTap`
 * (PlayerCore/Sources/PlayerCore/CardActions.swift).
 * Wide episode and movie cards play, wherever they appear; everything else, wide shows included, opens its page.
 */

/**
 * Whether a card shape is a landscape (wide) one. Uses the same rule cardBuilder uses for the backdrop aspect ratio:
 * any shape whose name contains "backdrop" (backdrop, overflowBackdrop, smallBackdrop, overflowSmallBackdrop,
 * mixedBackdrop). Pass the resolved shape, not `auto` or `mixed`.
 */
export function isWideShape(shape: string | undefined): boolean {
    return !!shape && shape.toLowerCase().includes('backdrop');
}

/**
 * Whether clicking the card plays the item instead of opening its page: only wide Episode and Movie cards the client
 * can play (placeholders, such as offline disc stubs, keep opening their page; `canPlay` is false for a virtual film or a missing episode, which keep opening their page).
 */
export function cardClickPlays(
    item: { Type?: string; LocationType?: string; IsPlaceHolder?: boolean | null },
    shape: string | undefined,
    canPlay: boolean
): boolean {
    return !item.IsPlaceHolder && isWideShape(shape) && (item.Type === 'Episode' || item.Type === 'Movie') && canPlay;
}
