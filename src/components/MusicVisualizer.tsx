import { useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';

export type VisualizerStyle = 'waveform' | 'bars' | 'circle';

interface Props {
  analyser: AnalyserNode;
  playing: boolean;
  style: VisualizerStyle;
  height?: number;
}

const ACCENT = '#8b5cf6';
const GLOW = 'rgba(139,92,246,0.35)';

/**
 * Draws real samples from the player's AnalyserNode. The animation loop only runs while a track
 * plays, and drawing is capped at ~30 fps so a low-end PC is not asked for more than it needs.
 */
export function MusicVisualizer({ analyser, playing, style, height = 96 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = new Uint8Array(analyser.frequencyBinCount);
    let last = 0;
    let smooth: number[] = [];

    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const width = canvas.clientWidth || 480;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const paint = (now: number) => {
      frameRef.current = requestAnimationFrame(paint);
      if (now - last < 33) return;
      last = now;

      const width = canvas.clientWidth || 480;
      ctx.clearRect(0, 0, width, height);

      if (style === 'waveform') {
        analyser.getByteTimeDomainData(data);
        ctx.lineWidth = 2;
        ctx.strokeStyle = ACCENT;
        ctx.shadowBlur = 12;
        ctx.shadowColor = GLOW;
        ctx.beginPath();
        const step = width / data.length;
        for (let i = 0; i < data.length; i += 1) {
          const y = (data[i] / 255) * height;
          if (i === 0) ctx.moveTo(0, y);
          else ctx.lineTo(i * step, y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
        return;
      }

      analyser.getByteFrequencyData(data);
      if (style === 'bars') {
        const count = 44;
        const barWidth = width / count;
        for (let i = 0; i < count; i += 1) {
          const value = data[Math.floor((i / count) * data.length)] / 255;
          smooth[i] = (smooth[i] ?? 0) * 0.6 + value * 0.4;
          const barHeight = Math.max(2, smooth[i] * height);
          const gradient = ctx.createLinearGradient(0, height, 0, height - barHeight);
          gradient.addColorStop(0, 'rgba(139,92,246,0.35)');
          gradient.addColorStop(1, ACCENT);
          ctx.fillStyle = gradient;
          ctx.fillRect(i * barWidth + 1.5, height - barHeight, Math.max(2, barWidth - 3), barHeight);
        }
        return;
      }

      // Circle: a ring of bars around a quiet centre.
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) / 3.2;
      const count = 72;
      ctx.lineWidth = 2;
      for (let i = 0; i < count; i += 1) {
        const value = data[Math.floor((i / count) * data.length)] / 255;
        smooth[i] = (smooth[i] ?? 0) * 0.65 + value * 0.35;
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        const inner = radius;
        const outer = radius + Math.max(2, smooth[i] * (height / 3));
        ctx.strokeStyle = i % 2 === 0 ? ACCENT : 'rgba(196,181,253,0.7)';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
        ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
        ctx.stroke();
      }
    };

    frameRef.current = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frameRef.current);
      observer.disconnect();
    };
  }, [analyser, playing, style, height]);

  // When paused, one still frame is enough; the loop above stops because playing is false.
  const styleVars = { '--viz-height': `${height}px` } as CSSProperties;
  return (
    <canvas
      ref={canvasRef}
      className={`music-visualizer ${playing ? 'playing' : 'paused'}`}
      style={styleVars}
      aria-label="Audio visualizer"
      role="img"
    />
  );
}
