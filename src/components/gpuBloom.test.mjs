import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('scan waits for scan and scroll completion before lighting green scrollbar cleanly without frame flare', () => {
  const scan = read('./ConfigurationScan.tsx');
  const css = read('./configurationScan.css');
  assert.ok(scan.includes('scanDoneRef.current'));
  assert.ok(scan.includes('finishNow'));
  assert.ok(!scan.includes('data-scan-hover'));
  assert.ok(!scan.includes('--zonyx-scan-x'));
  assert.ok(scan.includes('data-scan-finished'));
  assert.ok(scan.includes('data-sb-active'));
  assert.ok(css.includes('[data-scan-finished="true"]'));
  assert.ok(css.includes('[data-sb-active="true"]'));
  assert.ok(!css.includes('--zonyx-scan-x'));
});

test('tutorial places GPU Bloom page at step 3 with GPU.png and TopMenuBar shows green GPU badge', () => {
  const tutorial = read('./Tutorial.tsx');
  const topBar = read('./TopMenuBar.tsx');
  const css = read('./gpuBloom.css');
  assert.ok(tutorial.includes("import gpuImage from '../medias/GPU.webp?url'"));
  assert.ok(tutorial.indexOf('image:scanner') < tutorial.indexOf('image:gpuImage'));
  assert.ok(tutorial.indexOf('image:gpuImage') < tutorial.indexOf('image:img2'));
  assert.ok(tutorial.includes('step===2&&<GpuBloomPanel/>'));
  assert.ok(tutorial.includes('i!==2||gpuInfo.capable'));
  assert.ok(tutorial.includes('visibleSteps.map'));
  assert.ok(topBar.includes('data-testid="header-gpu-badge"'));
  assert.ok(topBar.includes('<I.IconGpu/><span>GPU</span>'));
  assert.ok(css.includes('button.zonyx-gpu-badge'));
  assert.ok(css.includes('html[data-gpu-bloom="on"]'));
});

test('easter egg, faders, knobs, and EQ gradient match v2 visual requirements', () => {
  const egg = read('../features/q7m4n2/EasterEgg.tsx');
  const eggCss = read('../features/q7m4n2/easterEgg.css');
  const wave = read('../features/q7m4n2/NeonWave.tsx');
  const field = read('../features/q7m4n2/ParticleField.tsx');
  const eq = read('./DetailedEffectGraph.tsx');
  const halo = read('./zonyxHalo.css');
  assert.ok(egg.includes('BRAVO'));
  assert.ok(egg.includes('cachette secrète de ZØNYX'));
  assert.ok(egg.includes('lien YouTube à visiter d’urgence'));
  assert.ok(egg.includes('zonyx-party-yt-card'));
  assert.ok(eggCss.includes('rgba(255,255,255,.19)'));
  assert.ok(!eggCss.includes('zonyx-party-streak'));
  assert.ok(wave.includes('quadraticCurveTo'));
  assert.ok(wave.includes('destination-out'));
  assert.ok(!wave.includes('BANDS'));
  assert.ok(field.includes('launchCornerRocket'));
  assert.ok(eq.includes('stroke="#fff"'));
  assert.ok(read('./advancedEffects.css').includes('--zonyx-fader-glow:#4792f2'));
  assert.ok(eq.includes('data-dragging'));
  assert.ok(halo.includes('[data-thumb-active=true]'));
  assert.ok(halo.includes('line[data-zonyx-tick=idle]'));
  assert.ok(egg.includes('zonyx-party-lasers'));
  assert.ok(eggCss.includes('zonyx-bravo-pulse'));
  assert.ok(read('./EffectModal.tsx').includes('zonyx-delay-scope-wrap'));
  assert.ok(read('./EffectModal.tsx').includes('StereoModal'));
  assert.ok(read('./zonyxHalo.css').includes('data-zonyx-distance="3"'));
  assert.ok(read('../utils/scrollbarGlow.ts').includes('isOnScrollbar'));
  const langGate = read('./FirstLaunchLanguage.tsx');
  const langsRegistry = read('../i18n/languages.ts');
  assert.ok(langGate.includes('LANGUAGE_LIST') && langsRegistry.includes('BIENVENUE'));
  assert.ok(langsRegistry.includes('WELCOME'));
  assert.ok(langGate.includes('data-zonyx-brand="tool"'));
  const tutoCss = read('./tutorial.css');
  assert.ok(tutoCss.includes('.zonyx-tuto-card{'));
  assert.ok(tutoCss.includes('.zonyx-tuto-copy>h3{'));
  assert.ok(tutoCss.includes('text-transform:uppercase'));
  assert.ok(tutoCss.includes('drop-shadow(0 0 38px rgba(57,255,20,.42))'));
  assert.ok(tutoCss.includes('zonyx-tuto-brand-turn'));
  assert.ok(tutoCss.includes('.zonyx-tuto .zonyx-tuto-links{display:flex;flex-wrap:wrap;justify-content:center'));
  assert.ok(read('./Tutorial.tsx').includes('IconTelegram'));
  assert.ok(read('./BrandIcons.tsx').includes('IconPaypal'));
  assert.ok(tutoCss.includes('align-self:flex-end;text-align:right'));
  assert.ok(read('./lightsControl.css').includes('rgba(57,255,20,.92)'));
  assert.ok(tutoCss.includes('.zonyx-tuto-mascot-name'));
  assert.ok(tutoCss.includes('.zonyx-tuto-mascot-word'));
  assert.ok(tutoCss.includes('0 0 16px rgba(57,255,20,.85)'));
  const tutoTs = read('../i18n/tutorial.ts');
  assert.ok(tutoTs.includes('détection automatique du BPM'));
  assert.ok(tutoTs.includes('Pop/Clic :'));
  assert.ok(tutoTs.includes('Z-Chorus :'));
  assert.ok(tutoTs.includes('Z-Denoiser :'));
  assert.ok(tutoTs.includes('Z-Flanger :'));
  const frEffects = ['Pop/Clic :', 'Z-Chorus :', 'Z-Delay :', 'Z-Denoiser :', 'Z-Égaliseur :', 'Z-Flanger :', 'Z-Fondus :', 'Z-Limit/Comp :', 'Z-Pitcher :', 'Z-Reverbe :'];
  for (let i = 1; i < frEffects.length; i++) {
    assert.ok(tutoTs.indexOf(frEffects[i - 1]) < tutoTs.indexOf(frEffects[i]), frEffects[i]);
  }
  assert.ok(tutoTs.includes('Audio ToolZ est pensé pour que vous ne puissiez rien casser'));
  assert.ok(tutoTs.includes('Audio ToolZ veille sur votre travail'));
  for (const ext of ['.wav', '.mp3', '.flac', '.ogg, .oga, .opus', '.aac, .m4a, .mp4', '.aif, .aiff', '.caf', '.mka, .mkv, .webm']) {
    assert.ok(tutoTs.includes(ext), ext);
  }
  assert.ok(read('./Tutorial.tsx').includes('copy.closing?.map'));
  assert.ok(read('./Tutorial.tsx').includes('BOLD_PARTS=/\\*\\*([^*]+)\\*\\*/g'));
});
