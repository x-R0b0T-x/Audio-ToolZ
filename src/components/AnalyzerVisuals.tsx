import React from 'react';
import type {VisualAnalyzerMode} from '../audio/types';
import {audioEngine} from '../audio/engine';
import {useI18n,getLang} from '../i18n';
import './analyzerVisuals.css';
export const analyzerModes:ReadonlyArray<readonly [VisualAnalyzerMode,string]>=[['colored-waveform','Waveforme colorée'],['oscilloscope','Oscilloscope'],['spectrum','Spectre'],['vectorscope','Vectorscope stéréo'],['spectrogram','Spectrogramme'],['vu-meter','Vumètre à aiguille']];
export const analyzerModesEn:ReadonlyArray<readonly [VisualAnalyzerMode,string]>=[['colored-waveform','Colored waveform'],['oscilloscope','Oscilloscope'],['spectrum','Spectrum'],['vectorscope','Stereo vectorscope'],['spectrogram','Spectrogram'],['vu-meter','Analog VU meter']];
export function AnalyzerSelect({mode,onChange}:{mode:VisualAnalyzerMode;onChange:(mode:VisualAnalyzerMode)=>void}){
  const {lang}=useI18n(),modes=lang==='en'?analyzerModesEn:analyzerModes;
  return <select data-zonyx-control="visual-mode" aria-label={lang==='en'?'Audio visualization':'Visualisation audio'} className="zonyx-analyzer-select" value={mode} onDoubleClick={()=>onChange('colored-waveform')} onChange={event=>{const selected=analyzerModes.find(([id])=>id===event.target.value);if(selected)onChange(selected[0]);}}>{modes.map(([id,label],index)=><option key={id} value={id}>{index+1}. {label}</option>)}</select>;
}
export function rmsDb(samples:Float32Array):number{
  if(!samples.length)return -60;
  let sum=0;for(const sample of samples)sum+=Number.isFinite(sample)?sample*sample:0;
  return Math.max(-60,Math.min(0,20*Math.log10(Math.max(1e-6,Math.sqrt(sum/samples.length)))));
}
export function smoothNeedle(previous:number,target:number,elapsed:number):number{
  const amount=1-Math.exp(-Math.max(0,Math.min(100,elapsed))/300);
  return previous+(target-previous)*amount;
}
const STOPS:Array<[number,[number,number,number]]>=[[0,[42,6,22]],[.2,[178,16,48]],[.42,[255,68,0]],[.65,[255,148,0]],[.85,[255,220,0]],[1,[255,244,150]]];
const PALETTE=Array.from({length:256},(_,i)=>{const level=i/255;let k=1;while(k<STOPS.length-1&&level>STOPS[k][0])k++;const [a,ca]=STOPS[k-1],[b,cb]=STOPS[k],t=Math.max(0,Math.min(1,(level-a)/(b-a))),c=ca.map((v,j)=>Math.round(v+(cb[j]-v)*t));return `rgb(${c[0]},${c[1]},${c[2]})`;});
type State={time:number;column:number;needles:number[];history:HTMLCanvasElement;panes?:HTMLCanvasElement[]};
const states=new WeakMap<HTMLCanvasElement,State>();
export function drawExtraAnalyzer(ctx:CanvasRenderingContext2D,w:number,h:number,mode:VisualAnalyzerMode,running:boolean):boolean{
  if(!['vectorscope','spectrogram','vu-meter'].includes(mode))return false;
  const en=getLang()==='en';
  const now=performance.now();
  let state=states.get(ctx.canvas);
  if(!state){state={time:now-16,column:-Infinity,needles:[0,0],history:document.createElement('canvas')};states.set(ctx.canvas,state);}
  const elapsed=now-state.time;state.time=now;
  const stereo=audioEngine.readStereoWaveformSnapshots();
  ctx.save();ctx.lineWidth=1;ctx.font='9px system-ui';
  if(mode==='vectorscope'){
    const cx=w/2,cy=h/2,r=Math.max(1,h/2-12);
    ctx.strokeStyle='#ff6a0066';ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.moveTo(cx-r,cy);ctx.lineTo(cx+r,cy);ctx.moveTo(cx,cy-r);ctx.lineTo(cx,cy+r);ctx.stroke();
    ctx.fillStyle='#fff';ctx.fillText(en?'L':'G',cx-r-12,cy+3);ctx.fillText(en?'R':'D',cx+r+5,cy+3);ctx.fillText('M',cx-3,cy-r-3);
    if(running){
      ctx.beginPath();
      const n=Math.min(stereo.left.length,stereo.right.length),step=Math.max(1,Math.floor(n/512));
      for(let i=0;i<n;i+=step){const l=stereo.left[i]||0,rr=stereo.right[i]||0,x=cx+(l-rr)*r/2,y=cy-(l+rr)*r/2;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
      ctx.strokeStyle='#ff7b00';ctx.lineWidth=1.15;ctx.stroke();ctx.lineWidth=1;
    }
  }else if(mode==='spectrogram'){
    const gap=4,paneW=Math.max(1,Math.floor((w-gap)/2)),height=Math.max(1,Math.round(h));
    if(!state.panes)state.panes=[document.createElement('canvas'),document.createElement('canvas')];
    const panes=state.panes;
    for(const pane of panes)if(pane.width!==paneW||pane.height!==height){pane.width=paneW;pane.height=height;}
    if(running&&now-state.column>=40){
      state.column=now;
      const spectrum=audioEngine.readStereoSpectrumSnapshots(),sides=[spectrum.left,spectrum.right];
      panes.forEach((history,side)=>{
        const paint=history.getContext('2d');if(!paint)return;
        paint.drawImage(history,-1,0);paint.fillStyle='#080a14';paint.fillRect(paneW-1,0,1,height);
        const bins=sides[side],n=bins.length;
        for(let y=0;y<height;y++){
          const bin=Math.min(n-1,Math.max(0,Math.floor(Math.pow(Math.max(2,n),1-y/height))-1));
          const level=n?(bins[bin]||0)/255:0;
          if(level<.02)continue;
          paint.fillStyle=PALETTE[Math.max(0,Math.min(255,Math.round(level*255)))];paint.fillRect(paneW-1,y,1,1);
        }
      });
    }
    ctx.drawImage(panes[0],0,0,paneW,h);ctx.drawImage(panes[1],paneW+gap,0,paneW,h);
    ctx.fillStyle='#fff';ctx.fillText(en?'Left · Frequency ↑':'Gauche · Fréquences ↑',6,12);ctx.fillText(en?'Right · Frequency ↑':'Droite · Fréquences ↑',paneW+gap+6,12);
  }else{
    const channels=[stereo.left,stereo.right],colors=['#ff7b00','#ff1e56'];
    for(let side=0;side<2;side++){
      const pane=w/2,cx=pane*(side+.5),cy=h-9,r=Math.max(1,Math.min(pane*.42,h*.78));
      const target=running?Math.max(0,(rmsDb(channels[side])+48)/48):0;
      state.needles[side]=smoothNeedle(state.needles[side],target,elapsed);
      ctx.strokeStyle=colors[side]+'99';ctx.beginPath();ctx.arc(cx,cy,r,-5*Math.PI/6,-Math.PI/6);ctx.stroke();
      for(let tick=0;tick<=4;tick++){
        const angle=(-150+30*tick)*Math.PI/180;
        ctx.strokeStyle='#ffffffaa';ctx.beginPath();ctx.moveTo(cx+Math.cos(angle)*(r-5),cy+Math.sin(angle)*(r-5));ctx.lineTo(cx+Math.cos(angle)*r,cy+Math.sin(angle)*r);ctx.stroke();
        ctx.fillStyle='#fff';ctx.fillText(String(-48+12*tick),cx+Math.cos(angle)*(r-15)-6,cy+Math.sin(angle)*(r-15));
      }
      const angle=(-150+120*state.needles[side])*Math.PI/180;
      ctx.strokeStyle=colors[side];ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.cos(angle)*(r-3),cy+Math.sin(angle)*(r-3));ctx.stroke();ctx.lineWidth=1;
      ctx.fillStyle='#fff';ctx.fillText(`${side===0?(en?'L':'G'):(en?'R':'D')} · RMS dBFS`,cx-32,14);
    }
  }
  ctx.restore();return true;
}
