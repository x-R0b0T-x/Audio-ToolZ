import { useEffect, useRef } from 'react';
import { useTheme } from '../utils/theme';

const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEFZØ';

interface RainColumn {
  y: number;
  speed: number;
  length: number;
  chars: string[];
}

export function MatrixRain() {
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (theme !== 'matrix') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontSize = 15;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let cols: RainColumn[] = [];
    let raf = 0;
    let lastTime = 0;
    let accum = 0;

    const randChar = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

    const init = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.ceil(width / fontSize);
      const rows = Math.ceil(height / fontSize);
      cols = Array.from({ length: count }, () => {
        const length = 8 + Math.floor(Math.random() * 18);
        return {
          y: Math.random() * rows,
          speed: 0.24 + Math.random() * 0.42,
          length,
          chars: Array.from({ length: rows + 4 }, randChar),
        };
      });
    };

    const drawFrame = () => {
      ctx.fillStyle = '#010703';
      ctx.fillRect(0, 0, width, height);
      ctx.font = `600 ${fontSize}px "Cascadia Mono", Consolas, monospace`;
      ctx.textBaseline = 'top';

      for (let c = 0; c < cols.length; c++) {
        const col = cols[c];
        const x = c * fontSize;
        const headRow = Math.floor(col.y);
        for (let k = 0; k < col.length; k++) {
          const r = headRow - k;
          if (r < 0 || r * fontSize > height) continue;
          const ch = col.chars[r % col.chars.length];
          if (k === 0) {
            ctx.fillStyle = 'rgba(220, 255, 228, 0.92)';
          } else if (k < 3) {
            ctx.fillStyle = 'rgba(0, 255, 65, 0.72)';
          } else {
            const alpha = Math.max(0.03, (1 - k / col.length) * 0.42);
            ctx.fillStyle = `rgba(0, 210, 56, ${alpha.toFixed(3)})`;
          }
          ctx.fillText(ch, x, r * fontSize);
        }
      }
    };

    const step = () => {
      const rows = Math.ceil(height / fontSize);
      for (const col of cols) {
        col.y += col.speed;
        if (Math.random() < 0.08) {
          const idx = Math.floor(Math.random() * col.chars.length);
          col.chars[idx] = randChar();
        }
        if ((col.y - col.length) > rows + 2) {
          col.y = -Math.random() * 14;
          col.speed = 0.24 + Math.random() * 0.42;
          col.length = 8 + Math.floor(Math.random() * 18);
        }
      }
    };

    init();
    drawFrame();

    const prefersReduced = () =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.getAttribute('data-disable-visual-fx') === 'true';

    const tick = (now: number) => {
      const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 0.033;
      lastTime = now;
      if (!prefersReduced()) {
        accum += dt;
        if (accum >= 0.033) {
          accum = 0;
          step();
          drawFrame();
        }
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', init);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', init);
    };
  }, [theme]);

  if (theme !== 'matrix') return null;

  return (
    <canvas
      ref={canvasRef}
      className="zonyx-matrix-rain"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 0,
        pointerEvents: 'none',
        opacity: 0.72,
      }}
    />
  );
}
