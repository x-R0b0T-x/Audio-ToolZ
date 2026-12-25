import React, { useEffect, useRef } from 'react';
import { useAppPrefs } from '../utils/appPrefs';

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  phase: number;
  sway: number;
  alpha: number;
}

export const DecemberSnow: React.FC = () => {
  const [appPrefs] = useAppPrefs();
  const isDecember =
    new Date().getMonth() === 11 && !appPrefs.disableDecemberSnow && !appPrefs.disableVisualFx;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isDecember) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let frame = 0;
    let prev = performance.now();
    let width = 0;
    let height = 0;
    const FLAKE_COUNT = 85;
    const flakes: Flake[] = [];

    const seed = (w: number, h: number) => {
      flakes.length = 0;
      for (let i = 0; i < FLAKE_COUNT; i++) {
        const depth = 0.35 + Math.random() * 0.65;
        flakes.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 0.9 + depth * 2.1,
          vy: 18 + depth * 36,
          vx: (Math.random() - 0.5) * 10,
          phase: Math.random() * Math.PI * 2,
          sway: 10 + Math.random() * 18,
          alpha: 0.22 + depth * 0.52,
        });
      }
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const nw = Math.max(1, Math.round(rect.width));
      const nh = Math.max(1, Math.round(rect.height));
      if (nw !== width || nh !== height) {
        width = nw;
        height = nh;
        canvas.width = Math.round(nw * dpr);
        canvas.height = Math.round(nh * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (flakes.length === 0) seed(width, height);
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (width > 0 && height > 0) {
        ctx.clearRect(0, 0, width, height);
        const t = now * 0.001;
        for (let i = 0; i < flakes.length; i++) {
          const f = flakes[i];
          f.y += f.vy * dt;
          f.x += (f.vx + Math.sin(t * 0.9 + f.phase) * f.sway) * dt;
          if (f.y - f.r > height) {
            f.y = -f.r - Math.random() * 18;
            f.x = Math.random() * width;
          }
          if (f.x < -10) f.x = width + 10;
          else if (f.x > width + 10) f.x = -10;

          ctx.fillStyle = `rgba(232, 244, 255, ${f.alpha})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [isDecember]);

  if (!isDecember) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="zonyx-december-snow"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
};
