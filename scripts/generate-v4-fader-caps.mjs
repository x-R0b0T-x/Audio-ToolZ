// True 3D height-field normal-mapped concave mixing-console fader cap generator.
// Exact silhouette from approved Foundry & Metallic mock-ups:
//   - Vertical caps: PORTRAIT 96 x 160 RGBA (1 : 1.67 aspect ratio)
//   - Horizontal caps: LANDSCAPE 160 x 96 RGBA (90-degree rotation)
//   - Raised top lip -> shadowed upper concave slope with 4 stepped grip ridges ->
//     deep pitch-black horizontal canyon -> brightly lit lower concave slope with 4 ridges ->
//     raised bottom rim -> solid 3D front drop-skirt casting contact shadow downward.
//   - UNLIT physical cap face across all 5 non-original themes (foundry, metallic, dream, candy, matrix).
//   - Also preserves metallic/screw-flat.png and metallic/hifi-key-latched.png.
// Pure Node.js V8 + lossless zlib PNG encoder, 2x2 SSAA, zero external dependencies.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = process.cwd();

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function writePng(filePath, width, height, data, channels = 4) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const rowBytes = width * channels;
  const raw = Buffer.alloc(height * (1 + rowBytes));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + rowBytes);
    raw[rowStart] = 0;
    const srcStart = y * rowBytes;
    for (let i = 0; i < rowBytes; i++) raw[rowStart + 1 + i] = data[srcStart + i];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 4 ? 6 : 2;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  return png.length;
}

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const clamp255 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function sdRoundBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// ---------------------------------------------------------------------------
// 3D console fader height-field z(u, t):
//   u in [0..1] across width, t in [0..1] along travel axis (0 = top, 1 = bottom)
// ---------------------------------------------------------------------------
function profileHeight(t) {
  // Top raised beveled lip
  if (t < 0.03) return lerp(0.32, 0.88, smoothstep(0.0, 0.03, t));
  if (t < 0.115) return lerp(0.88, 0.96, Math.sin(((t - 0.03) / 0.085) * Math.PI * 0.5));
  // Upper concave slope descending to valley with 4 stepped machined grip ridges
  if (t < 0.455) {
    const s = (t - 0.115) / 0.34; // 0 -> 1 downward
    const base = 0.96 - 0.72 * Math.pow(s, 0.88);
    // 4 crisp stepped grip ridges
    const ridgePhase = s * 4.0;
    const ridgeFrac = ridgePhase - Math.floor(ridgePhase);
    const ridge = (1 - smoothstep(0.62, 0.82, ridgeFrac)) * 0.055 * smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.92, s);
    return base + ridge;
  }
  // Deep pitch-black machined horizontal valley/canyon splitting upper & lower halves
  if (t < 0.545) {
    const v = Math.abs(t - 0.5) / 0.045; // 0 at center, 1 at canyon edge
    return lerp(0.02, 0.24, Math.pow(v, 2.2));
  }
  // Lower concave slope rising out of valley with 4 stepped machined grip ridges
  if (t < 0.875) {
    const s = (t - 0.545) / 0.33; // 0 -> 1 downward (rising toward bottom lip)
    const base = 0.24 + 0.72 * Math.pow(s, 1.12);
    const ridgePhase = s * 4.0;
    const ridgeFrac = ridgePhase - Math.floor(ridgePhase);
    const ridge = smoothstep(0.18, 0.38, ridgeFrac) * 0.058 * smoothstep(0.0, 0.08, s) * smoothstep(1.0, 0.92, s);
    return base + ridge;
  }
  // Raised bottom lip rim
  if (t < 0.928) return lerp(0.96, 0.90, smoothstep(0.875, 0.928, t));
  // Solid dark 3D vertical front drop-skirt facing downward onto the glowing slot
  return lerp(0.90, 0.14, smoothstep(0.928, 1.0, t));
}

function surfaceHeight(u, t) {
  const z = profileHeight(t);
  // Crisp beveled side walls on left and right edges (solid 3D machined block)
  const edgeD = Math.min(u, 1 - u);
  const sideBevel = smoothstep(0.0, 0.095, edgeD);
  return z * lerp(0.38, 1.0, sideBevel);
}

