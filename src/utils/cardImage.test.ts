import { describe, it, expect } from 'vitest';
import {
  DEFAULT_R2_CDN,
  LEGACY_R2_DEV_BASE,
  DEFAULT_CARD_PLACEHOLDER,
  cardImageKey,
  resolveCardImageUrl,
  resolveLegacyCardImageUrl,
  handleCardImageError,
} from './cardImage';

function makeImgEvent(src: string, dataset: Record<string, string> = {}) {
  const currentTarget = { src, dataset } as unknown as HTMLImageElement;
  return {
    event: { currentTarget } as React.SyntheticEvent<HTMLImageElement, Event>,
    el: currentTarget,
  };
}

describe('cardImage', () => {
  it('uses lore-cdn.tcgcount.com as primary CDN and preserves legacy r2.dev base', () => {
    expect(DEFAULT_R2_CDN).toBe('https://lore-cdn.tcgcount.com');
    expect(LEGACY_R2_DEV_BASE).toBe('https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev');
  });

  it('builds thumbnail and large object keys', () => {
    expect(cardImageKey('1', '42', false)).toBe('card-images/1/42.webp');
    expect(cardImageKey('1', '42', true)).toBe('card-images-lg/1/42.webp');
  });

  it('resolves primary URLs to lore-cdn.tcgcount.com and legacy fallback URLs to r2.dev', () => {
    expect(resolveCardImageUrl('1', '42')).toBe(
      'https://lore-cdn.tcgcount.com/card-images/1/42.webp'
    );
    expect(resolveCardImageUrl('1', '42', true)).toBe(
      'https://lore-cdn.tcgcount.com/card-images-lg/1/42.webp'
    );
    expect(resolveLegacyCardImageUrl('1', '42')).toBe(
      'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev/card-images/1/42.webp'
    );
    expect(resolveLegacyCardImageUrl('1', '42', true)).toBe(
      'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev/card-images-lg/1/42.webp'
    );
    expect(resolveCardImageUrl(null, '42')).toBe(DEFAULT_CARD_PLACEHOLDER);
    expect(resolveLegacyCardImageUrl('1', null)).toBe(DEFAULT_CARD_PLACEHOLDER);
  });

  it('falls back from primary large -> legacy large -> legacy thumb -> placeholder', () => {
    const { event, el } = makeImgEvent('https://lore-cdn.tcgcount.com/card-images-lg/1/42.webp');

    handleCardImageError(event, '1', '42');
    expect(el.src).toBe(
      'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev/card-images-lg/1/42.webp'
    );
    expect(el.dataset.triedLegacy).toBe('true');

    handleCardImageError(event, '1', '42');
    expect(el.src).toBe(
      'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev/card-images/1/42.webp'
    );

    handleCardImageError(event, '1', '42');
    expect(el.src).toBe(DEFAULT_CARD_PLACEHOLDER);
    expect(el.dataset.finalError).toBe('true');

    // Does not loop once placeholder is set
    handleCardImageError(event, '1', '42');
    expect(el.src).toBe(DEFAULT_CARD_PLACEHOLDER);
  });

  it('falls back from primary thumb -> legacy thumb -> placeholder', () => {
    const { event, el } = makeImgEvent('https://lore-cdn.tcgcount.com/card-images/5/12.webp');

    handleCardImageError(event, '5', '12');
    expect(el.src).toBe(
      'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev/card-images/5/12.webp'
    );

    handleCardImageError(event, '5', '12');
    expect(el.src).toBe(DEFAULT_CARD_PLACEHOLDER);
  });
});
