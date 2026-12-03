import React,{useEffect,useMemo,useRef,useState} from 'react';
import {audioEngine,type PreviewBand} from '../audio/engine';
import type {AudioDocument} from '../audio/types';
import {targetRange} from '../audio/effectsModel.mjs';
import {removeClicks,MIN_SAMPLES} from '../audio/declick.mjs';
import {EffectPanel} from './EffectPanel';
import {EffectParameter} from './EffectParameter';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import {useTheme} from '../utils/theme';
import {useI18n} from '../i18n';
import './denoiser.css';
type Props={document:AudioDocument;onStartPreview:(channels:Float32Array[],rate:number,gain?:number,bands?:PreviewBand[])=>void;onApply:(channels:Float32Array[],label:string)=>void;onClose:()=>void};
type Analysis={key:string;channels:Float32Array[];marks:number[]};
const MAX_SECONDS=60,SW=520,SH=150,SL=10,ST=10,SPW=500,SPH=130;
const LEVELS:[string,string,number][]=[['Prudent','Gentle',2000],['Standard','Standard',1000],['Sensible','Sensitive',700],['Fort','Strong',500],['Très fort','Very strong',300]];
const COL_WAVE=cssColorToRgb01('#bd93f9'),COL_WAVE_MATRIX=cssColorToRgb01('#7dffa0'),COL_CLICK=cssColorToRgb01('#ff5555'),COL_HEAD=cssColorToRgb01('#39ff14');
export function ClickModal(p:Props){
 const {theme}=useTheme();
 const isMatrix=theme==='matrix';
 const {lang}=useI18n(),en=lang==='en',T=(f:string,e:string)=>en?e:f,fmt=new Intl.NumberFormat(en?'en-US':'fr-FR');
 const doc=p.document,rate=doc.sampleRate;
 const [tolerance,setTolerance]=useState(5000),[maxMs,setMaxMs]=useState(1),[touched,setTouched]=useState(false),[applying,setApplying]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[analysis,setAnalysis]=useState<Analysis|null>(null);
 const [gpuEnabled]=useGpuMode();
 const gpuActive=gpuEnabled&&isWebGL2Available();
 const gpuRef=useRef(gpuActive);gpuRef.current=gpuActive;
 const range=useMemo(()=>{const r=targetRange(doc.selection,doc.channels[0]?.length??0);return {start:r.start,end:r.end};},[doc]);
 const source=useMemo(()=>doc.channels.map(c=>c.subarray(range.start,range.end)),[doc,range]);
 const n=source[0]?.length??0,tooShort=n<MIN_SAMPLES,tooLong=n>MAX_SECONDS*rate,key=`${tolerance}:${maxMs}`;
 const callbacks=useRef(p);callbacks.current=p;
 const headRef=useRef<SVGPathElement>(null);
 const bloomCanvas=useRef<HTMLCanvasElement|null>(null),bloomRenderer=useRef<BloomSceneRenderer|null>(null);
 useEffect(()=>{
  const node=bloomCanvas.current;
  if(!gpuActive||!node){bloomRenderer.current?.dispose();bloomRenderer.current=null;return;}
  try{bloomRenderer.current=new BloomSceneRenderer(node);}catch{bloomRenderer.current=null;}
  return()=>{bloomRenderer.current?.dispose();bloomRenderer.current=null;};
 },[gpuActive]);
 useEffect(()=>{
  if(!n||tooShort||tooLong||!touched){setAnalysis(null);setBusy(false);return;}
  setBusy(true);
  const timer=window.setTimeout(()=>{
   try{
    const result=removeClicks(source,rate,{tolerance,maxMs});
    setAnalysis({key:`${tolerance}:${maxMs}`,channels:result.channels,marks:result.clicks.map(c=>c.start)});
    setError('');
    callbacks.current.onStartPreview(result.channels,rate);
   }catch(e){setError(String(e));}
   setBusy(false);
  },160);
  return()=>window.clearTimeout(timer);
 },[tolerance,maxMs,touched,source,n]);
 const peakCoords=useMemo(()=>{
  const ch=source[0];
  if(!ch||!n)return {path:'',bars:[] as Array<{x:number;y1:number;y2:number}>};
  const mid=ST+SPH/2,amp=SPH/2-4;
  let d='';
  const bars:Array<{x:number;y1:number;y2:number}>=[];
  for(let c=0;c<SPW;c++){
   const a=Math.floor(c*n/SPW),b=Math.max(a+1,Math.floor((c+1)*n/SPW));
   let lo=1,hi=-1;
   for(let i=a;i<b;i++){const v=ch[i];if(v<lo)lo=v;if(v>hi)hi=v;}
   const y1=mid-Math.min(1,hi)*amp,y2=Math.max(y1+1,mid-Math.max(-1,lo)*amp);
   d+=`M${SL+c+.5} ${y1.toFixed(1)}V${y2.toFixed(1)}`;
   if(c%2===0)bars.push({x:SL+c,y1,y2});
  }
  return {path:d,bars};
 },[source,n]);
 const peaks=peakCoords.path;
 const current=analysis&&analysis.key===key?analysis:null;
 const marks=current?current.marks.map(m=>`M${(SL+SPW*m/n).toFixed(1)} ${ST}V${ST+SPH}`).join(''):'';
 const bloomDataRef=useRef({bars:peakCoords.bars,marks:current?.marks??[]});
 bloomDataRef.current={bars:peakCoords.bars,marks:current?.marks??[]};
 useEffect(()=>{
  let frame=0;
  const draw=(now:number)=>{
   const head=headRef.current;
   const pos=audioEngine.getCurrentSample()-range.start;
   const playing=audioEngine.isPlaying&&n>0&&pos>=0&&pos<=n;
   const hx=SL+SPW*pos/Math.max(1,n);
   if(head){
    if(playing)head.setAttribute('d',`M${hx.toFixed(1)} ${ST}V${ST+SPH}`);
    else head.setAttribute('d','');
   }
   const glr=gpuRef.current?bloomRenderer.current:null,glNode=bloomCanvas.current;
   if(glr&&glNode){
    const rect=glNode.getBoundingClientRect(),dpr=Math.min(1.5,window.devicePixelRatio||1);
    const gw=Math.max(1,Math.round(rect.width*dpr)),gh=Math.max(1,Math.round(rect.height*dpr));
    if(glNode.width!==gw||glNode.height!==gh){glNode.width=gw;glNode.height=gh;}
    const sx=gw/SW,sy=gh/SH,{bars,marks:clickMarks}=bloomDataRef.current;
    glr.beginFrame(gw,gh);
    for(const b of bars)glr.addQuad(b.x*sx,b.y1*sy,2*sx,Math.max(1,b.y2-b.y1)*sy,document.documentElement.getAttribute('data-theme')==='matrix'?COL_WAVE_MATRIX:COL_WAVE,.38);
    for(const m of clickMarks){
     const mx=(SL+SPW*m/Math.max(1,n))*sx;
     glr.addLine(mx,ST*sy,mx,(ST+SPH)*sy,2.2*sx,COL_CLICK,.9);
     glr.addFlare(mx,(ST+SPH/2)*sy,14*sx,COL_CLICK,.75,.85,now*.0015);
    }
    if(playing){
     glr.addLine(hx*sx,ST*sy,hx*sx,(ST+SPH)*sy,2.5*sx,COL_HEAD,.95);
     glr.addFlare(hx*sx,(ST+SPH/2)*sy,18*sx,COL_HEAD,.85,.7,now*.002);
    }
    glr.endFrame(1.65,2);
   }
   frame=requestAnimationFrame(draw);
  };
  frame=requestAnimationFrame(draw);
  return()=>cancelAnimationFrame(frame);
 },[n,range.start]);
 const count=current?.marks.length??0,canApply=!!current&&count>0&&!busy&&!applying;
 const apply=()=>{
  if(!current||!canApply)return;
  setApplying(true);
  try{
   callbacks.current.onApply(current.channels.map((s,i)=>{const full=new Float32Array(doc.channels[i]??doc.channels[0]);full.set(s,range.start);return full;}),T('Pop/Clic','Pop/Click'));
  }catch(e){setError(String(e));setApplying(false);}
 };
 const status=en?(tooShort?'Selection too short: at least 4000 samples are needed, about 0.1 s.':tooLong?`Selection too long: ${MAX_SECONDS} s maximum. Select a shorter portion.`:!touched?'Choose a level or adjust the settings to start detection.':busy||!current?'Analyzing…':count===0?'No click found at this level. Choose a more sensitive level.':`${count} click${count>1?'s':''} found. Start playback to hear the repair.`):(tooShort?'Sélection trop courte : il faut au moins 4000 échantillons, soit environ 0,1 s.':tooLong?`Sélection trop longue : ${MAX_SECONDS} s au maximum. Sélectionnez une portion plus courte.`:!touched?'Choisissez un niveau ou ajustez les réglages pour lancer la détection.':busy||!current?'Analyse en cours…':count===0?'Aucun clic repéré à ce niveau. Choisissez un niveau plus sensible.':`${count} clic${count>1?'s':''} repéré${count>1?'s':''}. Lancez la lecture pour entendre la réparation.`);
 return <div className="zonyx-advanced-backdrop"><EffectPanel className="zonyx-advanced zonyx-legacy zonyx-denoiser" minWidth={640} minHeight={460} role="dialog" aria-modal="true" aria-labelledby="declick-title">
  <header><h2 id="declick-title">{T('Pop/Clic','Pop/Click')}</h2><button type="button" aria-label={T('Fermer','Close')} onClick={p.onClose}>×</button></header>
  <main><fieldset className="zonyx-effect-body" disabled={applying}><div className="zonyx-dn">
   <div className="zonyx-dn-scope-wrap">
    <svg className="zonyx-dn-scope" viewBox={`0 0 ${SW} ${SH}`} role="img" aria-label={T('Forme d’onde de la sélection, avec les clics repérés en rouge','Waveform of the selection, with detected clicks in red')}>
     <rect x={SL} y={ST} width={SPW} height={SPH} fill="var(--wave-bg)" stroke={isMatrix?'#00a82d':'#bd93f9'}/>
     <path d={peaks} fill="none" stroke={isMatrix?'#00c83a':'#bd93f9'} strokeWidth="1"/>
     <path d={marks} fill="none" stroke="#ff5555" strokeWidth="2"/>
     <path ref={headRef} fill="none" stroke="#39ff14" strokeWidth="2"/>
    </svg>
    {gpuActive && <canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true" />}
   </div>
   <div className="zonyx-dn-legend"><span className="source"><i/>{T('Sélection','Selection')}</span><span><i style={{background:'#ff5555'}}/>{T('Clic repéré','Click found')}</span></div>
   <div className="zonyx-mode" role="group" aria-label={T('Niveau de nettoyage','Cleaning level')}>{LEVELS.map(([nameFr,nameEn,value])=><button type="button" key={nameFr} title={`${fmt.format(value)} %`} aria-pressed={touched&&tolerance===value} onClick={()=>{setTouched(true);setTolerance(value);}}>{en?nameEn:nameFr}</button>)}</div>
   <div className="zonyx-dn-row">
    <div className="zonyx-dn-profile" data-ready={count>0}>
     <strong>{T('Nettoyage des clics','Click cleanup')}</strong>
     <span role="status">{status}</span>
     {touched&&tolerance<500&&<span>{T('Sous 500 %, gardez des sélections courtes : des sons secs peuvent être touchés.','Below 500 %, keep selections short: dry sounds may be affected.')}</span>}
    </div>
    <EffectParameter label={T('Tolérance','Tolerance')} value={tolerance} initial={5000} spec={{min:100,max:5000,step:49,fine:4.9,digits:0,logarithmic:true}} unit="%" onChange={v=>{setTouched(true);setTolerance(v);}}/>
    <EffectParameter label={T('Taille maximale','Maximum size')} value={maxMs} initial={1} spec={{min:1,max:20,step:1,fine:.1,digits:0}} unit="ms" onChange={v=>{setTouched(true);setMaxMs(v);}}/>
   </div>
   {error&&<p role="alert">{error}</p>}
  </div></fieldset></main>
  <footer><span role="status">{applying?T('Application…','Applying…'):''}</span><button type="button" onClick={p.onClose}>{T('Annuler','Cancel')}</button><button type="button" onClick={apply} disabled={!canApply}>{T('Appliquer','Apply')}</button></footer>
 </EffectPanel></div>;
}
