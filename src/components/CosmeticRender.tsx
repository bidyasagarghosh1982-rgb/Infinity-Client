import { useEffect, useRef, useState } from 'react';
import { useCapeSheet } from '../lib/capes';
import { useElytraSheet } from '../lib/elytra-hooks';
import { capeSheet, type CosmeticItem } from '../lib/cosmetics';
import {
  CANVAS_TEXELS_H,
  CANVAS_TEXELS_W,
  loadSkinPixels,
  renderSkin3D,
  stevePixels,
  type CosmeticLook,
  type FigurePart,
  type TexImage
} from './skin3d';

/**
 * Cosmetic previews shared by the cosmetics pages. Capes, elytras and the cosmetic icons are
 * drawn as real 3D objects by the same canvas renderer as the character figure, so they turn
 * with the light and show their thickness instead of being flat pictures.
 */

function useTex(src: string | null | undefined): TexImage | null {
  const [tex, setTex] = useState<TexImage | null>(null);
  useEffect(() => {
    let alive = true;
    if (!src) {
      setTex(null);
      return;
    }
    loadSkinPixels(src).then((next) => {
      if (alive) setTex(next);
    });
    return () => {
      alive = false;
    };
  }, [src]);
  return tex;
}

function Preview3D({
  height,
  zoom,
  offsetY,
  angle = -26,
  tilt = -8,
  cape,
  elytra,
  cosmetics,
  parts,
  className
}: {
  height: number;
  zoom?: number;
  offsetY?: number;
  angle?: number;
  tilt?: number;
  cape?: TexImage | null;
  elytra?: TexImage | null;
  cosmetics?: CosmeticLook;
  parts?: FigurePart[];
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const u = height / CANVAS_TEXELS_H;
  const cssW = CANVAS_TEXELS_W * u;
  const cssH = CANVAS_TEXELS_H * u;
  const lookKey = `${JSON.stringify(cosmetics || null)}|${parts ? parts.join(',') : ''}`;

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    renderSkin3D(cv, {
      skin: stevePixels(),
      cape: cape ?? null,
      elytra: elytra ?? null,
      height,
      slim: false,
      legacy: false,
      overlay: false,
      angle,
      tilt,
      anim: null,
      speed: 1,
      time: 0,
      animate: false,
      cosmetics,
      parts: parts ?? [],
      zoom,
      offsetY
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, zoom, offsetY, angle, tilt, cape, elytra, lookKey]);

  return (
    <div
      className={`cos3d ${className || ''}`}
      style={{ height, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <canvas ref={canvasRef} aria-hidden="true" style={{ width: cssW, height: cssH, display: 'block' }} />
    </div>
  );
}

/** The two elytra wings as a 3D folded pair (inside at 24,2 and outside at 36,2 on a 64x32 sheet). */
export function ElytraWings({ src, height = 190 }: { src: string; height?: number }) {
  const sheet = useElytraSheet(src);
  const tex = useTex(sheet);
  return <Preview3D height={height} zoom={2.05} offsetY={-8.6} elytra={tex} className="elytra-wings3d" />;
}

/** A cape shown on its own as a 3D slab, large enough to judge the artwork. */
export function CapeSheet({ src, height = 220 }: { src: string; height?: number }) {
  const sheet = useCapeSheet(src);
  const tex = useTex(sheet);
  return <Preview3D height={height} zoom={2.1} offsetY={-9} cape={tex} className="cape-sheet3d" />;
}

/** 3D icon for a cosmetic tile: a head wearing the hat, a shirt block, pants, an aura or a cape. */
export function CosmeticIcon3D({ item, height = 76 }: { item: CosmeticItem; height?: number }) {
  if (item.slot === 'cape') return <CapeSheet src={capeSheet(item)} height={height} />;
  if (item.slot === 'head') {
    return <Preview3D height={height} zoom={2.25} offsetY={-3.4} angle={32} tilt={0} cosmetics={{ head: item.id }} parts={['head']} />;
  }
  if (item.slot === 'shirt') {
    return (
      <Preview3D
        height={height}
        zoom={2.35}
        offsetY={10}
        angle={28}
        tilt={0}
        cosmetics={{ shirt: item.colors }}
        parts={['body', 'armR', 'armL']}
      />
    );
  }
  if (item.slot === 'pants') {
    return <Preview3D height={height} zoom={2.35} offsetY={-22} angle={28} tilt={0} cosmetics={{ pants: item.colors }} parts={['legR', 'legL']} />;
  }
  return (
    <Preview3D
      height={height}
      zoom={2.25}
      offsetY={-9}
      angle={24}
      tilt={0}
      cosmetics={{ aura: item.colors }}
      parts={['head', 'body', 'armR', 'armL', 'legR', 'legL']}
    />
  );

}
