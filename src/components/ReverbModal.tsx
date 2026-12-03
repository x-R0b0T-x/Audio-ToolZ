import React,{useEffect,useMemo,useRef,useState} from 'react';
import {audioEngine} from '../audio/engine';
import {type ReverbSettings} from '../audio/reverb.mjs';
import {NEUTRAL_REVERB} from '../audio/reverbNeutral.mjs';
import {targetRange} from '../audio/effectsModel.mjs';
import {kickPulseAt} from '../utils/workspaceMath.mjs';
import {clampReverbLevels,restoreUnappliedPreview,createPreviewExit} from '../utils/effectReview.mjs';
import {BloomSceneRenderer,cssColorToRgb01} from '../utils/webglBloom';
import {isWebGL2Available,useGpuMode} from '../utils/gpuMode';
import type {AudioDocument,AudioSelection} from '../audio/types';
import {EffectParameter} from './EffectParameter';
import {EffectPanel} from './EffectPanel';
import {PositionLabel} from './PositionLabel';
import {useI18n} from '../i18n';
import './reverbPanel.css';
type Props={document:AudioDocument;onStopPreview:()=>void;onClose:()=>void;onApply:(c:Float32Array[],label:string,s?:AudioSelection)=>void};
type Render={id:number;channels:Float32Array[];meter:Float32Array;hop:number;peak:number;from?:number;to?:number;error?:string};
const divisions=[['1/64',.0625],['1/32',.125],['1/16',.25],['1/8',.5],['1/4',1]] as const;
const WINDOW_SECONDS=20;
const INITIAL_REVERB_UI:ReverbSettings={...NEUTRAL_REVERB,size:0,decay:.1,preDelay:0,diffusion:0,damping:200,lowCut:20,modulation:0,rate:.05,width:100,direct:100,reflections:0,reverb:0};
const RGB_GREEN=cssColorToRgb01('#39ff14');
const RGB_VIOLET=cssColorToRgb01('#b34dff');
const RGB_MINT=cssColorToRgb01('#baff9c');
const RGB_LIME=cssColorToRgb01('#b8ff57');
export function ReverbModal(p:Props){
 const {lang}=useI18n(),en=lang==='en',T=(f:string,e:string)=>en?e:f,langRef=useRef(lang);langRef.current=lang;
 const doc=p.document,{start,end}=targetRange(doc.selection,doc.channels[0]?.length??0),[settings,setSettings]=useState<ReverbSettings>({...INITIAL_REVERB_UI}),[touched,setTouched]=useState(false),[tempo,setTempo]=useState(false),[division,setDivision]=useState(2);
 const bpm=doc.bpmInfo?.bpm??0,detected=Number.isFinite(bpm)&&bpm>0,delay=detected?60000/bpm*divisions[division][1]:0,canTempo=detected&&delay<=2000,enabled=tempo&&canTempo;
 const [result,setResult]=useState<Render|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[info,setInfo]=useState(T('Choisissez un réglage','Choose a setting')),[applying,setApplying]=useState(false);
 const [gpuEnabled]=useGpuMode();
 const gpuActive=gpuEnabled&&isWebGL2Available();
 const gpuRef=useRef(gpuActive);gpuRef.current=gpuActive;
 const worker=useRef<Worker|null>(null),working=useRef(false),wanted=useRef<{id:number;settings:ReverbSettings;from:number;to:number}|null>(null),serial=useRef(0),cache=useRef<Render|null>(null),previewId=useRef(-1),view=useRef<SVGCircleElement>(null),room=useRef<HTMLDivElement>(null),bloomCanvas=useRef<HTMLCanvasElement|null>(null),bloomRenderer=useRef<BloomSceneRenderer|null>(null),latest=useRef(p);latest.current=p;
 const applyId=useRef(-1),win=useRef({from:0,to:0}),effectiveRef=useRef<ReverbSettings>(settings);
 const original=useRef({channels:doc.channels,rate:doc.sampleRate}),exit=useRef<ReturnType<typeof createPreviewExit>|null>(null);
 if(!exit.current)exit.current=createPreviewExit(()=>{cache.current=null;wanted.current=null;worker.current?.terminate();worker.current=null;working.current=false;if(previewId.current>=0)restoreUnappliedPreview(audioEngine,original.current.channels,original.current.rate);latest.current.onStopPreview();});
 const cancel=()=>{exit.current!.discard();latest.current.onClose();};
 const update=(id:keyof ReverbSettings,value:number,label=String(id),unit='%')=>{const shownLabel=label==='Stéréo'&&langRef.current==='en'?'Stereo':label;setTouched(true);setInfo(`${shownLabel} : ${new Intl.NumberFormat(langRef.current==='fr'?'fr-FR':'en-US',{maximumFractionDigits:3}).format(id==='width'?Math.abs(value-100):value)} ${unit}`);setBusy(true);setSettings(s=>{const next={...s,[id]:value};if(id!=='direct'&&id!=='reflections'&&id!=='reverb'&&!s.reflections&&!s.reverb){next.reflections=25;next.reverb=30;}return next;});};
 const visual=useRef({size:settings.size,decay:settings.decay,diffusion:settings.diffusion,reflections:settings.reflections,reverb:settings.reverb,modulation:settings.modulation,rate:settings.rate,enabled,kicks:doc.bpmInfo?.kickSamples??[]});
 visual.current={size:settings.size,decay:settings.decay,diffusion:settings.diffusion,reflections:settings.reflections,reverb:settings.reverb,modulation:settings.modulation,rate:settings.rate,enabled,kicks:doc.bpmInfo?.kickSamples??[]};
 const effective=useMemo(()=>({...settings,...clampReverbLevels(settings),preDelay:enabled?delay:settings.preDelay}),[settings,enabled,delay]);
 effectiveRef.current=effective;
 const windowAround=()=>{const rate=doc.sampleRate,total=end-start,at=Math.max(0,Math.min(total,Math.floor(audioEngine.getCurrentSample()-start)));return {from:Math.max(0,at-Math.round(rate*.25)),to:Math.min(total,at+rate*WINDOW_SECONDS)};};
 useEffect(()=>{if(!canTempo)setTempo(false);},[canTempo]);
 const dispatch=()=>{const r=wanted.current;if(exit.current!.settled||!worker.current||working.current||!r)return;working.current=true;worker.current.postMessage({kind:'render',...r});};
 useEffect(()=>{cache.current=null;previewId.current=-1;working.current=false;setResult(null);let w:Worker;try{w=new Worker(new URL('../audio/reverb.worker.ts',import.meta.url),{type:'module'});}catch(e){setError(String(e));setBusy(false);return;}worker.current=w;const channels=doc.channels.map(c=>c.slice(start,end));w.postMessage({kind:'init',channels,sampleRate:doc.sampleRate},{transfer:channels.map(c=>c.buffer as ArrayBuffer)});w.onmessage=(e:MessageEvent<Render>)=>{if(exit.current!.settled||worker.current!==w)return;working.current=false;const r=e.data;if(r.error){setError(r.error);setBusy(false);setApplying(false);return;}if(r.id===applyId.current){applyId.current=-1;exit.current!.apply(()=>latest.current.onApply(merge(r),langRef.current==='fr'?'Z-Reverbe':'Z-Reverb',{...latest.current.document.selection}));return;}if(r.id!==serial.current){dispatch();return;}win.current={from:r.from??0,to:r.to??end-start};cache.current=r;setResult(r);setError('');setBusy(r.id!==serial.current);if(wanted.current&&wanted.current.id!==r.id)dispatch();};w.onerror=()=>{if(exit.current!.settled)return;working.current=false;setBusy(false);setApplying(false);setError(langRef.current==='fr'?'Échec du traitement audio. Fermez puis rouvrez cet effet.':'Audio processing failed. Close and reopen this effect.');};return()=>{w.terminate();worker.current=null;working.current=false;};},[doc.channels,doc.sampleRate,start,end]);
 useEffect(()=>{if(applyId.current>=0)return;if(!touched&&!effective.reflections&&!effective.reverb){setBusy(false);return;}setBusy(true);wanted.current={id:++serial.current,settings:effective,...windowAround()};const timer=window.setTimeout(dispatch,35);return()=>clearTimeout(timer);},[effective,touched,doc.channels,doc.sampleRate,start,end]);
 useEffect(()=>{const total=end-start,timer=window.setInterval(()=>{const w=win.current;if(!audioEngine.isPlaying||working.current||applyId.current>=0||(w.from<=0&&w.to>=total))return;const at=audioEngine.getCurrentSample()-start,span=w.to-w.from;if(at>=w.from+span*.5||at<w.from-1){wanted.current={id:++serial.current,settings:effectiveRef.current,...windowAround()};setBusy(true);dispatch();}},400);return()=>window.clearInterval(timer);},[start,end,doc.sampleRate]);
 useEffect(()=>{
  const node=bloomCanvas.current;
  if(!gpuActive||!node){bloomRenderer.current?.dispose();bloomRenderer.current=null;return;}
  try{bloomRenderer.current=new BloomSceneRenderer(node);}catch{bloomRenderer.current=null;}
  return()=>{bloomRenderer.current?.dispose();bloomRenderer.current=null;};
 },[gpuActive]);
 const merge=(r:Render)=>start===0&&r.channels.length===doc.channels.length&&r.channels[0].length===doc.channels[0].length?r.channels:doc.channels.map((ch,c)=>{const out=new Float32Array(Math.max(ch.length,start+r.channels[c].length));out.set(ch);out.set(r.channels[c].subarray(0,end-start),start);for(let i=end-start;i<r.channels[c].length;i++)out[start+i]+=r.channels[c][i];return out;});
 useEffect(()=>{let frame=0,last=0,level=0,wasPlaying=false;const reduced=matchMedia('(prefers-reduced-motion: reduce)');const tick=(now:number)=>{if(exit.current!.settled)return;const playing=audioEngine.isPlaying,r=cache.current;if(!playing)previewId.current=-1;if(playing&&r&&(previewId.current!==r.id||!wasPlaying)&&audioEngine.replacePreviewAudio(merge(r),doc.sampleRate))previewId.current=r.id;const absolute=audioEngine.getCurrentSample(),sample=absolute-start,rms=playing&&r&&previewId.current===r.id&&sample>=0?r.meter[Math.floor(sample/r.hop)]??0:0,target=rms>0?Math.max(0,Math.min(1,(20*Math.log10(rms)+66)/66)):0,dt=last?Math.min(.1,(now-last)/1000):1/60;last=now;wasPlaying=playing;level+=(target-level)*(1-Math.exp(-dt/(target>level?.02:.18)));if(level<.002)level=0;room.current?.style.setProperty('--wet',level.toFixed(3));const alt=document.documentElement.getAttribute('data-theme')==='matrix'?RGB_LIME:RGB_VIOLET,v=visual.current,pulse=playing&&v.enabled&&!reduced.matches?kickPulseAt(absolute,doc.sampleRate,v.kicks):0,radius=(16+v.size*.7)*(1+.035*pulse);view.current?.setAttribute('r',String(radius));
  const glr=gpuRef.current?bloomRenderer.current:null,glNode=bloomCanvas.current;
  if(glr&&glNode){
   const rect=glNode.getBoundingClientRect(),dpr=Math.min(1.5,window.devicePixelRatio||1),gw=Math.max(1,Math.round(rect.width*dpr)),gh=Math.max(1,Math.round(rect.height*dpr));
   if(glNode.width!==gw||glNode.height!==gh){glNode.width=gw;glNode.height=gh;}
   const cx=gw*0.5,cy=gh*0.5,scale=Math.min(gw,gh)/200,baseR=radius*scale,t=now*0.001,wetGlow=Math.max(0.18,level*1.25+pulse*0.4);
   glr.beginFrame(gw,gh);
   const waves=3+Math.round(v.diffusion/34);
   const rateSpeed=0.35+Math.min(1.5,v.rate*0.35);
   for(let k=0;k<waves;k++){
    const phase=((t*rateSpeed+k/waves)%1);
    const waveR=Math.max(6*scale,baseR*(0.45+0.95*phase));
    const fade=Math.pow(1-phase,1.35)*(0.26+0.5*wetGlow);
    const col=k%2===0?RGB_GREEN:alt;
    glr.addCircle(cx,cy,waveR,(1.6+level*1.6)*scale,col,fade,56);
   }
   glr.addCircle(cx,cy,baseR,3.0*scale,RGB_GREEN,0.92,72);
   const reflDots=Math.max(4,Math.round((v.reflections+v.reverb)/22));
   for(let i=0;i<reflDots;i++){
    const ang=t*(0.5+0.012*v.modulation)+(i*Math.PI*2)/reflDots;
    const dist=baseR*(0.68+0.36*Math.sin(t*1.7+i*1.9));
    const fx=cx+Math.cos(ang)*dist,fy=cy+Math.sin(ang)*dist;
    glr.addFlare(fx,fy,(7+8*wetGlow)*scale,i%2===0?RGB_MINT:alt,0.38+0.52*wetGlow,0.75,ang);
   }
   glr.addFlare(cx,cy,(16+14*wetGlow)*scale,RGB_GREEN,0.45+0.4*wetGlow,0.6,t*0.5);
   glr.endFrame(1.65+wetGlow*0.75,2);
  }
  frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);},[doc.channels,doc.sampleRate,start,end]);
 useEffect(()=>{exit.current!.reset();return()=>exit.current!.discard();},[]);
 const knob=(id:keyof ReverbSettings,label:string,min:number,max:number,unit:string,digits=0,logarithmic=false)=><EffectParameter key={id} label={label} value={settings[id]} initial={INITIAL_REVERB_UI[id]} spec={{min,max,step:(max-min)/100,fine:(max-min)/1000,digits,logarithmic}} unit={unit} onChange={v=>update(id,v,label,unit)}/>;
 const lv=[T('Direct','Direct'),T('Réflexions','Early reflections'),T('Réverbération','Reverb')],ready=!!result&&result.id===serial.current&&!busy&&!error&&touched&&!applying;
 const startApply=()=>{if(!ready)return;setApplying(true);const id=++serial.current;applyId.current=id;wanted.current={id,settings:effectiveRef.current,from:0,to:end-start};dispatch();};
 return <div className="zonyx-advanced-backdrop"><EffectPanel className="zonyx-advanced zonyx-legacy zonyx-reverb" minWidth={740} minHeight={320} role="dialog" aria-modal="true" aria-labelledby="reverb-title"><header><h2 id="reverb-title">{T('Z-Reverbe','Z-Reverb')}</h2><button type="button" aria-label={T('Fermer','Close')} onClick={cancel}>×</button></header><main><div className="zonyx-rv-rack"><div className="zonyx-rv-room" ref={room}>{gpuActive&&<canvas ref={bloomCanvas} className="zonyx-rv-bloom" aria-hidden="true"/>}<svg viewBox="0 0 200 200" role="img" aria-label={`${T('Taille de la pièce','Room size')} : ${Math.round(settings.size)} %`}><circle ref={view} cx="100" cy="100" r={16+settings.size*.7} stroke="#39ff14" strokeWidth="3" fill="none"/></svg></div><div className="zonyx-rv-knobs">
 {enabled?<label className="zonyx-rv-division">{T('Prédélai','Pre-delay')}<select aria-label={T('Prédélai','Pre-delay')} value={division} onChange={e=>setDivision(Number(e.target.value))}>{divisions.map(([label,f],i)=><option key={label} value={i} disabled={60000/bpm*f>2000}>{label}</option>)}</select></label>:knob('preDelay',T('Prédélai','Pre-delay'),0,250,'ms')}
 <button className="zonyx-rv-tempo" type="button" aria-pressed={enabled} disabled={!canTempo} title={canTempo?`${T('BPM déjà détecté','BPM already detected')} : ${bpm.toFixed(1)}`:T('Détectez d’abord le BPM et les kicks dans Audio ToolZ (Ctrl+B).','Detect the BPM and kicks in Audio ToolZ first (Ctrl+B).')} onClick={()=>setTempo(v=>!v)}>Tempo</button>
 {knob('size',T('Taille','Size'),0,100,'%')}{knob('modulation','Modulation',0,100,'%')}{knob('diffusion','Diffusion',0,100,'%')}{knob('rate',T('Vitesse','Rate'),.05,5,'Hz',2,true)}</div><div className="zonyx-rv-colour">{knob('decay',T('Décroissance','Decay'),.1,20,'s',2,true)}{knob('damping',T('Amort. aigu','High damp.'),200,20000,'Hz',0,true)}{knob('lowCut',T('Coupe-bas','Low cut'),20,2000,'Hz',0,true)}</div><div className="zonyx-rv-levels"><div className="zonyx-rv-faders">{(['direct','reflections','reverb'] as const).map((id,i)=><label key={id}><div className="zonyx-rv-fader-track" style={{'--zonyx-level':settings[id]/100} as React.CSSProperties}><div className="zonyx-rv-ticks" aria-hidden="true">{[100,75,50,25,0].map(v=><span key={v}>{v}</span>)}</div><input type="range" min={0} max={100} step={1} value={settings[id]} aria-valuetext={`${settings[id]} %`} aria-label={lv[i]} aria-orientation="vertical" onDoubleClick={()=>update(id,NEUTRAL_REVERB[id],lv[i])} onChange={e=>update(id,Number(e.target.value),lv[i])}/><output className="zonyx-rv-exact" aria-hidden="true">{settings[id]} %</output></div><span>{[T('Direct','Direct'),T('Réflex.','Early'),T('Réverb.','Reverb')][i]}</span></label>)}</div><div className="zonyx-rv-stereo"><div className="zonyx-rv-stereo-top"><PositionLabel fraction={(100-settings.width/2)/100} position={.5}>{T('Panoramique','Panoramic')}</PositionLabel></div><EffectParameter label={T('Panoramique','Panoramic')} displayValue={Math.abs(settings.width-100)} onDisplayCommit={v=>update('width',settings.width>100?100+v:100-v,T('Panoramique','Panoramic'))} value={100-settings.width/2} initial={100-NEUTRAL_REVERB.width/2} spec={{min:0,max:100,step:1,fine:.1,digits:0}} unit="%" onChange={v=>update('width',200-v*2,'Panoramique')}/><div className="zonyx-rv-stereo-labels"><PositionLabel fraction={(100-settings.width/2)/100} position={0}>{T('Stéréo','Stereo')}</PositionLabel><PositionLabel fraction={(100-settings.width/2)/100} position={1}>Mono</PositionLabel></div></div></div></div>{error&&<p role="alert">{error}</p>}<div className="zonyx-rv-info"><output role="status">{info}</output><span role="status">{applying?T('Application…','Applying…'):''}</span></div></main><footer><button type="button" onClick={cancel}>{T('Annuler','Cancel')}</button><button type="button" disabled={!ready} onClick={startApply}>{T('Appliquer','Apply')}</button></footer></EffectPanel></div>;
}
