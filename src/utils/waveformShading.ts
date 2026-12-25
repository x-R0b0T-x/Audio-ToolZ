export interface Rgb { r: number; g: number; b: number }

export interface ShadeTable {
  steps: number;
  bands: string[][];
  edge: string[];
  mid: string[];
  center: string[];
  strips?: HTMLCanvasElement[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function parseColor(input: string): Rgb {
  const s = input.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
    const n = parseInt(full, 16);
    if (Number.isFinite(n)) return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const m = s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3] };
  return { r: 189, g: 147, b: 249 };
}

function rgbToHsl({ r, g, b }: Rgb): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => ({
  r: a.r + (b.r - a.r) * t,
  g: a.g + (b.g - a.g) * t,
  b: a.b + (b.b - a.b) * t,
});

const css = ({ r, g, b }: Rgb) => `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;

/**
 * 0 = trace uni (zoom fort, mode echantillon par echantillon)
 * 1 = degrade complet (vue large).
 * Le degrade s'estompe progressivement quand on zoome.
 */
export function zoomBlend(viewLen: number, plotW: number, flatBelow = 2, fullAbove = 16): number {
  const spp = viewLen / Math.max(1, plotW);
  const t = clamp((spp - flatBelow) / Math.max(1e-6, fullAbove - flatBelow), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Couleur d'un point d'une barre.
 * a : amplitude du pic (0..1) ; f : 0 sur le bord exterieur, 1 au centre.
 * Le bord est nettement plus sombre, le centre nettement plus clair, et plus le pic est haut plus le centre tire vers le blanc.
 */
function levelColor(a: number, f: number, h: number, s: number, l: number, warmDir: number): Rgb {
  const u = (a - 0.4) / 0.6;
  // Keep saturated green and molten-orange peaks in their intended hue at high amplitude.
  const isMoltenOrange = h < 60;
  const maxPosShift = warmDir < 0 ? 18 : isMoltenOrange ? 12 : 48;
  const maxNegShift = warmDir < 0 ? 16 : isMoltenOrange ? 8 : 28;
  const shift = u < 0 ? u * maxNegShift : u * maxPosShift;
  const hue = (h + warmDir * (shift + 4 * f) + 360) % 360;
  const sat = clamp(s * (0.55 + 0.55 * Math.pow(a, 0.6)) * (1 - 0.3 * Math.pow(f, 2.2)), 0, 1);
  const baseL = clamp(l * (0.66 + 0.34 * Math.pow(a, 0.55)), 0.12, 0.9);
  const whiten = clamp((a - 0.72) / 0.28, 0, 1);
  const edgeL = clamp(baseL * 0.42, 0.05, 0.5);
  const centerL = clamp(baseL + 0.22 + 0.12 * whiten, 0.3, 0.95);
  return hslToRgb(hue, sat, edgeL + (centerL - edgeL) * Math.pow(f, 1.1));
}

const STRIP_HEIGHT = 64;
const BAND_COUNT = 5;
const BAND_SPAN = [1, 0.8, 0.6, 0.4, 0.2];
const tableCache = new Map<string, ShadeTable>();

/**
 * Table de couleurs indexee par l'amplitude du pic (0..1), 64 niveaux. Les tables sont mises en cache.
 * Chaque niveau est une bande verticale de 1 x 64 pixels (bord sombre, centre clair) etiree sur la hauteur de chaque barre.
 */
export function makeShadeTable(baseColor: string, blend: number, steps = 64): ShadeTable {
  const t = Math.round(clamp(blend, 0, 1) * 16) / 16;
  const key = `${baseColor}|${t}|${steps}`;
  const cached = tableCache.get(key);
  if (cached) return cached;
  const base = parseColor(baseColor);
  const [h, s, l] = rgbToHsl(base);
  const warmDir = h >= 60 && h <= 190 ? -1 : 1;
  const bands: string[][] = Array.from({ length: BAND_COUNT }, () => []);
  const strips: HTMLCanvasElement[] = [];
  const canStrip = typeof document !== 'undefined';
  for (let i = 0; i < steps; i++) {
    const a = steps > 1 ? i / (steps - 1) : 1;
    for (let k = 0; k < BAND_COUNT; k++) {
      bands[k].push(css(mix(base, levelColor(a, k / (BAND_COUNT - 1), h, s, l, warmDir), t)));
    }
    if (canStrip) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = STRIP_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const image = ctx.createImageData(1, STRIP_HEIGHT);
        for (let r = 0; r < STRIP_HEIGHT; r++) {
          const f = 1 - Math.abs((r + 0.5) / (STRIP_HEIGHT / 2) - 1);
          const c = mix(base, levelColor(a, f, h, s, l, warmDir), t);
          image.data[r * 4] = Math.round(c.r);
          image.data[r * 4 + 1] = Math.round(c.g);
          image.data[r * 4 + 2] = Math.round(c.b);
          image.data[r * 4 + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
      }
      strips.push(canvas);
    }
  }
  const table: ShadeTable = {
    steps,
    bands,
    edge: bands[0],
    mid: bands[2],
    center: bands[BAND_COUNT - 1],
    strips: canStrip ? strips : undefined,
  };
  if (tableCache.size > 24) tableCache.clear();
  tableCache.set(key, table);
  return table;
}

/**
 * Dessine une barre de forme d'onde.
 * yTop / yBot : extremites du pic ; laneMid : axe central de la piste ; amp : amplitude du pic (0..1).
 */
export function drawShadedBar(
  ctx: CanvasRenderingContext2D,
  table: ShadeTable,
  x: number,
  width: number,
  yTop: number,
  yBot: number,
  laneMid: number,
  amp: number
): void {
  const top = Math.min(yTop, yBot);
  const bot = Math.max(yTop, yBot, top + 1);
  const idx = Math.round(clamp(amp, 0, 1) * (table.steps - 1));
  const strip = table.strips?.[idx];
  if (strip) {
    ctx.drawImage(strip, 0, 0, 1, STRIP_HEIGHT, x, top, width, bot - top);
    return;
  }
  ctx.fillStyle = table.bands[0][idx];
  ctx.fillRect(x, top, width, bot - top);
  const half = Math.max(laneMid - top, bot - laneMid, 0.5);
  for (let k = 1; k < table.bands.length; k++) {
    const h = half * BAND_SPAN[k];
    const y0 = Math.max(top, laneMid - h);
    const y1 = Math.min(bot, laneMid + h);
    if (y1 > y0) {
      ctx.fillStyle = table.bands[k][idx];
      ctx.fillRect(x, y0, width, y1 - y0);
    }
  }
}
