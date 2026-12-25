const QUAD_VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const RIBBON_VS = `#version 300 es
in vec2 aPos;
in float aSide;
in float aProgress;
in vec2 aDir;
uniform vec2 uResolution;
uniform float uThickness;
out float vSide;
out float vProgress;
void main() {
  vec2 normal = vec2(-aDir.y, aDir.x);
  vec2 px = aPos + normal * (aSide * uThickness);
  vec2 clip = (px / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vSide = aSide;
  vProgress = aProgress;
}`;

const RIBBON_FS = `#version 300 es
precision highp float;
in float vSide;
in float vProgress;
uniform vec3 uColorStart;
uniform vec3 uColorEnd;
uniform float uAlpha;
uniform float uTime;
uniform float uSparkle;
out vec4 fragColor;
void main() {
  float radial = 1.0 - smoothstep(0.18, 1.0, abs(vSide));
  float fade = 1.0 - smoothstep(0.42, 1.0, vProgress);
  float shimmer = 0.92 + uSparkle * 0.16 * sin(vProgress * 36.0 - uTime * 9.0);
  vec3 baseCol = mix(uColorStart, uColorEnd, vProgress);
  float core = smoothstep(0.45, 1.0, radial);
  vec3 col = clamp(baseCol * (0.76 + 0.28 * core) * shimmer, 0.0, 1.0);
  float a = clamp(radial * fade * uAlpha, 0.0, 1.0);
  fragColor = vec4(col * a, a);
}`;

const POLY_VS = `#version 300 es
in vec2 aPos;
in float aSide;
in vec2 aDir;
in vec4 aColor;
in float aThickness;
uniform vec2 uResolution;
out float vSide;
out vec4 vColor;
void main() {
  vec2 normal = vec2(-aDir.y, aDir.x);
  vec2 px = aPos + normal * (aSide * aThickness);
  vec2 clip = (px / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vSide = aSide;
  vColor = aColor;
}`;

const POLY_FS = `#version 300 es
precision highp float;
in float vSide;
in vec4 vColor;
out vec4 fragColor;
void main() {
  float radial = 1.0 - smoothstep(0.08, 1.0, abs(vSide));
  float core = smoothstep(0.62, 1.0, radial) * 0.65;
  float a = clamp(radial * vColor.a, 0.0, 1.0);
  fragColor = vec4((vColor.rgb + vec3(core * 0.55)) * a, a);
}`;

const SPRITE_VS = `#version 300 es
in vec2 aPos;
in vec2 aUv;
in vec4 aColor;
in vec2 aMeta; // x = flareStrength, y = rotation
uniform vec2 uResolution;
out vec2 vUv;
out vec4 vColor;
out float vFlare;
out float vRot;
void main() {
  vec2 clip = (aPos / uResolution) * 2.0 - 1.0;
  clip.y = -clip.y;
  gl_Position = vec4(clip, 0.0, 1.0);
  vUv = aUv;
  vColor = aColor;
  vFlare = aMeta.x;
  vRot = aMeta.y;
}`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vFlare;
in float vRot;
out vec4 fragColor;
void main() {
  // vFlare < 0.0 means solid vertical-gradient bar quad
  if (vFlare < -0.5) {
    float edgeFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));
    float yGlow = 0.68 + 0.32 * vUv.y;
    float a = clamp(vColor.a * (0.85 + 0.15 * edgeFade), 0.0, 1.0);
    fragColor = vec4(vColor.rgb * yGlow * a, a);
    return;
  }

  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Soft radial halo + hot white core
  float halo = exp(-r * r * 4.8) * 0.85 + pow(max(0.0, 1.0 - r), 2.8) * 0.45;
  float core = exp(-r * r * 30.0);

  // Diffraction star spikes & anamorphic lens flare
  float c = cos(vRot);
  float s = sin(vRot);
  vec2 pr = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  float spikeX = exp(-abs(pr.y) * 26.0) * exp(-abs(pr.x) * 2.3);
  float spikeY = exp(-abs(pr.x) * 26.0) * exp(-abs(pr.y) * 2.3);
  vec2 pd = vec2(pr.x * 0.7071 - pr.y * 0.7071, pr.x * 0.7071 + pr.y * 0.7071);
  float diag1 = exp(-abs(pd.y) * 34.0) * exp(-abs(pd.x) * 3.8) * 0.55;
  float diag2 = exp(-abs(pd.x) * 34.0) * exp(-abs(pd.y) * 3.8) * 0.55;
  float anamorphic = exp(-abs(p.y) * 20.0) * exp(-abs(p.x) * 1.45) * 0.65;

  float star = (spikeX + spikeY + diag1 + diag2 + anamorphic) * vFlare * (1.0 - smoothstep(0.65, 1.0, r));
  float intensity = clamp((halo + core * 1.4 + star) * vColor.a, 0.0, 2.5);
  vec3 tint = mix(vColor.rgb, vec3(1.0, 0.99, 0.96), clamp(core * 0.88 + star * 0.45, 0.0, 1.0));
  float a = clamp(intensity, 0.0, 1.0);
  fragColor = vec4(tint * intensity, a);
}`;

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;
void main() {
  vec4 sum = texture(uTex, vUv) * 0.227027;
  vec2 off1 = uDir * 1.384615;
  vec2 off2 = uDir * 3.230769;
  sum += (texture(uTex, vUv + off1) + texture(uTex, vUv - off1)) * 0.316216;
  sum += (texture(uTex, vUv + off2) + texture(uTex, vUv - off2)) * 0.070270;
  fragColor = sum;
}`;

