import { useEffect, useState, type CSSProperties } from 'react';
import { useCapeSheet } from '../lib/capes';

/**
 * Draws Minecraft skins locally with CSS crops, so previews work for offline skins,
 * downloaded skins and capes without any network render service.
 *
 * Modern 64x64 layout (the coordinates used below):
 *   head front  8,8  8x8     | hat overlay 40,8 8x8
 *   body front  20,20 8x12   | jacket      20,36 8x12
 *   right arm   44,20 4x12   | right sleeve 44,36 4x12
 *   left arm    36,52 4x12   | left sleeve 52,52 4x12
 *   right leg   4,20 4x12    | right pant  4,36 4x12
 *   left leg    20,52 4x12   | left pant   4,52 4x12
 *   cape front  1,1 10x16 and inner side 12,1 10x16 on a 64x32 cape texture
 *
 * Every texture is inspected once (size, slim model, second layer, whether it is empty)
 * and the result is cached for the whole session, so a grid of 30 skins still only
 * decodes each PNG once.
 */

export interface SkinInfo {
  w: number;
  h: number;
  /** 64x32-style texture: no left limbs, no second layer. */
  legacy: boolean;
  /** Alex (3px arms) instead of Steve (4px arms). */
  slim: boolean;
  /** The texture actually has pixels in the hat/jacket/sleeve/pant overlay areas. */
  overlay: boolean;
  /** False when the image could not be decoded or is fully transparent. */
  usable: boolean;
}

const BLANK_INFO: SkinInfo = {
  w: 64,
  h: 64,
  legacy: false,
  slim: false,
  overlay: true,
  usable: true
};

const INFO_CACHE = new Map<string, SkinInfo>();
const INFO_PENDING = new Map<string, Promise<SkinInfo>>();
const INFO_LIMIT = 200;

function remember(src: string, info: SkinInfo) {
  if (INFO_CACHE.size >= INFO_LIMIT) {
    const oldest = INFO_CACHE.keys().next().value;
    if (oldest !== undefined) INFO_CACHE.delete(oldest);
  }
  INFO_CACHE.set(src, info);
}

/* ---------------- built-in fallback (a Steve-looking texture) ---------------- */

let fallback: string | null = null;

/**
 * Drawn in code instead of shipping a PNG, so a broken/missing skin never leaves an
 * invisible character on screen. Uses the same UV rectangles as the real layout.
 */
function fallbackTexture(): string {
  if (fallback) return fallback;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    fallback = '';
    return fallback;
  }
  const paint = (color: string, rects: number[][]) => {
    ctx.fillStyle = color;
    for (const [x, y, w, h] of rects) ctx.fillRect(x, y, w, h);
  };
  const skin = '#c99a6b';
  const hair = '#3a2718';
  const shirt = '#2f8f93';
  const pants = '#3b4a8c';
  const shoes = '#3a3a3a';
  // head: hair block, skin on the four side faces and the chin
  paint(hair, [[0, 0, 32, 16]]);
  paint(skin, [
    [8, 8, 8, 8],
    [0, 8, 8, 8],
    [16, 8, 8, 8],
    [24, 8, 8, 8],
    [16, 0, 8, 8]
  ]);
  // Eyes and mouth, so the fallback face reads as a character and not a blank block.
  paint('#241812', [
    [9, 11, 1, 1],
    [12, 11, 1, 1],
    [10, 14, 3, 1]
  ]);
  paint(shirt, [
    [20, 20, 8, 12],
    [32, 20, 8, 12],
    [16, 20, 4, 12],
    [28, 20, 4, 12],
    [20, 16, 8, 4],
    [28, 16, 8, 4]
  ]);
  paint(shirt, [
    [44, 20, 4, 12],
    [52, 20, 4, 12],
    [40, 20, 4, 12],
    [48, 20, 4, 12],
    [36, 52, 4, 12],
    [44, 52, 4, 12],
    [32, 52, 4, 12],
    [40, 52, 4, 12]
  ]);
  paint(pants, [
    [4, 20, 4, 12],
    [12, 20, 4, 12],
    [0, 20, 4, 12],
    [8, 20, 4, 12],
    [20, 52, 4, 12],
    [28, 52, 4, 12],
    [16, 52, 4, 12],
    [24, 52, 4, 12]
  ]);
  paint(shoes, [[8, 16, 4, 4], [4, 16, 4, 4], [24, 48, 4, 4], [20, 48, 4, 4]]);
  fallback = canvas.toDataURL('image/png');
  return fallback;
}

/* ---------------- texture probing ---------------- */

