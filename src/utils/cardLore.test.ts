import { describe, expect, it } from 'vitest';
import cardsJson from '../data/lorcanaCards.json';
import storiesJson from '../data/lorcanaStories.json';
import lorcanaLoreJson from '../data/lorcanaLore.json';
import type { LorcanaCard, LorcanaStory } from '../types/card';
import { getCardLore } from './cardLore';

const cards = cardsJson as LorcanaCard[];
const stories = storiesJson as LorcanaStory[];

describe('cardLore', () => {
  it('maps all 64 Disney stories in Thai with title, year, synopsis, and fallback quote', () => {
    expect(stories.length).toBe(64);
    for (const story of stories) {
      const meta = (lorcanaLoreJson.stories as Record<string, { titleTh: string; year: string; synopsisTh: string; quote: string }>)[story.name];
      expect(meta, `Missing story metadata for "${story.name}"`).toBeDefined();
      expect(meta.titleTh.trim().length).toBeGreaterThan(0);
      expect(meta.year.trim().length).toBeGreaterThan(0);
      expect(meta.synopsisTh.trim().length).toBeGreaterThan(0);
      expect(meta.quote.trim().length).toBeGreaterThan(0);
    }
  });

  it('returns non-empty 3-section Thai lore and non-empty flavorText for all 3,511 cards', () => {
    expect(cards.length).toBe(3511);

    let officialFlavorCount = 0;
    for (const card of cards) {
      const result = getCardLore(card);
      expect(result.lore, `Empty lore for ${card.id}`).toContain('🎯');
      expect(result.lore, `Missing Glimmer section for ${card.id}`).toContain('💡');
      expect(result.lore, `Missing trivia section for ${card.id}`).toContain('✨');
      expect(result.flavorText.trim().length, `Empty flavorText for ${card.id}`).toBeGreaterThan(0);
      if (result.isOfficialFlavor) officialFlavorCount++;
    }

    expect(officialFlavorCount).toBeGreaterThanOrEqual(1900);
  });

  it('marks authentic card flavor quotes as official and falls back cleanly otherwise', () => {
    const withOfficial = cards.find((c) => c.id in lorcanaLoreJson.flavors);
    const withoutOfficial = cards.find((c) => !(c.id in lorcanaLoreJson.flavors));

    expect(withOfficial).toBeDefined();
    if (withOfficial) {
      const lore = getCardLore(withOfficial);
      expect(lore.isOfficialFlavor).toBe(true);
      expect(lore.flavorText).toBe((lorcanaLoreJson.flavors as Record<string, string>)[withOfficial.id]);
    }

    if (withoutOfficial) {
      const lore = getCardLore(withoutOfficial);
      expect(lore.isOfficialFlavor).toBe(false);
      expect(lore.flavorText.length).toBeGreaterThan(0);
    }
  });
});
