export interface Rgb { r: number; g: number; b: number }

export interface ShadeTable {
  steps: number;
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
 * 0 = tracé uni (zoom fort, mode échantillon par échantillon)
 * 1 = dégradé complet (vue large).
 * Le dégradé s'estompe progressivement quand on zoome.
 */
export function zoomBlend(viewLen: number, plotW: number, flatBelow = 2, fullAbove = 16): number {
  const spp = viewLen / Math.max(1, plotW);
  const t = clamp((spp - flatBelow) / Math.max(1e-6, fullAbove - flatBelow), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Table de couleurs indexee par l'amplitude du pic (0..1).
 * Plus l'amplitude est forte, plus la couleur est saturee et profonde.
 * Le centre de la piste est legerement plus clair que les bords.
 */
export function makeShadeTable(baseColor: string, blend: number, steps = 48): ShadeTable {
  const base = parseColor(baseColor);
  const [h, s, l] = rgbToHsl(base);
  const t = clamp(blend, 0, 1);
  const edge: string[] = [];
  const mid: string[] = [];
  const center: string[] = [];
  for (let i = 0; i < steps; i++) {
    const a = steps > 1 ? i / (steps - 1) : 1;
    const strength = Math.pow(a, 0.7);
    const sat = clamp(s * (0.6 + 0.5 * strength), 0, 1);
    const edgeL = clamp(l * (0.82 + 0.18 * (1 - strength)), 0, 1);
    const eRgb = hslToRgb(h, sat, edgeL);
    const mRgb = hslToRgb(h, sat, clamp(edgeL + 0.05, 0, 0.94));
    const cRgb = hslToRgb(h, sat, clamp(edgeL + 0.11, 0, 0.94));
    edge.push(css(mix(base, eRgb, t)));
    mid.push(css(mix(base, mRgb, t)));
    center.push(css(mix(base, cRgb, t)));
  }
  return { steps, edge, mid, center };
}

/**
 * Dessine une barre de forme d'onde en trois bandes (bord, milieu, centre).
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
  ctx.fillStyle = table.edge[idx];
  ctx.fillRect(x, top, width, bot - top);
  const half = Math.max(laneMid - top, bot - laneMid, 0.5);
  const band = (h: number, color: string) => {
    const y0 = Math.max(top, laneMid - h);
    const y1 = Math.min(bot, laneMid + h);
    if (y1 > y0) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y0, width, y1 - y0);
    }
  };
  band(half * 0.68, table.mid[idx]);
  band(half * 0.34, table.center[idx]);
}
