import type { Router } from '@remix-run/router';

import dialog from 'components/dialog/dialog';
import globalize from 'lib/globalize';

/** What the user chose when leaving with unsaved row edits. */
export type LeaveChoice = 'save' | 'discard' | 'cancel';

/** The parts of the data router the guard uses. */
export type LeaveGuardRouter = Pick<Router, 'getBlocker' | 'deleteBlocker' | 'subscribe'>;

interface LeaveGuardOptions {
    isDirty: () => boolean;
    /** Saves the edits. Resolves true when saved. */
    save: () => Promise<boolean>;
    router: LeaveGuardRouter;
    ask?: () => Promise<LeaveChoice>;
}

const BLOCKER_KEY = 'homeRows';

/** Asks Save / Discard / Keep editing, using the app's dialog. */
async function askToLeave(): Promise<LeaveChoice> {
    const result = await dialog.show({
        title: globalize.translate('HomeRowsUnsavedTitle'),
        text: globalize.translate('HomeRowsUnsavedMessage'),
        buttons: [
            { name: globalize.translate('Save'), id: 'save', type: 'submit' },
            { name: globalize.translate('HomeRowsDiscard'), id: 'discard', type: 'delete' },
            { name: globalize.translate('HomeRowsKeepEditing'), id: 'cancel', type: 'cancel' }
        ]
    }).catch(() => 'cancel');

    return result === 'save' || result === 'discard' ? result : 'cancel';
}

async function decide(options: LeaveGuardOptions): Promise<boolean> {
    const choice = await (options.ask ?? askToLeave)();
    if (choice === 'discard') return true;
    if (choice === 'save') return options.save().catch(() => false);
    return false;
}

/**
 * Warns before unsaved home row edits are lost: closing the tab (`beforeunload`) or navigating to another page in the
 * app (a data router blocker). Returns a function that removes both.
 */
export function installLeaveGuard(options: LeaveGuardOptions): () => void {
    const { isDirty, router } = options;
    let asking = false;

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
        if (!isDirty()) return;
        e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    router.getBlocker(BLOCKER_KEY, ({ currentLocation, nextLocation }) =>
        isDirty() && currentLocation.pathname !== nextLocation.pathname);

    const unsubscribe = router.subscribe(state => {
        const blocker = state.blockers.get(BLOCKER_KEY);
        if (blocker?.state !== 'blocked' || asking) return;

        asking = true;
        void decide(options).then(leave => {
            asking = false;
            if (leave) blocker.proceed();
            else blocker.reset();
        });
    });

    return () => {
        window.removeEventListener('beforeunload', onBeforeUnload);
        unsubscribe();
        router.deleteBlocker(BLOCKER_KEY);
    };
}