const THEME_MATERIALS = {
  foundry: {
    // Weathered blackened forged steel with silver-grey worn ridge highlights
    dark: [20, 18, 16],
    mid: [78, 73, 68],
    lit: [176, 166, 152],
    spec: [228, 214, 198],
    skirt: [18, 14, 12],
    canyon: [4, 3, 3],
    bounce: [255, 112, 22],
    specPow: 16,
    specAmt: 0.42,
    brushAmt: 26,
    pitAmt: 20,
    seed: 111,
  },
  metallic: {
    // Satin machined brushed aluminum/chrome (exact match to Metallic mock-up)
    dark: [42, 48, 56],
    mid: [132, 140, 150],
    lit: [226, 232, 240],
    spec: [255, 255, 255],
    skirt: [32, 37, 44],
    canyon: [6, 8, 11],
    bounce: [38, 200, 255],
    specPow: 24,
    specAmt: 0.56,
    brushAmt: 22,
    pitAmt: 6,
    seed: 222,
  },
  dream: {
    // Frosted satin pearl-white / ice-blue ceramic console block
    dark: [112, 138, 172],
    mid: [192, 214, 238],
    lit: [244, 249, 255],
    spec: [255, 255, 255],
    skirt: [92, 118, 152],
    canyon: [22, 42, 72],
    bounce: [92, 186, 255],
    specPow: 20,
    specAmt: 0.46,
    brushAmt: 8,
    pitAmt: 0,
    seed: 333,
  },
  candy: {
    // Glossy pastel-pearl jelly-cream console block with soft rose-shaded upper slope
    dark: [164, 112, 146],
    mid: [236, 198, 222],
    lit: [255, 240, 250],
    spec: [255, 255, 255],
    skirt: [148, 86, 128],
    canyon: [62, 18, 46],
    bounce: [255, 110, 190],
    specPow: 26,
    specAmt: 0.54,
    brushAmt: 6,
    pitAmt: 0,
    seed: 444,
  },
  matrix: {
    // Matte anodized obsidian-steel console block with crisp graphite edge highlights
    dark: [10, 15, 12],
    mid: [42, 54, 46],
    lit: [112, 134, 118],
    spec: [176, 206, 184],
    skirt: [6, 10, 7],
    canyon: [1, 3, 2],
    bounce: [0, 255, 65],
    specPow: 18,
    specAmt: 0.36,
    brushAmt: 16,
    pitAmt: 8,
    seed: 555,
  },
};

