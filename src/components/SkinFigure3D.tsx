import { memo, useEffect, useRef, useState } from 'react';
import { useCapeSheet } from '../lib/capes';
import { useElytraSheet } from '../lib/elytra-hooks';
import { useSkinTexture } from './SkinRender';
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
 * A real 3D character drawn by the software renderer in skin3d.ts.
 * Drag horizontally to rotate, vertically to tilt, double-click to reset.
 * The old CSS-plane figure kept hidden faces in the DOM, drew skin sides swapped and let
 * planes cross each other, so pixels vanished or showed up in the wrong place; this canvas
 * figure draws only visible surface pixels.
 */
function SkinFigure3DBase({
  skin,
  cape,
  elytra,
  height = 280,
  model,
  angle = -24,
  anim,
  speed = 1,
  className,
  cosmetics,
  parts,
  zoom,
  offsetY,
  interactive = true
}: {
  skin: string;
  cape?: string | null;
  /** Elytra wing sheet; when set it is worn on the back instead of the cape. */
  elytra?: string | null;
  height?: number;
  model?: 'classic' | 'slim';
  /** Initial Y rotation; 180 shows the back, which is where the cape hangs. */
  angle?: number;
  /** A named pose from the Emote and Animation pages: wave, dance, run, and so on. */
  anim?: string | null;
  /** Playback speed for the pose animation. 1 is normal speed. */
  speed?: number;
  className?: string;
  /** Equipped cosmetics: 3D headgear, shirt/pants colours and aura glow. */
  cosmetics?: CosmeticLook;
  /** Draw only these body parts (used by the 3D cosmetic icons). */
  parts?: FigurePart[];
  zoom?: number;
  offsetY?: number;
  /** False turns off drag-to-rotate (for icons inside buttons). */
  interactive?: boolean;
}) {
  const u = height / 32;
  const texture = useSkinTexture(skin);
  const capeSrc = useCapeSheet(cape);
  const elytraSrc = useElytraSheet(elytra);
  const legacy = texture.info.legacy;
  const slim = legacy ? false : model === 'slim' ? true : model === 'classic' ? false : texture.info.slim;
  const overlay = texture.info.overlay && !legacy;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rot = useRef({ angle, tilt: -6 });
  const drag = useRef<{ x: number; y: number; angle: number; tilt: number } | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);

  const [assets, setAssets] = useState<{ skin: TexImage; cape: TexImage | null; elytra: TexImage | null } | null>(null);
  const [animOff, setAnimOff] = useState(() => (typeof document !== 'undefined' ? document.documentElement.dataset.anim === 'off' : false));

  // The settings toggle for animations writes data-anim on <html>. Follow it live.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const target = document.documentElement;
    const sync = () => setAnimOff(target.dataset.anim === 'off');
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(target, { attributes: true, attributeFilter: ['data-anim'] });
    return () => obs.disconnect();
  }, []);

  // Decode the skin, cape and elytra into pixel data once per source.
  useEffect(() => {
    let alive = true;
    (async () => {
      const skinTex = (await loadSkinPixels(texture.src)) ?? stevePixels();
      const capeTex = capeSrc ? await loadSkinPixels(capeSrc) : null;
      const elytraTex = elytraSrc ? await loadSkinPixels(elytraSrc) : null;
      if (alive) setAssets({ skin: skinTex, cape: capeTex ?? null, elytra: elytraTex ?? null });
    })();
    return () => {
      alive = false;
    };
  }, [texture.src, capeSrc, elytraSrc]);

  const animate = (!!anim || height >= 160) && !animOff;
  const live = useRef({ assets, slim, legacy, overlay, height, anim: anim || null, speed, animate, cosmetics, parts, zoom, offsetY });
  live.current = { assets, slim, legacy, overlay, height, anim: anim || null, speed, animate, cosmetics, parts, zoom, offsetY };
  const lookKey = `${cosmetics?.head || ''}|${cosmetics?.shirt?.join(',') || ''}|${cosmetics?.pants?.join(',') || ''}|${cosmetics?.aura?.join(',') || ''}|${parts?.join(',') || ''}|${zoom ?? ''}|${offsetY ?? ''}`;

  // Draw loop. Static thumbnails draw once; poses and the idle head motion use requestAnimationFrame.
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    let raf = 0;
    const start = performance.now();
    const draw = () => {
      const L = live.current;
      const target = canvasRef.current;
      if (!target || !L.assets) return;
      const time = (performance.now() - start) / 1000;
      renderSkin3D(target, {
        skin: L.assets.skin,
        cape: L.assets.cape,
        elytra: L.assets.elytra,
        height: L.height,
        slim: L.slim,
        legacy: L.legacy,
        overlay: L.overlay,
        angle: rot.current.angle,
        tilt: rot.current.tilt,
        anim: L.anim,
        speed: L.speed,
        time,
        animate: L.animate,
        cosmetics: L.cosmetics,
        parts: L.parts,
        zoom: L.zoom,
        offsetY: L.offsetY
      });
      if (L.animate) raf = requestAnimationFrame(draw);
    };
    redrawRef.current = draw;
    draw();
    return () => {
      cancelAnimationFrame(raf);
      redrawRef.current = null;
    };
  }, [assets, anim, height, animate, slim, legacy, overlay, lookKey]);

  // A parent can change the starting angle without remounting (e.g. Cosmetics "Rotate").
  useEffect(() => {
    rot.current = { angle, tilt: -6 };
    redrawRef.current?.();
  }, [angle]);

  const reset = () => {
    rot.current = { angle, tilt: -6 };
    redrawRef.current?.();
  };

  const cssW = CANVAS_TEXELS_W * u;
  const cssH = CANVAS_TEXELS_H * u;

  return (
    <div
      className={`skin3d ${className || ''}`}
      style={{ width: 16 * u, height: 32 * u, touchAction: interactive ? 'none' : undefined, pointerEvents: interactive ? undefined : 'none' }}
      onDoubleClick={interactive ? reset : undefined}
      onPointerDown={
        interactive
          ? (e) => {
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* pointer already released */
              }
              drag.current = { x: e.clientX, y: e.clientY, ...rot.current };
            }
          : undefined
      }
      onPointerMove={
        interactive
          ? (e) => {
              const start = drag.current;
              if (!start) return;
              rot.current = {
                angle: start.angle + (e.clientX - start.x) * 0.6,
                tilt: Math.max(-35, Math.min(20, start.tilt - (e.clientY - start.y) * 0.25))
              };
              redrawRef.current?.();
            }
          : undefined
      }
      onPointerUp={
        interactive
          ? () => {
              drag.current = null;
            }
          : undefined
      }
      onPointerCancel={
        interactive
          ? () => {
              drag.current = null;
            }
          : undefined
      }
      onLostPointerCapture={
        interactive
          ? () => {
              drag.current = null;
            }
          : undefined
      }
    >
      <span className="skin3d-shadow" />
      <canvas
        ref={canvasRef}
        className="skin3d-canvas"
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: cssW,
          height: cssH,
          transform: 'translate(-50%, -50%)',
          pointerEvents: 'none'
        }}
      />
    </div>
  );
}

/**
 * Memoised: a page with 30 skins builds the same figure from the same props on every parent
 * re-render otherwise.
 */
export const SkinFigure3D = memo(SkinFigure3DBase);
