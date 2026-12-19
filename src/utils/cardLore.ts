import lorcanaLoreJson from '../data/lorcanaLore.json';
import type { Ink, LorcanaCard } from '../types/card';
import { rarityLabel } from '../types/card';

export interface StoryLoreMeta {
  titleTh: string;
  year: string;
  synopsisTh: string;
  quote: string;
}

interface LorcanaLoreData {
  flavors: Record<string, string>;
  stories: Record<string, StoryLoreMeta>;
}

const loreData = lorcanaLoreJson as LorcanaLoreData;

const FALLBACK_STORY_META: StoryLoreMeta = {
  titleTh: 'ลอร์คานา',
  year: '2023–ปัจจุบัน',
  synopsisTh: 'เรื่องราวและตำนานจากจักรวาล Disney ที่ถูกอัญเชิญผ่านหมึกเวทมนตร์ใน Great Illuminary',
  quote: 'Every story begins with a single drop of ink.',
};

const INK_PHILOSOPHY_TH: Record<Ink, string> = {
  Amber: 'Amber (อำพัน) — พลังแห่งมิตรภาพ การรักษา และการเกื้อกูลทีม',
  Amethyst: 'Amethyst (อเมทิสต์) — เวทมนตร์ลี้ลับ การควบคุม และศาสตร์แห่งการจั่วการ์ด',
  Emerald: 'Emerald (มรกต) — ความพลิ้วไหว ไหวพริบ และการปั่นป่วนจังหวะคู่ต่อสู้',
  Ruby: 'Ruby (ทับทิม) — ความกล้าหาญ พลังโจมตีดุดัน และการเปิดศึกท้าชน',
  Sapphire: 'Sapphire (ไพลิน) — ปัญญา การประดิษฐ์ และการเร่งแหล่งหมึกอย่างชาญฉลาด',
  Steel: 'Steel (เหล็กกล้า) — ความแข็งแกร่ง การป้องกัน และการสร้างความเสียหายแม่นยำ',
};

const ORIGIN_CLASS_TH: Array<{ key: string; desc: string }> = [
  {
    key: 'Storyborn',
    desc: 'Storyborn — Glimmer ที่ถูกอัญเชิญตรงตามเรื่องราวดั้งเดิมของ Disney อย่างซื่อสัตย์',
  },
  {
    key: 'Dreamborn',
    desc: 'Dreamborn — Glimmer ที่ถูกตีความและสร้างสรรค์ขึ้นใหม่จากจินตนาการของ Illumineer',
  },
  {
    key: 'Floodborn',
    desc: 'Floodborn — Glimmer ผู้เปี่ยมพลังจากสายธารหมึกคลั่งที่เปลี่ยนแปลงรูปร่างและทักษะเหนือขีดจำกัด',
  },
];

const TYPE_ROLE_TH: Record<string, string> = {
  Character: 'Character (ตัวละคร) — ออกท้าทายและออกสำรวจเก็บ Lore เพื่อพาเด็คไปสู่ชัยชนะ',
  Song: 'Song (เพลง) — การ์ด Action พิเศษที่ตัวละครสามารถร่วมร้องแทนการจ่ายหมึกได้',
  Action: 'Action (เหตุการณ์/คำสั่ง) — ใช้สร้างจังหวะพลิกเกมทันทีแล้วส่งลงหลุมทิ้งการ์ด',
  Item: 'Item (ไอเทม/สิ่งประดิษฐ์) — วางประจำสนามเพื่อให้เอฟเฟกต์ต่อเนื่องตลอดเกม',
  Location: 'Location (สถานที่) — ปักหลักบนสนามให้ตัวละครเดินทางเข้าประจำการเพื่อเก็บ Lore และรับโบนัส',
};

/** Look up Thai Disney story metadata for a story name. */
export function getStoryMeta(story: string): StoryLoreMeta {
  return loreData.stories[story] ?? loreData.stories['Lorcana'] ?? FALLBACK_STORY_META;
}

/** Look up authentic printed flavor text for a card id (if any). */
export function getOfficialFlavorText(cardId: string): string | undefined {
  return loreData.flavors[cardId];
}

export interface CardLoreResult {
  lore: string;
  flavorText: string;
  isOfficialFlavor: boolean;
}

/** Build the Talingchan-style 3-section Thai lore blurb + flavor quote for any Lorcana card. */
export function getCardLore(card: LorcanaCard): CardLoreResult {
  const storyMeta = getStoryMeta(card.story);

  // Section 1: Disney animation origin
  const section1 = `🎯 ต้นแบบแอนิเมชัน / จักรวาล Disney:\n${storyMeta.titleTh} (${card.story}, ${storyMeta.year}) — ${storyMeta.synopsisTh}`;

  // Section 2: Glimmer & Lorcana role
  const roleParts: string[] = [];
  const originMatch = ORIGIN_CLASS_TH.find((o) => card.classifications.includes(o.key));
  if (originMatch) {
    roleParts.push(originMatch.desc);
  }
  for (const type of card.types) {
    const typeDesc = TYPE_ROLE_TH[type];
    if (typeDesc && !(type === 'Action' && card.types.includes('Song'))) {
      roleParts.push(typeDesc);
    }
  }
  if (card.version) {
    roleParts.push(`มาในบทบาท "${card.version}"`);
  }
  if (card.inks.length > 0) {
    const inkLines = card.inks.map((ink) => INK_PHILOSOPHY_TH[ink]).join(' / ');
    roleParts.push(`ปรัชญาหมึก ${inkLines}`);
  }
  const statTokens: string[] = [];
  if (card.cost !== null) statTokens.push(`ค่าร่าย ${card.cost}`);
  if (card.strength !== null) statTokens.push(`พลังโจมตี ${card.strength}`);
  if (card.willpower !== null) statTokens.push(`พลังต้านทาน ${card.willpower}`);
  if (card.lore !== null) statTokens.push(`ค่าเก็บ Lore ${card.lore}`);
  if (card.moveCost !== null) statTokens.push(`ค่าย้าย ${card.moveCost}`);
  if (statTokens.length > 0) {
    roleParts.push(`ค่าสถานะ: ${statTokens.join(' · ')}`);
  }

  const section2 = `💡 เจาะลึก Glimmer & บทบาทใน Lorcana:\n${roleParts.join(' • ')}`;

  // Section 3: Card trivia
  const inkwellLabel = card.inkwell ? 'Inkable (ใส่บ่อหมึกได้)' : 'Uninkable (ใส่บ่อหมึกไม่ได้)';
  const illustratorText =
    card.illustrators.length > 0 ? card.illustrators.join(', ') : 'Disney Lorcana Studio';
  const section3 =
    `✨ เกร็ดการ์ด:\nชุด ${card.setName} (${card.setCode} #${card.collectorNumber}) • ` +
    `${inkwellLabel} • ระดับ ${rarityLabel(card.rarity)} • วาดโดย ${illustratorText}`;

  const officialFlavor = getOfficialFlavorText(card.id);
  const flavorText = officialFlavor ?? storyMeta.quote;

  return {
    lore: `${section1}\n\n${section2}\n\n${section3}`,
    flavorText,
    isOfficialFlavor: Boolean(officialFlavor),
  };
}
