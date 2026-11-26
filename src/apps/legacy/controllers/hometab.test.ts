import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    loadSections: vi.fn(),
    resume: vi.fn(),
    pause: vi.fn(),
    destroySections: vi.fn(),
    isHomeRowsHome: vi.fn(),
    haveHomeRowsChanged: vi.fn(),
    autoFocus: vi.fn(),
    layout: { tv: false }
}));

vi.mock('components/homesections/homesections', () => ({
    default: {
        loadSections: mocks.loadSections,
        resume: mocks.resume,
        pause: mocks.pause,
        destroySections: mocks.destroySections
    }
}));
vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: { currentApiClient: () => ({ getCurrentUser: () => Promise.resolve({ Id: 'u' }) }) }
}));
vi.mock('scripts/settings/userSettings', () => ({}));
vi.mock('components/focusManager', () => ({ default: { autoFocus: mocks.autoFocus } }));
vi.mock('components/layoutManager', () => ({ default: mocks.layout }));
vi.mock('components/homeRows/homeRowsHome', () => ({
    isHomeRowsHome: mocks.isHomeRowsHome,
    haveHomeRowsChanged: mocks.haveHomeRowsChanged
}));
vi.mock('elements/emby-itemscontainer/emby-itemscontainer', () => ({}));

interface Tab {
    onResume(options: { refresh?: boolean }): Promise<void>;
    onPause(): void;
    destroy(): void;
}

