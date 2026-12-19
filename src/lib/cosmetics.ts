/**
 * Built-in launcher cosmetics.
 *
 * Everything here is generated in the browser at runtime: no Mojang texture is shipped or
 * redistributed. Capes are painted onto the canonical 64x32 cape sheet so the launcher's existing
 * cape preview can display them unchanged.
 *
 * These are launcher-side looks (profile card, launcher preview). Unmodded Minecraft does not
 * receive them over the network, which the Cosmetics page states plainly.
 */

import bedrockSkin from '../assets/bedrock_skin.png';

export type CosmeticSlot = 'head' | 'shirt' | 'pants' | 'aura' | 'cape';

export interface CosmeticItem {
  id: string;
  slot: CosmeticSlot;
  name: string;
  /** Gradient used for the swatch and the preview. */
  colors: [string, string];
  /** Accent stripe / trim colour. */
  trim?: string;
  /** Cape artwork variant. */
  pattern?: 'stripe' | 'split' | 'stars' | 'plain';
}

export interface CosmeticLoadout {
  head: string;
  shirt: string;
  pants: string;
  aura: string;
  cape: string;
}

export const EMPTY_LOADOUT: CosmeticLoadout = { head: '', shirt: '', pants: '', aura: '', cape: '' };

export const SLOTS: { slot: CosmeticSlot; label: string; hint: string }[] = [
  { slot: 'head', label: 'Heads', hint: 'Hats and headgear drawn over your skin head.' },
  { slot: 'shirt', label: 'Shirts', hint: 'A launcher-side shirt colour for your profile.' },
  { slot: 'pants', label: 'Pants', hint: 'Trouser colour for the profile preview.' },
  { slot: 'aura', label: 'Auras', hint: 'A soft glow behind your head. Static in performance mode.' },
  { slot: 'cape', label: 'Capes', hint: 'Ready-made capes on the standard 64x32 sheet.' }
];

/**
 * Launcher-side Bedrock look: an original 64x64 skin sheet drawn for this project, so the full
 * figure can wear a hoodie and the blocky cape colours without shipping any Mojang texture.
 * Vite bundles the PNG, so the path also works when the app loads over file://.
 */
export const BEDROCK_SKIN_SRC: string = bedrockSkin;

const HEADS: CosmeticItem[] = [
  { id: 'head-bedrock', slot: 'head', name: 'Bedrock', colors: ['#2e7d32', '#4b2c12'], trim: '#22d3ee' },
  { id: 'head-cap', slot: 'head', name: 'Cap', colors: ['#f2e9ff', '#9e6cf7'], trim: '#2b1b45' },
  { id: 'head-beanie', slot: 'head', name: 'Beanie', colors: ['#5fd3a8', '#1f7d63'], trim: '#0f2f27' },
  { id: 'head-crown', slot: 'head', name: 'Crown', colors: ['#f4b149', '#b06d12'], trim: '#fff3c4' },
  { id: 'head-visor', slot: 'head', name: 'Visor', colors: ['#7de3ff', '#2f7fa8'], trim: '#0d2b3a' },
  { id: 'head-horns', slot: 'head', name: 'Horns', colors: ['#ef6b7a', '#7c1f2c'], trim: '#ffd9de' },
  { id: 'head-headset', slot: 'head', name: 'Headset', colors: ['#c9b6ff', '#4b3a78'], trim: '#7de3ff' }
];

const SHIRTS: CosmeticItem[] = [
  { id: 'shirt-varsity', slot: 'shirt', name: 'Varsity', colors: ['#f2e9ff', '#9e6cf7'], trim: '#2b1b45' },
  { id: 'shirt-neon', slot: 'shirt', name: 'Neon', colors: ['#7de3ff', '#9e6cf7'], trim: '#0b0718' },
  { id: 'shirt-mono', slot: 'shirt', name: 'Monochrome', colors: ['#d8d2e8', '#4a4258'], trim: '#14101f' },
  { id: 'shirt-aurora', slot: 'shirt', name: 'Aurora', colors: ['#5fd3a8', '#7de3ff'], trim: '#123a44' },
  { id: 'shirt-ember', slot: 'shirt', name: 'Ember', colors: ['#f4b149', '#ef6b7a'], trim: '#3a1414' },
  { id: 'shirt-mint', slot: 'shirt', name: 'Mint', colors: ['#b8f5c8', '#3f9c6a'], trim: '#123025' }
];

const PANTS: CosmeticItem[] = [
  { id: 'pants-cargo', slot: 'pants', name: 'Cargo', colors: ['#8c7a5a', '#4a3f2c'], trim: '#d9c9a3' },
  { id: 'pants-denim', slot: 'pants', name: 'Denim', colors: ['#5878a8', '#26344d'], trim: '#a9c2e6' },
  { id: 'pants-neon', slot: 'pants', name: 'Neon Trim', colors: ['#221a33', '#120c1f'], trim: '#7de3ff' },
  { id: 'pants-camo', slot: 'pants', name: 'Camo', colors: ['#4e6b3c', '#2a3c20'], trim: '#7d9b63' },
  { id: 'pants-tailored', slot: 'pants', name: 'Tailored', colors: ['#2c1e40', '#1a1130'], trim: '#9e6cf7' }
];

