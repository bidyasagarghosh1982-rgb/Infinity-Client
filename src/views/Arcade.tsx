import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icons';

/**
 * Helicopter — a small cave-flying minigame.
 *
 * Hold the mouse (or Space / Arrow Up) to climb, let go to dive, and fly the helicopter through the
 * cave without touching the walls. The cave is generated from a smooth centre line with a guaranteed
 * gap, so every tunnel can be flown; difficulty comes from speed and a slowly tightening gap.
 *
 * Rendering is layered so a frame is cheap on low-end GPUs: the sky and rock gradients are built
 * once, the star field is baked into two offscreen canvases and blitted with parallax, and the cave
 * edge glow is two plain strokes instead of shadowBlur (which is very slow in Canvas2D).
 */

const W = 960;
const H = 420;
const HELI_X = 210;
const BEST_KEY = 'infinity.helicopter.best.v1';
const MAX_DPR = 1.5;
const CAVE_STEP = 10;
const FIXED_STEP = 1 / 120;

type Phase = 'idle' | 'playing' | 'dead';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
}

interface Game {
  phase: Phase;
  y: number;
  vy: number;
  distance: number;
  speed: number;
  gap: number;
  rotor: number;
  time: number;
  score: number;
  shake: number;
}

interface Layers {
  sky: CanvasGradient;
  rockTop: CanvasGradient;
  rockBottom: CanvasGradient;
  starsFar: HTMLCanvasElement;
  starsNear: HTMLCanvasElement;
  starWidth: number;
}

function freshGame(): Game {
  return { phase: 'idle', y: caveCenter(HELI_X), vy: 0, distance: 0, speed: 250, gap: 140, rotor: 0, time: 0, score: 0, shake: 0 };
}

/** Centre of the cave at a world x. Two slow waves keep the tunnel winding without ever pinching. */
function caveCenter(worldX: number): number {
  return H / 2 + 58 * Math.sin(worldX * 0.0038) + 24 * Math.sin(worldX * 0.0111 + 1.7);
}

function ceilingAt(worldX: number, gap: number): number {
  return caveCenter(worldX) - gap / 2;
}

function floorAt(worldX: number, gap: number): number {
  return caveCenter(worldX) + gap / 2;
}

/** The fuselage is sampled at three points so a wing cannot clip a wall corner. */
function hitsCave(game: Game): boolean {
  const worldX = game.distance + HELI_X;
  let ceiling = Number.POSITIVE_INFINITY;
  let floor = Number.NEGATIVE_INFINITY;
  for (const dx of [-24, 0, 24]) {
    ceiling = Math.min(ceiling, ceilingAt(worldX + dx, game.gap));
    floor = Math.max(floor, floorAt(worldX + dx, game.gap));
  }
  return game.y - 11 < ceiling || game.y + 11 > floor;
}

