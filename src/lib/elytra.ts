/**
 * Minecraft elytra wing textures.
 *
 * The worn elytra is a 64x32 sheet whose wing panels are the rectangle at (36,2) for the
 * outside face and (24,2) for the inside, 10x20 each. Built-in designs here are painted in
 * code (no borrowed artwork), and an imported picture is fitted into both panels so a
 * wallpaper-sized PNG still lands on the wings instead of showing an empty strip.
 */

export const ELYTRA_WIDTH = 64;
export const ELYTRA_HEIGHT = 32;

const WING = { w: 10, h: 20 };
const PANELS = [
  { x: 24, y: 2 },
  { x: 36, y: 2 }
];

const cache = new Map<string, string>();
const CACHE_LIMIT = 24;

/** Bounded so switching designs all session does not retain every generated wing sheet. */
function rememberSheet(src: string, sheet: string) {
  if (cache.size >= CACHE_LIMIT && !cache.has(src)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(src, sheet);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that texture'));
    img.src = src;
  });
}

function blankSheet(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas');
  canvas.width = ELYTRA_WIDTH;
  canvas.height = ELYTRA_HEIGHT;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function isSheet(w: number, h: number) {
  return w === ELYTRA_WIDTH && h === ELYTRA_HEIGHT;
}

/** Fits any picture into both wing panels of a fresh 64x32 sheet. */
export async function ensureElytraSheet(src: string): Promise<string> {
  const hit = cache.get(src);
  if (hit) return hit;
  try {
    const img = await loadImage(src);
    if (isSheet(img.naturalWidth, img.naturalHeight)) {
      rememberSheet(src, src);
      return src;
    }
    const sheet = blankSheet();
    if (!sheet) return src;
    const { canvas, ctx } = sheet;
    for (const panel of PANELS) {
      const scale = Math.max(WING.w / img.naturalWidth, WING.h / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect(panel.x, panel.y, WING.w, WING.h);
      ctx.clip();
      ctx.drawImage(img, panel.x + (WING.w - w) / 2, panel.y + (WING.h - h) / 2, w, h);
      ctx.restore();
    }
    const url = canvas.toDataURL('image/png');
    rememberSheet(src, url);
    return url;
  } catch {
    return src;
  }
}

export interface ElytraDesign {
  id: string;
  name: string;
  blurb: string;
  colors: [string, string];
  pattern: 'sweep' | 'stripes' | 'scales' | 'spark';
}

/** Painted locally, so the gallery ships without any third-party texture files. */
export const ELYTRA_DESIGNS: ElytraDesign[] = [
  { id: 'aurora', name: 'Aurora', blurb: 'Violet to cyan sweep', colors: ['#8b5cf6', '#22d3ee'], pattern: 'sweep' },
  { id: 'ember', name: 'Ember', blurb: 'Molten orange bands', colors: ['#f97316', '#7c2d12'], pattern: 'stripes' },
  { id: 'void', name: 'Void', blurb: 'Deep indigo with stars', colors: ['#1e1b4b', '#4c1d95'], pattern: 'spark' },
  { id: 'frost', name: 'Frost', blurb: 'Pale ice scales', colors: ['#a5f3fc', '#3b82f6'], pattern: 'scales' },
  { id: 'mint', name: 'Mint', blurb: 'Soft green gradient', colors: ['#6ee7b7', '#0f766e'], pattern: 'sweep' },
  { id: 'gilded', name: 'Gilded', blurb: 'Gold leaf with shine', colors: ['#fcd34d', '#92400e'], pattern: 'stripes' }
];

function hashPixels(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Renders one built-in design to a data URL (cached for the session). */
export function elytraDesignTexture(design: ElytraDesign): string {
  const key = `design:${design.id}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const sheet = blankSheet();
  if (!sheet) return '';
  const { canvas, ctx } = sheet;
  const [from, to] = design.colors;

  for (const panel of PANELS) {
    const gradient = ctx.createLinearGradient(panel.x, panel.y, panel.x + WING.w, panel.y + WING.h);
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    ctx.fillStyle = gradient;
    ctx.fillRect(panel.x, panel.y, WING.w, WING.h);

    ctx.save();
    ctx.beginPath();
    ctx.rect(panel.x, panel.y, WING.w, WING.h);
    ctx.clip();
    if (design.pattern === 'stripes') {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      for (let y = 0; y < WING.h; y += 4) ctx.fillRect(panel.x, panel.y + y, WING.w, 2);
    } else if (design.pattern === 'scales') {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      for (let y = 0; y < WING.h; y += 4) {
        for (let x = (y / 4) % 2 === 0 ? 0 : 2; x < WING.w; x += 4) ctx.fillRect(panel.x + x, panel.y + y, 3, 3);
      }
    } else if (design.pattern === 'spark') {
      const rand = hashPixels(design.id);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = rand() > 0.55 ? 'rgba(255,255,255,0.9)' : 'rgba(167,139,250,0.7)';
        ctx.fillRect(panel.x + Math.floor(rand() * WING.w), panel.y + Math.floor(rand() * WING.h), 1, 1);
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(panel.x, panel.y + WING.h);
      ctx.lineTo(panel.x + WING.w, panel.y + WING.h * 0.35);
      ctx.lineTo(panel.x + WING.w, panel.y + WING.h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // A dark hem so the wings read as one piece on a dark background.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (const panel of PANELS) ctx.fillRect(panel.x, panel.y + WING.h - 1, WING.w, 1);

  const url = canvas.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

/** Texture coordinates used by the preview component. */
export const ELYTRA_PANELS = PANELS;
export const ELYTRA_PANEL_SIZE = WING;
