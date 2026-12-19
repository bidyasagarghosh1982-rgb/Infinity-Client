/**
 * Software 3D renderer for Minecraft player models (skin previews).
 *
 * The old preview built the figure from ~80 CSS 3D planes. Browsers sort those planes
 * loosely and split them badly where they cross, so pixels flickered, vanished or showed
 * the wrong part of the skin. This renderer draws the same boxes into a canvas with a
 * z-buffer instead:
 *
 *  - only the visible pixels of each face are written (faces that point away are skipped,
 *    and parts hidden behind other parts lose the depth test, so inner/"underground" faces
 *    never show through the outer surface),
 *  - skin texels are sampled 1:1 from the texture, so every pixel lands on its real face
 *    (left/right sides, overlays and HD skins included),
 *  - the second layer is inflated by half a texel like the vanilla game, so no gaps or
 *    z-fighting appear at the edges,
 *  - geometry that leaves the canvas is clipped pixel by pixel.
 */

import { cosmeticById } from '../lib/cosmetics';

export interface TexImage {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

/* ------------------------------------------------------------------ textures */

const TEX_CACHE = new Map<string, Promise<TexImage | null>>();

export function loadSkinPixels(src: string): Promise<TexImage | null> {
  const hit = TEX_CACHE.get(src);
  if (hit) return hit;
  const promise = new Promise<TexImage | null>((resolve) => {
    const finish = (img: HTMLImageElement | null) => {
      if (!img) {
        resolve(null);
        return;
      }
      try {
        const w = img.naturalWidth || 64;
        const h = img.naturalHeight || 64;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, w, h);
        resolve({ w, h, data: pixels.data });
      } catch {
        // Canvas tainted by a remote image without CORS headers.
        resolve(null);
      }
    };
    const img = new Image();
    let retried = false;
    img.onload = () => finish(img);
    img.onerror = () => {
      if (!retried) {
        retried = true;
        img.removeAttribute('crossorigin');
        img.src = src;
        return;
      }
      finish(null);
    };
    img.crossOrigin = 'anonymous';
    img.src = src;
  });
  if (TEX_CACHE.size > 400) TEX_CACHE.clear();
  TEX_CACHE.set(src, promise);
  return promise;
}

let steve: TexImage | null = null;