describe('HomeTab and home rows events', () => {
    let HomeTab: new (view: HTMLElement, params: unknown) => Tab;
    let Events: { trigger: (target: object, name: string) => void };
    let homeRowsEvents: object;

    beforeAll(async () => {
        HomeTab = (await import('./hometab')).default as unknown as typeof HomeTab;
        ({ default: Events } = await import('utils/events'));
        ({ homeRowsEvents } = await import('components/homeRows/homeRowsApi'));
    });

    let tab: Tab;
    let view: HTMLElement;
    beforeEach(() => {
        mocks.loadSections.mockReset().mockResolvedValue(undefined);
        mocks.resume.mockReset().mockResolvedValue(undefined);
        mocks.destroySections.mockReset();
        mocks.isHomeRowsHome.mockReset().mockReturnValue(false);
        mocks.haveHomeRowsChanged.mockReset().mockResolvedValue(false);
        mocks.autoFocus.mockReset();
        mocks.layout.tv = false;
        view = document.createElement('div');
        view.innerHTML = '<div class="sections"></div>';
        tab = new HomeTab(view, null);
    });
    afterEach(() => {
        tab.destroy();
        vi.useRealTimers();
    });

    /** onResume reaches loadSections only after getCurrentUser() resolves, so wait a macrotask, not a microtask. */
    const flush = () => new Promise(resolve => setTimeout(resolve, 0));

    it("a layout change while Home is hidden doesn't load it; showing Home again does", async () => {
        await tab.onResume({});
        expect(mocks.loadSections).toHaveBeenCalledTimes(1);

        tab.onPause();
        Events.trigger(homeRowsEvents, 'changed');
        await flush();
        expect(mocks.loadSections).toHaveBeenCalledTimes(1);

        await tab.onResume({});
        expect(mocks.loadSections).toHaveBeenCalledTimes(2);
    });

    it('a layout change while Home shows reloads it at once', async () => {
        await tab.onResume({});
        Events.trigger(homeRowsEvents, 'changed');
        await vi.waitFor(() => expect(mocks.loadSections).toHaveBeenCalledTimes(2));
    });

    it('a destroyed Home no longer listens', async () => {
        await tab.onResume({});
        tab.destroy();
        Events.trigger(homeRowsEvents, 'changed');
        await flush();
        expect(mocks.loadSections).toHaveBeenCalledTimes(1);
    });

    describe('coming back to Home', () => {
        const sections = () => view.querySelector('.sections');

        async function awayFor(ms: number) {
            vi.useFakeTimers({ toFake: [ 'Date' ] });
            vi.setSystemTime(1_000_000);
            await tab.onResume({});
            tab.onPause();
            vi.setSystemTime(1_000_000 + ms);
        }

        it('a stock Home resumes as before after more than 60 s away, or after a Save', async () => {
            await awayFor(61_000);
            Events.trigger(homeRowsEvents, 'needsRebuild');

            await tab.onResume({});
            await flush();

            expect(mocks.loadSections).toHaveBeenCalledTimes(1);
            expect(mocks.haveHomeRowsChanged).not.toHaveBeenCalled();
            expect(mocks.resume).toHaveBeenCalledWith(sections(), {});
        });

        it('HomeRows Home refetches its rows in place after more than 60 s away', async () => {
            mocks.isHomeRowsHome.mockReturnValue(true);
            await awayFor(61_000);
            const destroyed = mocks.destroySections.mock.calls.length;

            await tab.onResume({});
            await flush();

            expect(mocks.haveHomeRowsChanged).toHaveBeenCalledTimes(1);
            expect(mocks.resume).toHaveBeenCalledWith(sections(), { refresh: true });
            expect(mocks.loadSections).toHaveBeenCalledTimes(1);
            expect(mocks.destroySections).toHaveBeenCalledTimes(destroyed);
        });

        it('HomeRows Home refetches its rows in place after a Save, Download or Get', async () => {
            mocks.isHomeRowsHome.mockReturnValue(true);
            await awayFor(5_000);
            Events.trigger(homeRowsEvents, 'needsRebuild');

            await tab.onResume({});
            await flush();

            expect(mocks.resume).toHaveBeenCalledWith(sections(), { refresh: true });
            expect(mocks.loadSections).toHaveBeenCalledTimes(1);

            // The flag is used up: the next show within 60 s just resumes.
            tab.onPause();
            await tab.onResume({});
            expect(mocks.resume).toHaveBeenLastCalledWith(sections(), {});
            expect(mocks.haveHomeRowsChanged).toHaveBeenCalledTimes(1);
        });

        it('HomeRows Home within 60 s just resumes, without asking the server', async () => {
            mocks.isHomeRowsHome.mockReturnValue(true);
            await awayFor(59_000);

            await tab.onResume({});
            await flush();

            expect(mocks.haveHomeRowsChanged).not.toHaveBeenCalled();
            expect(mocks.resume).toHaveBeenCalledWith(sections(), {});
            expect(mocks.loadSections).toHaveBeenCalledTimes(1);
        });

        it('HomeRows Home is drawn again when its rows changed, and the TV gets focus back', async () => {
            mocks.isHomeRowsHome.mockReturnValue(true);
            mocks.haveHomeRowsChanged.mockResolvedValue(true);
            mocks.layout.tv = true;
            await awayFor(61_000);

            await tab.onResume({});
            await flush();

            expect(mocks.loadSections).toHaveBeenCalledTimes(2);
            expect(mocks.resume).not.toHaveBeenCalledWith(sections(), { refresh: true });
            expect(mocks.autoFocus).toHaveBeenCalledWith(view);
        });

        it('leaving Home again before the layout check answers leaves the refresh for the next show', async () => {
            mocks.isHomeRowsHome.mockReturnValue(true);
            const answer: { resolve?: (changed: boolean) => void } = {};
            mocks.haveHomeRowsChanged.mockReturnValueOnce(new Promise<boolean>(resolve => {
                answer.resolve = resolve;
            }));
            await awayFor(61_000);

            const resumed = tab.onResume({});
            tab.onPause();
            answer.resolve?.(false);
            await resumed;
            expect(mocks.resume).not.toHaveBeenCalledWith(sections(), { refresh: true });

            await tab.onResume({});
            await flush();
            expect(mocks.resume).toHaveBeenCalledWith(sections(), { refresh: true });
        });
    });
});