function genConsoleCap(themeName, filename, vertical, hot) {
  const mat = THEME_MATERIALS[themeName];
  // Vertical: PORTRAIT 96x160 | Horizontal: LANDSCAPE 160x96
  const W = vertical ? 96 : 160;
  const H = vertical ? 160 : 96;
  const padX = vertical ? 8 : 6;
  const padY = vertical ? 6 : 8;
  const bx = W * 0.5 - padX;
  const by = H * 0.5 - padY;
  const radius = 8; // crisp machined slightly-rounded industrial corners
  const buf = new Uint8Array(W * H * 4);
  const samples = [0.25, 0.75];

  // Key lighting strongly from below-front-top so lower concave slope glows bright and upper slope sits shadowed
  // (exact lighting geometry seen in zoom_foundry_mockup_faders.png & zoom_metallic_mockup_faders.png!)
  const ldx = -0.18;
  const ldy = 0.72; // illuminates the lower concave slope tilting upward/southward
  const ldz = 0.67;
  const lLen = Math.hypot(ldx, ldy, ldz);
  const lx = ldx / lLen, ly = ldy / lLen, lz = ldz / lLen;

  // Rim/fill light from top-left for crisp top beveled lip highlight
  const fdx = -0.25, fdy = -0.68, fdz = 0.69;
  const fLen = Math.hypot(fdx, fdy, fdz);
  const fx = fdx / fLen, fy = fdy / fLen, fz = fdz / fLen;

  const eps = 0.008;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let pr = 0, pg = 0, pb = 0, pa = 0;
      for (const oy of samples) {
        for (const ox of samples) {
          const px = x + ox - W * 0.5;
          const py = y + oy - H * 0.5;
          const sd = sdRoundBox(px, py, bx, by, radius);

          // Realistic soft drop shadow cast downward onto slot (ZERO colored neon glow!)
          const shOffsetY = vertical ? 5.5 : 4.2;
          const shOffsetX = vertical ? 0.5 : 2.5;
          const shSd = sdRoundBox(px - shOffsetX, py - shOffsetY, bx - 0.5, by, radius);
          const shadow = shSd > 0 ? Math.exp(-shSd / 2.6) * 0.52 * (1 - smoothstep(0, 7.5, shSd)) : 0;

          const bodyA = smoothstep(0.85, -0.7, sd);
          if (bodyA <= 0.001 && shadow <= 0.001) continue;

          let r = 0, g = 0, b = 0, a = shadow;
          if (bodyA > 0.001) {
            // Map to normalized (u, t) where t ALWAYS runs along travel axis (0 -> 1)
            const u = clamp(vertical ? (px + bx) / (2 * bx) : (py + by) / (2 * by), 0, 1);
            const t = clamp(vertical ? (py + by) / (2 * by) : (px + bx) / (2 * bx), 0, 1);

            const hC = surfaceHeight(u, t);
            const hU = surfaceHeight(clamp(u + eps, 0, 1), t);
            const hT = surfaceHeight(u, clamp(t + eps, 0, 1));
            const du = (hU - hC) / eps;
            const dt = (hT - hC) / eps;

            // Surface normal in (u, t, z) frame
            const scaleN = 0.22;
            const nxRaw = -du * scaleN;
            const nyRaw = -dt * scaleN;
            const nzRaw = 1.0;
            const nLen = Math.hypot(nxRaw, nyRaw, nzRaw);
            const nx = nxRaw / nLen;
            const ny = nyRaw / nLen;
            const nz = nzRaw / nLen;

            // Diffuse & specular lighting
            const ndl = clamp(nx * lx + ny * ly + nz * lz, 0, 1);
            const ndf = clamp(nx * fx + ny * fy + nz * fz, 0, 1);
            const hvx = lx, hvy = ly, hvz = lz + 1.0;
            const hvL = Math.hypot(hvx, hvy, hvz);
            const spec = Math.pow(clamp(nx * (hvx / hvL) + ny * (hvy / hvL) + nz * (hvz / hvL), 0, 1), mat.specPow);

            // Top lip specular glint
            const topLip = Math.exp(-Math.pow((t - 0.065) / 0.036, 2)) * ndf * 0.85;
            // Lower lip sharp specular ridge
            const botLip = Math.exp(-Math.pow((t - 0.90) / 0.024, 2)) * 0.62;
            // Strong natural contrast between dark shadowed upper slope & bright lower slope
            const slopeContrast = t < 0.48 ? 0.56 : t > 0.52 ? 1.12 : 0.08;
            const litVal = clamp((ndl * 0.78 + ndf * 0.28 + hC * 0.16) * slopeContrast + topLip * 0.5 + botLip * 0.32, 0, 1);

            let cr, cg, cb;
            if (litVal < 0.5) {
              const k = litVal * 2;
              cr = lerp(mat.dark[0], mat.mid[0], k);
              cg = lerp(mat.dark[1], mat.mid[1], k);
              cb = lerp(mat.dark[2], mat.mid[2], k);
            } else {
              const k = (litVal - 0.5) * 2;
              cr = lerp(mat.mid[0], mat.lit[0], k);
              cg = lerp(mat.mid[1], mat.lit[1], k);
              cb = lerp(mat.mid[2], mat.lit[2], k);
            }

            // Specular highlight
            cr = lerp(cr, mat.spec[0], spec * mat.specAmt);
            cg = lerp(cg, mat.spec[1], spec * mat.specAmt);
            cb = lerp(cb, mat.spec[2], spec * mat.specAmt);

            // Horizontal fine brushed grain + foundry micro-pitting/scratches
            const brush = (hash2(0, Math.floor(t * 220), mat.seed) - 0.5) * mat.brushAmt;
            const pit = mat.pitAmt > 0 ? (hash2(Math.floor(u * 48), Math.floor(t * 72), mat.seed + 19) - 0.5) * mat.pitAmt : 0;
            const scratchLine = themeName === 'foundry' && hash2(0, Math.floor((u * 90 + t * 18)), 809) > 0.965 ? 26 : 0;
            cr += brush + pit + scratchLine;
            cg += brush + pit + scratchLine * 0.94;
            cb += brush + pit + scratchLine * 0.88;

            // Crisp dark-shadowed ridge crevices on both 4-ridge slopes
            if ((t > 0.115 && t < 0.455) || (t > 0.545 && t < 0.875)) {
              const s = t < 0.5 ? (t - 0.115) / 0.34 : (t - 0.545) / 0.33;
              const f = (s * 4.0) % 1;
              const grooveLine = Math.exp(-Math.pow((f - 0.06) / 0.055, 2));
              const crestLine = Math.exp(-Math.pow((f - 0.16) / 0.065, 2));
              cr = lerp(cr, mat.dark[0] * 0.45, grooveLine * 0.65);
              cg = lerp(cg, mat.dark[1] * 0.45, grooveLine * 0.65);
              cb = lerp(cb, mat.dark[2] * 0.45, grooveLine * 0.65);
              cr = lerp(cr, mat.spec[0], crestLine * (t > 0.5 ? 0.36 : 0.16));
              cg = lerp(cg, mat.spec[1], crestLine * (t > 0.5 ? 0.36 : 0.16));
              cb = lerp(cb, mat.spec[2], crestLine * (t > 0.5 ? 0.36 : 0.16));
            }

            // Deep pitch-black machined center canyon splitting upper & lower slopes
            const canyonDist = Math.abs(t - 0.5);
            if (canyonDist < 0.06) {
              const cMask = 1 - smoothstep(0.018, 0.058, canyonDist);
              cr = lerp(cr, mat.canyon[0], cMask * 0.96);
              cg = lerp(cg, mat.canyon[1], cMask * 0.96);
              cb = lerp(cb, mat.canyon[2], cMask * 0.96);
            }

            // Crisp solid dark 3D vertical front skirt (t > 0.925)
            if (t > 0.925) {
              const sk = smoothstep(0.925, 0.955, t);
              cr = lerp(cr, mat.skirt[0], sk * 0.88);
              cg = lerp(cg, mat.skirt[1], sk * 0.88);
              cb = lerp(cb, mat.skirt[2], sk * 0.88);
            }

            // Crisp beveled left/right side walls
            const sideDist = Math.min(u, 1 - u);
            if (sideDist < 0.095) {
              const sideM = 1 - smoothstep(0.0, 0.095, sideDist);
              const sideTint = u < 0.5 ? mat.dark[0] * 0.62 : mat.dark[0] * 0.46;
              cr = lerp(cr, sideTint, sideM * 0.62);
              cg = lerp(cg, sideTint * (mat.dark[1] / Math.max(1, mat.dark[0])), sideM * 0.62);
              cb = lerp(cb, sideTint * (mat.dark[2] / Math.max(1, mat.dark[0])), sideM * 0.62);
            }

            // Outer sharp metal edge definition
            const rimEdge = smoothstep(-2.4, -0.3, sd);
            cr = lerp(cr, mat.canyon[0], rimEdge * 0.52);
            cg = lerp(cg, mat.canyon[1], rimEdge * 0.52);
            cb = lerp(cb, mat.canyon[2], rimEdge * 0.52);

            // Subtle physical underside edge bounce ONLY on bottom skirt edge when slot is active
            if (hot && t > 0.88) {
              const bMask = smoothstep(0.88, 1.0, t) * (0.55 + 0.45 * (1 - Math.abs(u - 0.5) * 1.4));
              cr = lerp(cr, mat.bounce[0], bMask * 0.24);
              cg = lerp(cg, mat.bounce[1], bMask * 0.24);
              cb = lerp(cb, mat.bounce[2], bMask * 0.24);
            }

            r = r * (1 - bodyA) + clamp(cr, 0, 255) * bodyA;
            g = g * (1 - bodyA) + clamp(cg, 0, 255) * bodyA;
            b = b * (1 - bodyA) + clamp(cb, 0, 255) * bodyA;
            a = a * (1 - bodyA) + bodyA;
          }

          pr += r * a;
          pg += g * a;
          pb += b * a;
          pa += a;
        }
      }
      const inv = 1 / 4;
      const a = clamp(pa * inv, 0, 1);
      const idx = (y * W + x) * 4;
      if (a > 0.002) {
        buf[idx] = clamp255((pr * inv) / a);
        buf[idx + 1] = clamp255((pg * inv) / a);
        buf[idx + 2] = clamp255((pb * inv) / a);
        buf[idx + 3] = clamp255(a * 255);
      }
    }
  }

  const outPath = path.join(ROOT, 'src/assets/themes', themeName, filename);
  const bytes = writePng(outPath, W, H, buf, 4);
  console.log(`${themeName}/${filename}`.padEnd(36) + `${W}x${H}  ${(bytes / 1024).toFixed(1)} KB`);
}

console.log('Generating TRUE 3D portrait/landscape concave console fader caps...');
for (const themeName of Object.keys(THEME_MATERIALS)) {
  genConsoleCap(themeName, 'fader-v-idle.png', true, false);
  genConsoleCap(themeName, 'fader-v-hot.png', true, true);
  genConsoleCap(themeName, 'fader-h-idle.png', false, false);
  genConsoleCap(themeName, 'fader-h-hot.png', false, true);
}
console.log('Done! 20 true 3D console fader caps written.');
