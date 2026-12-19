/**
 * Card image URLs are DERIVED from setCode + collectorNumber, never stored per
 * card, so the catalogue JSON stays ~1.75 MB instead of triple that.
 *
 * Two tiers, both WebP (see scripts/download-lorcana-images.mjs):
 *   card-images/<setCode>/<num>.webp     320w  grid thumbnails
 *   card-images-lg/<setCode>/<num>.webp  674w  detail modal / zoom
 *
 * Primary CDN is the custom Cloudflare R2 domain (`lore-cdn.tcgcount.com`) with
 * an automatic zero-breakage fallback to the legacy `pub-*.r2.dev` endpoint
 * before falling back to the local SVG placeholder.
 */

export const DEFAULT_R2_CDN = 'https://lore-cdn.tcgcount.com';
export const LEGACY_R2_DEV_BASE = 'https://pub-106d2a10ead74810a7ea0e381ff1f0e1.r2.dev';

const ENV_CDN_BASE = (import.meta.env.VITE_R2_CDN_BASE || DEFAULT_R2_CDN).replace(/\/+$/, '');
const RAW_CDN_BASE =
  ENV_CDN_BASE === LEGACY_R2_DEV_BASE ? DEFAULT_R2_CDN : ENV_CDN_BASE;

const BASE_URL = import.meta.env.BASE_URL || '/';

export const DEFAULT_CARD_PLACEHOLDER = `${BASE_URL.replace(/\/+$/, '')}/card-placeholder.svg`;

function localUrl(key: string): string {
  return `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}${key}`;
}

/** Object key relative to public/ — also the R2 key. */
export function cardImageKey(setCode: string, collectorNumber: string, large = false): string {
  const dir = large ? 'card-images-lg' : 'card-images';
  return `${dir}/${setCode}/${collectorNumber}.webp`;
}

export function resolveCardImageUrl(setCode?: string | null, collectorNumber?: string | null, large = false): string {
  if (!setCode || !collectorNumber) return DEFAULT_CARD_PLACEHOLDER;
  const key = cardImageKey(setCode, collectorNumber, large);
  return RAW_CDN_BASE ? `${RAW_CDN_BASE}/${key}` : localUrl(key);
}

/** Resolves the legacy `pub-*.r2.dev` fallback URL for a card image. */
export function resolveLegacyCardImageUrl(
  setCode?: string | null,
  collectorNumber?: string | null,
  large = false
): string {
  if (!setCode || !collectorNumber) return DEFAULT_CARD_PLACEHOLDER;
  return `${LEGACY_R2_DEV_BASE}/${cardImageKey(setCode, collectorNumber, large)}`;
}

/**
 * Fallback chain on <img> error:
 * 1. If primary custom CDN (`lore-cdn.tcgcount.com`) failed, retry legacy `r2.dev` once
 *    at the same resolution tier so HD images keep working during DNS/domain rollout.
 * 2. If `card-images-lg/` failed, cascade to `card-images/` thumbnail (on legacy if
 *    primary already failed, otherwise primary).
 * 3. If still not on legacy `r2.dev` thumbnail, try legacy `r2.dev` thumbnail once.
 * 4. Final fallback: `DEFAULT_CARD_PLACEHOLDER` (stops infinite loops).
 */
export function handleCardImageError(
  e: React.SyntheticEvent<HTMLImageElement, Event>,
  setCode?: string | null,
  collectorNumber?: string | null
) {
  const target = e.currentTarget;
  if (!target) return;
  // Stop the loop once we're already showing the placeholder.
  if (target.src.includes('card-placeholder.svg')) {
    target.dataset.finalError = 'true';
    return;
  }

  const currentSrc = target.src || '';
  const isLarge = currentSrc.includes('card-images-lg/');

  if (setCode && collectorNumber) {
    const isOnLegacy = currentSrc.startsWith(LEGACY_R2_DEV_BASE);
    const isOnPrimary =
      currentSrc.startsWith(DEFAULT_R2_CDN) || (RAW_CDN_BASE && currentSrc.startsWith(RAW_CDN_BASE));

    // 1. Primary custom CDN -> legacy r2.dev (same resolution tier) once
    if (isOnPrimary && !isOnLegacy && target.dataset.triedLegacy !== 'true') {
      target.dataset.triedLegacy = 'true';
      const legacyUrl = resolveLegacyCardImageUrl(setCode, collectorNumber, isLarge);
      if (currentSrc !== legacyUrl) {
        target.src = legacyUrl;
        return;
      }
    }

    // 2. Large -> thumbnail (use legacy if we already fell back from primary)
    if (isLarge) {
      const thumbUrl =
        target.dataset.triedLegacy === 'true' || isOnLegacy
          ? resolveLegacyCardImageUrl(setCode, collectorNumber, false)
          : resolveCardImageUrl(setCode, collectorNumber, false);
      if (currentSrc !== thumbUrl) {
        target.src = thumbUrl;
        return;
      }
    }

    // 3. Any other non-legacy source (e.g. local dev 404) -> legacy r2.dev thumbnail
    if (!isOnLegacy && target.dataset.triedLegacy !== 'true') {
      target.dataset.triedLegacy = 'true';
      const legacyThumb = resolveLegacyCardImageUrl(setCode, collectorNumber, false);
      if (currentSrc !== legacyThumb) {
        target.src = legacyThumb;
        return;
      }
    }
  }

  // 4. Final fallback: Card placeholder SVG
  target.dataset.finalError = 'true';
  target.src = DEFAULT_CARD_PLACEHOLDER;
}

