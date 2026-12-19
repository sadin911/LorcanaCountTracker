import type { LorcanaCard } from '../types/card';
import { normalizeCollectorNum } from './searchHelpers';

export type OcrMatchReason = 'printed' | 'code' | 'fraction' | 'name';

export interface OcrCardMatch {
  card: LorcanaCard;
  confidence: number;
  matchedBy: OcrMatchReason;
  matchedToken: string;
}

export interface ParsedPrintedCode {
  collectorNumber: string;
  setTotal?: string;
  setCode?: string;
  raw: string;
  kind: 'printed' | 'code' | 'fraction';
}

const KNOWN_SET_TOTALS = new Set([
  '204',
  '216',
  '222',
  '223',
  '224',
  '225',
  '227',
  '229',
  '242',
  '243',
  '247',
  '252',
  '41',
  '39',
  '56',
  '10',
  '16',
  '24',
  '37',
]);

function normalizeNumericToken(raw: string): string {
  // Fix common OCR digit confusions only inside numeric/code tokens
  return raw
    .trim()
    .replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0')
    .replace(/^[Oo]$/, '0')
    .replace(/[Il|](?=\d)|(?<=\d)[Il|]/g, '1');
}

/**
 * Normalizes raw OCR text so Lorcana printed collector notations like
 * `42I204 · EN · 1`, `42|204 • EN • 1`, `42 l 204 EN 1`, `P1-11`, `s1 42`, `DLP-1`
 * can be parsed reliably.
 */
export function normalizeOcrText(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[·•・‧∙⋅]/g, ' · ')
    .replace(/[\\]/g, '/');

  // Fix slash OCR typos (I, l, |, !) strictly between collector number and denominator digits
  // e.g. "42I204", "42 l 204", "42|204", "042!204", "4aI204"
  text = text.replace(
    /\b(\d{1,3}[a-zA-Z]{0,2})\s*[Il|!]\s*(\d{2,3})\b/g,
    '$1/$2'
  );

  // Normalize O->0 inside fraction digits like "4O/2O4" or "O42/204"
  text = text.replace(
    /\b([0-9OoIl|]{1,3}[a-zA-Z]{0,2})\s*\/\s*([0-9OoIl|]{2,3})\b/g,
    (_m, num: string, total: string) => `${normalizeNumericToken(num)}/${normalizeNumericToken(total)}`
  );

  return text.replace(/\s+/g, ' ').trim();
}

function normalizeSetToken(token: string): string {
  const cleaned = token.trim().toLowerCase();
  const stripped = cleaned.replace(/^(?:set|s)(\d+)$/i, '$1');
  return stripped || cleaned;
}

function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts structured Lorcana collector codes from normalized OCR or manual input text.
 */
