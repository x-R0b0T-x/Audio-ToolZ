import {useEffect} from 'react';
import type {AudioDocument} from '../audio/types';
import {audioEngine} from '../audio/engine';
import {kickPulseAt,smoothPulse} from './workspaceMath.mjs';
import {robotBeatPulse} from './finalUiMath.mjs';
import {getLang} from '../i18n';
import {tx} from '../i18n/uiStrings';
import {installSpaceTransport} from './spaceTransport.mjs';
import {getThemePalette} from './themePalette';
type RobotTempo={bpm:number;origin:number;rate:number;targets?:number[];targetBeats?:number[]};
let headerTempo:RobotTempo|null=null;
export function readHeaderTempo():RobotTempo|null{return headerTempo;}
const robotTempoCache=new WeakMap<Float32Array[],RobotTempo>();
const buildTargetBeats=(targets:number[],bpm:number,rate:number):number[]|undefined=>{
 if(targets.length<2||!(bpm>0)||!(rate>0))return undefined;
 const period=(rate*60)/bpm;
 const out=new Array<number>(targets.length);
 out[0]=0;
 for(let i=1;i<targets.length;i++){
  const delta=Math.max(1,Math.round((targets[i]-targets[i-1])/period));
  out[i]=out[i-1]+delta;
 }
 return out;
};
export function useBeatSync(doc:AudioDocument|null){
 useEffect(()=>{
  const rate=doc?.sampleRate??44100,bpm=doc?.bpmInfo?.bpm??0;
  const kicks=doc?.bpmInfo?.kickSamples??[],beats=doc?.bpmInfo?.beatSamples??[];
  const targets=kicks.length?kicks:beats;
  const cached=doc?robotTempoCache.get(doc.channels):undefined;
  let robotTempo:RobotTempo|null=Number.isFinite(bpm)&&bpm>0?{bpm,origin:targets[0]??beats[0]??0,rate,targets:targets.length>=2?targets:undefined,targetBeats:buildTargetBeats(targets,bpm,rate)}:cached?.rate===rate?cached:null;
  headerTempo=robotTempo;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,last=0,level=0,image:HTMLImageElement|null=null,snap:HTMLElement|null=null;
  let kickColorStep=0,wasKickHigh=false,liveSubSmooth=0,liveRmsSmooth=0;
  let worker:Worker|null=null,attempted=false,disposed=false,tempoError='';
  const stopDetection=()=>{worker?.terminate();worker=null;};
  const resetImage=()=>{image?.style.removeProperty('animation');image?.style.removeProperty('transform');};
  const resetSnap=()=>{
   if(!snap)return;
   snap.style.removeProperty('--zonyx-kick-pulse');
   snap.style.removeProperty('--zonyx-kick-color');
   snap.style.removeProperty('--zonyx-kick-glow');
   snap.style.removeProperty('box-shadow');
  };
  const detectRobotTempo=()=>{
   if(!doc||!doc.channels[0]?.length||worker||attempted||robotTempo)return;
   attempted=true;tempoError='';
   try{
    const current=new Worker(new URL('../audio/aboutTempo.worker.ts',import.meta.url),{type:'module'});worker=current;
    current.onmessage=(event:MessageEvent<{bpm?:number;origin?:number;error?:string}>)=>{
     if(disposed||worker!==current)return;
     const value=event.data.bpm,origin=event.data.origin;
     if(typeof value==='number'&&Number.isFinite(value)&&value>0&&typeof origin==='number'&&Number.isFinite(origin)){
      robotTempo={bpm:value,origin,rate};headerTempo=robotTempo;robotTempoCache.set(doc.channels,robotTempo);
     }else tempoError=event.data.error??tx('Tempo non détecté : synchronisation indisponible.','Tempo not detected: sync unavailable.',getLang());
     stopDetection();
    };
    current.onerror=()=>{if(disposed||worker!==current)return;tempoError=tx('Échec de la détection du tempo.','Tempo detection failed.',getLang());stopDetection();};
    current.postMessage({channels:doc.channels,sampleRate:rate});
   }catch{tempoError=tx('Détection du tempo indisponible.','Tempo detection unavailable.',getLang());stopDetection();}
  };
  const tick=(now:number)=>{
   const elapsed=last?(now-last)/1000:1/60;last=now;
   const next=document.querySelector<HTMLImageElement>('.zonyx-about-robot>img');
   if(next!==image){resetImage();image=next;if(!image){stopDetection();attempted=false;tempoError='';}}
   if(image||(audioEngine.isPlaying&&!reduced.matches))detectRobotTempo();
   const target=document.querySelector<HTMLElement>('[data-testid="snap-kicks-toggle"]');if(target!==snap){resetSnap();snap=target;}
   const playing=audioEngine.isPlaying,sample=playing?audioEngine.getAudibleSample():0;
   let hasRealKick=false;
   let desired=0;
   if(playing&&!reduced.matches){
    const specLive=audioEngine.readSpectrumSnapshot();
    const mLive=audioEngine.readLiveMeters();
    const rmsLive=(mLive.leftRms+mLive.rightRms)*0.5;
    const subLive=Math.max(specLive[1]??0,specLive[2]??0,specLive[3]??0)/255;
    liveSubSmooth+=(subLive-liveSubSmooth)*(1-Math.exp(-elapsed*(subLive>liveSubSmooth?16:6)));
    liveRmsSmooth+=(rmsLive-liveRmsSmooth)*(1-Math.exp(-elapsed*(rmsLive>liveRmsSmooth?14:5)));
    hasRealKick=liveSubSmooth>0.46&&liveRmsSmooth>0.12;
    if(targets.length)desired=kickPulseAt(sample,rate,targets);
    else if(bpm>0){
     const period=rate*60/bpm,phase=((sample%period)+period)%period;
     desired=kickPulseAt(phase,rate,[0,period]);
    }else{
     const spectrum=audioEngine.readSpectrumSnapshot();
     desired=Math.max(0,Math.min(1,(Math.max(spectrum[1]??0,spectrum[2]??0)/255-.5)*2));
    }
   }
   level=playing&&!reduced.matches&&hasRealKick?smoothPulse(level,desired,elapsed):smoothPulse(level,0,elapsed);
   const robotPulse=playing&&!reduced.matches&&robotTempo?robotBeatPulse(sample,robotTempo.bpm,rate,robotTempo.origin):0;
   if(image){
    image.style.animation='none';image.style.transform=`scale(${1+.70*robotPulse})`;
    image.setAttribute('data-tempo-status',worker?'detecting':robotTempo?'ready':tempoError?'unavailable':'idle');
    image.setAttribute('aria-description',worker?tx('Détection automatique du tempo en cours.','Automatic tempo detection in progress.',getLang()):robotTempo?tx('Pulsation synchronisée à {bpm} BPM.','Pulse synced to {bpm} BPM.',getLang(),{bpm:robotTempo.bpm.toFixed(1)}):tempoError||tx('Aucun tempo disponible.','No tempo available.',getLang()));
   }
   const rebound=level*(1+.28*Math.sin((1-level)*Math.PI*3));
   if(snap&&snap.getAttribute('aria-pressed')==='true'){
    let pulseAmt=0,r=255,g=255,b=255,glowAlpha=0.28;
    if(playing&&!reduced.matches&&hasRealKick){
     const themeAttr=document.documentElement.getAttribute('data-theme');
     const isFoundry=themeAttr==='foundry';
     const isCandy=themeAttr==='candy';
     const isMetallic=themeAttr==='metallic';
     const isDream=themeAttr==='dream';
     // Real kick hitting: bounce + alternate theme pulse colors
     const isKickHigh=desired>0.52;
     if(isKickHigh&&!wasKickHigh){
      kickColorStep=(kickColorStep+1)&1;
     }
     wasKickHigh=isKickHigh;
     pulseAmt=Math.max(0,Math.min(1.25,Math.max(desired*1.12,rebound*1.08)));
     if(pulseAmt>0.14){
      const target:[number,number,number]=isFoundry?(kickColorStep===0?[255,101,0]:[255,192,120]):isCandy?(kickColorStep===0?[255,110,199]:[92,214,255]):isMetallic?(kickColorStep===0?[38,200,255]:[255,152,36]):isDream?(kickColorStep===0?[62,168,255]:[126,226,242]):(kickColorStep===0?[57,255,20]:[196,82,255]);
      const colorMix=Math.min(1,Math.pow((pulseAmt-0.14)/0.62,0.72));
      r=Math.round(255+(target[0]-255)*colorMix);
      g=Math.round(255+(target[1]-255)*colorMix);
      b=Math.round(255+(target[2]-255)*colorMix);
      glowAlpha=Math.min(0.98,0.35+pulseAmt*0.58);
     }
    }else{
     const themeAttr=document.documentElement.getAttribute('data-theme');
     const isFoundry=themeAttr==='foundry';
     const isCandy=themeAttr==='candy';
     const isMetallic=themeAttr==='metallic';
     const isDream=themeAttr==='dream';
     // No kick (intro, breakdown, vocal or paused): stay small (pulseAmt = 0) while gently cycling colors!
     wasKickHigh=false;
     pulseAmt=0;
     const cyc=Math.sin(now*0.0022);
     const colorMix=Math.abs(cyc);
     const target:[number,number,number]=isFoundry?(cyc>=0?[255,101,0]:[255,192,120]):isCandy?(cyc>=0?[255,110,199]:[92,214,255]):isMetallic?(cyc>=0?[38,200,255]:[255,152,36]):isDream?(cyc>=0?[62,168,255]:[126,226,242]):(cyc>=0?[57,255,20]:[196,82,255]);
     r=Math.round(255+(target[0]-255)*colorMix);
     g=Math.round(255+(target[1]-255)*colorMix);
     b=Math.round(255+(target[2]-255)*colorMix);
     glowAlpha=0.30+colorMix*0.20;
    }
    snap.style.setProperty('--zonyx-kick-pulse',pulseAmt.toFixed(3));
    snap.style.setProperty('--zonyx-kick-color',`rgb(${r}, ${g}, ${b})`);
    snap.style.setProperty('--zonyx-kick-glow',`rgba(${r}, ${g}, ${b}, ${glowAlpha.toFixed(2)})`);
    snap.style.setProperty('box-shadow','none','important');
   }else resetSnap();
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
  return()=>{disposed=true;stopDetection();cancelAnimationFrame(frame);resetImage();resetSnap();if(headerTempo===robotTempo)headerTempo=null;};
 },[doc?.id,doc?.channels,doc?.bpmInfo,doc?.sampleRate]);
}
export function installDescriptions(root:HTMLElement){
 const removeSpaceTransport=installSpaceTransport({isPlaying:()=>audioEngine.isPlaying,isRecording:()=>audioEngine.isRecording});
 const tip=document.createElement('div');tip.id='zonyx-description';tip.setAttribute('role','tooltip');
 Object.assign(tip.style,{position:'fixed',zIndex:'2147483647',maxWidth:'min(340px, calc(100vw - 16px))',padding:'8px 12px',border:'1px solid #39ff14',borderRadius:'7px',background:'#17131f',color:'#fff',font:'12px/1.45 system-ui',boxShadow:'0 0 6px #39ff14aa,0 0 14px #39ff1455',pointerEvents:'none'});
 const applyTipTheme=()=>{const pal=getThemePalette();tip.style.borderColor=pal.tooltipBorder;tip.style.background=pal.tooltipBg;tip.style.color=pal.tooltipText;tip.style.boxShadow=`0 0 6px ${pal.tooltipGlow}, 0 0 14px rgba(${pal.primaryRgb}, 0.28)`;};
 applyTipTheme();
 let current:HTMLElement|null=null,title:string|null=null,described:string|null=null,timer=0;
 const hide=()=>{window.clearTimeout(timer);tip.remove();if(current){if(title!==null)current.setAttribute('title',title);if(described===null)current.removeAttribute('aria-describedby');else current.setAttribute('aria-describedby',described);}current=null;};
 const show=(event:Event)=>{
  if(event.target instanceof Element&&event.target.closest('.zonyx-knob,.zonyx-parameter')){hide();return;}
  if(!(event.target instanceof Element)||current?.contains(event.target))return;
  const node=event.target.closest<HTMLElement>('[title]');if(!node||!root.contains(node))return;
  hide();current=node;title=node.getAttribute('title');described=node.getAttribute('aria-describedby');node.removeAttribute('title');
  tip.textContent=title==='Volume'?tx('Volume : régler le niveau sonore de la sélection ou du morceau.','Volume: adjust the sound level of the selection or the track.',getLang()):title;
  timer=window.setTimeout(()=>{if(current!==node)return;applyTipTheme();document.body.appendChild(tip);node.setAttribute('aria-describedby',[described,tip.id].filter(Boolean).join(' '));const r=node.getBoundingClientRect(),box=tip.getBoundingClientRect();tip.style.left=`${Math.max(8,Math.min(innerWidth-box.width-8,r.left+r.width/2-box.width/2))}px`;tip.style.top=`${r.bottom+box.height+12>=innerHeight?Math.max(8,r.top-box.height-8):r.bottom+8}px`;},300);
 };
 const out=(event:PointerEvent)=>{if(current&&(!(event.relatedTarget instanceof Node)||!current.contains(event.relatedTarget)))hide();};
 const key=(event:KeyboardEvent)=>{if(event.key==='Escape')hide();};
 root.addEventListener('pointerover',show);root.addEventListener('pointerout',out);root.addEventListener('focusin',show);root.addEventListener('focusout',hide);window.addEventListener('scroll',hide,true);window.addEventListener('keydown',key);
 return()=>{removeSpaceTransport();hide();root.removeEventListener('pointerover',show);root.removeEventListener('pointerout',out);root.removeEventListener('focusin',show);root.removeEventListener('focusout',hide);window.removeEventListener('scroll',hide,true);window.removeEventListener('keydown',key);};
}
