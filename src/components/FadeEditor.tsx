import React,{useEffect,useRef} from 'react';
import {audioEngine} from '../audio/engine';
import {addFadePoint,bendFadePoint,fadeGainIn,moveFadePoint,removeFadePoint,type FadeShape} from '../audio/fadeCurve.mjs';
import type {FadeDirection} from '../audio/types';
import {BloomSceneRenderer,cssColorToRgb01} from '../utils/webglBloom';
import {isWebGL2Available,useGpuMode} from '../utils/gpuMode';
import {useTheme} from '../utils/theme';
import { getThemePalette } from '../utils/themePalette';
import {useI18n} from '../i18n';
import {createTx} from '../i18n/uiStrings';
import './fadeEditor.css';
type Props={direction:FadeDirection|null;shape:FadeShape;onChange:(shape:FadeShape)=>void;start:number;length:number;channels?:Float32Array[]};
type Drag={index:number;pointer:number;cx:number;cy:number;sx:number;sy:number;fx:number;fy:number;axis:null|'x'|'y'};
const W=440,H=232,L=44,T=14,PW=360,PH=180,COLS=8,ROWS=4;
const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
const RGB_GREEN=cssColorToRgb01('#39ff14');
const RGB_CYAN=cssColorToRgb01('#8be9fd');
const RGB_LIME=cssColorToRgb01('#b8ff57');
const RGB_MINT=cssColorToRgb01('#baff9c');
const RGB_WHITE=cssColorToRgb01('#ffffff');
export function FadeEditor(p:Props){
 const {theme}=useTheme();
 const isMatrix=theme==='matrix';
 const {lang}=useI18n(),tr=createTx(lang);
 const svg=useRef<SVGSVGElement>(null),head=useRef<SVGLineElement>(null),drag=useRef<Drag|null>(null),latest=useRef(p);latest.current=p;
 const bloomCanvas=useRef<HTMLCanvasElement|null>(null),bloomRenderer=useRef<BloomSceneRenderer|null>(null);
 const [gpuEnabled]=useGpuMode();
 const gpuActive=gpuEnabled&&isWebGL2Available();
 const gpuRef=useRef(gpuActive);gpuRef.current=gpuActive;
 const out=p.direction==='out',active=p.direction!==null;
 const px=(x:number)=>L+PW*(out?1-x:x),py=(g:number)=>T+PH*(1-g);
 const metrics=()=>{const r=svg.current!.getBoundingClientRect();return {left:r.left,top:r.top,k:W/Math.max(1,r.width)};};
 const down=(e:React.PointerEvent<SVGSVGElement>)=>{
  if(!active||e.button!==0)return;
  e.preventDefault();
  const m=metrics(),fx=clamp(((e.clientX-m.left)*m.k-L)/PW,0,1),gy=clamp(1-((e.clientY-m.top)*m.k-T)/PH,0,1),sx=out?1-fx:fx,before=latest.current.shape,next=addFadePoint(before,sx,gy);
  if(next===before)return;
  let index=0;next.points.forEach((pt,i)=>{if(Math.abs(pt.x-sx)<Math.abs(next.points[index].x-sx))index=i;});
  const pt=next.points[index];
  latest.current.onChange(next);
  e.currentTarget.setPointerCapture(e.pointerId);
  drag.current={index,pointer:e.pointerId,cx:e.clientX,cy:e.clientY,sx:e.clientX,sy:e.clientY,fx:pt.x,fy:pt.y,axis:null};
 };
 const grab=(e:React.PointerEvent<SVGElement>,index:number,fx:number,fy:number)=>{
  e.stopPropagation();
  if(!active)return;
  if(e.button===2){e.preventDefault();latest.current.onChange(removeFadePoint(latest.current.shape,index));return;}
  if(e.button!==0)return;
  e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
  drag.current={index,pointer:e.pointerId,cx:e.clientX,cy:e.clientY,sx:e.clientX,sy:e.clientY,fx,fy,axis:null};
 };
 const move=(e:React.PointerEvent<SVGSVGElement>)=>{
  const d=drag.current;if(!d||e.pointerId!==d.pointer)return;
  if(e.buttons===0){drag.current=null;return;}
  const k=metrics().k;let mx=(e.clientX-d.cx)*k,my=(e.clientY-d.cy)*k;d.cx=e.clientX;d.cy=e.clientY;
  if(e.altKey){
   if(d.axis===null){const ax=Math.abs(e.clientX-d.sx),ay=Math.abs(e.clientY-d.sy);if(ax+ay>=4)d.axis=ax>=ay?'x':'y';}
   if(d.axis==='x')my=0;else if(d.axis==='y')mx=0;else{mx=0;my=0;}
  }else d.axis=null;
  const fine=e.shiftKey?.1:1,flip=latest.current.direction==='out'?-1:1;
  d.fx=clamp(d.fx+flip*mx*fine/PW,0,1);d.fy=clamp(d.fy-my*fine/PH,0,1);
  let x=d.fx,y=d.fy;if(e.ctrlKey){x=Math.round(x*COLS)/COLS;y=Math.round(y*ROWS)/ROWS;}
  latest.current.onChange(moveFadePoint(latest.current.shape,d.index,x,y));
 };
 const release=()=>{drag.current=null;};
 useEffect(()=>{
  const node=svg.current;if(!node)return;
  const wheel=(e:WheelEvent)=>{
   const target=e.target instanceof Element?e.target.closest('[data-fade-point]'):null,current=latest.current,amount=e.deltaY||e.deltaX;
   if(!target||current.direction===null||!amount)return;
   e.preventDefault();e.stopPropagation();
   const index=Number(target.getAttribute('data-fade-point')),step=e.shiftKey?.01:.05;
   current.onChange(bendFadePoint(current.shape,index,amount<0?step:-step));
  };
  node.addEventListener('wheel',wheel,{passive:false,capture:true});
  return()=>node.removeEventListener('wheel',wheel,true);
 },[]);
 useEffect(()=>{
  const node=bloomCanvas.current;
  if(!gpuActive||!node){
   bloomRenderer.current?.dispose();
   bloomRenderer.current=null;
   return;
  }
  try{
   bloomRenderer.current=new BloomSceneRenderer(node);
  }catch{
   bloomRenderer.current=null;
  }
  return()=>{
   bloomRenderer.current?.dispose();
   bloomRenderer.current=null;
  };
 },[gpuActive]);
 useEffect(()=>{
  let frame=0;
  const tick=(now:number)=>{
   const line=head.current;
   const {start,length,shape,direction}=latest.current,session=(audioEngine as typeof audioEngine&{effectPreviewSession?:{start:number;segmentLength:number}}).effectPreviewSession;
   const from=session?.start??start,size=session?.segmentLength??length,fraction=size>0?(audioEngine.getCurrentSample()-from)/size:-1;
   const playingHead=audioEngine.isPlaying&&fraction>=0&&fraction<=1;
   if(line){
    if(playingHead){const x=(L+fraction*PW).toFixed(1);line.setAttribute('x1',x);line.setAttribute('x2',x);line.style.visibility='visible';}else line.style.visibility='hidden';
   }
   const glr=gpuRef.current?bloomRenderer.current:null,glNode=bloomCanvas.current;
   if(glr&&glNode){
    const rect=glNode.getBoundingClientRect();
    const dpr=Math.min(1.5,window.devicePixelRatio||1);
    const gw=Math.max(1,Math.round(rect.width*dpr)),gh=Math.max(1,Math.round(rect.height*dpr));
    if(glNode.width!==gw||glNode.height!==gh){glNode.width=gw;glNode.height=gh;}
    const fPal=getThemePalette();
    const isFd=fPal.id==='foundry';
    const isMx=fPal.id==='matrix';
    const isDef=fPal.id==='default';
    const startCol=isFd?cssColorToRgb01('#ffd04a'):isDef||isMx?RGB_GREEN:cssColorToRgb01(fPal.primary);
    const endColor=isFd?cssColorToRgb01('#ff7b00'):isMx?RGB_LIME:isDef?RGB_CYAN:cssColorToRgb01(fPal.secondary);
    const basePolyCol=isFd?cssColorToRgb01('#ff8c24'):isDef||isMx?RGB_GREEN:cssColorToRgb01(fPal.primary);
    const flareCol=isFd?cssColorToRgb01('#ffd04a'):isDef||isMx?RGB_MINT:cssColorToRgb01(fPal.tertiary);
    const sx=gw/W,sy=gh/H,isOut=direction==='out',isAct=direction!==null;
    glr.beginFrame(gw,gh);
    if(isAct){
     const pts:Array<{x:number;y:number;color:[number,number,number]}>=[];
     for(let i=0;i<=120;i++){
      const u=i/120,g=fadeGainIn(shape,isOut?1-u:u);
      const t=u;
      const col:[number,number,number]=[
       startCol[0]+(endColor[0]-startCol[0])*t,
       startCol[1]+(endColor[1]-startCol[1])*t,
       startCol[2]+(endColor[2]-startCol[2])*t,
      ];
      pts.push({x:(L+PW*u)*sx,y:(T+PH*(1-g))*sy,color:col});
     }
     glr.addPolyline(pts,3.2*sx,basePolyCol,0.95);
     for(const pt of shape.points){
      const gx=(L+PW*(isOut?1-pt.x:pt.x))*sx,gy=(T+PH*(1-pt.y))*sy;
      glr.addFlare(gx,gy,15*sx,flareCol,0.92,0.8,now*0.0008);
     }
    }
    if(playingHead){
     const hx=(L+fraction*PW)*sx;
     const hg=fadeGainIn(shape,isOut?1-fraction:fraction);
     const hy=(T+PH*(1-hg))*sy;
     glr.addLine(hx,T*sy,hx,(T+PH)*sy,2.6*sx,RGB_WHITE,0.95);
     glr.addFlare(hx,hy,20*sx,RGB_WHITE,1.0,1.0,now*0.0012);
    }
    glr.endFrame(isAct?1.85:0.9,2);
   }
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
  return()=>cancelAnimationFrame(frame);
 },[]);
 const path=Array.from({length:181},(_,i)=>{const u=i/180;return `${i?'L':'M'}${(L+PW*u).toFixed(1)} ${py(fadeGainIn(p.shape,out?1-u:u)).toFixed(1)}`;}).join(' ');
 const wavePath=React.useMemo(()=>{
  const chs=p.channels;if(!chs?.length||!chs[0]?.length)return '';
  const ch0=chs[0],ch1=chs[1]??ch0,len=ch0.length,cols=360,mid=T+PH*0.5,half=PH*0.44;
  let d='';
  for(let i=0;i<cols;i++){
   const a=Math.floor((i*len)/cols),b=Math.max(a+1,Math.min(len,Math.floor(((i+1)*len)/cols)));
   let mn=1,mx=-1;
   const step=Math.max(1,Math.floor((b-a)/24));
   for(let k=a;k<b;k+=step){const v=0.5*(ch0[k]+ch1[k]);if(v<mn)mn=v;if(v>mx)mx=v;}
   if(mn>mx){mn=0;mx=0;}
   const g=active?fadeGainIn(p.shape,out?1-(i+0.5)/cols:(i+0.5)/cols):1;
   const y0=clamp(mid-mx*g*half,T+1,T+PH-1),y1=clamp(mid-mn*g*half,T+1,T+PH-1);
   const x=(L+i+0.5).toFixed(1);
   d+=`M${x} ${y0.toFixed(1)}V${Math.max(y0+0.8,y1).toFixed(1)}`;
  }
  return d;
 },[p.channels,p.shape,out,active]);
 const grid=Array.from({length:COLS-1},(_,i)=>`M${L+PW*(i+1)/COLS} ${T}V${T+PH}`).concat(Array.from({length:ROWS-1},(_,j)=>`M${L} ${T+PH*(j+1)/ROWS}H${L+PW}`)).join(' ');
 return <div className="zonyx-fade-wrap">
  <div className="zonyx-fade-stage">
   <svg ref={svg} className="zonyx-fade-editor" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={tr('Courbe de fondu : clic gauche pour créer ou déplacer une boule, clic droit pour l’effacer, molette pour arrondir','Fade curve: left click to create or move a point, right click to delete it, mouse wheel to round the curve')} style={{opacity:active?1:.45,cursor:active?'crosshair':'not-allowed'}} onPointerDown={down} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onContextMenu={e=>e.preventDefault()}>
    {(() => {
     const fdPal=getThemePalette();
     const isFd=fdPal.id==='foundry';
     return (
      <>
       {isFd && <defs><linearGradient id="zonyx-fade-foundry-grad" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stopColor="#ffd04a"/><stop offset="100%" stopColor="#ff7b00"/></linearGradient></defs>}
       <rect x={L} y={T} width={PW} height={PH} fill="var(--wave-bg)" stroke={isFd?'#525a69':fdPal.secondary}/>
       {wavePath&&<path d={wavePath} fill="none" stroke={isFd?'#ffb84d':fdPal.primary} strokeOpacity=".34" strokeWidth="1"/>}
       <path d={grid} fill="none" stroke={fdPal.gridMajor} strokeWidth="1"/>
       {[0,1,2,3,4].map(j=><text key={j} x={L-7} y={T+PH*j/ROWS+4} textAnchor="end">{100-j*25} %</text>)}
       <text x={L} y={T+PH+20}>{tr('Début','Start')}</text><text x={L+PW} y={T+PH+20} textAnchor="end">{tr('Fin','End')}</text>
       <path d={`${path} L${L+PW} ${T+PH} L${L} ${T+PH} Z`} fill={isFd?'rgba(255, 160, 48, 0.16)':`rgba(${fdPal.primaryRgb},0.14)`}/>
       <path d={path} fill="none" stroke={isFd?'url(#zonyx-fade-foundry-grad)':fdPal.primary} strokeWidth="2.8" strokeLinejoin="round"/>
       <line ref={head} x1={L} x2={L} y1={T} y2={T+PH} stroke={fdPal.textPrimary} strokeWidth="2.4" style={{visibility:'hidden',filter:`drop-shadow(0 0 4px ${fdPal.textPrimary})`}}/>
      </>
     );
    })()}
    {p.shape.points.map((pt,i)=><g key={`p${i}`} className="zonyx-fade-point-hit" data-fade-point={i} onPointerDown={e=>grab(e,i,pt.x,pt.y)}><circle cx={px(pt.x)} cy={py(pt.y)} r="17" fill="transparent"/><circle className="zonyx-fade-glow" cx={px(pt.x)} cy={py(pt.y)} r="12"/><circle className="zonyx-fade-point" cx={px(pt.x)} cy={py(pt.y)} r="6.5"/></g>)}
   </svg>
   {gpuActive&&<canvas ref={bloomCanvas} className="zonyx-scope-bloom" aria-hidden="true"/>}
  </div>
  <p className="zonyx-hint">{tr('Clic gauche : créer ou déplacer une boule · Clic droit sur une boule : l’effacer · Molette sur une boule : arrondir la courbe · Maj : précision · Ctrl : grille · Alt : un seul axe','Left click: create or move a point · Right click on a point: delete it · Wheel on a point: round the curve · Shift: precision · Ctrl: grid · Alt: single axis')}</p>
 </div>;
}
