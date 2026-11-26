/** @vitest-environment jsdom */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('components/layoutManager', () => ({ default: { tv: false, mobile: false, desktop: true } }));
vi.mock('components/playback/playbackmanager', () => ({
    playbackManager: { canPlay: (item: { LocationType?: string }) => item.LocationType !== 'Virtual' }
}));
vi.mock('components/router/appRouter', () => ({
    appRouter: { getRouteUrl: (item: { Id: string }) => `#/details?id=${item.Id}` }
}));
vi.mock('lib/jellyfin-apiclient', () => ({ ServerConnections: {} }));
vi.mock('hooks/useApi', () => ({ useApi: () => ({}) }));
vi.mock('lib/globalize', () => ({ default: { translate: (k: string) => k } }));
vi.mock('../utils/url', () => ({ getCardImageUrl: () => ({ imgUrl: 'img.jpg', forceName: false, coverImage: false }) }));

import { ItemAction } from 'constants/itemAction';
import type { ItemDto } from 'types/base/models/item-dto';
import type { CardOptions } from 'types/cardOptions';

import { CardShape } from '../utils/shape';
import CardOverlayButtons from './CardOverlayButtons';
import useCard from './useCard';

const episode = { Id: 'e1', ServerId: 'srv', Type: 'Episode', Name: 'One' } as ItemDto;
const movie = { Id: 'm1', ServerId: 'srv', Type: 'Movie', Name: 'Film' } as ItemDto;
const virtualMovie = { ...movie, Id: 'v1', LocationType: 'Virtual' } as ItemDto;

type CardResult = { action: ItemAction; dataAttributes: ReturnType<ReturnType<typeof useCard>['getCardWrapperProps']>['dataAttributes'] };

// Renders a component that runs the hook and hands back the card's click action and data attributes
function card(item: ItemDto, cardOptions: CardOptions): CardResult {
    let result: CardResult | undefined;
    const Probe = () => {
        const { getCardWrapperProps, getCardBoxProps } = useCard({ item, cardOptions });
        result = { action: getCardBoxProps().action, dataAttributes: getCardWrapperProps().dataAttributes };
        return null;
    };
    renderToStaticMarkup(<Probe />);
    if (!result) throw new Error('useCard did not run');
    return result;
}

describe('React card click action', () => {
    it('a wide episode React card resumes on click', () => {
        expect(card(episode, { shape: CardShape.BackdropOverflow }).action).toBe(ItemAction.Resume);
        expect(card(episode, { shape: CardShape.Backdrop }).action).toBe(ItemAction.Resume);
    });

    it('a mixed shape resolved to a wide one resumes', () => {
        const wide = { ...movie, PrimaryImageAspectRatio: 16 / 9 } as ItemDto;
        expect(card(wide, { shape: CardShape.Mixed }).action).toBe(ItemAction.Resume);
    });

    it('a portrait React card links', () => {
        const { action, dataAttributes } = card(movie, { shape: CardShape.PortraitOverflow });
        expect(action).toBe(ItemAction.Link);
        expect(dataAttributes['data-clickplays']).toBeUndefined();
    });

    it('a wide virtual film React card links', () => {
        expect(card(virtualMovie, { shape: CardShape.BackdropOverflow }).action).toBe(ItemAction.Link);
    });

    it('an explicit action wins', () => {
        const { action, dataAttributes } = card(episode, {
            shape: CardShape.BackdropOverflow,
            action: ItemAction.PlayAllFromHere
        });
        expect(action).toBe(ItemAction.PlayAllFromHere);
        expect(dataAttributes['data-clickplays']).toBeUndefined();
    });

    it('a wide React card is marked for Open', () => {
        expect(card(episode, { shape: CardShape.BackdropOverflow }).dataAttributes['data-clickplays']).toBe('true');
    });

    it('a wide React card resumes on a phone tap', () => {
        const markup = renderToStaticMarkup(
            <CardOverlayButtons item={episode} cardOptions={{}} clickPlays />
        );
        const div = document.createElement('div');
        div.innerHTML = markup;
        const link = div.querySelector('a') as HTMLElement;
        expect(link.classList.contains('itemAction')).toBe(true);
        expect(link.getAttribute('data-action')).toBe(ItemAction.Resume);
    });

    it('a phone tap on other React cards keeps the link', () => {
        const div = document.createElement('div');
        div.innerHTML = renderToStaticMarkup(<CardOverlayButtons item={movie} cardOptions={{}} />);
        const link = div.querySelector('a') as HTMLElement;
        expect(link.classList.contains('itemAction')).toBe(false);
        expect(link.hasAttribute('data-action')).toBe(false);
    });
});