function updateParticles(particles: Particle[], dt: number): void {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function step(game: Game, held: boolean, dt: number, particles: Particle[]): void {
  game.time += dt;
  game.rotor += dt * 26;

  if (game.phase === 'playing') {
    // Soft, readable physics: a tap lifts, holding climbs steadily, and letting go sinks.
    game.vy += (held ? -1650 : 900) * dt;
    game.vy = Math.max(-340, Math.min(420, game.vy));
    game.y += game.vy * dt;

    game.speed = 250 + Math.min(170, game.distance * 0.012);
    game.gap = Math.max(78, 140 - game.distance * 0.0012);
    game.distance += game.speed * dt;

    if (Math.random() < dt * 40) {
      particles.push({
        x: HELI_X - 50,
        y: game.y + 2,
        vx: -game.speed * 0.5 - 40,
        vy: (Math.random() - 0.5) * 30,
        life: 0.6,
        max: 0.6,
        size: 2 + Math.random() * 2.5
      });
    }
  }

  if (game.phase === 'dead' && game.shake > 0) game.shake = Math.max(0, game.shake - dt * 2);

  updateParticles(particles, dt);

  if (game.phase === 'playing' && hitsCave(game)) {
    game.phase = 'dead';
    game.shake = 1;
    for (let i = 0; i < 26; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 220;
      particles.push({
        x: HELI_X + Math.cos(angle) * 16,
        y: game.y + Math.sin(angle) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.9,
        max: 0.9,
        size: 2 + Math.random() * 3
      });
    }
  }
}

/** Seeded star field so the background never flickers to a new layout between frames. */
const STARS = (() => {
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  return Array.from({ length: 90 }, () => ({
    x: rand() * (W + 80),
    y: rand() * H,
    r: 1 + Math.round(rand() * 1.6),
    a: 0.18 + rand() * 0.5,
    depth: 0.15 + rand() * 0.5
  }));
})();

function buildStarLayer(minDepth: number, maxDepth: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W + 80;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  for (const star of STARS) {
    if (star.depth < minDepth || star.depth >= maxDepth) continue;
    ctx.globalAlpha = star.a;
    ctx.fillStyle = '#cfc4ff';
    ctx.fillRect(star.x, star.y, star.r, star.r);
  }
  return canvas;
}

function buildLayers(ctx: CanvasRenderingContext2D): Layers {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#140b28');
  sky.addColorStop(0.55, '#0b0718');
  sky.addColorStop(1, '#06040f');

  const rockTop = ctx.createLinearGradient(0, 0, 0, H / 2);
  rockTop.addColorStop(0, '#1d1334');
  rockTop.addColorStop(1, '#2a1c4a');

  const rockBottom = ctx.createLinearGradient(0, H, 0, H / 2);
  rockBottom.addColorStop(0, '#1a1130');
  rockBottom.addColorStop(1, '#2a1c4a');

  return {
    sky,
    rockTop,
    rockBottom,
    starsFar: buildStarLayer(0, 0.32),
    starsNear: buildStarLayer(0.32, 1),
    starWidth: W + 80
  };
}

interface CavePaths {
  top: Path2D;
  bottom: Path2D;
  edgeTop: Path2D;
  edgeBottom: Path2D;
}

function cavePaths(game: Game): CavePaths {
  const world = game.distance;
  const gap = game.gap;
  const top = new Path2D();
  const bottom = new Path2D();
  const edgeTop = new Path2D();
  const edgeBottom = new Path2D();

  top.moveTo(0, 0);
  bottom.moveTo(0, H);
  for (let x = 0; x <= W + CAVE_STEP; x += CAVE_STEP) {
    const ceiling = ceilingAt(world + x, gap);
    const floor = floorAt(world + x, gap);
    top.lineTo(x, ceiling);
    bottom.lineTo(x, floor);
    if (x === 0) {
      edgeTop.moveTo(x, ceiling);
      edgeBottom.moveTo(x, floor);
    } else {
      edgeTop.lineTo(x, ceiling);
      edgeBottom.lineTo(x, floor);
    }
  }
  top.lineTo(W, 0);
  top.closePath();
  bottom.lineTo(W, H);
  bottom.closePath();

  return { top, bottom, edgeTop, edgeBottom };
}

function drawCave(ctx: CanvasRenderingContext2D, game: Game, layers: Layers): void {
  const paths = cavePaths(game);

  ctx.fillStyle = layers.rockTop;
  ctx.fill(paths.top);
  ctx.fillStyle = layers.rockBottom;
  ctx.fill(paths.bottom);

  // Two plain strokes replace the old per-frame shadowBlur: a wide translucent halo plus a thin
  // solid edge, which looks the same at speed for a fraction of the cost.
  ctx.save();
  ctx.strokeStyle = 'rgba(158, 108, 247, 0.16)';
  ctx.lineWidth = 7;
  ctx.stroke(paths.edgeTop);
  ctx.stroke(paths.edgeBottom);
  ctx.strokeStyle = '#a78bfa';
  ctx.lineWidth = 2.5;
  ctx.stroke(paths.edgeTop);
  ctx.stroke(paths.edgeBottom);
  ctx.restore();
}

function drawHelicopter(ctx: CanvasRenderingContext2D, game: Game): void {
  const angle = Math.max(-0.3, Math.min(0.45, game.vy / 1500));
  ctx.save();
  ctx.translate(HELI_X, game.y);
  ctx.rotate(angle);

  // Tail boom and stabiliser.
  ctx.fillStyle = '#8b7ab8';
  ctx.beginPath();
  ctx.moveTo(-12, -3);
  ctx.lineTo(-46, -10);
  ctx.lineTo(-46, -2);
  ctx.lineTo(-12, 7);
  ctx.closePath();
  ctx.fill();

  // Tail rotor.
  ctx.save();
  ctx.translate(-46, -6);
  ctx.rotate(game.rotor * 1.7);
  ctx.strokeStyle = 'rgba(214, 205, 255, 0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(0, 9);
  ctx.stroke();
  ctx.restore();

  // Main rotor: a blurred disc with one visible blade.
  ctx.strokeStyle = 'rgba(214, 205, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, -18, 30, 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(232, 226, 255, 0.9)';
  const blade = Math.cos(game.rotor) * 30;
  ctx.beginPath();
  ctx.moveTo(-blade, -18);
  ctx.lineTo(blade, -18);
  ctx.stroke();
  ctx.strokeStyle = '#8f84b8';
  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(0, -8);
  ctx.stroke();

  // Fuselage.
  const body = ctx.createLinearGradient(0, -14, 0, 14);
  body.addColorStop(0, '#eadfff');
  body.addColorStop(1, '#9d84e8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, 0, 20, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cockpit (a plain fill; no shadowBlur per frame).
  ctx.fillStyle = 'rgba(125, 227, 255, 0.92)';
  ctx.beginPath();
  ctx.ellipse(7, -2, 8, 6, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(125, 227, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Skids.
  ctx.strokeStyle = '#7a6aa6';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-12, 13);
  ctx.lineTo(14, 13);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6, 11);
  ctx.lineTo(-8, 13);
  ctx.moveTo(8, 11);
  ctx.lineTo(10, 13);
  ctx.stroke();

  ctx.restore();
}

function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]): void {
  for (const p of particles) {
    const alpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = `rgba(200, 154, 255, ${alpha * 0.75})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawScene(ctx: CanvasRenderingContext2D, game: Game, particles: Particle[], layers: Layers): void {
  ctx.fillStyle = layers.sky;
  ctx.fillRect(0, 0, W, H);

  // Two baked star layers give parallax for the cost of two drawImage calls.
  const far = (game.distance * 0.12) % layers.starWidth;
  const near = (game.distance * 0.34) % layers.starWidth;
  ctx.drawImage(layers.starsFar, -far, 0);
  ctx.drawImage(layers.starsFar, layers.starWidth - far, 0);
  ctx.drawImage(layers.starsNear, -near, 0);
  ctx.drawImage(layers.starsNear, layers.starWidth - near, 0);

  drawCave(ctx, game, layers);
  drawParticles(ctx, particles);
  drawHelicopter(ctx, game);
}

/**
 * The previous drawing technique, kept only for the dev benchmark so the change can be measured
 * instead of assumed. It is dead code in a production build.
 */
function drawLegacy(ctx: CanvasRenderingContext2D, game: Game, particles: Particle[]): void {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#140b28');
  sky.addColorStop(0.55, '#0b0718');
  sky.addColorStop(1, '#06040f');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  for (const star of STARS) {
    const x = (((star.x - game.distance * star.depth) % (W + 40)) + W + 40) % (W + 40) - 20;
    ctx.globalAlpha = star.a * (0.65 + 0.35 * Math.sin(game.time * 2 + star.x));
    ctx.fillStyle = '#cfc4ff';
    ctx.fillRect(x, star.y, star.r, star.r);
  }
  ctx.globalAlpha = 1;

  const stepX = 6;
  const world = game.distance;
  const gap = game.gap;

  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= W + stepX; x += stepX) ctx.lineTo(x, ceilingAt(world + x, gap));
  ctx.lineTo(W, 0);
  ctx.closePath();
  const rock = ctx.createLinearGradient(0, 0, 0, H / 2);
  rock.addColorStop(0, '#1d1334');
  rock.addColorStop(1, '#2a1c4a');
  ctx.fillStyle = rock;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + stepX; x += stepX) ctx.lineTo(x, floorAt(world + x, gap));
  ctx.lineTo(W, H);
  ctx.closePath();
  const floorRock = ctx.createLinearGradient(0, H, 0, H / 2);
  floorRock.addColorStop(0, '#1a1130');
  floorRock.addColorStop(1, '#2a1c4a');
  ctx.fillStyle = floorRock;
  ctx.fill();

  ctx.save();
  ctx.shadowColor = 'rgba(158, 108, 247, 0.9)';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = '#a78bfa';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 0; x <= W + stepX; x += stepX) {
    const y = ceilingAt(world + x, gap);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.beginPath();
  for (let x = 0; x <= W + stepX; x += stepX) {
    const y = floorAt(world + x, gap);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  drawParticles(ctx, particles);
  drawHelicopter(ctx, game);
}

function readBest(): number {
  try {
    const stored = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

export function ArcadeView() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heldRef = useRef(false);
  const gameRef = useRef<Game>(freshGame());
  const particlesRef = useRef<Particle[]>([]);
  const bestRef = useRef(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);

  // Load the stored best once, and mirror it in a ref so the animation loop never re-subscribes.
  useEffect(() => {
    const stored = readBest();
    bestRef.current = stored;
    setBest(stored);
  }, []);

  const begin = () => {
    particlesRef.current = [];
    gameRef.current = freshGame();
    gameRef.current.phase = 'playing';
    heldRef.current = true;
    setScore(0);
    setPhase('playing');
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const layers = buildLayers(ctx);

    let raf = 0;
    let last = performance.now();
    let accumulator = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;

      // A hidden window has no useful frames to draw; skip the work instead of burning the CPU.
      if (document.hidden) return;

      const game = gameRef.current;
      const wasPlaying = game.phase === 'playing';

      accumulator += dt;
      let guards = 0;
      while (accumulator >= FIXED_STEP && guards < 12) {
        step(game, heldRef.current, FIXED_STEP, particlesRef.current);
        accumulator -= FIXED_STEP;
        guards += 1;
      }
      if (guards === 12) accumulator = 0;

      if (game.phase === 'playing') {
        const nextScore = Math.floor(game.distance / 12);
        if (nextScore !== game.score) {
          game.score = nextScore;
          setScore(nextScore);
        }
      } else if (wasPlaying) {
        const nextBest = Math.max(bestRef.current, game.score);
        bestRef.current = nextBest;
        setBest(nextBest);
        setPhase('dead');
        try {
          localStorage.setItem(BEST_KEY, String(nextBest));
        } catch {
          /* storage can be unavailable; the in-memory best still works */
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (game.shake > 0) {
        const amount = game.shake * 5;
        ctx.translate((Math.random() - 0.5) * amount, (Math.random() - 0.5) * amount);
      }
      drawScene(ctx, game, particlesRef.current, layers);
    };

    // Dev-only benchmark: times the current draw path and the previous one on the same scene so a
    // frame-cost change can be reported with numbers. Never present in a production build.
    if (import.meta.env.DEV) {
      (window as any).__arcadeBench = (frames = 120) => {
        const sample: Game = { ...gameRef.current, phase: 'playing', distance: 6000 };
        const measure = (draw: () => void) => {
          // Warm the path once so first-draw allocation does not skew the average.
          draw();
          const start = performance.now();
          for (let i = 0; i < frames; i += 1) draw();
          return (performance.now() - start) / frames;
        };
        const current = measure(() => drawScene(ctx, sample, particlesRef.current, layers));
        const legacy = measure(() => drawLegacy(ctx, sample, particlesRef.current));
        return { current, legacy, frames, width: canvas.width, height: canvas.height };
      };
    }

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      if (import.meta.env.DEV) delete (window as any).__arcadeBench;
    };
  }, []);

  // Keyboard control: Space / Arrow Up hold to climb. Registered on window so the canvas does not
  // need focus, and released on blur so the helicopter does not fly off while the window is away.
  useEffect(() => {
    const isControl = (event: KeyboardEvent) => event.code === 'Space' || event.code === 'ArrowUp';
    const down = (event: KeyboardEvent) => {
      if (!isControl(event)) return;
      event.preventDefault();
      if (gameRef.current.phase !== 'playing') begin();
      heldRef.current = true;
    };
    const up = (event: KeyboardEvent) => {
      if (!isControl(event)) return;
      heldRef.current = false;
    };
    const release = () => {
      heldRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, []);

  const press = () => {
    if (gameRef.current.phase !== 'playing') begin();
    else heldRef.current = true;
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Helicopter</h1>
          <p className="muted">
            A small arcade break between launches. Hold to climb, release to dive, and thread the cave — the tunnel
            speeds up and narrows the longer you survive.
          </p>
        </div>
        <span className={`pill ${phase === 'playing' ? 'accent' : phase === 'dead' ? 'bad' : ''}`}>
          {phase === 'playing' ? 'Flying' : phase === 'dead' ? 'Crashed' : 'Ready'}
        </span>
      </div>

      <div className="arcade-stage">
        <canvas
          ref={canvasRef}
          className="arcade-canvas"
          role="img"
          aria-label="Helicopter minigame: fly through a cave"
          onPointerDown={(event) => {
            event.preventDefault();
            press();
          }}
          onPointerUp={() => {
            heldRef.current = false;
          }}
          onPointerLeave={() => {
            heldRef.current = false;
          }}
          onPointerCancel={() => {
            heldRef.current = false;
          }}
        />

        <div className="arcade-hud">
          <div>
            <span className="muted small-text">Score</span>
            <strong>{score}</strong>
          </div>
          <div>
            <span className="muted small-text">Best</span>
            <strong>{best}</strong>
          </div>
        </div>

        {phase !== 'playing' && (
          <div className="arcade-overlay">
            {phase === 'dead' ? (
              <>
                <h2>Crashed</h2>
                <div className="arcade-result">
                  <div>
                    <span className="muted small-text">Score</span>
                    <strong>{score}</strong>
                  </div>
                  <div>
                    <span className="muted small-text">Best</span>
                    <strong>{best}</strong>
                  </div>
                </div>
                <button className="primary" onClick={begin}>
                  <Icon.Refresh size={14} /> Fly again
                </button>
              </>
            ) : (
              <>
                <h2>Helicopter</h2>
                <p className="muted">Hold click or Space to climb. Let go to dive. Don't touch the walls.</p>
                <button className="primary" onClick={begin}>
                  <Icon.Play size={14} /> Start flying
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>
            <Icon.Gamepad size={15} /> Controls
          </h3>
          <span className="muted">Mouse, touch or keyboard</span>
        </div>
        <div className="panel-body">
          <ul>
            <li>
              <strong>Hold</strong> the mouse button, <strong>Space</strong> or <strong>Arrow Up</strong> to climb.
            </li>
            <li>
              <strong>Release</strong> to dive — a short tap is the smoothest way through tight gaps.
            </li>
            <li>Your best score is kept on this PC.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
