import {useEffect,useMemo,useRef,useState} from 'react';
import {getThemePalette} from '../utils/themePalette';
import type {AudioDocument,AudioSelection} from '../audio/types';
import {audioEngine} from '../audio/engine';
import {renderSignalsmith,splicePitcher} from '../audio/signalsmithPitcher';
import {targetRange} from '../audio/effectsModel.mjs';
import {createPreviewExit,restoreUnappliedPreview} from '../utils/effectReview.mjs';
import {isEffectPowerOn,registerEffectPowerHandler} from '../utils/effectPower';
import {PitcherFader} from './PitcherFader';
import {EffectPanel} from './EffectPanel';
import {useI18n} from '../i18n';
import {createTx} from '../i18n/uiStrings';
import './effectStudioStandard.css';
type Props={document:AudioDocument;onStopPreview:()=>void;onClose:()=>void;onApply:(channels:Float32Array[],label:string,selection?:AudioSelection)=>void};
type Geometry={ws:number;we:number;segLen:number};
type Result=Geometry&{id:number;version:number;speed:number;pitch:number;channels:Float32Array[]};
const WINDOW_SECONDS=8;
const toSource=(at:number,g:Geometry|null)=>{if(!g||at<=g.ws)return at;if(at<g.ws+g.segLen)return g.ws+(at-g.ws)*(g.we-g.ws)/Math.max(1,g.segLen);return at-(g.segLen-(g.we-g.ws));};
const toShown=(src:number,g:Geometry)=>{if(src<=g.ws)return src;if(src<g.we)return g.ws+(src-g.ws)*g.segLen/Math.max(1,g.we-g.ws);return src+(g.segLen-(g.we-g.ws));};
export function PitcherModal(p:Props){
 const {lang}=useI18n(),T=createTx(lang),langRef=useRef(lang);langRef.current=lang;
 const doc=p.document,[speed,setSpeed]=useState(1),[pitch,setPitch]=useState(0),[touched,setTouched]=useState(false),[busy,setBusy]=useState(false),[applying,setApplying]=useState(false),[error,setError]=useState('');
 const latest=useRef(p);latest.current=p;
 const original=useRef({channels:doc.channels,rate:doc.sampleRate});
 const range=useMemo(()=>targetRange(doc.selection,doc.channels[0]?.length??0),[doc]);
 const source=useMemo(()=>doc.channels.map(c=>c.subarray(range.start,range.end)),[doc,range]);
 const serial=useRef(0),paramsVersion=useRef(0),controller=useRef<AbortController|null>(null),cache=useRef<Result|null>(null),shown=useRef<Result|null>(null),rendering=useRef(false),failed=useRef(false),lastChange=useRef(0),applyingRef=useRef(false);
 const wanted=useRef({speed,pitch,touched});wanted.current={speed,pitch,touched};
 const scopeCanvasRef=useRef<HTMLCanvasElement|null>(null);
 const exit=useRef<ReturnType<typeof createPreviewExit>|null>(null);
 if(!exit.current)exit.current=createPreviewExit(()=>{serial.current++;controller.current?.abort();cache.current=null;if(shown.current)restoreUnappliedPreview(audioEngine,original.current.channels,original.current.rate);shown.current=null;latest.current.onStopPreview();});
 useEffect(()=>{exit.current!.reset();return()=>exit.current!.discard();},[]);
 const inside=(src:number,r:Result)=>src>=r.ws-1&&src<r.we;
 const needsAhead=(src:number,r:Result)=>r.we<range.end&&src>=r.ws+(r.we-r.ws)*.5;
 const matchesParams=(r:Result|null)=>!!r&&r.version===paramsVersion.current&&r.speed===wanted.current.speed&&r.pitch===wanted.current.pitch;
 const applyWet=(r:Result,src:number,replaceFn:typeof audioEngine.replacePreviewAudio)=>{
  const position=toShown(src,r);
  if(replaceFn(r.channels,doc.sampleRate,{position,loopStart:range.start,loopEnd:toShown(range.end,r)})){shown.current=r;return true;}
  return false;
 };
 const startRender=(atSource:number)=>{
  const rate=doc.sampleRate,windowLen=Math.round(rate*WINDOW_SECONDS);
  const ws=range.end-range.start<=windowLen?range.start:Math.max(range.start,Math.min(range.end,Math.floor(atSource)));
  const we=Math.min(range.end,ws+windowLen);
  if(we<=ws)return;
  const id=++serial.current,version=paramsVersion.current;controller.current?.abort();const aborter=new AbortController();controller.current=aborter;
  const {speed:s,pitch:q}=wanted.current;rendering.current=true;setBusy(true);
  renderSignalsmith(source.map(c=>c.subarray(ws-range.start,we-range.start)),rate,s,q,aborter.signal).then(segment=>{
   if(aborter.signal.aborted||exit.current!.settled||id!==serial.current)return;
   const base=original.current.channels,segLen=segment[0]?.length??0;
   const channels=base.map((c,i)=>{const out=new Float32Array(ws+segLen+(c.length-we));out.set(c.subarray(0,ws));out.set(segment[i],ws);out.set(c.subarray(we),ws+segLen);return out;});
   const next:Result={id,version,speed:s,pitch:q,ws,we,segLen,channels};
   cache.current=next;rendering.current=false;setBusy(false);
   if(isEffectPowerOn()&&audioEngine.isPlaying&&!applyingRef.current&&!failed.current&&wanted.current.touched){
    const liveSrc=toSource(audioEngine.getCurrentSample(),shown.current);
    if(inside(liveSrc,next)&&shown.current?.id!==next.id)applyWet(next,liveSrc,audioEngine.replacePreviewAudio.bind(audioEngine));
   }
  }).catch(e=>{
   if(aborter.signal.aborted||exit.current!.settled||id!==serial.current)return;
   rendering.current=false;failed.current=true;cache.current=null;setBusy(false);
   setError(langRef.current==='fr'?`Échec de Signalsmith Stretch : ${String(e)}. Aucun autre moteur n’a été utilisé.`:`Signalsmith Stretch failed: ${String(e)}. No other engine was used.`);
  });
 };
 const startRef=useRef(startRender);startRef.current=startRender;
 useEffect(()=>{
  if(!touched)return;
  paramsVersion.current++;serial.current++;controller.current?.abort();cache.current=null;rendering.current=false;failed.current=false;lastChange.current=performance.now();setBusy(false);setError('');
 },[speed,pitch,touched]);
 useEffect(()=>registerEffectPowerHandler((nextOn,replaceDirect)=>{
  if(exit.current!.settled||!audioEngine.isPlaying||applyingRef.current)return;
  if(!nextOn){
   const src=toSource(audioEngine.getCurrentSample(),shown.current);
   if(shown.current){
    replaceDirect(original.current.channels,doc.sampleRate,{position:src,loopStart:range.start,loopEnd:range.end});
    shown.current=null;
   }
   return;
  }
  if(!wanted.current.touched||failed.current)return;
  const src=toSource(audioEngine.getCurrentSample(),shown.current),r=cache.current;
  if(matchesParams(r)&&r&&inside(src,r)){
   applyWet(r,src,replaceDirect);
   if(needsAhead(src,r)&&!rendering.current)startRef.current(src);
  }else{
   lastChange.current=0;
   if(!rendering.current)startRef.current(src);
  }
 }),[doc.sampleRate,range]);
 useEffect(()=>{
  let frame=0;
  const tick=()=>{
   if(exit.current!.settled)return;
   if(!audioEngine.isPlaying)shown.current=null;
   else if(wanted.current.touched&&!applyingRef.current&&!failed.current){
    const powerOn=isEffectPowerOn(),r=cache.current,src=toSource(audioEngine.getCurrentSample(),shown.current);
    if(matchesParams(r)&&r){
     if(powerOn&&inside(src,r)&&shown.current?.id!==r.id)applyWet(r,src,audioEngine.replacePreviewAudio.bind(audioEngine));
     if((!inside(src,r)||needsAhead(src,r))&&!rendering.current)startRef.current(src);
    }else if(!rendering.current&&performance.now()-lastChange.current>80)startRef.current(src);
   }
   frame=requestAnimationFrame(tick);
  };frame=requestAnimationFrame(tick);
  return()=>cancelAnimationFrame(frame);
 },[doc.sampleRate,range]);
 useEffect(()=>{
  let frame=0;
  const draw=()=>{
   const c=scopeCanvasRef.current;
   if(c){
    const rect=c.getBoundingClientRect();
    if(rect.width>10&&rect.height>10){
     const dpr=Math.min(1.5,window.devicePixelRatio||1);
     const pw=Math.round(rect.width*dpr),ph=Math.round(rect.height*dpr);
     if(c.width!==pw||c.height!==ph){c.width=pw;c.height=ph;}
     const ctx=c.getContext('2d');
     if(ctx){
      const pal=getThemePalette();
      const w=rect.width,h=rect.height,mid=h*0.5;
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle=pal.scopeBgDark;ctx.fillRect(0,0,w,h);
      ctx.strokeStyle=pal.scopeGridMinor;ctx.lineWidth=1;
      for(let g=1;g<4;g++){const y=(h*g)/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
      for(let g=1;g<8;g++){const x=(w*g)/8;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
      ctx.strokeStyle=pal.scopeGridMajor;ctx.beginPath();ctx.moveTo(0,mid);ctx.lineTo(w,mid);ctx.stroke();
      const {speed:sp,pitch:pt}=wanted.current;
      if(audioEngine.isPlaying){
       const snap=audioEngine.readWaveformSnapshot();
       if(snap&&snap.length>2){
        ctx.strokeStyle=pal.id==='default'?pal.primary:pal.scopePrimary;ctx.lineWidth=2;ctx.beginPath();
        for(let i=0;i<snap.length;i+=2){const x=(i/(snap.length-1))*w,y=mid-Math.max(-1,Math.min(1,snap[i]))*(h*0.38);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
        ctx.stroke();
       }
      }else{
       const freq=Math.max(1.5,4*sp*Math.pow(2,pt/24));
       ctx.strokeStyle=pal.id==='default'?pal.secondary:pal.scopeSecondary;ctx.lineWidth=1.8;ctx.beginPath();
       for(let i=0;i<=80;i++){const u=i/80,x=u*w,y=mid-Math.sin(u*Math.PI*2*freq)*Math.sin(u*Math.PI)*(h*0.34);if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
       ctx.stroke();
      }
      ctx.font='600 10px ui-monospace,monospace';ctx.fillStyle=pal.primary;
      ctx.fillText(`SPEED ${sp.toFixed(2)}x  ·  PITCH ${pt>0?'+':''}${pt} st`,10,15);
     }
    }
   }
   frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);
  return()=>cancelAnimationFrame(frame);
 },[]);
 const ready=touched&&!applying&&!error&&range.end>range.start;
 const cancel=()=>{exit.current!.discard();latest.current.onClose();};
 const apply=async()=>{
  if(!ready)return;
  applyingRef.current=true;setApplying(true);serial.current++;controller.current?.abort();rendering.current=false;
  const aborter=new AbortController();controller.current=aborter;
  try{
   const segment=await renderSignalsmith(source,doc.sampleRate,wanted.current.speed,wanted.current.pitch,aborter.signal);
   if(aborter.signal.aborted||exit.current!.settled)return;
   const full=splicePitcher(original.current.channels,segment,range.start,range.end);
   exit.current!.apply(()=>{latest.current.onApply(full.channels,'Z-Pitcher',full.selection);});
  }catch(e){
   if(aborter.signal.aborted||exit.current!.settled)return;
   applyingRef.current=false;setApplying(false);failed.current=true;
   setError(langRef.current==='fr'?`Échec de Signalsmith Stretch : ${String(e)}. Aucun autre moteur n’a été utilisé.`:`Signalsmith Stretch failed: ${String(e)}. No other engine was used.`);
  }
 };
 return <div className="zonyx-advanced-backdrop"><EffectPanel className="zonyx-advanced zonyx-legacy zonyx-pitcher" minWidth={680} minHeight={410} role="dialog" aria-modal="false" aria-labelledby="pitcher-title"><header><h2 id="pitcher-title">Z-Pitcher</h2><button type="button" aria-label={T('Fermer','Close')} onClick={cancel}>×</button></header><main style={{display:'flex',flexDirection:'column',gap:10}}><div className="atz-studio-canvas-box" style={{height:128,flexShrink:0}}><canvas ref={scopeCanvasRef} aria-label={T('Moniteur audio Z-Pitcher','Z-Pitcher audio monitor')}/></div><div className="atz-studio-group" style={{width:'100%',padding:'12px 18px'}}><span className="atz-studio-group-title">{T('Vitesse & Hauteur (Signalsmith Stretch)','Speed & Pitch (Signalsmith Stretch)')}</span><div className="zonyx-legacy-controls" style={{padding:'6px 8px',gap:18}}><PitcherFader kind="speed" value={speed} onChange={v=>{setTouched(true);setSpeed(v);}}/><PitcherFader kind="pitch" value={pitch} onChange={v=>{setTouched(true);setPitch(v);}}/></div></div><span className="zonyx-pitcher-progress" aria-busy={busy||applying}/>{error&&<p role="alert">{error}</p>}</main><footer><span role="status">{applying?T('Application…','Applying…'):''}</span><button type="button" onClick={cancel}>{T('Annuler','Cancel')}</button><button type="button" disabled={!ready} onClick={apply}>{T('Appliquer','Apply')}</button></footer></EffectPanel></div>;
}
