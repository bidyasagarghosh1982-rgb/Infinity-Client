import { useEffect, useState } from 'react';

/**
 * Minecraft capes are a 64x32 sheet where the cape artwork lives in two 10x16 panels:
 * the inside face at (1,1) and the outside face at (12,1).
 *
 * An imported cape is often just a normal picture (a screenshot, a wallpaper, a 1680x944 PNG),
 * and sampling a 10x16 window out of it shows a dark sliver instead of the art. This module
 * converts any image into a real cape sheet by fitting it into both panels once, then caches it
 * so a grid of capes still decodes each picture a single time.
 */

export const CAPE_WIDTH = 64;
export const CAPE_HEIGHT = 32;
/** Panel rectangle shared by the inside and outside faces. */
const PANEL = { x: 1, y: 1, w: 10, h: 16 };
const PANEL_OFFSET_X = 11;

const SHEETS = new Map<string, string>();
const PENDING = new Map<string, Promise<string>>();
const SHEET_LIMIT = 40;

/** Bounded so a long session does not keep every imported cape sheet in memory. */
function rememberSheet(src: string, sheet: string) {
  if (SHEETS.size >= SHEET_LIMIT && !SHEETS.has(src)) {
    const oldest = SHEETS.keys().next().value;
    if (oldest !== undefined) SHEETS.delete(oldest);
  }
  SHEETS.set(src, sheet);
}

function isCapeSheet(w: number, h: number): boolean {
  // 64x32 is the modern sheet; 22x17 is the pre-1.9 one and still samples correctly.
  return (w === 64 && h === 32) || (w === 22 && h === 17);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that cape image'));
    img.src = src;
  });
}

/** Draws the picture into one 10x16 panel, cropped to fill it (no stretching, no empty edges). */
function paintPanel(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number) {
  const scale = Math.max(PANEL.w / img.naturalWidth, PANEL.h / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, PANEL.y, PANEL.w, PANEL.h);
  ctx.clip();
  ctx.drawImage(img, x + (PANEL.w - w) / 2, PANEL.y + (PANEL.h - h) / 2, w, h);
  ctx.restore();
}

/** True when the image is a photo-sized picture rather than a cape sheet. */
export function needsCapeSheet(src: string): Promise<boolean> {
  return loadImage(src)
    .then((img) => !isCapeSheet(img.naturalWidth, img.naturalHeight))
    .catch(() => false);
}

/** Returns a 64x32 cape sheet for any cape image; already-valid sheets pass through untouched. */
export function ensureCapeSheet(src: string): Promise<string> {
  const cached = SHEETS.get(src);
  if (cached) return Promise.resolve(cached);
  const running = PENDING.get(src);
  if (running) return running;

  const job = loadImage(src)
    .then((img) => {
      if (isCapeSheet(img.naturalWidth, img.naturalHeight)) return src;
      const canvas = document.createElement('canvas');
      canvas.width = CAPE_WIDTH;
      canvas.height = CAPE_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) return src;
      paintPanel(ctx, img, PANEL.x);
      paintPanel(ctx, img, PANEL.x + PANEL_OFFSET_X);
      return canvas.toDataURL('image/png');
    })
    .catch(() => src)
    .then((sheet) => {
      PENDING.delete(src);
      rememberSheet(src, sheet);
      return sheet;
    });

  PENDING.set(src, job);
  return job;
}

/** React helper: the cape sheet for `src`, falling back to the original while it loads. */
export function useCapeSheet(src?: string | null): string | null {
  const [sheet, setSheet] = useState<string | null>(src ?? null);

  useEffect(() => {
    if (!src) {
      setSheet(null);
      return;
    }
    let alive = true;
    setSheet(SHEETS.get(src) ?? src);
    ensureCapeSheet(src).then((next) => {
      if (alive) setSheet(next);
    });
    return () => {
      alive = false;
    };
  }, [src]);

  return sheet;
}
