import { describe, expect, it, vi } from 'vitest';

import { installLeaveGuard, type LeaveChoice, type LeaveGuardRouter } from './homeRowsLeaveGuard';

vi.mock('lib/globalize', () => ({ default: { translate: (key: string) => key } }));
vi.mock('components/dialog/dialog', () => ({ default: { show: vi.fn() } }));

function fakeRouter() {
    let listener: ((state: { blockers: Map<string, unknown> }) => void) | undefined;
    let blockerFunction: ((args: { currentLocation: { pathname: string }; nextLocation: { pathname: string } }) => boolean) | undefined;
    const router = {
        getBlocker: vi.fn((_key: string, fn: typeof blockerFunction) => {
            blockerFunction = fn;
        }),
        deleteBlocker: vi.fn(),
        subscribe: vi.fn((fn: typeof listener) => {
            listener = fn;
            return vi.fn();
        })
    };
    return {
        router: router as unknown as LeaveGuardRouter,
        mocks: router,
        wouldBlock: (from: string, to: string) => blockerFunction?.({ currentLocation: { pathname: from }, nextLocation: { pathname: to } }),
        block: () => {
            const blocker = { state: 'blocked', proceed: vi.fn(), reset: vi.fn() };
            listener?.({ blockers: new Map([ [ 'homeRows', blocker ] ]) });
            return blocker;
        }
    };
}

function beforeUnload() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('installLeaveGuard', () => {
    it('beforeunload is prevented only when dirty', () => {
        let dirty = false;
        const { router } = fakeRouter();
        const uninstall = installLeaveGuard({ isDirty: () => dirty, save: () => Promise.resolve(true), router });

        expect(beforeUnload()).toBe(false);
        dirty = true;
        expect(beforeUnload()).toBe(true);

        uninstall();
    });

    it('blocks in-app navigation to another page only when dirty', () => {
        let dirty = false;
        const fake = fakeRouter();
        const uninstall = installLeaveGuard({ isDirty: () => dirty, save: () => Promise.resolve(true), router: fake.router });

        expect(fake.wouldBlock('/mypreferenceshome', '/home')).toBe(false);
        dirty = true;
        expect(fake.wouldBlock('/mypreferenceshome', '/home')).toBe(true);
        expect(fake.wouldBlock('/mypreferenceshome', '/mypreferenceshome')).toBe(false);

        uninstall();
    });

    it('uninstall removes the listener and blocker', () => {
        const fake = fakeRouter();
        const uninstall = installLeaveGuard({ isDirty: () => true, save: () => Promise.resolve(true), router: fake.router });

        uninstall();

        expect(beforeUnload()).toBe(false);
        expect(fake.mocks.deleteBlocker).toHaveBeenCalledWith('homeRows');
    });

    it('blocked navigation proceeds after Discard and resets after Keep editing', async () => {
        let choice: LeaveChoice = 'discard';
        const fake = fakeRouter();
        const uninstall = installLeaveGuard({
            isDirty: () => true,
            save: () => Promise.resolve(true),
            router: fake.router,
            ask: () => Promise.resolve(choice)
        });

        const discarded = fake.block();
        await settle();
        expect(discarded.proceed).toHaveBeenCalled();

        choice = 'cancel';
        const kept = fake.block();
        await settle();
        expect(kept.reset).toHaveBeenCalled();
        expect(kept.proceed).not.toHaveBeenCalled();

        uninstall();
    });

    it('blocked navigation proceeds only when Save succeeds', async () => {
        let saved = true;
        const fake = fakeRouter();
        const uninstall = installLeaveGuard({
            isDirty: () => true,
            save: () => Promise.resolve(saved),
            router: fake.router,
            ask: () => Promise.resolve('save')
        });

        const ok = fake.block();
        await settle();
        expect(ok.proceed).toHaveBeenCalled();

        saved = false;
        const failed = fake.block();
        await settle();
        expect(failed.reset).toHaveBeenCalled();

        uninstall();
    });
});
