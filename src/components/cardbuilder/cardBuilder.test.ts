/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';

let aspectRatio: number | null = null;

vi.mock('lib/jellyfin-apiclient', () => ({
    ServerConnections: {
        getApiClient: () => ({ serverId: () => 'srv', getScaledImageUrl: () => '' }),
        getApi: () => ({})
    }
}));
vi.mock('../playback/playbackmanager', () => ({
    playbackManager: { canPlay: (item: { LocationType?: string }) => item.LocationType !== 'Virtual' }
}));
vi.mock('../router/appRouter', () => ({ appRouter: { getRouteUrl: (item: { Id: string }) => `#/details?id=${item.Id}` } }));
vi.mock('../shortcuts', () => ({ default: { getShortcutAttributesHtml: () => '' } }));
vi.mock('../layoutManager', () => ({ default: { tv: false, mobile: false, desktop: true } }));
vi.mock('../images/imageLoader', () => ({ default: { getPrimaryImageAspectRatio: () => aspectRatio } }));
vi.mock('../focusManager', () => ({ default: {} }));
vi.mock('../indicators/indicators', () => ({
    default: {
        getProgressBarHtml: () => '', getMissingIndicator: () => '', getSyncIndicator: () => '', getTimerIndicator: () => '',
        getTypeIndicator: () => '', getChildCountIndicatorHtml: () => '', getPlayedIndicatorHtml: () => ''
    }
}));
vi.mock('../itemHelper', () => ({
    default: { getDisplayName: (i: { Name: string }) => i.Name, canMarkPlayed: () => false, canRate: () => false }
}));
vi.mock('lib/globalize', () => ({ default: { translate: (k: string) => k } }));
vi.mock('./utils/url', () => ({ getCardImageUrl: () => ({ imgUrl: 'img.jpg' }) }));
vi.mock('./card.scss', () => ({}));
vi.mock('../guide/programs.scss', () => ({}));
vi.mock('elements/emby-button/paper-icon-button-light', () => ({}));

import { ItemAction } from 'constants/itemAction';
import { getCardsHtml } from './cardBuilder';

type Item = { Id: string; ServerId: string; Type: string; Name: string; LocationType?: string };

const episode: Item = { Id: 'e1', ServerId: 'srv', Type: 'Episode', Name: 'One' };
const movie: Item = { Id: 'm1', ServerId: 'srv', Type: 'Movie', Name: 'Film' };
const virtualMovie: Item = { ...movie, Id: 'v1', LocationType: 'Virtual' };

function render(item: Item, options: object) {
    const div = document.createElement('div');
    div.innerHTML = getCardsHtml([item], { ...options });
    const card = div.querySelector('.card') as HTMLElement;
    return {
        card,
        imageAction: card.querySelector('.cardImageContainer')?.getAttribute('data-action'),
        overlayAction: card.querySelector('.cardOverlayContainer')?.getAttribute('data-action')
    };
}

describe('cardBuilder click action', () => {
    it('a wide episode card resumes on click', () => {
        const { card, imageAction, overlayAction } = render(episode, { shape: 'overflowBackdrop' });
        expect(imageAction).toBe(ItemAction.Resume);
        expect(overlayAction).toBe(ItemAction.Resume);
        expect(card.getAttribute('data-clickplays')).toBe('true');
    });

    it('a wide film card from an auto shape resumes on click', () => {
        aspectRatio = 16 / 9;
        try {
            expect(render(movie, { shape: 'autooverflow' }).imageAction).toBe(ItemAction.Resume);
        } finally {
            aspectRatio = null;
        }
    });

    it('a wide virtual film card links', () => {
        const { card, imageAction } = render(virtualMovie, { shape: 'overflowBackdrop' });
        expect(imageAction).toBe(ItemAction.Link);
        expect(card.hasAttribute('data-clickplays')).toBe(false);
    });

    it('a portrait movie card links', () => {
        const { card, imageAction, overlayAction } = render(movie, { shape: 'overflowPortrait' });
        expect(imageAction).toBe(ItemAction.Link);
        expect(overlayAction).toBe(ItemAction.Link);
        expect(card.hasAttribute('data-clickplays')).toBe(false);
    });

    it('a wide series card links', () => {
        expect(render({ ...episode, Type: 'Series' }, { shape: 'overflowBackdrop' }).imageAction).toBe(ItemAction.Link);
    });

    it('an explicit action wins', () => {
        const { card, imageAction } = render(episode, { shape: 'overflowBackdrop', action: ItemAction.PlayAllFromHere });
        expect(imageAction).toBe(ItemAction.PlayAllFromHere);
        expect(card.hasAttribute('data-clickplays')).toBe(false);
    });
});
