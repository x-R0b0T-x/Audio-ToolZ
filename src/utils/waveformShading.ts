export interface Rgb { r: number; g: number; b: number }

export interface ShadeTable {
  steps: number;
  bands: string[][];
  edge: string[];
  mid: string[];
  center: string[];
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

// Cinq bandes concentriques : du bord (sombre) vers le centre (clair).
const BAND_LIFT = [0, 0.035, 0.07, 0.11, 0.16];
const BAND_SPAN = [1, 0.8, 0.6, 0.4, 0.2];

/**
 * Table de couleurs indexee par l'amplitude du pic (0..1), 64 niveaux.
 * Faible amplitude : teinte plus froide, sombre et peu saturee.
 * Forte amplitude : teinte plus chaude, claire, tirant vers le blanc sur les pics les plus hauts.
 * Chaque barre est faite de cinq bandes, du bord sombre au centre lumineux.
 */
export function makeShadeTable(baseColor: string, blend: number, steps = 64): ShadeTable {
  const base = parseColor(baseColor);
  const [h, s, l] = rgbToHsl(base);
  const t = clamp(blend, 0, 1);
  const warmDir = h >= 60 && h <= 190 ? -1 : 1;
  const bands: string[][] = BAND_LIFT.map(() => []);
  for (let i = 0; i < steps; i++) {
    const a = steps > 1 ? i / (steps - 1) : 1;
    const u = (a - 0.4) / 0.6;
    const shift = u < 0 ? u * 28 : u * 48;
    const hue = (h + warmDir * shift + 360) % 360;
    const sat = clamp(s * (0.55 + 0.55 * Math.pow(a, 0.6)), 0, 1);
    const baseL = clamp(l * (0.66 + 0.34 * Math.pow(a, 0.55)), 0.12, 0.9);
    const whiten = clamp((a - 0.72) / 0.28, 0, 1);
    BAND_LIFT.forEach((lift, k) => {
      const f = k / (BAND_LIFT.length - 1);
      const rgb = hslToRgb(
        hue,
        clamp(sat * (1 - 0.25 * whiten * f), 0, 1),
        clamp(baseL + lift + 0.1 * whiten * f, 0, 0.95)
      );
      bands[k].push(css(mix(base, rgb, t)));
    });
  }
  return { steps, bands, edge: bands[0], mid: bands[2], center: bands[4] };
}

/**
 * Dessine une barre de forme d'onde en cinq bandes concentriques.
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