export function extractPrintedCodes(rawText: string): ParsedPrintedCode[] {
  const text = normalizeOcrText(rawText);
  if (!text) return [];

  const results: ParsedPrintedCode[] = [];
  const seen = new Set<string>();
  const push = (item: ParsedPrintedCode) => {
    const key = `${item.kind}:${item.setCode ?? ''}:${item.collectorNumber}:${item.setTotal ?? ''}`.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(item);
    }
  };

  // 1. Full Lorcana printed footer: "42/204 · EN · 1" or "42/204 EN P1" or "11/P1 · EN · 1"
  const printedRegex =
    /\b(\d{1,3}[a-zA-Z]{0,2})\s*\/\s*([A-Za-z0-9]{1,6})\s*(?:·|-|\s)+\s*(?:EN|FR|DE|IT|JA|JP|ZH|ES|PT)\s*(?:·|-|\s)+\s*([A-Za-z0-9]{1,7})\b/gi;
  for (const m of text.matchAll(printedRegex)) {
    const collectorNumber = normalizeCollectorNum(m[1]);
    const setTotal = m[2];
    const setCode = normalizeSetToken(m[3]);
    push({ collectorNumber, setTotal, setCode, raw: m[0], kind: 'printed' });
  }

  // 2. "s1 42", "set 1 42", "set1 42", "s1-42"
  const setPrefixRegex = /\b(?:set|s)\s*([0-9]{1,2})\s*[-:#/\s]+\s*#?(\d{1,3}[a-zA-Z]{0,2})\b/gi;
  for (const m of text.matchAll(setPrefixRegex)) {
    push({
      setCode: normalizeSetToken(m[1]),
      collectorNumber: normalizeCollectorNum(m[2]),
      raw: m[0],
      kind: 'code',
    });
  }

  // 3. Explicit hyphen/colon codes: "1-42", "P1-11", "DLP-1", "HKDL-2", "Q3-10", "C2-5", "D23-1", "CC1-3"
  const codeRegex = /\b([A-Za-z]{1,7}\d{0,2}|\d{1,2})\s*[-:]\s*#?(\d{1,3}[a-zA-Z]{0,2})\b/g;
  for (const m of text.matchAll(codeRegex)) {
    const rawSet = m[1];
    const rawNum = m[2];
    // Skip common English words followed by hyphenated numbers unless known-looking code
    if (/^(?:en|fr|de|it|no|cost|lore|hp|atk|def)$/i.test(rawSet)) continue;
    push({
      setCode: normalizeSetToken(rawSet),
      collectorNumber: normalizeCollectorNum(rawNum),
      raw: m[0],
      kind: 'code',
    });
  }

  // 4. Bare fractions: "42/204", "042/204", "1/42", "P1/11"
  const fractionRegex = /\b([A-Za-z0-9]{1,6})\s*\/\s*([A-Za-z0-9]{1,4})\b/g;
  for (const m of text.matchAll(fractionRegex)) {
    const left = m[1];
    const right = m[2];
    // Printed card fraction: left is collector number, right is set size (e.g. 42/204)
    if (/^\d{1,3}[a-zA-Z]{0,2}$/.test(left) && /^\d{2,3}$/.test(right)) {
      const rightNum = Number(right);
      if (KNOWN_SET_TOTALS.has(right) || rightNum >= 100 || Number(left.replace(/\D/g, '')) <= rightNum) {
        push({
          collectorNumber: normalizeCollectorNum(left),
          setTotal: right,
          raw: m[0],
          kind: 'fraction',
        });
      }
    }
    // Also allow setCode/collectorNum (e.g. 1/42, P1/11, DLP/1)
    if (/^(?:[A-Za-z]{1,7}\d{0,2}|\d{1,2})$/.test(left) && /^\d{1,3}[a-zA-Z]{0,2}$/.test(right)) {
      if (!KNOWN_SET_TOTALS.has(right) || /^[A-Za-z]/.test(left)) {
        push({
          setCode: normalizeSetToken(left),
          collectorNumber: normalizeCollectorNum(right),
          raw: m[0],
          kind: 'code',
        });
      }
    }
  }

  // 5. Space-separated promo/set + number (e.g. "P1 11", "DLP 1", "1 42") when input is short/code-like
  if (results.length === 0) {
    const trimmed = text.trim();
    const pairMatch = trimmed.match(/^([A-Za-z]{1,7}\d{0,2}|\d{1,2})\s+#?(\d{1,3}[a-zA-Z]{0,2})$/);
    if (pairMatch) {
      push({
        setCode: normalizeSetToken(pairMatch[1]),
        collectorNumber: normalizeCollectorNum(pairMatch[2]),
        raw: pairMatch[0],
        kind: 'code',
      });
    }
  }

  return results;
}

/**
 * Matches Lorcana cards against raw OCR text or manual code input.
 * Returns deduplicated matches ordered by descending confidence.
 */
export function matchLorcanaCardsFromOcr(
  rawText: string,
  catalog: LorcanaCard[],
  maxResults = 8
): OcrCardMatch[] {
  const normalized = normalizeOcrText(rawText);
  if (!normalized || catalog.length === 0) return [];

  const lowerFull = normalizeName(normalized);
  const codes = extractPrintedCodes(rawText);
  const bestById = new Map<string, OcrCardMatch>();

  const record = (card: LorcanaCard, confidence: number, matchedBy: OcrMatchReason, matchedToken: string) => {
    const existing = bestById.get(card.id);
    if (!existing || confidence > existing.confidence) {
      bestById.set(card.id, { card, confidence, matchedBy, matchedToken });
    }
  };

  // Detect any standalone set hint mentioned elsewhere in OCR text (e.g. "· EN · 1" or "The First Chapter")
  const hintedSets = new Set<string>();
  const enSetHint = normalized.match(/\b(?:EN|FR|DE|IT|JA|JP|ZH|ES|PT)\s*(?:·|-|\s)+\s*([A-Za-z0-9]{1,7})\b/i);
  if (enSetHint) {
    hintedSets.add(normalizeSetToken(enSetHint[1]));
  }
  const setWordHint = normalized.match(/\b(?:set|s)\s*(\d{1,2})\b/i);
  if (setWordHint) {
    hintedSets.add(setWordHint[1]);
  }

  // Pass 1: Code / printed collector number matches
  for (const code of codes) {
    for (const card of catalog) {
      const cardNum = normalizeCollectorNum(card.collectorNumber);
      if (cardNum !== code.collectorNumber) continue;

      const cardSet = card.setCode.toLowerCase();
      if (code.kind === 'printed' && code.setCode) {
        if (cardSet === code.setCode.toLowerCase()) {
          record(card, 1.0, 'printed', code.raw);
        }
      } else if (code.kind === 'code' && code.setCode) {
        if (cardSet === code.setCode.toLowerCase()) {
          record(card, 0.96, 'code', code.raw);
        }
      } else if (code.kind === 'fraction') {
        const nameLower = normalizeName(card.name);
        const nameMatches = nameLower.length >= 3 && lowerFull.includes(nameLower);
        const setMatches =
          hintedSets.has(cardSet) ||
          (card.setName.length >= 4 && lowerFull.includes(normalizeName(card.setName)));
        let score = 0.82;
        if (setMatches && nameMatches) score = 0.99;
        else if (setMatches) score = 0.94;
        else if (nameMatches) score = 0.92;
        else if (/^\d+$/.test(card.setCode)) score = 0.85;
        record(card, score, 'fraction', code.raw);
      }
    }
  }

  // Pass 2: Direct exact ID match (for codes like "cp-1", "Coconut-1", etc. without regex surprises)
  const compactQuery = normalized.replace(/\s+/g, '').toLowerCase();
  if (compactQuery.length >= 3 && compactQuery.length <= 20) {
    for (const card of catalog) {
      if (card.id.toLowerCase() === compactQuery) {
        record(card, 0.99, 'code', card.id);
      }
    }
  }

  // Pass 3: Card name & version matching (always run when text contains letters >= 3 chars)
  const hasWords = /[a-zA-Z]{3,}/.test(normalized);
  if (hasWords && lowerFull.length >= 3) {
    for (const card of catalog) {
      const cardNameNorm = normalizeName(card.name);
      const cardVersionNorm = card.version ? normalizeName(card.version) : '';
      const fullCardNorm = cardVersionNorm ? `${cardNameNorm} ${cardVersionNorm}` : cardNameNorm;

      if (cardNameNorm.length < 3) continue;

      if (cardVersionNorm && lowerFull.includes(fullCardNorm)) {
        record(card, 0.9, 'name', card.version ? `${card.name} – ${card.version}` : card.name);
      } else if (cardVersionNorm && lowerFull.includes(cardNameNorm) && lowerFull.includes(cardVersionNorm)) {
        record(card, 0.88, 'name', `${card.name} – ${card.version}`);
      } else if (lowerFull.includes(cardNameNorm)) {
        // Prefer exact match if the user typed just the card name
        const exactBonus = lowerFull === cardNameNorm ? 0.08 : 0;
        const setBonus = hintedSets.has(card.setCode.toLowerCase()) ? 0.05 : 0;
        record(card, Math.min(0.84, 0.68 + exactBonus + setBonus), 'name', card.name);
      }
    }
  }

  return Array.from(bestById.values())
    .sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      // Numbered main sets ahead of promo sets on ties
      const aNum = /^\d+$/.test(a.card.setCode) ? Number(a.card.setCode) : 9999;
      const bNum = /^\d+$/.test(b.card.setCode) ? Number(b.card.setCode) : 9999;
      if (aNum !== bNum) return aNum - bNum;
      return a.card.sortNum - b.card.sortNum || a.card.id.localeCompare(b.card.id);
    })
    .slice(0, maxResults);
}