const AURAS: CosmeticItem[] = [
  { id: 'aura-violet', slot: 'aura', name: 'Violet', colors: ['#9e6cf7', '#5c8cff'] },
  { id: 'aura-aqua', slot: 'aura', name: 'Aqua', colors: ['#5fd3a8', '#7de3ff'] },
  { id: 'aura-ember', slot: 'aura', name: 'Ember', colors: ['#f4b149', '#ef6b7a'] },
  { id: 'aura-void', slot: 'aura', name: 'Void', colors: ['#6a5acd', '#12081f'] }
];

const CAPES: CosmeticItem[] = [
  { id: 'cape-midnight', slot: 'cape', name: 'Midnight', colors: ['#221a33', '#12081f'], trim: '#9e6cf7', pattern: 'stripe' },
  { id: 'cape-aurora', slot: 'cape', name: 'Aurora', colors: ['#5fd3a8', '#7de3ff'], trim: '#9e6cf7', pattern: 'split' },
  { id: 'cape-ember', slot: 'cape', name: 'Ember', colors: ['#f4b149', '#ef6b7a'], trim: '#3a1414', pattern: 'plain' },
  { id: 'cape-frost', slot: 'cape', name: 'Frost', colors: ['#dff3ff', '#7de3ff'], trim: '#2f7fa8', pattern: 'stars' },
  { id: 'cape-sunset', slot: 'cape', name: 'Sunset', colors: ['#ef6b7a', '#f4b149'], trim: '#4a1f2c', pattern: 'split' },
  { id: 'cape-deepsea', slot: 'cape', name: 'Deep Sea', colors: ['#123a44', '#2f7fa8'], trim: '#7de3ff', pattern: 'stripe' },
  { id: 'cape-starfall', slot: 'cape', name: 'Starfall', colors: ['#1a1130', '#4b3a78'], trim: '#f2e9ff', pattern: 'stars' },
  { id: 'cape-void', slot: 'cape', name: 'Void', colors: ['#12081f', '#3a1f52'], trim: '#c9b6ff', pattern: 'plain' }
];

export const COSMETICS: CosmeticItem[] = [...HEADS, ...SHIRTS, ...PANTS, ...AURAS, ...CAPES];

export function cosmeticsFor(slot: CosmeticSlot): CosmeticItem[] {
  return COSMETICS.filter((item) => item.slot === slot);
}

export function cosmeticById(id: string | undefined | null): CosmeticItem | null {
  if (!id) return null;
  return COSMETICS.find((item) => item.id === id) || null;
}

/** Equipped cosmetics in the shape the 3D renderer takes. */
export function equippedLook(loadout?: Partial<CosmeticLoadout> | null): {
  head?: string;
  shirt?: [string, string];
  pants?: [string, string];
  aura?: [string, string];
} {
  const head = cosmeticById(loadout?.head);
  const shirt = cosmeticById(loadout?.shirt);
  const pants = cosmeticById(loadout?.pants);
  const aura = cosmeticById(loadout?.aura);
  return {
    head: head?.slot === 'head' ? head.id : undefined,
    shirt: shirt?.slot === 'shirt' ? shirt.colors : undefined,
    pants: pants?.slot === 'pants' ? pants.colors : undefined,
    aura: aura?.slot === 'aura' ? aura.colors : undefined
  };
}

/** Cape sheet for the equipped cape cosmetic, or null when none is equipped. */
export function equippedCape(loadout?: Partial<CosmeticLoadout> | null): string | null {
  const cape = cosmeticById(loadout?.cape);
  return cape?.slot === 'cape' ? capeSheet(cape) || null : null;
}

/** Solid gradient for swatches; the CSS uses the same two colours as the preview. */
export function swatchBackground(item: CosmeticItem): string {
  return `linear-gradient(135deg, ${item.colors[0]}, ${item.colors[1]})`;
}

const capeCache = new Map<string, string>();

/**
 * Paints a cape onto a transparent 64x32 sheet (the vanilla cape layout: the cape face lives at
 * x=1..10, y=1..16). Returns a PNG data URL, or '' where there is no DOM (unit tests, SSR).
 */
export function capeSheet(item: CosmeticItem): string {
  if (item.slot !== 'cape') return '';
  const cached = capeCache.get(item.id);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const [from, to] = item.colors;
  const trim = item.trim || from;

  const fill = ctx.createLinearGradient(0, 1, 0, 17);
  fill.addColorStop(0, from);
  fill.addColorStop(1, to);
  ctx.fillStyle = fill;
  ctx.fillRect(1, 1, 10, 16);

  if (item.pattern === 'stripe') {
    ctx.fillStyle = trim;
    ctx.fillRect(1, 1, 10, 2);
    ctx.globalAlpha = 0.55;
    ctx.fillRect(1, 13, 10, 2);
    ctx.globalAlpha = 1;
  } else if (item.pattern === 'split') {
    ctx.fillStyle = trim;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(1, 1, 5, 16);
    ctx.globalAlpha = 1;
  } else if (item.pattern === 'stars') {
    ctx.fillStyle = trim;
    const stars: [number, number][] = [
      [3, 4],
      [7, 6],
      [4, 9],
      [8, 12],
      [2, 13],
      [6, 3]
    ];
    for (const [x, y] of stars) ctx.fillRect(x, y, 1, 1);
  }

  // A one-pixel trim along the bottom edge reads as a hem in the preview.
  ctx.fillStyle = trim;
  ctx.globalAlpha = 0.8;
  ctx.fillRect(1, 16, 10, 1);
  ctx.globalAlpha = 1;

  const url = canvas.toDataURL('image/png');
  capeCache.set(item.id, url);
  return url;
}
