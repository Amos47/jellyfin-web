import { beforeEach, describe, expect, it, vi } from 'vitest';

const showItem = vi.fn();
const actionSheetShow = vi.fn();

vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: { getApiClient: () => ({}), getApi: () => ({}) } }));
vi.mock('../scripts/browser', () => ({ default: { tv: false } }));
vi.mock('../scripts/clipboard', () => ({ copy: vi.fn() }));
vi.mock('../lib/globalize', () => ({ default: { translate: (k: string) => k } }));
vi.mock('./actionSheet/actionSheet', () => ({ default: { show: (...a: unknown[]) => actionSheetShow(...a) } }));
vi.mock('./apphost', () => ({ appHost: { supports: () => false } }));
vi.mock('./router/appRouter', () => ({ appRouter: { showItem: (...a: unknown[]) => showItem(...a) } }));
vi.mock('./itemHelper', () => ({
    default: {
        isLocalItem: () => false, supportsAddingToCollection: () => false, supportsAddingToPlaylist: () => false,
        canEdit: () => false, canEditImages: () => false, canEditSubtitles: () => false, canEditLyrics: () => false,
        canIdentify: () => false, canRefreshMetadata: () => false, canShare: () => false
    },
    canEditPlaylist: () => false
}));
vi.mock('./playback/playbackmanager', () => ({
    playbackManager: { canPlay: () => true, canQueue: () => true, getCurrentPlayer: () => null }
}));
vi.mock('./toast/toast', () => ({ default: vi.fn() }));
vi.mock('../scripts/settings/userSettings', () => ({}));

import itemContextMenu from './itemContextMenu';

const user = { Policy: {} };
const episode = { Id: 'e1', ServerId: 'srv', Type: 'Episode', MediaType: 'Video', Name: 'One' };

type Command = { id?: string; name?: string };
const ids = (commands: Command[]) => commands.map(c => c.id);

describe('itemContextMenu Open', () => {
    beforeEach(() => vi.clearAllMocks());

    it('the menu offers Open for a card that plays', async () => {
        const commands = await itemContextMenu.getCommands({ item: episode, user, openItem: true });
        expect(commands[0]).toMatchObject({ id: 'open', name: 'Open' });
        // The stock entries stay.
        expect(ids(commands)).toContain('resume');
    });

    it('the menu has no Open otherwise', async () => {
        const commands = await itemContextMenu.getCommands({ item: episode, user });
        expect(ids(commands)).not.toContain('open');
    });

    it('choosing Open shows the item page', async () => {
        actionSheetShow.mockResolvedValue('open');
        await itemContextMenu.show({ item: episode, user, openItem: true });
        expect(showItem).toHaveBeenCalledWith(episode);
    });
});
