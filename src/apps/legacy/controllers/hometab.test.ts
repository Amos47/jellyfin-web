import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    loadSections: vi.fn(),
    resume: vi.fn(),
    pause: vi.fn(),
    destroySections: vi.fn()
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
vi.mock('components/focusManager', () => ({ default: { autoFocus: vi.fn() } }));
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
    beforeEach(() => {
        mocks.loadSections.mockReset().mockResolvedValue(undefined);
        mocks.resume.mockReset().mockResolvedValue(undefined);
        const view = document.createElement('div');
        view.innerHTML = '<div class="sections"></div>';
        tab = new HomeTab(view, null);
    });
    afterEach(() => tab.destroy());

    it("a layout change while Home is hidden doesn't load it; showing Home again does", async () => {
        await tab.onResume({});
        expect(mocks.loadSections).toHaveBeenCalledTimes(1);

        tab.onPause();
        Events.trigger(homeRowsEvents, 'changed');
        await Promise.resolve();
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
        await Promise.resolve();
        expect(mocks.loadSections).toHaveBeenCalledTimes(1);
    });
});