function analyze(img: HTMLImageElement): SkinInfo {
  const w = img.naturalWidth || 64;
  const h = img.naturalHeight || 64;
  const legacy = w >= h * 2;
  const result: SkinInfo = { w, h, legacy, slim: false, overlay: true, usable: true };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return result;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    const sx = w / 64;
    const sy = h / 64;
    const opaque = (x: number, y: number) =>
      data[(Math.floor(y * sy) * w + Math.floor(x * sx)) * 4 + 3] > 8;

    let visible = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 8) visible++;
    result.usable = visible > 0;

    // 64x32 skins predate the second layer entirely.
    if (legacy) result.overlay = false;

    if (!legacy) {
      // A slim (Alex) arm is 3px wide and its whole 4px-wide arm block is only half used, so
      // columns 52-55 / 44-47 stay empty. A classic (Steve) arm paints that back face; a classic
      // skin whose artist left the outermost 2 columns blank still fills the inner ones, which is
      // why the outer gutter alone is not enough to decide (that misreads real classic skins).
      let filled = 0;
      let inner = 0;
      let total = 0;
      for (let y = 20; y < 32; y++) {
        for (const x of [54, 55]) {
          total++;
          if (opaque(x, y)) filled++;
        }
        for (const x of [52, 53]) if (opaque(x, y)) inner++;
      }
      for (let y = 52; y < 64; y++) {
        for (const x of [46, 47]) {
          total++;
          if (opaque(x, y)) filled++;
        }
        for (const x of [44, 45]) if (opaque(x, y)) inner++;
      }
      result.slim = filled <= total * 0.25 && inner <= total * 0.1;

      const areas = [
        [40, 8, 8, 8],
        [20, 36, 8, 12],
        [44, 36, 4, 12],
        [52, 52, 4, 12],
        [4, 36, 4, 12],
        [4, 52, 4, 12]
      ];
      result.overlay = areas.some(([ox, oy, ow, oh]) => {
        for (let y = oy; y < oy + oh; y++) {
          for (let x = ox; x < ox + ow; x++) if (opaque(x, y)) return true;
        }
        return false;
      });
    }
  } catch {
    // Canvas can be tainted by a remote image without CORS headers: assume a normal skin.
  }
  return result;
}

function probe(src: string): Promise<SkinInfo> {
  const hit = INFO_CACHE.get(src);
  if (hit) return Promise.resolve(hit);
  const running = INFO_PENDING.get(src);
  if (running) return running;

  const promise = new Promise<SkinInfo>((resolve) => {
    const finish = (info: SkinInfo) => {
      INFO_PENDING.delete(src);
      remember(src, info);
      resolve(info);
    };
    const img = new Image();
    let retried = false;
    img.onload = () => finish(analyze(img));
    img.onerror = () => {
      // Some hosts block CORS: try once more without it so the skin still renders.
      if (!retried) {
        retried = true;
        img.removeAttribute('crossorigin');
        img.src = src;
        return;
      }
      finish({ ...BLANK_INFO, usable: false, overlay: false });
    };
    img.crossOrigin = 'anonymous';
    img.src = src;
  });
  INFO_PENDING.set(src, promise);
  return promise;
}

/** Resolves the detected model, so applying a skin never stores the wrong one. */
export async function detectSkinModel(src: string): Promise<'classic' | 'slim'> {
  const info = await probe(src);
  return info.slim ? 'slim' : 'classic';
}

/**
 * Shared texture probe: returns the image to draw (a built-in Steve when the file is
 * missing) plus its real size/legacy/model/overlay info.
 */