const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
out vec4 fragColor;
void main() {
  vec4 base = texture(uScene, vUv);
  vec4 glow = texture(uBloom, vUv);
  vec3 col = base.rgb + glow.rgb * uBloomStrength;
  float peak = max(col.r, max(col.g, col.b));
  float alpha = clamp(max(max(base.a, glow.a * 1.25), peak), 0.0, 1.0);
  fragColor = vec4(min(col, vec3(alpha)), alpha);
}`;

const RIBBON_COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
out vec4 fragColor;
void main() {
  vec4 base = texture(uScene, vUv);
  vec4 glow = texture(uBloom, vUv);
  vec3 col = base.rgb + glow.rgb * uBloomStrength * (1.0 - base.a * 0.85);
  float peak = max(col.r, max(col.g, col.b));
  float alpha = clamp(max(max(base.a, glow.a * 0.9), peak), 0.0, 1.0);
  if (peak > alpha && peak > 0.0001) {
    col *= alpha / peak;
  }
  fragColor = vec4(col, alpha);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const prog = gl.createProgram()!;
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

type Target = { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

function makeTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, w, h };
}

export type Rgb01 = [number, number, number];

const colorCache = new Map<string, Rgb01>();

export function cssColorToRgb01(input: string, fallback: Rgb01 = [0.22, 1.0, 0.08]): Rgb01 {
  const key = input.trim();
  const hit = colorCache.get(key);
  if (hit) return hit;
  let out: Rgb01 = fallback;
  if (key.startsWith('#')) {
    const h = key.slice(1);
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6);
    const n = parseInt(full, 16);
    if (Number.isFinite(n)) {
      out = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
  } else {
    const m = key.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i);
    if (m) out = [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  }
  if (colorCache.size > 64) colorCache.clear();
  colorCache.set(key, out);
  return out;
}

export class BloomRibbonRenderer {
  private gl: WebGL2RenderingContext;
  private ribbonProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private compositeProg: WebGLProgram;
  private quadVao: WebGLVertexArrayObject;
  private quadBuf: WebGLBuffer;
  private ribbonVao: WebGLVertexArrayObject;
  private ribbonBuf: WebGLBuffer;
  private scene?: Target;
  private ping?: Target;
  private pong?: Target;
  private scratch = new Float32Array(2048 * 6);

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.ribbonProg = link(gl, RIBBON_VS, RIBBON_FS);
    this.blurProg = link(gl, QUAD_VS, BLUR_FS);
    this.compositeProg = link(gl, QUAD_VS, RIBBON_COMPOSITE_FS);

    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    this.quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.ribbonVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.ribbonVao);
    this.ribbonBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
    const stride = 6 * 4;
    const locPos = gl.getAttribLocation(this.ribbonProg, 'aPos');
    const locSide = gl.getAttribLocation(this.ribbonProg, 'aSide');
    const locProg = gl.getAttribLocation(this.ribbonProg, 'aProgress');
    const locDir = gl.getAttribLocation(this.ribbonProg, 'aDir');
    gl.enableVertexAttribArray(locPos);
    gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(locSide);
    gl.vertexAttribPointer(locSide, 1, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(locProg);
    gl.vertexAttribPointer(locProg, 1, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(locDir);
    gl.vertexAttribPointer(locDir, 2, gl.FLOAT, false, stride, 16);
    gl.bindVertexArray(null);
  }

  private ensureTargets(w: number, h: number) {
    const bw = Math.max(1, Math.floor(w * 0.5));
    const bh = Math.max(1, Math.floor(h * 0.5));
    if (this.scene && this.scene.w === w && this.scene.h === h) return;
    [this.scene, this.ping, this.pong].forEach(t => {
      if (!t) return;
      this.gl.deleteFramebuffer(t.fbo);
      this.gl.deleteTexture(t.tex);
    });
    this.scene = makeTarget(this.gl, w, h);
    this.ping = makeTarget(this.gl, bw, bh);
    this.pong = makeTarget(this.gl, bw, bh);
  }

  clear() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  beginFrame(w: number, h: number) {
    const gl = this.gl;
    this.ensureTargets(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene!.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.ribbonProg);
    gl.uniform2f(gl.getUniformLocation(this.ribbonProg, 'uResolution'), w, h);
    gl.bindVertexArray(this.ribbonVao);
  }

  drawRibbon(
    pts: number[][],
    thickness: number,
    colorStart: Rgb01,
    colorEnd: Rgb01,
    alpha: number,
    time: number,
    sparkle: number
  ) {
    if (pts.length < 2) return;
    const needed = pts.length * 2 * 6;
    if (this.scratch.length < needed) this.scratch = new Float32Array(needed);
    let idx = 0;
    const last = pts.length - 1;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[Math.min(last, i + 1)];
      let dx = p1[0] - p0[0];
      let dy = p1[1] - p0[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const prog = i / last;
      for (const side of [-1, 1]) {
        this.scratch[idx++] = pts[i][0];
        this.scratch[idx++] = pts[i][1];
        this.scratch[idx++] = side;
        this.scratch[idx++] = prog;
        this.scratch[idx++] = dx;
        this.scratch[idx++] = dy;
      }
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ribbonBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.scratch.subarray(0, idx), gl.DYNAMIC_DRAW);
    gl.uniform1f(gl.getUniformLocation(this.ribbonProg, 'uThickness'), thickness);
    gl.uniform3fv(gl.getUniformLocation(this.ribbonProg, 'uColorStart'), colorStart);
    gl.uniform3fv(gl.getUniformLocation(this.ribbonProg, 'uColorEnd'), colorEnd);
    gl.uniform1f(gl.getUniformLocation(this.ribbonProg, 'uAlpha'), alpha);
    gl.uniform1f(gl.getUniformLocation(this.ribbonProg, 'uTime'), time);
    gl.uniform1f(gl.getUniformLocation(this.ribbonProg, 'uSparkle'), sparkle);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, pts.length * 2);
  }

  endFrame(bloomStrength = 1.75) {
    const gl = this.gl;
    if (!this.scene || !this.ping || !this.pong) return;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    gl.useProgram(this.blurProg);
    const uDir = gl.getUniformLocation(this.blurProg, 'uDir');
    const uTex = gl.getUniformLocation(this.blurProg, 'uTex');
    gl.uniform1i(uTex, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ping.fbo);
    gl.viewport(0, 0, this.ping.w, this.ping.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform2f(uDir, 1.5 / this.ping.w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pong.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.ping.tex);
    gl.uniform2f(uDir, 0, 1.5 / this.pong.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ping.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.pong.tex);
    gl.uniform2f(uDir, 3.0 / this.ping.w, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pong.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.ping.tex);
    gl.uniform2f(uDir, 0, 3.0 / this.pong.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.compositeProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pong.tex);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBloom'), 1);
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uBloomStrength'), bloomStrength);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const gl = this.gl;
    [this.scene, this.ping, this.pong].forEach(t => {
      if (!t) return;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    });
    gl.deleteBuffer(this.quadBuf);
    gl.deleteBuffer(this.ribbonBuf);
    gl.deleteVertexArray(this.quadVao);
    gl.deleteVertexArray(this.ribbonVao);
    gl.deleteProgram(this.ribbonProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.compositeProg);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export class BloomSceneRenderer {
  private gl: WebGL2RenderingContext;
  private polyProg: WebGLProgram;
  private spriteProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private compositeProg: WebGLProgram;
  private quadVao: WebGLVertexArrayObject;
  private quadBuf: WebGLBuffer;
  private polyVao: WebGLVertexArrayObject;
  private polyBuf: WebGLBuffer;
  private spriteVao: WebGLVertexArrayObject;
  private spriteBuf: WebGLBuffer;
  private scene?: Target;
  private ping?: Target;
  private pong?: Target;

  private polyData = new Float32Array(4096 * 10);
  private polyVerts = 0;
  private spriteData = new Float32Array(4096 * 6 * 10);
  private spriteVerts = 0;
  private frameW = 1;
  private frameH = 1;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.polyProg = link(gl, POLY_VS, POLY_FS);
    this.spriteProg = link(gl, SPRITE_VS, SPRITE_FS);
    this.blurProg = link(gl, QUAD_VS, BLUR_FS);
    this.compositeProg = link(gl, QUAD_VS, COMPOSITE_FS);

    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    this.quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.polyVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.polyVao);
    this.polyBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.polyBuf);
    const pStride = 10 * 4;
    const pPos = gl.getAttribLocation(this.polyProg, 'aPos');
    const pSide = gl.getAttribLocation(this.polyProg, 'aSide');
    const pDir = gl.getAttribLocation(this.polyProg, 'aDir');
    const pCol = gl.getAttribLocation(this.polyProg, 'aColor');
    const pThick = gl.getAttribLocation(this.polyProg, 'aThickness');
    gl.enableVertexAttribArray(pPos);
    gl.vertexAttribPointer(pPos, 2, gl.FLOAT, false, pStride, 0);
    gl.enableVertexAttribArray(pSide);
    gl.vertexAttribPointer(pSide, 1, gl.FLOAT, false, pStride, 8);
    gl.enableVertexAttribArray(pDir);
    gl.vertexAttribPointer(pDir, 2, gl.FLOAT, false, pStride, 12);
    gl.enableVertexAttribArray(pCol);
    gl.vertexAttribPointer(pCol, 4, gl.FLOAT, false, pStride, 20);
    gl.enableVertexAttribArray(pThick);
    gl.vertexAttribPointer(pThick, 1, gl.FLOAT, false, pStride, 36);

    this.spriteVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.spriteVao);
    this.spriteBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuf);
    const sStride = 10 * 4;
    const sPos = gl.getAttribLocation(this.spriteProg, 'aPos');
    const sUv = gl.getAttribLocation(this.spriteProg, 'aUv');
    const sCol = gl.getAttribLocation(this.spriteProg, 'aColor');
    const sMeta = gl.getAttribLocation(this.spriteProg, 'aMeta');
    gl.enableVertexAttribArray(sPos);
    gl.vertexAttribPointer(sPos, 2, gl.FLOAT, false, sStride, 0);
    gl.enableVertexAttribArray(sUv);
    gl.vertexAttribPointer(sUv, 2, gl.FLOAT, false, sStride, 8);
    gl.enableVertexAttribArray(sCol);
    gl.vertexAttribPointer(sCol, 4, gl.FLOAT, false, sStride, 16);
    gl.enableVertexAttribArray(sMeta);
    gl.vertexAttribPointer(sMeta, 2, gl.FLOAT, false, sStride, 32);

    gl.bindVertexArray(null);
  }

  private ensureTargets(w: number, h: number) {
    const bw = Math.max(1, Math.floor(w * 0.5));
    const bh = Math.max(1, Math.floor(h * 0.5));
    if (this.scene && this.scene.w === w && this.scene.h === h) return;
    [this.scene, this.ping, this.pong].forEach(t => {
      if (!t) return;
      this.gl.deleteFramebuffer(t.fbo);
      this.gl.deleteTexture(t.tex);
    });
    this.scene = makeTarget(this.gl, w, h);
    this.ping = makeTarget(this.gl, bw, bh);
    this.pong = makeTarget(this.gl, bw, bh);
  }

  private growPoly(extraVerts: number) {
    const needed = (this.polyVerts + extraVerts) * 10;
    if (needed <= this.polyData.length) return;
    const next = new Float32Array(Math.max(needed, this.polyData.length * 2));
    next.set(this.polyData.subarray(0, this.polyVerts * 10));
    this.polyData = next;
  }

  private growSprite(extraVerts: number) {
    const needed = (this.spriteVerts + extraVerts) * 10;
    if (needed <= this.spriteData.length) return;
    const next = new Float32Array(Math.max(needed, this.spriteData.length * 2));
    next.set(this.spriteData.subarray(0, this.spriteVerts * 10));
    this.spriteData = next;
  }

  clear() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  beginFrame(w: number, h: number) {
    this.frameW = Math.max(1, w);
    this.frameH = Math.max(1, h);
    this.polyVerts = 0;
    this.spriteVerts = 0;
    this.ensureTargets(this.frameW, this.frameH);
  }

  addQuad(x: number, y: number, w: number, h: number, color: Rgb01, alpha: number) {
    if (w <= 0 || h <= 0 || alpha <= 0.002) return;
    this.growSprite(6);
    const x1 = x + w;
    const y1 = y + h;
    const [r, g, b] = color;
    const d = this.spriteData;
    let idx = this.spriteVerts * 10;
    const push = (px: number, py: number, u: number, v: number) => {
      d[idx++] = px; d[idx++] = py;
      d[idx++] = u; d[idx++] = v;
      d[idx++] = r; d[idx++] = g; d[idx++] = b; d[idx++] = alpha;
      d[idx++] = -1.0; d[idx++] = 0.0;
    };
    push(x, y, 0, 1);
    push(x1, y, 1, 1);
    push(x, y1, 0, 0);
    push(x1, y, 1, 1);
    push(x1, y1, 1, 0);
    push(x, y1, 0, 0);
    this.spriteVerts += 6;
  }

  addFlare(
    cx: number,
    cy: number,
    radius: number,
    color: Rgb01,
    alpha: number,
    flareStrength = 1.0,
    rotation = 0
  ) {
    if (radius <= 0.5 || alpha <= 0.002) return;
    this.growSprite(6);
    const x0 = cx - radius, y0 = cy - radius, x1 = cx + radius, y1 = cy + radius;
    const [r, g, b] = color;
    const d = this.spriteData;
    let idx = this.spriteVerts * 10;
    const push = (px: number, py: number, u: number, v: number) => {
      d[idx++] = px; d[idx++] = py;
      d[idx++] = u; d[idx++] = v;
      d[idx++] = r; d[idx++] = g; d[idx++] = b; d[idx++] = alpha;
      d[idx++] = flareStrength; d[idx++] = rotation;
    };
    push(x0, y0, 0, 0);
    push(x1, y0, 1, 0);
    push(x0, y1, 0, 1);
    push(x1, y0, 1, 0);
    push(x1, y1, 1, 1);
    push(x0, y1, 0, 1);
    this.spriteVerts += 6;
  }

  addPolyline(
    pts: ReadonlyArray<{ x: number; y: number; color?: Rgb01; alpha?: number }>,
    thickness: number,
    defaultColor: Rgb01,
    defaultAlpha = 1.0
  ) {
    const n = pts.length;
    if (n < 2 || defaultAlpha <= 0.002) return;
    // Emit degenerate stitch vertices if there are existing polyline vertices
    const stitch = this.polyVerts > 0 ? 2 : 0;
    this.growPoly(n * 2 + stitch);
    const d = this.polyData;
    let idx = this.polyVerts * 10;
    const emit = (
      px: number, py: number, side: number, dx: number, dy: number,
      r: number, g: number, b: number, a: number, thick: number
    ) => {
      d[idx++] = px; d[idx++] = py;
      d[idx++] = side; d[idx++] = dx; d[idx++] = dy;
      d[idx++] = r; d[idx++] = g; d[idx++] = b; d[idx++] = a;
      d[idx++] = thick;
    };
    const last = n - 1;
    for (let i = 0; i < n; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[Math.min(last, i + 1)];
      let dx = p1.x - p0.x;
      let dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const c = pts[i].color ?? defaultColor;
      const a = pts[i].alpha ?? defaultAlpha;
      if (i === 0 && stitch) {
        // Repeat last vertex and first vertex to join triangle strip cleanly
        const prevStart = (this.polyVerts - 1) * 10;
        for (let k = 0; k < 10; k++) d[idx++] = d[prevStart + k];
        emit(pts[0].x, pts[0].y, -1, dx, dy, c[0], c[1], c[2], a, thickness);
      }
      emit(pts[i].x, pts[i].y, -1, dx, dy, c[0], c[1], c[2], a, thickness);
      emit(pts[i].x, pts[i].y, 1, dx, dy, c[0], c[1], c[2], a, thickness);
    }
    this.polyVerts += n * 2 + stitch;
  }

  addLine(x0: number, y0: number, x1: number, y1: number, thickness: number, color: Rgb01, alpha = 1.0) {
    this.addPolyline([{ x: x0, y: y0 }, { x: x1, y: y1 }], thickness, color, alpha);
  }

  addCircle(cx: number, cy: number, radius: number, thickness: number, color: Rgb01, alpha = 1.0, segments = 64) {
    if (radius <= 0.5) return;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
    }
    this.addPolyline(pts, thickness, color, alpha);
  }

  endFrame(bloomStrength = 1.85, passes = 2) {
    const gl = this.gl;
    if (!this.scene || !this.ping || !this.pong) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, this.frameW, this.frameH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (this.spriteVerts > 0) {
      gl.useProgram(this.spriteProg);
      gl.uniform2f(gl.getUniformLocation(this.spriteProg, 'uResolution'), this.frameW, this.frameH);
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.spriteData.subarray(0, this.spriteVerts * 10), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, this.spriteVerts);
    }

    if (this.polyVerts > 0) {
      gl.useProgram(this.polyProg);
      gl.uniform2f(gl.getUniformLocation(this.polyProg, 'uResolution'), this.frameW, this.frameH);
      gl.bindVertexArray(this.polyVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.polyBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.polyData.subarray(0, this.polyVerts * 10), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.polyVerts);
    }

    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);
    gl.useProgram(this.blurProg);
    const uDir = gl.getUniformLocation(this.blurProg, 'uDir');
    gl.uniform1i(gl.getUniformLocation(this.blurProg, 'uTex'), 0);

    let srcTex = this.scene.tex;
    const totalPasses = Math.max(1, Math.min(3, passes));
    for (let i = 0; i < totalPasses; i++) {
      const radius = 1.4 + i * 1.65;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.ping.fbo);
      gl.viewport(0, 0, this.ping.w, this.ping.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform2f(uDir, radius / this.ping.w, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pong.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.ping.tex);
      gl.uniform2f(uDir, 0, radius / this.pong.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      srcTex = this.pong.tex;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.compositeProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene.tex);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uScene'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pong.tex);
    gl.uniform1i(gl.getUniformLocation(this.compositeProg, 'uBloom'), 1);
    gl.uniform1f(gl.getUniformLocation(this.compositeProg, 'uBloomStrength'), bloomStrength);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const gl = this.gl;
    [this.scene, this.ping, this.pong].forEach(t => {
      if (!t) return;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    });
    gl.deleteBuffer(this.quadBuf);
    gl.deleteBuffer(this.polyBuf);
    gl.deleteBuffer(this.spriteBuf);
    gl.deleteVertexArray(this.quadVao);
    gl.deleteVertexArray(this.polyVao);
    gl.deleteVertexArray(this.spriteVao);
    gl.deleteProgram(this.polyProg);
    gl.deleteProgram(this.spriteProg);
    gl.deleteProgram(this.blurProg);
    gl.deleteProgram(this.compositeProg);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
