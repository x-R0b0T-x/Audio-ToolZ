import React,{useEffect,useMemo,useRef,useState} from 'react';
import {audioEngine,type PreviewBand} from '../audio/engine';
import type {RackManagedBinding} from '../audio/rackManagedBinding';
import {createPreviewRelay} from '../audio/livePreviewRelay';
import {applySpeedAndPitch} from '../audio/dsp';
import {applySpectralNoiseReduction,captureNoiseProfile,type NoiseProfile} from '../audio/studioDsp';
import {applyMusicalDelay,DELAY_DIVISIONS,DELAY_REPEAT_DECAY,DEFAULT_DIVISION,type DelayMode} from '../audio/musicalDelay';
import type {AudioDocument,EffectModalId,FadeDirection} from '../audio/types';
import {Fader,Knob,DelayModeSwitch} from './EffectControls';
import {AdvancedEffects} from './AdvancedEffects';
import {CompressorModal} from './CompressorModal';
import {LimiterModal} from './LimiterModal';
import {MultibandMonsterModal} from './MultibandMonsterModal';
import {SoftClipModal} from './SoftClipModal';
import {EffectPanel} from './EffectPanel';
import {ReverbModal} from './ReverbModal';
import {DelayModal} from './DelayModal';
import {PitcherModal} from './PitcherModal';
import {ModulationModal} from './ModulationModal';
import {StereoModal} from './StereoModal';
import {TransientModal} from './TransientModal';
import {ReviverModal} from './ReviverModal';
import {VoxModal} from './VoxModal';
import {DeesserModal} from './DeesserModal';
import {DenoiserModal} from './DenoiserModal';
import {ClickModal} from './ClickModal';
import {FadeEditor} from './FadeEditor';
import {FADE_PRESETS,defaultFade,applyFadeShape} from '../audio/fadeCurve.mjs';
import {targetRange} from '../audio/effectsModel.mjs';
import {useEffectPower,isEffectPowerOn,registerEffectSource,clearEffectSource} from '../utils/effectPower';
import {BloomSceneRenderer,cssColorToRgb01} from '../utils/webglBloom';
import {getThemePalette} from '../utils/themePalette';
import {isWebGL2Available,useGpuMode} from '../utils/gpuMode';
import {useI18n} from '../i18n';
import {createTx,tx} from '../i18n/uiStrings';
import './delayPanel.css';
import './faderThumbHover';
let lastNoiseProfile:NoiseProfile|null=null;
const DELAY_GREEN=cssColorToRgb01('#39ff14');
const DELAY_VIOLET=cssColorToRgb01('#c84dff');
const DELAY_MATRIX_MINT=cssColorToRgb01('#7dffa0');
const DELAY_WHITE=cssColorToRgb01('#ffffff');
function DelayScope({mode,repetitions,wet,pan,bpm,division}:{mode:DelayMode;repetitions:number;wet:number;pan:number;bpm:number;division:number}){
 const {lang}=useI18n();
 const canvas2d=useRef<HTMLCanvasElement|null>(null);
 const bloomCanvas=useRef<HTMLCanvasElement|null>(null);
 const bloomRenderer=useRef<BloomSceneRenderer|null>(null);
 const [gpuEnabled]=useGpuMode();
 const gpuActive=gpuEnabled&&isWebGL2Available();
 const live=useRef({mode,repetitions,wet,pan,bpm,division,gpuActive,lang});
 live.current={mode,repetitions,wet,pan,bpm,division,gpuActive,lang};
 useEffect(()=>{
  const node=bloomCanvas.current;
  if(!gpuActive||!node){bloomRenderer.current?.dispose();bloomRenderer.current=null;return;}
  try{bloomRenderer.current=new BloomSceneRenderer(node);}catch{bloomRenderer.current=null;}
  return()=>{bloomRenderer.current?.dispose();bloomRenderer.current=null;};
 },[gpuActive]);
 useEffect(()=>{
  let frame=0;
  const draw=(now:number)=>{
   const c2=canvas2d.current;
   if(c2){
    const rect=c2.getBoundingClientRect(),dpr=Math.min(1.5,window.devicePixelRatio||1),w=Math.max(1,rect.width),h=Math.max(1,rect.height),pw=Math.round(w*dpr),ph=Math.round(h*dpr);
    if(c2.width!==pw||c2.height!==ph){c2.width=pw;c2.height=ph;}
    const ctx=c2.getContext('2d');
    const pal=getThemePalette();
    const darkCustomScope=pal.id!=='default';
    const evenHex=darkCustomScope?pal.scopeSecondary:pal.delayEven,oddHex=darkCustomScope?pal.scopePrimary:pal.delayOdd;
    const evenRgb=cssColorToRgb01(evenHex),oddRgb=cssColorToRgb01(oddHex);
    const scopeBg=darkCustomScope?pal.scopeBgDark:pal.scopeBg;
    const scopeGridMajor=darkCustomScope?pal.scopeGridMajor:pal.gridMajor;
    const scopeGridMinor=darkCustomScope?pal.scopeGridMinor:pal.gridMinor;
    const scopeAxisText=darkCustomScope?pal.scopeAxisText:pal.axisText;
    const scopeWireHex=darkCustomScope?pal.scopeTertiary:pal.textPrimary;
    const wireRgb=cssColorToRgb01(scopeWireHex);
    const st=live.current,t=now*0.001,active=st.mode!=='off'&&st.repetitions>0&&st.wet>0;
    const count=active?Math.max(1,Math.min(16,Math.round(st.repetitions))):0;
    const padX=24,spanW=Math.max(20,w-padX),midY=h*0.5,slots=count>0?count+1:8;
    const stepMs=st.bpm>0?(60000/st.bpm)*DELAY_DIVISIONS[st.division].beats:500;
    const phase=(audioEngine.isPlaying?((now*0.001*1000)/Math.max(80,stepMs))%1:(t*1.2)%1);
    const pts:Array<{x:number;y0:number;y1:number;cy:number;ampNorm:number;dotHex:string;dotRgb:[number,number,number]}>=[];
    if(count>0){
     const panNorm=st.pan/100;
     for(let r=1;r<=count;r++){
      const x=padX+(r/slots)*spanW;
      const ampNorm=(st.wet/100)*Math.pow(DELAY_REPEAT_DECAY,r-1);
      const amp=ampNorm*(h*0.39);
      const pulse=0.84+0.16*Math.sin(t*5-r*0.7+phase*Math.PI*2);
      const hBar=Math.max(3,amp*pulse);
      const dest=(panNorm>0?1:0)^((r-1)%2);
      let y0=midY-hBar,y1=midY+hBar;
      if(st.mode==='ping-pong'){
       if(dest===0){y0=midY-hBar*1.12;y1=midY-3;}
       else{y0=midY+3;y1=midY+hBar*1.12;}
      }else if(st.mode==='stereo'){
       const lW=panNorm<=0?1:1-panNorm,rW=panNorm>=0?1:1+panNorm;
       y0=midY-hBar*lW;y1=midY+hBar*rW;
      }
      const isOdd=r%2===1;
      pts.push({x,y0,y1,cy:(y0+y1)*0.5,ampNorm,dotHex:isOdd?oddHex:evenHex,dotRgb:isOdd?oddRgb:evenRgb});
     }
    }
    const wire2d:Array<[number,number]>=[[padX,midY],...pts.map(p=>[p.x,p.cy] as [number,number]),[w,midY]];
    if(ctx){
     ctx.setTransform(dpr,0,0,dpr,0,0);
     ctx.clearRect(0,0,w,h);
     ctx.fillStyle=scopeBg;
     ctx.fillRect(0,0,w,h);
     ctx.lineWidth=1;
     for(let s=0;s<slots;s++){
      const sx=padX+((s+0.5)/slots)*spanW;
      ctx.strokeStyle=scopeGridMinor;
      ctx.beginPath();ctx.moveTo(sx,0);ctx.lineTo(sx,h);ctx.stroke();
     }
     for(let s=1;s<slots;s++){
      const gx=padX+(s/slots)*spanW;
      ctx.strokeStyle=scopeGridMajor;
      ctx.beginPath();ctx.moveTo(gx,0);ctx.lineTo(gx,h);ctx.stroke();
     }
     for(const [ry] of [[0.25,0.14],[0.5,0.22],[0.75,0.14]] as const){
      ctx.strokeStyle=ry===0.5?scopeGridMajor:scopeGridMinor;
      ctx.beginPath();ctx.moveTo(padX,h*ry);ctx.lineTo(w,h*ry);ctx.stroke();
     }
     ctx.fillStyle=scopeAxisText;ctx.font='600 10px system-ui,sans-serif';ctx.textBaseline='middle';
     ctx.fillText(tx('G','L',st.lang),8,h*0.25);ctx.fillText(tx('D','R',st.lang),8,h*0.75);
     const dryH=h*0.36;
     ctx.strokeStyle=scopeWireHex;ctx.lineWidth=2.5;
     ctx.beginPath();ctx.moveTo(padX,midY-dryH);ctx.lineTo(padX,midY+dryH);ctx.stroke();
     ctx.save();
     ctx.strokeStyle=scopeWireHex;ctx.lineWidth=2;ctx.globalAlpha=0.92;
     ctx.shadowColor=pal.isLight&&!darkCustomScope?'transparent':scopeWireHex;ctx.shadowBlur=pal.isLight&&!darkCustomScope?0:7;ctx.lineJoin='round';ctx.lineCap='round';
     ctx.beginPath();ctx.moveTo(wire2d[0][0],wire2d[0][1]);
     for(let i=1;i<wire2d.length;i++)ctx.lineTo(wire2d[i][0],wire2d[i][1]);
     ctx.stroke();
     ctx.restore();
     for(const p of pts){
      ctx.save();
      const radGlow=ctx.createRadialGradient(p.x,p.cy,1,p.x,p.cy,12);
      radGlow.addColorStop(0,p.dotHex);
      radGlow.addColorStop(0.45,`${p.dotHex}66`);
      radGlow.addColorStop(1,`${p.dotHex}00`);
      ctx.fillStyle=radGlow;
      ctx.beginPath();ctx.arc(p.x,p.cy,12,0,Math.PI*2);ctx.fill();
      ctx.shadowColor=p.dotHex;ctx.shadowBlur=pal.isLight?6:16;
      ctx.fillStyle=p.dotHex;ctx.globalAlpha=1;
      ctx.beginPath();ctx.arc(p.x,p.cy,5.0,0,Math.PI*2);ctx.fill();
      ctx.shadowBlur=0;ctx.fillStyle='#ffffff';ctx.globalAlpha=0.9;
      ctx.beginPath();ctx.arc(p.x,p.cy,1.7,0,Math.PI*2);ctx.fill();
      ctx.restore();
     }
    }
    const glr=st.gpuActive&&(!pal.isLight||darkCustomScope)?bloomRenderer.current:null,glNode=bloomCanvas.current;
    if(glr&&glNode){
     if(glNode.width!==pw||glNode.height!==ph){glNode.width=pw;glNode.height=ph;}
     glr.beginFrame(pw,ph);
     const dryH=h*0.36;
     glr.addLine(padX*dpr,(midY-dryH)*dpr,padX*dpr,(midY+dryH)*dpr,2.5*dpr,wireRgb,0.78);
     glr.addFlare(padX*dpr,midY*dpr,10*dpr,wireRgb,0.6,0.65,t);
     const trail:Array<{x:number;y:number;color:[number,number,number]}>=[
      {x:padX*dpr,y:midY*dpr,color:wireRgb},
      ...pts.map(p=>({x:p.x*dpr,y:p.cy*dpr,color:wireRgb})),
      {x:w*dpr,y:midY*dpr,color:wireRgb},
     ];
     if(trail.length>=2)glr.addPolyline(trail,2.0*dpr,wireRgb,0.92);
     for(let i=0;i<pts.length;i++){
      const p=pts[i];
      glr.addFlare(p.x*dpr,p.cy*dpr,(16+9*p.ampNorm)*dpr,p.dotRgb,1.3,1.0,t+(i+1)*0.4);
      glr.addFlare(p.x*dpr,p.cy*dpr,4.8*dpr,wireRgb,0.7,0.5,t+(i+1)*0.4);
     }
     glr.endFrame(count>0?2.1:1.2,2);
    }
   }
   frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);
  return()=>cancelAnimationFrame(frame);
 },[]);
 return <div className="zonyx-delay-scope-wrap"><canvas ref={canvas2d} className="zonyx-delay-scope" aria-hidden="true"/>{gpuActive&&<canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true"/>}</div>;
}
interface Props{effect:EffectModalId;document:AudioDocument|null;noiseProfile?:NoiseProfile|null;onCaptureNoiseProfile?:(p:NoiseProfile)=>void;isPreviewPlaying:boolean;onStartPreview:(c:Float32Array[],r:number,g?:number,b?:PreviewBand[])=>void;onStopPreview:()=>void;onApply:(c:Float32Array[],label:string,s?:{startSample:number;endSample:number})=>void;onClose:()=>void;rackManaged?:RackManagedBinding;}
export const EffectModal:React.FC<Props>=p=>{
 const doc=p.document;
 useEffect(()=>{if(!doc||!p.effect||p.rackManaged)return;registerEffectSource(doc.channels,doc.sampleRate);return clearEffectSource;},[doc?.channels,doc?.sampleRate,p.effect,p.rackManaged]);
 return !p.effect||!p.document?null:p.effect==='reverb'?<ReverbModal key={`${p.document.id}:reverb:${p.rackManaged?.slotUid??'standalone'}`} document={p.document} onStopPreview={p.onStopPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='vox'?<VoxModal key={`${p.document.id}:vox:${p.rackManaged?.slotUid??'standalone'}`} document={p.document} onStartPreview={p.onStartPreview} onStopPreview={p.onStopPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='speed-pitch'?<PitcherModal key={p.document.id} document={p.document} onStopPreview={p.onStopPreview} onClose={p.onClose} onApply={p.onApply}/>:<LiveEffectSession key={`${p.document.id}:${p.effect}:${p.rackManaged?.slotUid??'standalone'}`} {...p} effect={p.effect} document={p.document}/>;
};
function LiveEffectSession(p:Props&{effect:Exclude<EffectModalId,null>;document:AudioDocument}){
 const latest=useRef(p);latest.current=p;
 const relay=useMemo(()=>createPreviewRelay(()=>audioEngine.isPlaying,(...args:Parameters<Props['onStartPreview']>)=>latest.current.onStartPreview(...args)),[]);
 useEffect(()=>{const timer=window.setInterval(relay.poll,80);return()=>{window.clearInterval(timer);relay.clear();};},[relay]);
 const power=useEffectPower(),lastArgs=useRef<Parameters<Props['onStartPreview']>|null>(null),mounted=useRef(false);
 const submit=useMemo(()=>{
  const neutral=():Parameters<Props['onStartPreview']>=>{const d=latest.current.document,r=targetRange(d.selection,d.channels[0]?.length??0);return [d.channels.map(ch=>ch.subarray(r.start,r.end)),d.sampleRate];};
  const send=(...args:Parameters<Props['onStartPreview']>)=>{if(latest.current.rackManaged)return;lastArgs.current=args;if(isEffectPowerOn())relay.submit(...args);else relay.submit(...neutral());};
  (send as typeof send&{neutral:typeof neutral}).neutral=neutral;
  return send as typeof send&{neutral:typeof neutral};
 },[relay]);
 useEffect(()=>{if(!mounted.current){mounted.current=true;return;}if(p.effect==='transient'||p.effect==='reviver'||p.effect==='vox'||p.effect==='deesser'||p.effect==='chorus'||p.effect==='flanger'||p.effect==='stereo'||p.effect==='eq'||p.effect==='limiter'||p.effect==='filter'||p.effect==='compressor'||p.effect==='softclip'||p.effect==='echo'||p.effect==='multiband')return;if(power.on){if(lastArgs.current)relay.submit(...lastArgs.current);}else relay.submit(...submit.neutral());},[power.on,relay,submit,p.effect]);
 const props={...p,onStartPreview:submit};
 return p.effect==='eq'?<AdvancedEffects {...props} effect={p.effect} rackManaged={p.rackManaged}/>:p.effect==='limiter'||p.effect==='filter'?<LimiterModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='multiband'?<MultibandMonsterModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='compressor'?<CompressorModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='softclip'?<SoftClipModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='echo'?<DelayModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='chorus'||p.effect==='flanger'?<ModulationModal {...props} effect={p.effect} rackManaged={p.rackManaged}/>:p.effect==='stereo'?<StereoModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='transient'?<TransientModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='reviver'?<ReviverModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='deesser'?<DeesserModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose} rackManaged={p.rackManaged}/>:p.effect==='declick'?<ClickModal document={p.document} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose}/>:p.effect==='noise-reduction'?<DenoiserModal document={p.document} profile={p.noiseProfile??lastNoiseProfile} onProfile={profile=>{lastNoiseProfile=profile;p.onCaptureNoiseProfile?.(profile);}} onStartPreview={props.onStartPreview} onApply={p.onApply} onClose={p.onClose}/>:<Legacy {...props}/>;
}
function Legacy(p:Props&{effect:Exclude<EffectModalId,null>;document:AudioDocument}){
 const {lang}=useI18n(),T=createTx(lang);
 const {document:doc,effect}=p,[c,set]=useState({direction:null as FadeDirection|null,fade:defaultFade(),speed:1,pitch:0,reduction:0,division:DEFAULT_DIVISION,mode:'off' as DelayMode,repetitions:0,wet:0,pan:0}),[touched,setTouched]=useState(false);
 const [localProfile,setLocalProfile]=useState<NoiseProfile|null>(()=>lastNoiseProfile),profile=p.noiseProfile??localProfile;
 const [detectedBpm,setDetectedBpm]=useState(0);
 const change=(v:Partial<typeof c>)=>{setTouched(true);set(old=>({...old,...v}));},callback=useRef(p);callback.current=p;
 const range=useMemo(()=>{const r=targetRange(doc.selection,doc.channels[0]?.length??0);return {startSample:r.start,endSample:r.end};},[doc]),start=range.startSample,end=range.endSample,source=useMemo(()=>doc.channels.map(ch=>ch.subarray(start,end)),[doc,start,end]),n=source[0]?.length??0,bpm=detectedBpm>0?detectedBpm:doc.bpmInfo?.bpm??0,effectiveBpm=Number.isFinite(bpm)&&bpm>0?bpm:120;
 useEffect(()=>{
  if(effect!=='echo'||(doc.bpmInfo?.bpm??0)>0||detectedBpm>0||!n)return;
  let cancelled=false,worker:Worker|null=null,guard=0;
  try{
   worker=new Worker(new URL('../audio/delayBpm.worker.ts',import.meta.url),{type:'module'});
   worker.onmessage=(event:MessageEvent<{bpm?:number}>)=>{
    if(cancelled)return;
    const value=event.data.bpm;
    if(typeof value==='number'&&Number.isFinite(value)&&value>0)setDetectedBpm(value);
    window.clearTimeout(guard);worker?.terminate();worker=null;
   };
   worker.onerror=()=>{window.clearTimeout(guard);worker?.terminate();worker=null;};
   const rate=doc.sampleRate,total=doc.channels[0].length,span=Math.round(rate*45),centre=audioEngine.isPlaying?Math.floor(audioEngine.getCurrentSample()):Math.floor((start+end)/2),from=total<=span?0:Math.max(0,Math.min(total-span,centre-(span>>1))),to=Math.min(total,from+span);
   guard=window.setTimeout(()=>{worker?.terminate();worker=null;},30000);
   worker.postMessage({channels:doc.channels.map(ch=>ch.slice(from,to)),sampleRate:rate});
  }catch{}
  return()=>{cancelled=true;window.clearTimeout(guard);worker?.terminate();worker=null;};
 },[effect,doc,start,end,n,detectedBpm]);
 const needsProfile=effect==='noise-reduction'&&!profile;
 const blocked=needsProfile;
 const label=({fade:T('Z-Fondus','Z-Fades'),'speed-pitch':'Z-Pitcher','noise-reduction':'Z-Denoiser',echo:'Z-Delay'} as Record<string,string>)[effect];
 const captureProfile=()=>{const next=captureNoiseProfile(source,doc.sampleRate,0,n);lastNoiseProfile=next;setLocalProfile(next);p.onCaptureNoiseProfile?.(next);};
 const process=()=>{switch(effect){case 'fade':return c.direction?applyFadeShape(source,c.direction,c.fade):source;case 'noise-reduction':return c.reduction>0&&profile?applySpectralNoiseReduction(source,0,n,profile,{reductionDb:c.reduction,sensitivity:1,smoothing:.35}):source;case 'echo':return blocked?source:applyMusicalDelay(source,doc.sampleRate,effectiveBpm,c.division,c.mode,c.repetitions,c.wet,c.pan);default:return source;}};
 const speed=()=>applySpeedAndPitch(doc.channels,doc.sampleRate,start,end,c.speed,c.pitch,true);
 useEffect(()=>{if(!n)return;const timer=window.setTimeout(()=>{if(effect==='speed-pitch'){const r=speed();callback.current.onStartPreview(r.channels.map(ch=>ch.subarray(r.selection.startSample,r.selection.endSample)),doc.sampleRate);}else callback.current.onStartPreview(process(),doc.sampleRate);},60);return()=>window.clearTimeout(timer);},[effect,doc,c,source,profile,blocked,effectiveBpm]);
 const apply=()=>{if(!n||blocked||!touched)return;if(effect==='speed-pitch'){const r=speed();p.onApply(r.channels,label,r.selection);return;}p.onApply(process().map((segment,i)=>{const full=new Float32Array(doc.channels[i]??doc.channels[0]);full.set(segment,start);return full;}),label);};
 const f=(key:'speed'|'pitch'|'reduction',name:string,initial:number,min:number,max:number,step:number,unit:string)=><Fader label={name} value={c[key]} defaultValue={initial} min={min} max={max} step={step} display={`${c[key]} ${unit}`} onChange={v=>change({[key]:v})}/>;
 const presetLabels={linear:T('Linéaire','Linear'),exponential:T('Exponentielle','Exponential'),scurve:T('Courbe en S','S-curve')} as const;
 return <div className="zonyx-advanced-backdrop"><EffectPanel className={`zonyx-advanced zonyx-legacy${effect==='echo'?' zonyx-delay-panel':''}`} {...(effect==='fade'?{minWidth:560,minHeight:520}:{})} role="dialog" aria-modal="false" aria-labelledby="legacy-title"><header><h2 id="legacy-title">{label}</h2><button type="button" aria-label={T('Fermer','Close')} onClick={p.onClose}>×</button></header><main>{effect!=='fade'&&effect!=='echo'&&effect!=='speed-pitch'&&<p>Sélection : {((end-start)/doc.sampleRate).toFixed(2)} s</p>}<div className="zonyx-legacy-controls">
 {effect==='speed-pitch'&&<>{f('speed',T('Vitesse','Speed'),1,.5,2,.05,'x')}{f('pitch',T('Hauteur','Pitch'),0,-12,12,1,T('demi-tons','semitones'))}</>}
 {effect==='noise-reduction'&&<><p role="status">{profile?T('Profil de bruit mémorisé actif','Stored noise profile active'):T('Aucun profil de bruit. Sélectionnez un passage de bruit seul, puis cliquez sur « Capturer le profil ».','No noise profile. Select a pure-noise passage, then click "Capture profile".')}</p><button type="button" disabled={!n} onClick={captureProfile}>{profile?T('Recapturer le profil','Recapture profile'):T('Capturer le profil','Capture profile')}</button>{!needsProfile&&f('reduction',T('Atténuation','Reduction'),0,0,36,1,'dB')}</>}
 {effect==='echo'&&<div className="zonyx-delay-controls"><DelayScope mode={c.mode} repetitions={c.repetitions} wet={c.wet} pan={c.pan} bpm={effectiveBpm} division={c.division}/><div className="zonyx-delay-row"><Knob label={T('Temps','Time')} value={c.division} max={DELAY_DIVISIONS.length-1} defaultValue={DEFAULT_DIVISION} display={T(DELAY_DIVISIONS[c.division].label,DELAY_DIVISIONS[c.division].labelEn)} onChange={division=>change({division})}/><Knob label={T('Répétitions','Repeats')} value={c.repetitions} max={16} defaultValue={0} display={String(c.repetitions)} onChange={repetitions=>change({repetitions})}/><Knob label={T('Volume de l’effet','Effect volume')} value={c.wet} max={100} defaultValue={0} display={`${c.wet} %`} onChange={wet=>change({wet})}/><DelayModeSwitch value={c.mode} onChange={mode=>change({mode})}/><Knob small label={T('Panoramique de départ','Start pan')} value={c.pan} min={-100} max={100} step={5} ticks={3} defaultValue={0} display={c.pan===0?T('0 : Centre','0: Center'):c.pan<0?`${T('Gauche','Left')} ${-c.pan} %`:`${T('Droite','Right')} ${c.pan} %`} onChange={pan=>change({pan})}/></div></div>}
 {effect==='fade'&&<><div className="zonyx-mode" onDoubleClick={()=>change({direction:null})}>{(['in','out'] as const).map(direction=><button type="button" key={direction} aria-pressed={c.direction===direction} onClick={()=>change({direction})}>{direction==='in'?T('Entrée','Fade in'):T('Sortie','Fade out')}</button>)}</div>{!c.direction&&<p role="status">{T('Choisissez Entrée ou Sortie pour activer le fondu.','Choose Fade in or Fade out to enable the fade.')}</p>}<FadeEditor direction={c.direction} shape={c.fade} onChange={fade=>change({fade})} start={start} length={n} channels={source}/><div className="zonyx-mode zonyx-fade-presets" role="group" aria-label={T('Formes prédéfinies','Preset shapes')}>{(['linear','exponential','scurve'] as const).map(kind=><button type="button" key={kind} disabled={!c.direction} onClick={()=>change({fade:FADE_PRESETS[kind]()})}>{presetLabels[kind]}</button>)}</div></>}
 </div></main><footer><button type="button" onClick={p.onClose}>{T('Annuler','Cancel')}</button><button type="button" onClick={apply} disabled={!n||blocked||!touched}>{T('Appliquer','Apply')}</button></footer></EffectPanel></div>;
}
