import './headerWaveMath.test.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import './robotFit.test.mjs';import './spaceTransport.test.mjs';
import './aboutTransport.test.mjs';import './kickMagnet.test.mjs';
import {beatPulse,loopSelection,robotBeatPulse} from './finalUiMath.mjs';
test('beat pulse follows sample position and beat origin',()=>{assert.equal(beatPulse(0,120,48000),1);assert.ok(beatPulse(12000,120,48000)<1e-10);assert.equal(beatPulse(24000,120,48000),1);assert.equal(beatPulse(25000,120,48000,1000),1);assert.equal(beatPulse(-24000,120,48000),1);assert.equal(beatPulse(0,0,48000),0);});
test('loop click retains current end or starts a pending new region',()=>{assert.deepEqual(loopSelection(30,80),{startSample:30,endSample:80});assert.deepEqual(loopSelection(90,80),{startSample:90,endSample:90});assert.deepEqual(loopSelection(80,80),{startSample:80,endSample:80});});
test('stopped preview guard precedes audio replacement and fallback playback',()=>{const app=readFileSync('src/App.tsx','utf8'),start=app.indexOf('onStartPreview='),body=app.slice(start,start+2400),guard=body.indexOf('if(!audioEngine.isPlaying){setIsPreviewPlaying(false);return;}');assert.ok(start>=0&&guard>=0);assert.ok(guard<body.indexOf('audioEngine.replacePreviewAudio'));assert.ok(guard<body.indexOf('audioEngine.play('));});
test('About links are precisely allowed by the native opener',()=>{const info=readFileSync('src/components/InfoModal.tsx','utf8'),rust=readFileSync('src-tauri/src/main.rs','utf8');for(const url of ['https://github.com/x-R0b0T-x/Audio-ToolZ','https://www.paypal.com/ncp/payment/GAUJE54VM28T8']){assert.ok(info.includes(url));assert.ok(rust.includes('target != \"'+url+'\"'));}});
test('changelog main heading has the exact requested caption and an explicit green override',()=>{
 const info=readFileSync('src/components/InfoModal.tsx','utf8'),css=readFileSync('src/components/headerParticles.css','utf8'),base=readFileSync('src/textReadability.css','utf8'),about=readFileSync('src/i18n/about.ts','utf8');
 assert.ok(info.includes('id="about-changelog-title" className="text-sm font-bold">{T.since}</h3>'));
 assert.match(about,/since: 'Changements depuis la version \d+\.\d+'/);
 assert.ok(css.includes('#root .zonyx-about-dialog #about-changelog-title{color:#39ff14!important}'));
 assert.ok(base.includes('font-weight:700!important'));
});
test('robot uses only the tempo clock and expands to 170 percent',()=>{
 const code=readFileSync('src/utils/finalUi.ts','utf8');
 const formula=code.match(/const robotPulse=([^;]+);/)?.[1];assert.ok(formula);
 assert.ok(formula.includes('robotBeatPulse(sample,robotTempo.bpm,rate,robotTempo.origin)'));
 for(const input of ['spectrum','desired','level','kickPulseAt'])assert.ok(!formula.includes(input));
 assert.ok(code.includes('scale(${1+.70*robotPulse})'));assert.ok(formula.includes('playing&&!reduced.matches&&robotTempo'));
});
test('shared tempo detection serves About or active animated playback and retains worker guards',()=>{
 const code=readFileSync('src/utils/finalUi.ts','utf8'),worker=readFileSync('src/audio/aboutTempo.worker.ts','utf8'),particles=readFileSync('src/components/HeaderParticles.tsx','utf8');
 const condition=code.match(/if\((image\|\|[^\n]+)\)detectRobotTempo\(\);/)?.[1];assert.ok(condition,'Shared tempo detection must have an explicit activation gate');
 const enabled=new Function('image','audioEngine','reduced',`return Boolean(${condition});`);
 for(const image of [false,true])for(const playing of [false,true])for(const reduced of [false,true]){
  assert.equal(enabled(image?{}:null,{isPlaying:playing},{matches:reduced}),image||(playing&&!reduced));
 }
 assert.ok(code.includes('if(!doc||!doc.channels[0]?.length||worker||attempted||robotTempo)return;'));
 assert.ok(code.includes('aboutTempo.worker.ts'));
 assert.ok(code.includes('robotTempoCache.get(doc.channels)'));assert.ok(code.includes('robotTempoCache.set(doc.channels,robotTempo)'));
 assert.ok(code.includes('stopDetection();attempted=false'));assert.ok(code.includes('disposed=true;stopDetection()'));
 assert.ok(code.includes('if(disposed||worker!==current)return;'));assert.ok(code.includes('worker?.terminate()'));
 assert.ok(code.includes('export function readHeaderTempo()'));assert.ok(code.includes('headerTempo=robotTempo'));
 const meterName=particles.match(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*audioEngine\.readLiveMeters\(\)/)?.[1];assert.ok(meterName,'Header wave must read the live stereo meters');
 const meter=meterName.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 for(const suffix of ['Rms','Peak'])assert.match(particles,new RegExp(`Math\\.max\\(\\s*${meter}\\.left${suffix}\\s*,\\s*${meter}\\.right${suffix}\\s*\\)`));
 assert.ok(!particles.includes('readHeaderTempo'));assert.ok(!particles.includes('getCurrentSample'));assert.ok(!particles.includes('kick'));
 assert.ok(worker.includes('detectBpmAndBeats(channels,sampleRate)'));assert.ok(worker.includes('result.beatSamples[0]??0'));
});
test('boom pulses have a fast attack, gradual return and bounded scale on every beat',()=>{
 const rate=48000,origin=1000;
 for(const bpm of [60,90,120,150]){
  const period=rate*60/bpm;
  for(let beat=0;beat<8;beat++)assert.ok(Math.abs(robotBeatPulse(origin+beat*period,bpm,rate,origin)-1)<1e-10);
  assert.ok(Math.abs(robotBeatPulse(origin+.97*period,bpm,rate,origin)-.5)<1e-10);
  assert.ok(Math.abs(robotBeatPulse(origin+.35*period,bpm,rate,origin)-.125)<1e-10);
  assert.equal(robotBeatPulse(origin+.8*period,bpm,rate,origin),0);
  for(let i=-100;i<=1000;i++){const pulse=robotBeatPulse(origin+i*period/1000,bpm,rate,origin);assert.ok(pulse>=0&&pulse<=1);assert.ok(1+.70*pulse<=1.7);}
 }
 for(const args of [[0,0,rate],[NaN,120,rate],[0,120,0],[0,Infinity,rate]])assert.equal(robotBeatPulse(...args),0);
});
test('About stacks mood phrase, centered robot, and a row of three purple community buttons to maximize changelog room',()=>{
 const css=readFileSync('src/components/aboutLayout.css','utf8');
 const info=readFileSync('src/components/InfoModal.tsx','utf8');
 assert.ok(info.includes('className="zonyx-about-mood-phrase">{mood.thought[lang]}</p>'));
 assert.ok(info.indexOf('zonyx-about-mood-phrase') < info.indexOf('<AboutRobot'));
 assert.ok(info.indexOf('<AboutRobot') < info.indexOf('zonyx-about-actions'));
 assert.ok(info.includes('<IconTelegram />') && info.includes('<IconGithub />') && info.includes('<IconPaypal />'));
 assert.ok(css.includes('flex-direction:column'));
 assert.ok(css.includes('flex-direction:row'));
 assert.ok(css.includes('--zonyx-art-size:var(--zonyx-fit-size,112px)'));
 assert.ok(css.includes('transform-origin:var(--zonyx-ox,50%) var(--zonyx-oy,50%)'));
 assert.ok(css.includes('left:calc(50% + var(--zonyx-dx,0px))'));
 assert.ok(css.includes('top:calc(50% + var(--zonyx-dy,0px))'));
 assert.ok(css.includes('overflow-x:hidden;overflow-y:auto'));
});
test('robot is fitted cleanly to its visible drawing inside the centered stage',()=>{
 const code=readFileSync('src/components/AboutRobot.tsx','utf8');
 assert.ok(code.includes('alphaBounds(ctx.getImageData'));assert.ok(code.includes('fitRobot(bounds,targetHeight,'));
 assert.ok(code.includes('ResizeObserver'));assert.ok(code.includes('--zonyx-fit-size'));assert.ok(code.includes('--zonyx-room'));
 assert.ok(code.includes('<img src={src}'));
});
test('About community buttons stay neutral at rest with green contour hover halo',()=>{
 const css=readFileSync('src/components/aboutLayout.css','utf8');
 assert.ok(css.includes('background:#191320!important'));
 assert.ok(css.includes('box-shadow:none'));
 assert.ok(css.includes('border-color:#39ff14'));
 assert.ok(css.includes('rgba(57,255,20,.92)'));
 assert.ok(css.includes('@media(prefers-reduced-motion:reduce)'));
});
test('Space transport is installed once with the global descriptions and only uses existing controls',()=>{
 const code=readFileSync('src/utils/finalUi.ts','utf8'),space=readFileSync('src/utils/spaceTransport.mjs','utf8');
 assert.ok(code.includes('installSpaceTransport({isPlaying:()=>audioEngine.isPlaying,isRecording:()=>audioEngine.isRecording})'));assert.ok(code.includes('removeSpaceTransport();hide();'));
 assert.ok(space.includes('doc.querySelectorAll(CONTROLS)'));assert.ok(space.includes('Fenêtre de contrôle flottante'));assert.ok(space.includes('addEventListener(\'keydown\',down,true)'));
 assert.match(space,/activate\s*:\s*([A-Za-z_$][\w$]*)\s*=>\s*\1\.element\.click\(\)/);
 assert.ok(!space.includes('audioEngine'));
});