/** Same Steve-looking fallback as the 2D crops, as raw pixels. */
export function stevePixels(): TexImage {
  if (steve) return steve;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    steve = { w: 64, h: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
    return steve;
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
  paint(hair, [[0, 0, 32, 16]]);
  paint(skin, [
    [8, 8, 8, 8],
    [0, 8, 8, 8],
    [16, 8, 8, 8],
    [24, 8, 8, 8],
    [16, 0, 8, 8]
  ]);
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
  steve = { w: 64, h: 64, data: ctx.getImageData(0, 0, 64, 64).data };
  return steve;
}

/* ------------------------------------------------------------------ maths */

type V3 = { x: number; y: number; z: number };
type Mat3 = [number, number, number, number, number, number, number, number, number];

const ID3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function rotMatrix(axis: 'x' | 'y' | 'z', deg: number): Mat3 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  if (axis === 'x') return [1, 0, 0, 0, c, -s, 0, s, c];
  if (axis === 'y') return [c, 0, s, 0, 1, 0, -s, 0, c];
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

function mul(a: Mat3, b: Mat3): Mat3 {
  const out: Mat3 = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}

function applyMat(m: Mat3, x: number, y: number, z: number): V3 {
  return {
    x: m[0] * x + m[1] * y + m[2] * z,
    y: m[3] * x + m[4] * y + m[5] * z,
    z: m[6] * x + m[7] * y + m[8] * z
  };
}

/* ------------------------------------------------------------------ model geometry */

type PartName = 'head' | 'body' | 'armR' | 'armL' | 'legR' | 'legL';
type MapFace = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
type FaceMap = Record<MapFace, [number, number]>;

interface BoxSpec {
  part: PartName;
  x: number;
  y: number;
  w: number;
  h: number;
  d: number;
  faces: FaceMap;
  overlay?: FaceMap;
}

interface DrawFace {
  part: PartName;
  pts: V3[];
  /** 8 values: u0,v0, u1,v1, u2,v2, u3,v3 (in UV units: 1 unit = texture width / 64). */
  uvs: number[];
  n: V3;
  br: number;
  /** Which texture this face samples. Defaults to the skin. */
  kind?: 'cape' | 'elytra';
  /** Flat colour (0-255 RGB) for solid boxes such as hats; skips texture sampling. */
  color?: [number, number, number];
  /** Local rotation applied around pivot3 before the part pose (cape sway, elytra fold). */
  pre?: Mat3;
  pivot3?: [number, number, number];
  /** Cape sway: rotate around its top edge with time. */
  sway?: boolean;
}

/** Directional face light, same values the CSS boxes used. */
const LIGHT = { front: 1.0, back: 0.76, posX: 0.88, negX: 0.7, top: 1.12, bottom: 0.58 };

function partBoxes(slim: boolean, legacy: boolean): BoxSpec[] {
  const aw = slim ? 3 : 4;
  const rArm: FaceMap = slim
    ? { front: [44, 20], right: [40, 20], left: [47, 20], back: [51, 20], top: [44, 16], bottom: [47, 16] }
    : { front: [44, 20], right: [40, 20], left: [48, 20], back: [52, 20], top: [44, 16], bottom: [48, 16] };
  const rArmOverlay: FaceMap = slim
    ? { front: [44, 36], right: [40, 36], left: [47, 36], back: [51, 36], top: [44, 32], bottom: [47, 32] }
    : { front: [44, 36], right: [40, 36], left: [48, 36], back: [52, 36], top: [44, 32], bottom: [48, 32] };
  const lArm: FaceMap = slim
    ? { front: [36, 52], right: [32, 52], left: [39, 52], back: [43, 52], top: [36, 48], bottom: [39, 48] }
    : { front: [36, 52], right: [32, 52], left: [40, 52], back: [44, 52], top: [36, 48], bottom: [40, 48] };
  const lArmOverlay: FaceMap = slim
    ? { front: [52, 52], right: [48, 52], left: [55, 52], back: [59, 52], top: [52, 48], bottom: [55, 48] }
    : { front: [52, 52], right: [48, 52], left: [56, 52], back: [60, 52], top: [52, 48], bottom: [56, 48] };
  const rLeg: FaceMap = { front: [4, 20], right: [0, 20], left: [8, 20], back: [12, 20], top: [4, 16], bottom: [8, 16] };
  const rLegOverlay: FaceMap = {
    front: [4, 36],
    right: [0, 36],
    left: [8, 36],
    back: [12, 36],
    top: [4, 32],
    bottom: [8, 32]
  };
  const lLeg: FaceMap = {
    front: [20, 52],
    right: [16, 52],
    left: [24, 52],
    back: [28, 52],
    top: [20, 48],
    bottom: [24, 48]
  };
  const lLegOverlay: FaceMap = {
    front: [4, 52],
    right: [0, 52],
    left: [8, 52],
    back: [12, 52],
    top: [4, 48],
    bottom: [8, 48]
  };
  return [
    {
      part: 'head',
      x: 0,
      y: -12,
      w: 8,
      h: 8,
      d: 8,
      faces: { front: [8, 8], right: [0, 8], left: [16, 8], back: [24, 8], top: [8, 0], bottom: [16, 0] },
      overlay: { front: [40, 8], right: [32, 8], left: [48, 8], back: [56, 8], top: [40, 0], bottom: [48, 0] }
    },
    {
      part: 'body',
      x: 0,
      y: -2,
      w: 8,
      h: 12,
      d: 4,
      faces: { front: [20, 20], right: [16, 20], left: [28, 20], back: [32, 20], top: [20, 16], bottom: [28, 16] },
      overlay: { front: [20, 36], right: [16, 36], left: [28, 36], back: [32, 36], top: [20, 32], bottom: [28, 32] }
    },
    {
      part: 'armR',
      x: -(4 + aw / 2),
      y: -2,
      w: aw,
      h: 12,
      d: 4,
      faces: rArm,
      overlay: legacy ? undefined : rArmOverlay
    },
    {
      part: 'armL',
      x: 4 + aw / 2,
      y: -2,
      w: aw,
      h: 12,
      d: 4,
      faces: legacy ? rArm : lArm,
      overlay: legacy ? undefined : lArmOverlay
    },
    {
      part: 'legR',
      x: -2,
      y: 10,
      w: 4,
      h: 12,
      d: 4,
      faces: rLeg,
      overlay: legacy ? undefined : rLegOverlay
    },
    {
      part: 'legL',
      x: 2,
      y: 10,
      w: 4,
      h: 12,
      d: 4,
      faces: legacy ? rLeg : lLeg,
      overlay: legacy ? undefined : lLegOverlay
    }
  ];
}

function addBoxFaces(out: DrawFace[], box: BoxSpec, map: FaceMap, inflate: number) {
  const w = box.w;
  const h = box.h;
  const d = box.d;
  const hw = w / 2 + inflate;
  const hh = h / 2 + inflate;
  const hd = d / 2 + inflate;
  const bx = box.x;
  const by = box.y;
  const P = (lx: number, ly: number, lz: number): V3 => ({ x: bx + lx, y: by + ly, z: lz });
  const add = (pts: V3[], uv: [number, number], fw: number, fh: number, n: V3, br: number) => {
    const [u, v] = uv;
    out.push({
      part: box.part,
      pts,
      uvs: [u, v, u + fw, v, u + fw, v + fh, u, v + fh],
      n,
      br
    });
  };
  // front (+z): texture left = -x, top = -y
  add([P(-hw, -hh, hd), P(hw, -hh, hd), P(hw, hh, hd), P(-hw, hh, hd)], map.front, w, h, { x: 0, y: 0, z: 1 }, LIGHT.front);
  // back (-z): seen from behind, texture left = +x
  add([P(hw, -hh, -hd), P(-hw, -hh, -hd), P(-hw, hh, -hd), P(hw, hh, -hd)], map.back, w, h, { x: 0, y: 0, z: -1 }, LIGHT.back);
  // +x side (character's left, viewer's right when facing front): texture left = front (+z)
  add([P(hw, -hh, hd), P(hw, -hh, -hd), P(hw, hh, -hd), P(hw, hh, hd)], map.left, d, h, { x: 1, y: 0, z: 0 }, LIGHT.posX);
  // -x side (character's right, viewer's left): texture left = back (-z)
  add([P(-hw, -hh, -hd), P(-hw, -hh, hd), P(-hw, hh, hd), P(-hw, hh, -hd)], map.right, d, h, { x: -1, y: 0, z: 0 }, LIGHT.negX);
  // top (-y): texture top = back (-z)
  add([P(-hw, -hh, -hd), P(hw, -hh, -hd), P(hw, -hh, hd), P(-hw, -hh, hd)], map.top, w, d, { x: 0, y: -1, z: 0 }, LIGHT.top);
  // bottom (+y): texture top = front (+z)
  add([P(-hw, hh, hd), P(hw, hh, hd), P(hw, hh, -hd), P(-hw, hh, -hd)], map.bottom, w, d, { x: 0, y: 1, z: 0 }, LIGHT.bottom);
}

/* ------------------------------------------------------------------ cosmetics, cape, elytra */

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Solid-colour box (hats, horns, crown...). */
function addColorBox(
  out: DrawFace[],
  part: PartName,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  color: [number, number, number]
) {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  const P = (lx: number, ly: number, lz: number): V3 => ({ x: cx + lx, y: cy + ly, z: cz + lz });
  const add = (pts: V3[], n: V3, br: number) => {
    out.push({ part, pts, uvs: [0, 0, 0, 0, 0, 0, 0, 0], n, br, color });
  };
  add([P(-hw, -hh, hd), P(hw, -hh, hd), P(hw, hh, hd), P(-hw, hh, hd)], { x: 0, y: 0, z: 1 }, LIGHT.front);
  add([P(hw, -hh, -hd), P(-hw, -hh, -hd), P(-hw, hh, -hd), P(hw, hh, -hd)], { x: 0, y: 0, z: -1 }, LIGHT.back);
  add([P(hw, -hh, hd), P(hw, -hh, -hd), P(hw, hh, -hd), P(hw, hh, hd)], { x: 1, y: 0, z: 0 }, LIGHT.posX);
  add([P(-hw, -hh, -hd), P(-hw, -hh, hd), P(-hw, hh, hd), P(-hw, hh, -hd)], { x: -1, y: 0, z: 0 }, LIGHT.negX);
  add([P(-hw, -hh, -hd), P(hw, -hh, -hd), P(hw, -hh, hd), P(-hw, -hh, hd)], { x: 0, y: -1, z: 0 }, LIGHT.top);
  add([P(-hw, hh, hd), P(hw, hh, hd), P(hw, hh, -hd), P(-hw, hh, -hd)], { x: 0, y: 1, z: 0 }, LIGHT.bottom);
}

interface Rect {
  u: number;
  v: number;
  w: number;
  h: number;
}

/** Textured box with its own UV rectangles (used for the 3D cape and elytra). */
function addCustomBox(
  out: DrawFace[],
  part: PartName,
  kind: 'cape' | 'elytra',
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  faces: { front: Rect; back: Rect; left: Rect; right: Rect; top: Rect; bottom: Rect },
  bright: { front: number; back: number; left: number; right: number; top: number; bottom: number },
  pre?: Mat3,
  pivot3?: [number, number, number],
  sway?: boolean
) {
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  const P = (lx: number, ly: number, lz: number): V3 => ({ x: cx + lx, y: cy + ly, z: cz + lz });
  const add = (pts: V3[], r: Rect, n: V3, br: number) => {
    out.push({
      part,
      pts,
      n,
      br,
      kind,
      pre,
      pivot3,
      sway,
      uvs: [r.u, r.v, r.u + r.w, r.v, r.u + r.w, r.v + r.h, r.u, r.v + r.h]
    });
  };
  add([P(-hw, -hh, hd), P(hw, -hh, hd), P(hw, hh, hd), P(-hw, hh, hd)], faces.front, { x: 0, y: 0, z: 1 }, bright.front);
  add([P(hw, -hh, -hd), P(-hw, -hh, -hd), P(-hw, hh, -hd), P(hw, hh, -hd)], faces.back, { x: 0, y: 0, z: -1 }, bright.back);
  add([P(hw, -hh, hd), P(hw, -hh, -hd), P(hw, hh, -hd), P(hw, hh, hd)], faces.left, { x: 1, y: 0, z: 0 }, bright.left);
  add([P(-hw, -hh, -hd), P(-hw, -hh, hd), P(-hw, hh, hd), P(-hw, hh, -hd)], faces.right, { x: -1, y: 0, z: 0 }, bright.right);
  add([P(-hw, -hh, -hd), P(hw, -hh, -hd), P(hw, -hh, hd), P(-hw, -hh, hd)], faces.top, { x: 0, y: -1, z: 0 }, bright.top);
  add([P(-hw, hh, hd), P(hw, hh, hd), P(hw, hh, -hd), P(-hw, hh, -hd)], faces.bottom, { x: 0, y: 1, z: 0 }, bright.bottom);
}

/** Cape: a 10x16x1.2 slab hanging behind the shoulders. It sways a little around its top edge. */
function addCapeFaces(out: DrawFace[]) {
  const panel: Rect = { u: 1, v: 1, w: 10, h: 16 };
  const edge: Rect = { u: 1, v: 1, w: 1, h: 16 };
  const top: Rect = { u: 1, v: 1, w: 10, h: 1 };
  const bot: Rect = { u: 1, v: 16, w: 10, h: 1 };
  addCustomBox(
    out,
    'body',
    'cape',
    0,
    9,
    -3.2,
    10,
    16,
    1.2,
    { front: panel, back: panel, left: edge, right: edge, top, bottom: bot },
    { front: 0.62, back: 0.88, left: 0.72, right: 0.72, top: 0.9, bottom: 0.55 },
    undefined,
    [0, 1, -2.6],
    true
  );
}

/** Elytra: two folded wing slabs on the back, each angled out and back like the game. */
function addElytraFaces(out: DrawFace[]) {
  for (const side of [-1, 1] as const) {
    const panel: Rect = side < 0 ? { u: 36, v: 2, w: 10, h: 20 } : { u: 24, v: 2, w: 10, h: 20 };
    const edge: Rect = { u: panel.u, v: panel.v, w: 1, h: 20 };
    const top: Rect = { u: panel.u, v: panel.v, w: 10, h: 1 };
    const bot: Rect = { u: panel.u, v: panel.v + 19, w: 10, h: 1 };
    const pre = mul(rotMatrix('z', side < 0 ? 8 : -8), rotMatrix('y', side < 0 ? -24 : 24));
    addCustomBox(
      out,
      'body',
      'elytra',
      side * 3.9,
      8.6,
      -3.9,
      5.6,
      16,
      1.4,
      { front: panel, back: panel, left: edge, right: edge, top, bottom: bot },
      { front: 0.6, back: 0.92, left: 0.74, right: 0.74, top: 0.95, bottom: 0.55 },
      pre,
      [side * 1.2, 1, -2.8]
    );
  }
}

const HEAD_COSMETIC_CACHE = new Map<string, DrawFace[]>();

/** 3D headgear for the equipped head cosmetic, built from solid boxes in head space. */
function headCosmeticFaces(id: string): DrawFace[] {
  const hit = HEAD_COSMETIC_CACHE.get(id);
  if (hit) return hit;
  const out: DrawFace[] = [];
  const item = cosmeticById(id);
  if (!item || item.slot !== 'head') {
    HEAD_COSMETIC_CACHE.set(id, out);
    return out;
  }
  const c0 = hexRgb(item.colors[0]);
  const c1 = hexRgb(item.colors[1]);
  const tr = hexRgb(item.trim || item.colors[0]);
  // Head space in the model: the head box spans y = -16 (top) to -8 (neck). The positions below
  // are written with the top at 0, so shift them up by 8 texels.
  const box = (cx: number, cy: number, cz: number, w: number, h: number, d: number, c: [number, number, number]) =>
    addColorBox(out, 'head', cx, cy - 8, cz, w, h, d, c);
  switch (id) {
    case 'head-cap':
      box(0, -9.3, 0, 8.6, 2.6, 8.6, c0);
      box(0, -8.35, 6.0, 8.4, 0.7, 4.2, c1);
      box(0, -10.8, 0, 1.4, 0.6, 1.4, tr);
      break;
    case 'head-beanie':
      box(0, -9.7, 0, 8.8, 4.2, 8.8, c0);
      box(0, -7.9, 0, 9.3, 1.7, 9.3, c1);
      box(0, -12.2, 0, 2.2, 2.2, 2.2, tr);
      break;
    case 'head-crown':
      box(0, -8.9, 0, 8.9, 1.8, 8.9, c0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * 3.6, -10.6, sz * 3.6, 1.6, 2.2, 1.6, c0);
      box(0, -10.8, 3.9, 1.6, 2.6, 1.4, c0);
      box(0, -10.8, -3.9, 1.6, 2.6, 1.4, c0);
      box(3.9, -10.8, 0, 1.4, 2.6, 1.6, c0);
      box(-3.9, -10.8, 0, 1.4, 2.6, 1.6, c0);
      box(0, -8.9, 4.6, 1.2, 1.2, 0.6, tr);
      box(4.6, -8.9, 0, 0.6, 1.2, 1.2, tr);
      box(-4.6, -8.9, 0, 0.6, 1.2, 1.2, tr);
      break;
    case 'head-visor':
      box(0, -6.6, 0, 8.8, 2.0, 8.8, c0);
      box(0, -7.4, 5.6, 8.2, 0.7, 3.4, c1);
      box(4.6, -6.6, 0, 0.5, 1.4, 2.4, tr);
      box(-4.6, -6.6, 0, 0.5, 1.4, 2.4, tr);
      break;
    case 'head-horns':
      for (const s of [-1, 1]) {
        box(s * 4.7, -9.4, 0, 2.2, 3.2, 2.2, c0);
        box(s * 5.9, -11.7, 0, 1.5, 2.6, 1.5, tr);
      }
      break;
    case 'head-headset':
      box(0, -8.8, 0, 9.2, 1.3, 2.6, c0);
      box(4.9, -4.2, 0, 1.7, 4.2, 4.2, c1);
      box(-4.9, -4.2, 0, 1.7, 4.2, 4.2, c1);
      box(4.9, -1.6, 3.4, 1.1, 1.1, 3.4, tr);
      break;
    case 'head-bedrock':
      box(0, -4.2, 0, 9.0, 9.0, 9.0, c0);
      box(-2.2, -6.4, 4.6, 2.6, 2.0, 0.4, c1);
      box(1.9, -3.2, 4.6, 2.8, 2.2, 0.4, tr);
      box(4.6, -5.2, -1.4, 0.4, 2.4, 2.8, c1);
      box(-4.6, -2.6, 1.2, 0.4, 2.2, 2.6, tr);
      box(0.6, -8.8, 0.8, 2.8, 0.4, 2.8, c1);
      break;
    default:
      break;
  }
  HEAD_COSMETIC_CACHE.set(id, out);
  return out;
}

const TINT_CACHE = new WeakMap<TexImage, Map<string, TexImage>>();

/** Recolours the shirt (body + arms) and pants (legs) regions of a skin copy, keeping shading. */
function tintedSkin(
  tex: TexImage,
  shirt: [string, string] | undefined,
  pants: [string, string] | undefined
): TexImage {
  if (!shirt && !pants) return tex;
  const key = `${shirt ? shirt.join(',') : ''}|${pants ? pants.join(',') : ''}`;
  let map = TINT_CACHE.get(tex);
  if (!map) {
    map = new Map();
    TINT_CACHE.set(tex, map);
  }
  const hit = map.get(key);
  if (hit) return hit;
  const data = new Uint8ClampedArray(tex.data);
  const tpu = tex.w / 64;
  const apply = (rects: number[][], colors: [string, string]) => {
    const a = hexRgb(colors[0]);
    const b = hexRgb(colors[1]);
    for (const [rx, ry, rw, rh] of rects) {
      const x0 = Math.round(rx * tpu);
      const y0 = Math.round(ry * tpu);
      const x1 = Math.min(tex.w, Math.round((rx + rw) * tpu));
      const y1 = Math.min(tex.h, Math.round((ry + rh) * tpu));
      for (let y = y0; y < y1; y++) {
        const t = (y - y0 + 0.5) / Math.max(1, y1 - y0);
        const gr = a[0] + (b[0] - a[0]) * t;
        const gg = a[1] + (b[1] - a[1]) * t;
        const gb = a[2] + (b[2] - a[2]) * t;
        for (let x = x0; x < x1; x++) {
          const i = (y * tex.w + x) * 4;
          if (data[i + 3] < 8) continue;
          const luma = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
          const f = 0.38 + 0.88 * luma;
          data[i] = Math.min(255, gr * f);
          data[i + 1] = Math.min(255, gg * f);
          data[i + 2] = Math.min(255, gb * f);
        }
      }
    }
  };
  if (shirt) {
    apply(
      [
        [16, 16, 24, 16],
        [16, 32, 24, 16],
        [40, 16, 16, 16],
        [40, 32, 16, 16],
        [32, 48, 16, 16],
        [48, 48, 16, 16]
      ],
      shirt
    );
  }
  if (pants) {
    apply(
      [
        [0, 16, 16, 16],
        [0, 32, 16, 16],
        [16, 48, 16, 16],
        [0, 48, 16, 16]
      ],
      pants
    );
  }
  const out: TexImage = { w: tex.w, h: tex.h, data };
  map.set(key, out);
  return out;
}

function pivotsFor(slim: boolean): Record<PartName, [number, number]> {
  const aw = slim ? 3 : 4;
  return {
    head: [0, -8],
    body: [0, -8],
    armR: [-(4 + aw / 2), -8],
    armL: [4 + aw / 2, -8],
    legR: [-2, 4],
    legL: [2, 4]
  };
}

function buildFaces(slim: boolean, legacy: boolean, overlay: boolean): DrawFace[] {
  const out: DrawFace[] = [];
  for (const box of partBoxes(slim, legacy)) {
    addBoxFaces(out, box, box.faces, 0);
    // Vanilla thickness: hat 0.5 texels, jacket/sleeves/pants 0.25 texels.
    if (overlay && box.overlay) addBoxFaces(out, box, box.overlay, box.part === 'head' ? 0.5 : 0.25);
  }
  addCapeFaces(out);
  addElytraFaces(out);
  return out;
}

/* ------------------------------------------------------------------ poses */

type Op = ['x' | 'y' | 'z', number];
type Frame = [number, Op[], number?];
interface PartAnim {
  dur: number;
  frames: Frame[];
}
type AnimDef = Partial<Record<PartName, PartAnim>>;

const P = (dur: number, frames: Frame[]): PartAnim => ({ dur, frames });

/** Poses ported 1:1 from the CSS keyframes in styles-cosmetics.css. */
const POSES: Record<string, AnimDef> = {
  wave: {
    armR: P(1.5, [
      [0, [['z', 148], ['x', 10]]],
      [0.5, [['z', 162], ['x', 10]]],
      [1, [['z', 148], ['x', 10]]]
    ])
  },
  cheer: {
    armR: P(0.9, [
      [0, [['z', 150], ['x', 8]]],
      [0.5, [['z', 158], ['x', 8]]],
      [1, [['z', 150], ['x', 8]]]
    ]),
    armL: P(0.9, [
      [0, [['z', -150], ['x', 8]]],
      [0.5, [['z', -158], ['x', 8]]],
      [1, [['z', -150], ['x', 8]]]
    ])
  },
  dance: {
    armR: P(1, [
      [0, [['x', 38], ['z', 22]]],
      [0.5, [['x', -28], ['z', 10]]],
      [1, [['x', 38], ['z', 22]]]
    ]),
    armL: P(1, [
      [0, [['x', -28], ['z', -10]]],
      [0.5, [['x', 38], ['z', -22]]],
      [1, [['x', -28], ['z', -10]]]
    ]),
    legR: P(1, [
      [0, [['z', -10]]],
      [0.5, [['z', 10]]],
      [1, [['z', -10]]]
    ]),
    legL: P(1, [
      [0, [['z', 10]]],
      [0.5, [['z', -10]]],
      [1, [['z', 10]]]
    ])
  },
  run: {
    armR: P(0.55, [
      [0, [['x', -26]]],
      [0.5, [['x', 26]]],
      [1, [['x', -26]]]
    ]),
    armL: P(0.55, [
      [0, [['x', 26]]],
      [0.5, [['x', -26]]],
      [1, [['x', 26]]]
    ]),
    legR: P(0.55, [
      [0, [['x', 26]]],
      [0.5, [['x', -26]]],
      [1, [['x', 26]]]
    ]),
    legL: P(0.55, [
      [0, [['x', -26]]],
      [0.5, [['x', 26]]],
      [1, [['x', -26]]]
    ])
  },
  bow: {
    head: P(2, [
      [0, [['x', 0]]],
      [0.4, [['x', 34]]],
      [0.7, [['x', 34]]],
      [1, [['x', 0]]]
    ]),
    armR: P(2, [
      [0, [['x', 12], ['z', 0]]],
      [0.4, [['x', 58], ['z', -14]]],
      [0.7, [['x', 58], ['z', -14]]],
      [1, [['x', 12], ['z', 0]]]
    ])
  },
  point: {
    armR: P(1.6, [
      [0, [['x', 78]]],
      [0.5, [['x', 92]]],
      [1, [['x', 78]]]
    ])
  },
  clap: {
    armR: P(0.55, [
      [0, [['x', 72], ['z', -20]]],
      [0.5, [['x', 72], ['z', -6]]],
      [1, [['x', 72], ['z', -20]]]
    ]),
    armL: P(0.55, [
      [0, [['x', 72], ['z', 20]]],
      [0.5, [['x', 72], ['z', 6]]],
      [1, [['x', 72], ['z', 20]]]
    ])
  },
  shrug: {
    armR: P(1.6, [
      [0, [['z', 52], ['x', 16]]],
      [0.5, [['z', 62], ['x', 16]]],
      [1, [['z', 52], ['x', 16]]]
    ]),
    armL: P(1.6, [
      [0, [['z', -52], ['x', 16]]],
      [0.5, [['z', -62], ['x', 16]]],
      [1, [['z', -52], ['x', 16]]]
    ])
  },
  salute: {
    armR: P(1.8, [
      [0, [['z', 158], ['x', 14]]],
      [0.5, [['z', 166], ['x', 18]]],
      [1, [['z', 158], ['x', 14]]]
    ])
  },
  laugh: {
    armR: P(0.7, [
      [0, [['x', 48], ['z', 12]]],
      [0.25, [['x', 36], ['z', -2]]],
      [0.5, [['x', 48], ['z', 12]]],
      [0.75, [['x', 36], ['z', -2]]],
      [1, [['x', 48], ['z', 12]]]
    ]),
    armL: P(0.7, [
      [0, [['x', 48], ['z', -12]]],
      [0.25, [['x', 36], ['z', 2]]],
      [0.5, [['x', 48], ['z', -12]]],
      [0.75, [['x', 36], ['z', 2]]],
      [1, [['x', 48], ['z', -12]]]
    ])
  },
  cry: {
    armR: P(1.6, [
      [0, [['x', 138], ['z', -22]]],
      [0.5, [['x', 146], ['z', -14]]],
      [1, [['x', 138], ['z', -22]]]
    ]),
    armL: P(1.6, [
      [0, [['x', 138], ['z', 22]]],
      [0.5, [['x', 146], ['z', 14]]],
      [1, [['x', 138], ['z', 22]]]
    ]),
    head: P(1.6, [
      [0, [['x', 138], ['z', -22]]],
      [0.5, [['x', 146], ['z', -14]]],
      [1, [['x', 138], ['z', -22]]]
    ])
  },
  sit: {
    legR: P(1.2, [
      [0, [['x', 60]]],
      [0.5, [['x', 70]]],
      [1, [['x', 60]]]
    ]),
    legL: P(1.2, [
      [0, [['x', 60]]],
      [0.5, [['x', 70]]],
      [1, [['x', 60]]]
    ])
  },
  jump: {
    legR: P(0.9, [
      [0, [['x', -10]], 0],
      [0.5, [['x', 10]], -6],
      [1, [['x', -10]], 0]
    ]),
    legL: P(0.9, [
      [0, [['x', -10]], 0],
      [0.5, [['x', 10]], -6],
      [1, [['x', -10]], 0]
    ])
  },
  smooth: {
    armR: P(3.4, [
      [0, [['z', -4]]],
      [0.5, [['z', 4]]],
      [1, [['z', -4]]]
    ]),
    armL: P(3.4, [
      [0, [['z', 4]]],
      [0.5, [['z', -4]]],
      [1, [['z', 4]]]
    ])
  },
  classic: {
    armR: P(1.1, [
      [0, [['x', -26]]],
      [0.5, [['x', 26]]],
      [1, [['x', -26]]]
    ]),
    armL: P(1.1, [
      [0, [['x', 26]]],
      [0.5, [['x', -26]]],
      [1, [['x', 26]]]
    ]),
    legR: P(1.1, [
      [0, [['x', 26]]],
      [0.5, [['x', -26]]],
      [1, [['x', 26]]]
    ]),
    legL: P(1.1, [
      [0, [['x', -26]]],
      [0.5, [['x', 26]]],
      [1, [['x', -26]]]
    ])
  },
  cinematic: {
    armR: P(5, [
      [0, [['z', 8], ['x', 4]]],
      [0.5, [['z', 16], ['x', 10]]],
      [1, [['z', 8], ['x', 4]]]
    ]),
    armL: P(5, [
      [0, [['z', 8], ['x', 4]]],
      [0.5, [['z', 16], ['x', 10]]],
      [1, [['z', 8], ['x', 4]]]
    ]),
    head: P(6, [
      [0, [['y', -12]]],
      [0.5, [['y', 12]]],
      [1, [['y', -12]]]
    ])
  },
  pvp: {
    armR: P(1.4, [
      [0, [['x', 0]]],
      [0.2, [['x', 92]]],
      [0.4, [['x', 92]]],
      [0.6, [['x', 0]]],
      [1, [['x', 0]]]
    ]),
    armL: P(1.4, [
      [0, [['x', 72], ['z', 20]]],
      [0.5, [['x', 72], ['z', 6]]],
      [1, [['x', 72], ['z', 20]]]
    ])
  }
};

const HEAD_LOOK: PartAnim = P(4.6, [
  [0, [['y', -7], ['x', 2]]],
  [0.2, [['y', 5], ['x', -1]]],
  [0.4, [['y', -4], ['x', 3]]],
  [0.6, [['y', 6], ['x', -2]]],
  [0.8, [['y', -5], ['x', 1]]],
  [1, [['y', -7], ['x', 2]]]
]);

function easeInOut(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
}

function evalPartAnim(part: PartAnim, time: number, speed: number): { m: Mat3; tyPx: number } {
  const raw = (time * Math.max(0.05, speed)) / part.dur;
  const phase = ((raw % 1) + 1) % 1;
  const frames = part.frames;
  let i = 0;
  while (i < frames.length - 2 && phase >= frames[i + 1][0]) i++;
  const a = frames[i];
  const b = frames[i + 1] ?? a;
  const span = Math.max(1e-6, b[0] - a[0]);
  const e = easeInOut((phase - a[0]) / span);
  let m: Mat3 = ID3;
  for (let k = 0; k < a[1].length; k++) {
    const axis = a[1][k][0];
    const from = a[1][k][1];
    const to = b[1][k]?.[1] ?? from;
    // CSS transform lists compose left to right: rotateZ(a) rotateX(b) = Rz * Rx.
    m = mul(m, rotMatrix(axis, from + (to - from) * e));
  }
  const tyPx = (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * e;
  return { m, tyPx };
}

/* ------------------------------------------------------------------ raster loop */

interface Scratch {
  w: number;
  h: number;
  img: ImageData;
  u32: Uint32Array;
  zbuf: Float32Array;
}

const SCRATCH = new WeakMap<HTMLCanvasElement, Scratch>();

function scratchFor(canvas: HTMLCanvasElement, w: number, h: number): Scratch {
  let s = SCRATCH.get(canvas);
  if (!s || s.w !== w || s.h !== h) {
    const img = new ImageData(w, h);
    s = { w, h, img, u32: new Uint32Array(img.data.buffer), zbuf: new Float32Array(w * h) };
    SCRATCH.set(canvas, s);
  }
  return s;
}

interface Tri {
  x0: number;
  y0: number;
  z0: number;
  u0: number;
  v0: number;
  x1: number;
  y1: number;
  z1: number;
  u1: number;
  v1: number;
  x2: number;
  y2: number;
  z2: number;
  u2: number;
  v2: number;
}

interface UVBounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

function rasterTri(t: Tri, s: Scratch, tex: TexImage, br: number, ub: UVBounds, flat?: [number, number, number]) {
  const { w, h, zbuf } = s;
  const data = s.img.data;
  const area = (t.x1 - t.x0) * (t.y2 - t.y0) - (t.x2 - t.x0) * (t.y1 - t.y0);
  if (Math.abs(area) < 1e-7) return;
  const inv = 1 / area;
  let minX = Math.floor(Math.min(t.x0, t.x1, t.x2) - 0.5);
  let maxX = Math.ceil(Math.max(t.x0, t.x1, t.x2) + 0.5);
  let minY = Math.floor(Math.min(t.y0, t.y1, t.y2) - 0.5);
  let maxY = Math.ceil(Math.max(t.y0, t.y1, t.y2) + 0.5);
  if (maxX < 0 || maxY < 0 || minX >= w || minY >= h) return;
  if (minX < 0) minX = 0;
  if (minY < 0) minY = 0;
  if (maxX > w - 1) maxX = w - 1;
  if (maxY > h - 1) maxY = h - 1;
  const EPS = -0.0005;
  for (let py = minY; py <= maxY; py++) {
    const fy = py + 0.5;
    const row = py * w;
    for (let px = minX; px <= maxX; px++) {
      const fx = px + 0.5;
      const w0 = ((t.x1 - fx) * (t.y2 - fy) - (t.x2 - fx) * (t.y1 - fy)) * inv;
      if (w0 < EPS) continue;
      const w1 = ((t.x2 - fx) * (t.y0 - fy) - (t.x0 - fx) * (t.y2 - fy)) * inv;
      if (w1 < EPS) continue;
      const w2 = 1 - w0 - w1;
      if (w2 < EPS) continue;
      const z = w0 * t.z0 + w1 * t.z1 + w2 * t.z2;
      const di = row + px;
      if (z <= zbuf[di] + 1e-4) continue;
      if (flat) {
        let fr = flat[0] * br;
        let fg = flat[1] * br;
        let fb = flat[2] * br;
        if (fr > 255) fr = 255;
        if (fg > 255) fg = 255;
        if (fb > 255) fb = 255;
        const fi = di * 4;
        data[fi] = fr;
        data[fi + 1] = fg;
        data[fi + 2] = fb;
        data[fi + 3] = 255;
        zbuf[di] = z;
        continue;
      }
      const u = w0 * t.u0 + w1 * t.u1 + w2 * t.u2;
      const v = w0 * t.v0 + w1 * t.v1 + w2 * t.v2;
      // Keep every sample inside this face's own texture rectangle. Edge pixels of a
      // face can round a hair outside its UV range; without this clamp they would read
      // the neighbouring skin region and show up as stray colored dots.
      let tx = Math.floor(u);
      let ty = Math.floor(v);
      if (tx < ub.x0) tx = ub.x0;
      else if (tx > ub.x1) tx = ub.x1;
      if (ty < ub.y0) ty = ub.y0;
      else if (ty > ub.y1) ty = ub.y1;
      if (tx < 0) tx = 0;
      else if (tx >= tex.w) tx = tex.w - 1;
      if (ty < 0) ty = 0;
      else if (ty >= tex.h) ty = tex.h - 1;
      const ti = (ty * tex.w + tx) * 4;
      const a = tex.data[ti + 3];
      if (a < 8) continue;
      let r = tex.data[ti] * br;
      let g = tex.data[ti + 1] * br;
      let b = tex.data[ti + 2] * br;
      if (r > 255) r = 255;
      if (g > 255) g = 255;
      if (b > 255) b = 255;
      const pi = di * 4;
      if (a >= 248) {
        data[pi] = r;
        data[pi + 1] = g;
        data[pi + 2] = b;
        data[pi + 3] = 255;
      } else {
        const af = a / 255;
        const da = data[pi + 3] / 255;
        const oa = af + da * (1 - af);
        if (oa > 0) {
          data[pi] = (r * af + data[pi] * da * (1 - af)) / oa;
          data[pi + 1] = (g * af + data[pi + 1] * da * (1 - af)) / oa;
          data[pi + 2] = (b * af + data[pi + 2] * da * (1 - af)) / oa;
          data[pi + 3] = oa * 255;
        }
      }
      zbuf[di] = z;
    }
  }
}

function rasterQuad(
  sx: number[],
  sy: number[],
  sz: number[],
  us: number[],
  vs: number[],
  s: Scratch,
  tex: TexImage,
  br: number,
  flat?: [number, number, number]
) {
  const uMin = Math.min(us[0], us[1], us[2], us[3]);
  const uMax = Math.max(us[0], us[1], us[2], us[3]);
  const vMin = Math.min(vs[0], vs[1], vs[2], vs[3]);
  const vMax = Math.max(vs[0], vs[1], vs[2], vs[3]);
  const b: UVBounds = {
    x0: Math.max(0, Math.round(uMin)),
    x1: Math.max(0, Math.round(uMax) - 1),
    y0: Math.max(0, Math.round(vMin)),
    y1: Math.max(0, Math.round(vMax) - 1)
  };
  rasterTri(
    {
      x0: sx[0], y0: sy[0], z0: sz[0], u0: us[0], v0: vs[0],
      x1: sx[1], y1: sy[1], z1: sz[1], u1: us[1], v1: vs[1],
      x2: sx[2], y2: sy[2], z2: sz[2], u2: us[2], v2: vs[2]
    },
    s,
    tex,
    br,
    b,
    flat
  );
  rasterTri(
    {
      x0: sx[0], y0: sy[0], z0: sz[0], u0: us[0], v0: vs[0],
      x1: sx[2], y1: sy[2], z1: sz[2], u1: us[2], v1: vs[2],
      x2: sx[3], y2: sy[3], z2: sz[3], u2: us[3], v2: vs[3]
    },
    s,
    tex,
    br,
    b,
    flat
  );
}

/* ------------------------------------------------------------------ public render */

/** Equipped launcher cosmetics drawn on the 3D figure. */
export interface CosmeticLook {
  /** Head cosmetic id (hats, crown, horns...). */
  head?: string;
  /** Shirt gradient colours (top, bottom). */
  shirt?: [string, string];
  /** Pants gradient colours (top, bottom). */
  pants?: [string, string];
  /** Aura glow colours (inner, outer). */
  aura?: [string, string];
}

export type FigurePart = 'head' | 'body' | 'armR' | 'armL' | 'legR' | 'legL';

export interface RenderOpts {
  skin: TexImage;
  cape?: TexImage | null;
  /** Elytra wing sheet (64x32). When set, it is worn instead of the cape. */
  elytra?: TexImage | null;
  /** Full figure height in CSS pixels (32 texels). */
  height: number;
  slim: boolean;
  legacy: boolean;
  overlay: boolean;
  /** Y rotation in degrees. */
  angle: number;
  /** X rotation in degrees. */
  tilt: number;
  anim: string | null;
  speed: number;
  /** Seconds since the preview started. */
  time: number;
  /** False freezes all poses (static thumbnails, animation turned off in settings). */
  animate: boolean;
  /** Equipped cosmetics: 3D headgear, shirt/pants colours, aura glow. */
  cosmetics?: CosmeticLook;
  /** Which body parts to draw. Defaults to all. Cape and elytra always draw when given. */
  parts?: FigurePart[];
  /** Zoom factor for close-up previews (icons, cape, elytra). */
  zoom?: number;
  /** Vertical shift in texels to centre a part in the canvas. */
  offsetY?: number;
}

/** Canvas box around the figure: wide/tall enough for raised arms during poses. */
export const CANVAS_TEXELS_W = 34;
export const CANVAS_TEXELS_H = 40;
const RS = 2; // supersampling: canvas pixels per CSS pixel

const CACHE_GEOM = new Map<string, { faces: DrawFace[]; pivots: Record<PartName, [number, number]> }>();

function geometryFor(slim: boolean, legacy: boolean, overlay: boolean) {
  const key = `${slim ? 1 : 0}${legacy ? 1 : 0}${overlay ? 1 : 0}`;
  let hit = CACHE_GEOM.get(key);
  if (!hit) {
    hit = { faces: buildFaces(slim, legacy, overlay), pivots: pivotsFor(slim) };
    CACHE_GEOM.set(key, hit);
  }
  return hit;
}

export function renderSkin3D(canvas: HTMLCanvasElement, o: RenderOpts): void {
  const u = o.height / 32;
  const cw = Math.round(CANVAS_TEXELS_W * u * RS);
  const ch = Math.round(CANVAS_TEXELS_H * u * RS);
  if (cw < 2 || ch < 2) return;
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const s = scratchFor(canvas, cw, ch);
  s.u32.fill(0);
  s.zbuf.fill(-1e9);

  const baseTex = o.skin && o.skin.data && o.skin.data.length ? o.skin : stevePixels();
  const tex = tintedSkin(baseTex, o.cosmetics?.shirt, o.cosmetics?.pants);
  const capeTex = o.cape && o.cape.data && o.cape.data.length ? o.cape : null;
  const elytraTex = o.elytra && o.elytra.data && o.elytra.data.length ? o.elytra : null;
  const { faces: baseFaces, pivots } = geometryFor(o.slim, o.legacy, o.overlay);
  const hatFaces = o.cosmetics?.head ? headCosmeticFaces(o.cosmetics.head) : null;
  const Rg = mul(rotMatrix('x', o.tilt), rotMatrix('y', o.angle));
  const allowed = o.parts ? new Set<PartName>(o.parts) : null;
  const zoom = o.zoom ?? 1;
  const offsetY = o.offsetY ?? 0;

  // Pose matrices for this frame.
  const animName = o.anim && POSES[o.anim] ? o.anim : null;
  const def = animName ? POSES[animName] : null;
  const partMats: Record<PartName, Mat3> = {
    head: ID3,
    body: ID3,
    armR: ID3,
    armL: ID3,
    legR: ID3,
    legL: ID3
  };
  const partTy: Record<PartName, number> = { head: 0, body: 0, armR: 0, armL: 0, legR: 0, legL: 0 };
  if (o.animate) {
    const parts: PartName[] = ['head', 'body', 'armR', 'armL', 'legR', 'legL'];
    for (const part of parts) {
      const pa = def?.[part] ?? (part === 'head' ? HEAD_LOOK : null);
      if (!pa) continue;
      const res = evalPartAnim(pa, o.time, o.speed);
      partMats[part] = res.m;
      partTy[part] = res.tyPx / u;
    }
  }

  const scale = u * RS * zoom;
  const cx = cw / 2;
  const cy = ch / 2;
  const tpuSkin = tex.w / 64; // texels per UV unit
  const tpuCape = capeTex ? capeTex.w / 64 : 1;
  const tpuElytra = elytraTex ? elytraTex.w / 64 : 1;
  const swayMat = rotMatrix('x', o.animate ? Math.sin(o.time * 1.7) * 5 : 0);
  const sx = [0, 0, 0, 0];
  const sy = [0, 0, 0, 0];
  const sz = [0, 0, 0, 0];
  const us = [0, 0, 0, 0];
  const vs = [0, 0, 0, 0];

  const drawFace = (f: DrawFace) => {
    let faceTex: TexImage;
    let tpu: number;
    if (f.kind === 'cape') {
      // A worn elytra replaces the cape, like in the game.
      if (!capeTex || elytraTex) return;
      faceTex = capeTex;
      tpu = tpuCape;
    } else if (f.kind === 'elytra') {
      if (!elytraTex) return;
      faceTex = elytraTex;
      tpu = tpuElytra;
    } else {
      if (allowed && !allowed.has(f.part)) return;
      faceTex = tex;
      tpu = tpuSkin;
    }
    const pm = partMats[f.part];
    const piv = pivots[f.part];
    const pre = f.sway ? swayMat : f.pre;
    const pv = f.pivot3;
    const n0 = pre ? applyMat(pre, f.n.x, f.n.y, f.n.z) : f.n;
    const nn = applyMat(pm, n0.x, n0.y, n0.z);
    const nv = applyMat(Rg, nn.x, nn.y, nn.z);
    // Back faces point away from the camera: never visible, skip them.
    if (nv.z <= 1e-6) return;
    const ty = partTy[f.part];
    for (let k = 0; k < 4; k++) {
      const p = f.pts[k];
      let px = p.x;
      let py = p.y;
      let pz = p.z;
      if (pre && pv) {
        const r0 = applyMat(pre, px - pv[0], py - pv[1], pz - pv[2]);
        px = r0.x + pv[0];
        py = r0.y + pv[1];
        pz = r0.z + pv[2];
      }
      const r = applyMat(pm, px - piv[0], py - piv[1], pz);
      const v = applyMat(Rg, r.x + piv[0], r.y + piv[1] + ty, r.z);
      sx[k] = cx + v.x * scale;
      sy[k] = cy + (v.y + offsetY) * scale;
      sz[k] = v.z;
      us[k] = f.uvs[k * 2] * tpu;
      vs[k] = f.uvs[k * 2 + 1] * tpu;
    }
    rasterQuad(sx, sy, sz, us, vs, s, faceTex, f.br, f.color);
  };

  for (const f of baseFaces) drawFace(f);
  if (hatFaces) for (const f of hatFaces) drawFace(f);

  ctx.putImageData(s.img, 0, 0);

  // Aura: soft glow behind the figure, composited under the pixels already drawn.
  if (o.cosmetics?.aura) {
    const a0 = hexRgb(o.cosmetics.aura[0]);
    const a1 = hexRgb(o.cosmetics.aura[1]);
    const hv = applyMat(Rg, 0, -4 + offsetY, 0);
    const gx = cx + hv.x * scale;
    const gy = cy + hv.y * scale;
    const rad = 15 * scale;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
    g.addColorStop(0, `rgba(${a0[0]},${a0[1]},${a0[2]},0.85)`);
    g.addColorStop(0.55, `rgba(${a1[0]},${a1[1]},${a1[2]},0.45)`);
    g.addColorStop(1, `rgba(${a1[0]},${a1[1]},${a1[2]},0)`);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  }
}
