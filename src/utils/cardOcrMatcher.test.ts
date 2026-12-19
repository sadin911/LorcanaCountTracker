import { describe, expect, it } from 'vitest';
import { ALL_CARDS } from '../data/catalogue';
import {
  extractPrintedCodes,
  matchLorcanaCardsFromOcr,
  normalizeOcrText,
} from './cardOcrMatcher';

describe('cardOcrMatcher', () => {
  it('normalizes OCR slash typos between collector numbers and totals', () => {
    expect(normalizeOcrText('42I204 · EN · 1')).toBe('42/204 · EN · 1');
    expect(normalizeOcrText('42l204 • EN • 1')).toBe('42/204 · EN · 1');
    expect(normalizeOcrText('42|204 EN 1')).toBe('42/204 EN 1');
    expect(normalizeOcrText('042\\204 · EN · 1')).toBe('042/204 · EN · 1');
    expect(normalizeOcrText('4O/2O4 · EN · 1')).toBe('40/204 · EN · 1');
  });

  it('matches full Lorcana printed notation "42/204 · EN · 1" to Elsa (1-42)', () => {
    const matches = matchLorcanaCardsFromOcr('42/204 · EN · 1', ALL_CARDS);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].card.id).toBe('1-42');
    expect(matches[0].card.name).toBe('Elsa');
    expect(matches[0].matchedBy).toBe('printed');
    expect(matches[0].confidence).toBe(1.0);
  });

  it('matches OCR typo variant "42I204 · EN · 1" and "42|204 EN 1" to 1-42', () => {
    const m1 = matchLorcanaCardsFromOcr('42I204 · EN · 1', ALL_CARDS);
    expect(m1[0].card.id).toBe('1-42');

    const m2 = matchLorcanaCardsFromOcr('42l204 · EN · 1', ALL_CARDS);
    expect(m2[0].card.id).toBe('1-42');

    const m3 = matchLorcanaCardsFromOcr('42|204 EN 1', ALL_CARDS);
    expect(m3[0].card.id).toBe('1-42');
  });

  it('matches bare collector fraction "42/204" and boosts when name appears', () => {
    const bare = matchLorcanaCardsFromOcr('42/204', ALL_CARDS);
    expect(bare.some((m) => m.card.collectorNumber === '42')).toBe(true);
    expect(bare[0].card.collectorNumber).toBe('42');

    const withName = matchLorcanaCardsFromOcr('ELSA Spirit of Winter 42/204', ALL_CARDS);
    expect(withName[0].card.id).toBe('1-42');
    expect(withName[0].confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('matches explicit shorthand notations: 1-42, P1-11, s1 42, DLP-1', () => {
    expect(matchLorcanaCardsFromOcr('1-42', ALL_CARDS)[0].card.id).toBe('1-42');
    expect(matchLorcanaCardsFromOcr('P1-11', ALL_CARDS)[0].card.id).toBe('P1-11');
    expect(matchLorcanaCardsFromOcr('p1-11', ALL_CARDS)[0].card.id).toBe('P1-11');
    expect(matchLorcanaCardsFromOcr('s1 42', ALL_CARDS)[0].card.id).toBe('1-42');
    expect(matchLorcanaCardsFromOcr('set 1 42', ALL_CARDS)[0].card.id).toBe('1-42');
    expect(matchLorcanaCardsFromOcr('DLP-1', ALL_CARDS)[0].card.id).toBe('DLP-1');
  });

  it('matches by card name and version when no code is present', () => {
    const matches = matchLorcanaCardsFromOcr('Elsa Spirit of Winter', ALL_CARDS);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].card.id).toBe('1-42');
    expect(matches[0].matchedBy).toBe('name');
  });

  it('extracts structured printed codes accurately', () => {
    const codes = extractPrintedCodes('42/204 · EN · 1');
    expect(codes.some((c) => c.kind === 'printed' && c.collectorNumber === '42' && c.setCode === '1')).toBe(true);
  });

  it('returns empty array for blank or unmatched gibberish input', () => {
    expect(matchLorcanaCardsFromOcr('   ', ALL_CARDS)).toEqual([]);
    expect(matchLorcanaCardsFromOcr('zzzqqqxxx999', ALL_CARDS)).toEqual([]);
  });
});