export function useSkinTexture(src?: string | null): { src: string; info: SkinInfo; known: boolean } {
  const key = src || '';
  const [info, setInfo] = useState<SkinInfo | null>(() => (key ? INFO_CACHE.get(key) ?? null : null));

  useEffect(() => {
    if (!key) {
      setInfo(null);
      return;
    }
    const cached = INFO_CACHE.get(key);
    if (cached) {
      setInfo(cached);
      return;
    }
    setInfo(null);
    let alive = true;
    probe(key).then((next) => {
      if (alive) setInfo(next);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  const resolved = info && !info.usable ? fallbackTexture() : key || fallbackTexture();
  const effective = info || (key ? BLANK_INFO : { ...BLANK_INFO, overlay: false });
  return { src: resolved, info: effective, known: !!info };
}

/* ---------------- cropping ---------------- */

/**
 * Crops one texture rectangle. x/y/w/h are given in 64x64 grid units, which keeps the
 * UV table readable, and are scaled for HD skins (128x128) and legacy 64x32 skins.
 */
function crop(
  src: string,
  x: number,
  y: number,
  w: number,
  h: number,
  u: number,
  tex: { w: number; h: number } = { w: 64, h: 64 }
): CSSProperties {
  const pxPerTexel = (64 * u) / tex.w;
  return {
    width: w * u,
    height: h * u,
    backgroundImage: `url("${src}")`,
    backgroundRepeat: 'no-repeat',
    backgroundSize: `${tex.w * pxPerTexel}px ${tex.h * pxPerTexel}px`,
    backgroundPosition: `${-x * u}px ${-y * u}px`,
    imageRendering: 'pixelated'
  };
}

/* ---------------- 2D helpers ---------------- */

export function SkinHead({ src, size = 32, className }: { src: string; size?: number; className?: string }) {
  const texture = useSkinTexture(src);
  const u = size / 8;
  return (
    <span
      className={`skin-head ${className || ''}`}
      style={{ width: size, height: size, ...crop(texture.src, 8, 8, 8, 8, u, texture.info) }}
      aria-hidden="true"
    />
  );
}

interface Part {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
  left: number;
  top: number;
  overlay?: { x: number; y: number };
}

export function SkinFigure({
  skin,
  cape,
  unit = 8,
  slim,
  className
}: {
  skin: string;
  cape?: string | null;
  unit?: number;
  slim?: boolean;
  className?: string;
}) {
  const texture = useSkinTexture(skin);
  // Capes arrive as photos of any size; the sheet makes the 10x16 panel sample real artwork.
  const capeSrc = useCapeSheet(cape);
  const capeTex = useSkinTexture(capeSrc);
  const u = unit;
  const legacy = texture.info.legacy;
  const isSlim = slim === undefined ? texture.info.slim : slim && !legacy;

  const armWidth = isSlim ? 3 : 4;
  const modern: Part[] = [
    { key: 'head', x: 8, y: 8, w: 8, h: 8, left: 4, top: 0, overlay: { x: 40, y: 8 } },
    { key: 'body', x: 20, y: 20, w: 8, h: 12, left: 4, top: 8, overlay: { x: 20, y: 36 } },
    {
      key: 'arm-right',
      x: 44,
      y: 20,
      w: armWidth,
      h: 12,
      left: 4 - armWidth,
      top: 8,
      overlay: { x: 44, y: 36 }
    },
    { key: 'arm-left', x: 36, y: 52, w: armWidth, h: 12, left: 12, top: 8, overlay: { x: 52, y: 52 } },
    { key: 'leg-right', x: 4, y: 20, w: 4, h: 12, left: 4, top: 20, overlay: { x: 4, y: 36 } },
    { key: 'leg-left', x: 20, y: 52, w: 4, h: 12, left: 8, top: 20, overlay: { x: 4, y: 52 } }
  ];

  // Legacy 64x32 skins have no left limbs; mirror the right ones.
  const legacyParts: Part[] = [
    { key: 'head', x: 8, y: 8, w: 8, h: 8, left: 4, top: 0 },
    { key: 'body', x: 20, y: 20, w: 8, h: 12, left: 4, top: 8 },
    { key: 'arm-right', x: 44, y: 20, w: 4, h: 12, left: 0, top: 8 },
    { key: 'arm-left', x: 44, y: 20, w: 4, h: 12, left: 12, top: 8 },
    { key: 'leg-right', x: 4, y: 20, w: 4, h: 12, left: 4, top: 20 },
    { key: 'leg-left', x: 4, y: 20, w: 4, h: 12, left: 8, top: 20 }
  ];

  const parts = legacy ? legacyParts : modern;

  return (
    <div className={`skin-figure ${className || ''}`} style={{ width: 16 * u, height: 32 * u }}>
      {capeSrc ? (
        <div
          className="skin-part skin-cape"
          style={{
            position: 'absolute',
            left: 3 * u,
            top: 7 * u,
            ...crop(capeTex.src, 1, 1, 10, 16, u, capeTex.info)
          }}
        />
      ) : null}
      {parts.map((part) => (
        <div key={part.key}>
          <div
            className="skin-part"
            style={{
              position: 'absolute',
              left: part.left * u,
              top: part.top * u,
              ...crop(texture.src, part.x, part.y, part.w, part.h, u, texture.info)
            }}
          />
          {part.overlay && texture.info.overlay ? (
            <div
              className="skin-part skin-overlay"
              style={{
                position: 'absolute',
                left: part.left * u,
                top: part.top * u,
                ...crop(texture.src, part.overlay.x, part.overlay.y, part.w, part.h, u, texture.info)
              }}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** The 3D figure lives in SkinFigure3D.tsx (canvas renderer in skin3d.ts). */
export { SkinFigure3D } from './SkinFigure3D';

/** Small cape-only crop for library cards. */
export function CapePreview({ src, unit = 10, className }: { src: string; unit?: number; className?: string }) {
  const sheet = useCapeSheet(src) ?? src;
  const texture = useSkinTexture(sheet);
  return (
    <span
      className={`cape-preview ${className || ''}`}
      style={{ display: 'inline-block', ...crop(texture.src, 1, 1, 10, 16, unit, texture.info) }}
      aria-hidden="true"
    />
  );
}
