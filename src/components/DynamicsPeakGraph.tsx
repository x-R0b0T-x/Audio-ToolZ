import React,{useEffect,useRef} from 'react';
import { tx } from '../i18n/uiStrings';
import {audioEngine} from '../audio/engine';
import {compressorTransferDb, type Dynamics, type Trace} from '../audio/advancedDsp';
import type {DynamicsWorkletPacket} from '../audio/advancedWorklet';
import {PeakTrail} from '../utils/peakTrail';
import {signedDb} from '../utils/presentationFormat';
import {roundTo} from './useFineSlider';
import { BloomSceneRenderer, cssColorToRgb01 } from '../utils/webglBloom';
import { isWebGL2Available, useGpuMode } from '../utils/gpuMode';
import { createVisualLoop, readVisualQualityMode, resolveVisualQualityBudget } from '../utils/visualQuality';
import { useI18n } from '../i18n';
import { getThemePalette } from '../utils/themePalette';
export interface DynamicsLiveMeterRefs {
  inVal: HTMLElement | null;
  inBar: HTMLDivElement | null;
  outVal: HTMLElement | null;
  outBar: HTMLDivElement | null;
  grVal: HTMLElement | null;
  grBar: HTMLDivElement | null;
}
type Props={original:Float32Array[];output:Float32Array[]|null;offset:number;rate:number;params:Dynamics;trace:Trace|null;scroll:number;liveQueueRef?:React.MutableRefObject<DynamicsWorkletPacket[]>;meterRefs?:React.MutableRefObject<DynamicsLiveMeterRefs>;onParamsChange?:(patch:Partial<Dynamics>)=>void};
type Session={start:number;segmentLength:number;originalLoop:boolean;previewChannels:Float32Array[]};
type LineKey='threshold'|'ceiling'|'input';
const MIN_DB=-18,MAX_DB=12,LIMITS:Record<LineKey,[number,number]>={threshold:[-18,0],ceiling:[-18,12],input:[-18,12]};
const plot=(w:number,h:number)=>({left:50,top:60,width:Math.max(1,w-62),height:Math.max(1,h-84)});
const C_OUT=cssColorToRgb01('#c985ff'),C_OUT_HOT=cssColorToRgb01('#ff9e44'),C_RED=cssColorToRgb01('#85eaff'),C_IN=cssColorToRgb01('#f5f5f5'),C_GAIN=cssColorToRgb01('#ffb45e'),C_CEIL=cssColorToRgb01('#39ff14'),C_THRESH=cssColorToRgb01('#66aaff');
const CM_OUT=cssColorToRgb01('#00ff41'),CM_OUT_HOT=cssColorToRgb01('#d4ff00'),CM_RED=cssColorToRgb01('#7dffa0'),CM_GAIN=cssColorToRgb01('#b8ff57'),CM_CEIL=cssColorToRgb01('#00ff41'),CM_THRESH=cssColorToRgb01('#00d68f');
export function DynamicsPeakGraph(props:Props){
 const {lang}=useI18n(),langRef=useRef(lang);langRef.current=lang;
 const canvas=useRef<HTMLCanvasElement>(null),bloomCanvas=useRef<HTMLCanvasElement>(null),bloomRenderer=useRef<BloomSceneRenderer|null>(null),latest=useRef(props);latest.current=props;
 const drag=useRef<{key:LineKey;y:number;acc:number}|null>(null);
 const [gpuEnabled]=useGpuMode();
 const gpuActive=gpuEnabled&&isWebGL2Available();
 const gpuRef=useRef(gpuActive);gpuRef.current=gpuActive;
 const pick=(e:React.PointerEvent<HTMLElement>):LineKey|null=>{
  const node=canvas.current;if(!node)return null;
  const r=node.getBoundingClientRect(),p=latest.current,g=plot(r.width,r.height),x=e.clientX-r.left,y=e.clientY-r.top;
  if(x<g.left||x>g.left+g.width)return null;
  const at=(db:number)=>g.top+(MAX_DB-Math.max(MIN_DB,Math.min(MAX_DB,db)))/(MAX_DB-MIN_DB)*g.height;
  const lines:Array<[LineKey,number]>=[];
  if(p.params.mode==='compressor')lines.push(['threshold',p.params.threshold]);
  lines.push(['ceiling',p.params.ceiling],['input',p.params.input]);
  let best:{key:LineKey;d:number}|null=null;
  for(const [key,value] of lines){if(value<MIN_DB||value>MAX_DB)continue;const d=Math.abs(at(value)-y);if(d<=7&&(!best||d<best.d))best={key,d};}
  return best?best.key:null;
 };
 const end=()=>{drag.current=null;};
 useEffect(()=>{
  const node=bloomCanvas.current;
  if(!gpuActive||!node){bloomRenderer.current?.dispose();bloomRenderer.current=null;return;}
  try{bloomRenderer.current=new BloomSceneRenderer(node);}catch{bloomRenderer.current=null;}
  return()=>{bloomRenderer.current?.dispose();bloomRenderer.current=null;};
 },[gpuActive]);
 useEffect(()=>{
  const history=new PeakTrail();let last:number|null=null,previousSource:Float32Array[]|null=null,lastLiveMs=0,lastHudMs=0,maxGrDb=0,wasPlaying=false;
  const db=(peak:number)=>20*Math.log10(Math.max(1e-9,peak));
  const budget=resolveVisualQualityBudget(readVisualQualityMode(),{gpuCapable:gpuRef.current});
  const outPts:Array<{x:number;y:number;color:[number,number,number];alpha:number}>=[];
  const inPts:Array<{x:number;y:number}>=[];
  const redPts:Array<{x:number;y:number}>=[];
  const curveSteps=120;
  const curvePtsX=new Float32Array(curveSteps+1);
  const curvePtsY=new Float32Array(curveSteps+1);
  const draw=(now:number)=>{
   const p=latest.current,node=canvas.current,ctx=node?.getContext('2d');
   if(node&&ctx){
    if(previousSource!==p.original){history.clear();last=null;previousSource=p.original;}
    const session=(audioEngine as typeof audioEngine&{effectPreviewSession?:Session}).effectPreviewSession;
    const pos=Math.floor(audioEngine.getCurrentSample()),playing=audioEngine.isPlaying;
    const queue=p.liveQueueRef?.current;
    if(playing){
     if(!wasPlaying)maxGrDb=0;
     wasPlaying=true;
     if(queue&&queue.length>0){
      for(let i=0;i<queue.length;i++){
       history.push(queue[i]);
       if(queue[i].reduction>maxGrDb)maxGrDb=queue[i].reduction;
      }
      queue.length=0;
      lastLiveMs=now;
     }else if(now-lastLiveMs>300){
      const output=session?.previewChannels??p.output,offset=session?0:p.offset;
      const append=(start:number,count:number,direction=1)=>history.append(p.original,output,start,Math.min(count,Math.ceil(p.rate*.25)),p.rate,offset,p.trace?.reduction,p.trace?.hop??256,p.offset,direction);
      if(last===null)append(Math.max(0,pos-Math.ceil(p.rate/60)),Math.min(pos,Math.ceil(p.rate/60)));
      else if(pos>=last&&pos-last<=p.rate*.25)append(last,pos-last);
      else if(pos<last&&session?.originalLoop&&last>=session.start&&last<session.start+session.segmentLength&&pos>=session.start){append(last,session.start+session.segmentLength-last);append(session.start,pos-session.start);}
      else if(pos<last&&last-pos<=p.rate*.25)append(last,last-pos,-1);
      else history.clear();
     }
     last=pos;
    }else{
     wasPlaying=false;
     if(queue&&queue.length>0)queue.length=0;
     last=null;
    }
    const r=node.getBoundingClientRect(),dpr=Math.min(budget.dprCap,window.devicePixelRatio||1);
    if(node.width!==Math.round(r.width*dpr)||node.height!==Math.round(r.height*dpr)){node.width=Math.round(r.width*dpr);node.height=Math.round(r.height*dpr);}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,r.width,r.height);
    const left=50,top=60,width=Math.max(1,r.width-left-12),height=Math.max(1,r.height-top-24),minimum=-18,maximum=12,span=6/2**p.scroll;
    const y=(value:number)=>top+(maximum-Math.max(minimum,Math.min(maximum,value)))/(maximum-minimum)*height;
    ctx.font='11px system-ui';ctx.textBaseline='alphabetic';
    for(let value=minimum;value<=maximum;value+=3){ctx.fillStyle='#fff';ctx.fillText(signedDb(value,0),5,y(value)+4);ctx.fillStyle='#ffffff18';ctx.fillRect(left,y(value),width,1);}
    const rows=history.read(span),seconds=rows.reduce((sum,row)=>sum+row.seconds,0),recent=rows[rows.length-1];
    const isMatrix=document.documentElement.getAttribute('data-theme')==='matrix';
    const isFr=langRef.current==='fr';
    const pal=getThemePalette();
    const outHex=pal.primary,outFillHex=`rgba(${pal.primaryRgb},0.16)`,redHex=pal.tertiary,gainHex=pal.secondary,ceilHex=pal.primary,threshHex=pal.secondary;
    const cOut=isMatrix?CM_OUT:C_OUT,cHot=isMatrix?CM_OUT_HOT:C_OUT_HOT,cRed=isMatrix?CM_RED:C_RED,cGain=isMatrix?CM_GAIN:C_GAIN,cCeil=isMatrix?CM_CEIL:C_CEIL,cThresh=isMatrix?CM_THRESH:C_THRESH;
    ctx.save();ctx.beginPath();ctx.rect(left,top,width,height);ctx.clip();
    const curve=(key:'input'|'output'|'reduction',color:string,fill=false)=>{
     let time=-seconds;ctx.beginPath();
     rows.forEach((row,index)=>{time+=row.seconds;const x=left+width*(1+time/span),value=key==='reduction'?-row[key]:db(row[key]);if(index===0)ctx.moveTo(x,y(value));else ctx.lineTo(x,y(value));});
     ctx.strokeStyle=color;ctx.lineWidth=key==='output'?1.8:1.2;ctx.stroke();
     if(fill&&rows.length){ctx.lineTo(left+width,y(minimum));ctx.lineTo(left+width*(1-seconds/span),y(minimum));ctx.closePath();ctx.fillStyle=outFillHex;ctx.fill();}
    };
    curve('output',outHex,true);curve('input','#f5f5f5');curve('reduction',redHex);
    const line=(value:number,color:string,dashed=false)=>{if(value<minimum||value>maximum)return;ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.setLineDash(dashed?[5,4]:[]);ctx.beginPath();ctx.moveTo(left,y(value));ctx.lineTo(left+width,y(value));ctx.stroke();ctx.setLineDash([]);};
    line(p.params.input,gainHex);line(p.params.ceiling,ceilHex);
    if(p.params.mode==='compressor'){
     // Ligne horizontale continue Threshold (style Fruity Limiter)
     line(p.params.threshold,threshHex,false);

     // Courbe de transfert réelle superposée depuis le coin bas-gauche dans le même repère vertical dB
     const curveSpanW=Math.min(width*0.44,height*1.15);
     const cMinDb=minimum,cMaxDb=maximum;
     for(let i=0;i<=curveSteps;i++){
      const frac=i/curveSteps;
      const inDb=cMinDb+frac*(cMaxDb-cMinDb);
      const outDb=compressorTransferDb(inDb,{...p.params,makeup:0,ceiling:cMaxDb});
      curvePtsX[i]=left+frac*curveSpanW;
      curvePtsY[i]=y(outDb);
     }
     // Diagonale de référence 1:1 discrète
     ctx.strokeStyle='rgba(255,255,255,0.22)';
     ctx.lineWidth=1;
     ctx.setLineDash([4,4]);
     ctx.beginPath();
     ctx.moveTo(left,y(cMinDb));
     ctx.lineTo(left+curveSpanW,y(cMaxDb));
     ctx.stroke();
     ctx.setLineDash([]);

     // Zone Soft Knee translucide autour du seuil
     if(p.params.knee>0.1){
      const k0=Math.max(cMinDb,p.params.threshold-p.params.input-p.params.knee*0.5);
      const k1=Math.min(cMaxDb,p.params.threshold-p.params.input+p.params.knee*0.5);
      if(k1>k0){
       const x0=left+((k0-cMinDb)/(cMaxDb-cMinDb))*curveSpanW;
       const x1=left+((k1-cMinDb)/(cMaxDb-cMinDb))*curveSpanW;
       ctx.fillStyle=isMatrix?'rgba(0,255,65,0.12)':'rgba(102,170,255,0.14)';
       ctx.fillRect(x0,top,Math.max(1,x1-x0),height);
      }
     }

     // Courbe oblique + coude Hard/Soft Knee avec fondu élégant à l'extrémité (style Fruity Limiter)
     const curveGrad=ctx.createLinearGradient(left,y(cMinDb),left+curveSpanW,y(cMaxDb));
     curveGrad.addColorStop(0,isMatrix?'rgba(125,255,160,0.92)':'rgba(133,234,255,0.95)');
     curveGrad.addColorStop(0.72,threshHex);
     curveGrad.addColorStop(1,'rgba(102,170,255,0.12)');

     // Halo doux
     ctx.strokeStyle=isMatrix?'rgba(0,255,65,0.28)':'rgba(102,170,255,0.32)';
     ctx.lineWidth=5;
     ctx.lineJoin=p.params.knee<=0.05?'miter':'round';
     ctx.beginPath();
     for(let i=0;i<=curveSteps;i++){
      if(i===0)ctx.moveTo(curvePtsX[i],curvePtsY[i]);
      else ctx.lineTo(curvePtsX[i],curvePtsY[i]);
     }
     ctx.stroke();

     // Trait principal lumineux
     ctx.strokeStyle=curveGrad;
     ctx.lineWidth=2.1;
     ctx.stroke();

     // Bille temps réel (vraies valeurs Input/Output du Worklet, non forcées sur la courbe statique)
     if(playing&&recent&&recent.input>0){
      const realInDb=db(recent.input);
      const realOutDb=db(recent.output);
      if(realInDb>=cMinDb-2){
       const bx=left+Math.max(0,Math.min(1,(realInDb-cMinDb)/(cMaxDb-cMinDb)))*curveSpanW;
       const by=y(realOutDb);
       ctx.fillStyle='#ffffff';
       ctx.strokeStyle=threshHex;
       ctx.lineWidth=2;
       ctx.beginPath();
       ctx.arc(bx,by,4,0,Math.PI*2);
       ctx.fill();
       ctx.stroke();
      }
     }
    }
    ctx.restore();
    const peakText=(value:number|undefined)=>value&&value>0?signedDb(db(value),1):'−∞';
    if(p.meterRefs&&now-lastHudMs>50){
     lastHudMs=now;
     const mr=p.meterRefs.current;
     const inDb=recent&&recent.input>0?db(recent.input):-90;
     const outDb=recent&&recent.output>0?db(recent.output):-90;
     const grDb=recent?Math.max(0,recent.reduction):0;
     if(mr.inVal)mr.inVal.textContent=`${peakText(recent?.input)} dBFS`;
     if(mr.outVal)mr.outVal.textContent=`${peakText(recent?.output)} dBFS`;
     if(mr.grVal)mr.grVal.textContent=`${signedDb(-grDb,1)} dB`;
     const pct=(v:number)=>Math.max(0,Math.min(100,((v+48)/48)*100));
     if(mr.inBar)mr.inBar.style.width=`${pct(inDb).toFixed(1)}%`;
     if(mr.outBar)mr.outBar.style.width=`${pct(outDb).toFixed(1)}%`;
     if(mr.grBar)mr.grBar.style.width=`${Math.max(0,Math.min(100,(grDb/18)*100)).toFixed(1)}%`;
    }
    ctx.fillStyle='#f5f5f5';ctx.fillText(`${isFr?'Entrée':'Input'} ${peakText(recent?.input)} dBFS`,left,13);
    ctx.fillStyle=outHex;ctx.fillText(`${isFr?'Sortie':'Output'} ${peakText(recent?.output)} dBFS`,left+width*.42,13);
    ctx.fillStyle=redHex;ctx.fillText(`${isFr?'Réduction':'Reduction'} ${signedDb(-(recent?.reduction??0),1)} dB (Max ${signedDb(-maxGrDb,1)} dB)`,left,29);
    ctx.fillStyle=ceilHex;ctx.textAlign='right';ctx.fillText(`${isFr?'Plafond':'Ceiling'} ${signedDb(p.params.ceiling,1)} dBFS`,left+width,29);ctx.textAlign='left';
    ctx.fillStyle=gainHex;ctx.fillText(`Gain ${signedDb(p.params.input,1)} dB`,left,46);
    if(p.params.mode==='compressor'){ctx.fillStyle=threshHex;ctx.textAlign='right';ctx.fillText(`${isFr?'Seuil':'Threshold'} ${signedDb(p.params.threshold,1)} dBFS · ${p.params.ratio.toFixed(1)}:1 · ${p.params.knee<=0.05?'Hard':`Soft ${p.params.knee.toFixed(1)} dB`}`,left+width,46);ctx.textAlign='left';}
    ctx.fillStyle='#fff';ctx.fillText(`−${span.toFixed(2)} s`,left,r.height-5);ctx.textAlign='right';ctx.fillText('0 s',left+width,r.height-5);ctx.textAlign='left';

    const glNode=bloomCanvas.current,glr=bloomRenderer.current;
    if(gpuRef.current&&glNode&&glr){
     const gDpr=Math.min(1.5,dpr),gw=Math.max(1,Math.round(r.width*gDpr)),gh=Math.max(1,Math.round(r.height*gDpr));
     if(glNode.width!==gw||glNode.height!==gh){glNode.width=gw;glNode.height=gh;}
     glr.beginFrame(gw,gh);
     if(rows.length>=2){
      outPts.length=0;inPts.length=0;redPts.length=0;
      let t=-seconds;
      for(const row of rows){
       t+=row.seconds;
       const x=(left+width*(1+t/span))*gDpr,dbOut=db(row.output),hot=Math.max(0,Math.min(1,(dbOut+6)/12));
       outPts.push({x,y:y(dbOut)*gDpr,color:[cOut[0]+(cHot[0]-cOut[0])*hot,cOut[1]+(cHot[1]-cOut[1])*hot,cOut[2]+(cHot[2]-cOut[2])*hot],alpha:.85});
       inPts.push({x,y:y(db(row.input))*gDpr});
       redPts.push({x,y:y(-row.reduction)*gDpr});
      }
      glr.addPolyline(outPts,3*gDpr,cOut,.9);
      glr.addPolyline(inPts,1.6*gDpr,C_IN,.45);
      glr.addPolyline(redPts,2.4*gDpr,cRed,.9);
     }
     if(p.params.input>=minimum&&p.params.input<=maximum)glr.addLine(left*gDpr,y(p.params.input)*gDpr,(left+width)*gDpr,y(p.params.input)*gDpr,2.2*gDpr,cGain,.88);
     if(p.params.ceiling>=minimum&&p.params.ceiling<=maximum)glr.addLine(left*gDpr,y(p.params.ceiling)*gDpr,(left+width)*gDpr,y(p.params.ceiling)*gDpr,2.4*gDpr,cCeil,.95);
     if(p.params.mode==='compressor'&&p.params.threshold>=minimum&&p.params.threshold<=maximum)glr.addLine(left*gDpr,y(p.params.threshold)*gDpr,(left+width)*gDpr,y(p.params.threshold)*gDpr,2.2*gDpr,cThresh,.88);
     glr.endFrame(1.65,2);
    }
   }
  };
  const loop=createVisualLoop({targetFps:budget.targetFps,onDraw:(now)=>draw(now)});
  loop.start();return()=>loop.stop();
 },[]);
 return <div className="zonyx-graph-block"><div className="zonyx-graph detailed" style={{touchAction:'none'}}
  onPointerDown={e=>{if(e.button!==0||!latest.current.onParamsChange)return;const key=pick(e);if(!key)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current={key,y:e.clientY,acc:latest.current.params[key]};}}
  onPointerMove={e=>{
   const d=drag.current;
   if(!d){e.currentTarget.style.cursor=latest.current.onParamsChange&&pick(e)?'ns-resize':'';return;}
   const r=canvas.current?.getBoundingClientRect();if(!r)return;
   const g=plot(r.width,r.height),[lo,hi]=LIMITS[d.key];
   d.acc=Math.max(lo,Math.min(hi,d.acc+(d.y-e.clientY)*(MAX_DB-MIN_DB)/g.height*(e.shiftKey?.1:1)));d.y=e.clientY;
   const value=e.ctrlKey?Math.max(lo,Math.min(hi,Math.round(d.acc/3)*3)):roundTo(d.acc,e.shiftKey?.1:.5);
   latest.current.onParamsChange?.({[d.key]:value} as Partial<Dynamics>);
  }}
  onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}><canvas ref={canvas} role="img" aria-label={tx("Crêtes d’entrée et de sortie, réduction de gain, seuil et plafond en temps réel", "Real-time input and output peaks, gain reduction, threshold and ceiling", lang)}/>{gpuActive&&<canvas ref={bloomCanvas} aria-hidden="true" style={{pointerEvents:'none'}}/>}</div></div>;
}
