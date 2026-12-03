import {useEffect} from 'react';
import type {AudioDocument} from '../audio/types';
import {audioEngine} from '../audio/engine';
import {kickPulseAt,smoothPulse} from './workspaceMath.mjs';
import {robotBeatPulse} from './finalUiMath.mjs';
import {getLang} from '../i18n';
import {installSpaceTransport} from './spaceTransport.mjs';
type RobotTempo={bpm:number;origin:number;rate:number};
let headerTempo:RobotTempo|null=null;
export function readHeaderTempo():RobotTempo|null{return headerTempo;}
const robotTempoCache=new WeakMap<Float32Array[],RobotTempo>();
export function useBeatSync(doc:AudioDocument|null){
 useEffect(()=>{
  const rate=doc?.sampleRate??44100,bpm=doc?.bpmInfo?.bpm??0;
  const kicks=doc?.bpmInfo?.kickSamples??[],beats=doc?.bpmInfo?.beatSamples??[];
  const targets=kicks.length?kicks:beats;
  const cached=doc?robotTempoCache.get(doc.channels):undefined;
  let robotTempo:RobotTempo|null=Number.isFinite(bpm)&&bpm>0?{bpm,origin:beats[0]??0,rate}:cached?.rate===rate?cached:null;
  headerTempo=robotTempo;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,last=0,level=0,image:HTMLImageElement|null=null,snap:HTMLElement|null=null;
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
     }else tempoError=event.data.error??(getLang()==='en'?'Tempo not detected: sync unavailable.':'Tempo non détecté : synchronisation indisponible.');
     stopDetection();
    };
    current.onerror=()=>{if(disposed||worker!==current)return;tempoError=getLang()==='en'?'Tempo detection failed.':'Échec de la détection du tempo.';stopDetection();};
    current.postMessage({channels:doc.channels,sampleRate:rate});
   }catch{tempoError=getLang()==='en'?'Tempo detection unavailable.':'Détection du tempo indisponible.';stopDetection();}
  };
  const tick=(now:number)=>{
   const elapsed=last?(now-last)/1000:1/60;last=now;
   const next=document.querySelector<HTMLImageElement>('.zonyx-about-robot>img');
   if(next!==image){resetImage();image=next;if(!image){stopDetection();attempted=false;tempoError='';}}
   if(image||(audioEngine.isPlaying&&!reduced.matches))detectRobotTempo();
   const target=document.querySelector<HTMLElement>('[data-testid="snap-kicks-toggle"]');if(target!==snap){resetSnap();snap=target;}
   const playing=audioEngine.isPlaying,sample=playing?audioEngine.getCurrentSample():0;
   let desired=0;
   if(playing&&!reduced.matches){
    if(targets.length)desired=kickPulseAt(sample,rate,targets);
    else if(bpm>0){
     const period=rate*60/bpm,phase=((sample%period)+period)%period;
     desired=kickPulseAt(phase,rate,[0,period]);
    }else{
     const spectrum=audioEngine.readSpectrumSnapshot();
     desired=Math.max(0,Math.min(1,(Math.max(spectrum[1]??0,spectrum[2]??0)/255-.5)*2));
    }
   }
   level=playing&&!reduced.matches?smoothPulse(level,desired,elapsed):0;
   const robotPulse=playing&&!reduced.matches&&robotTempo?robotBeatPulse(sample,robotTempo.bpm,rate,robotTempo.origin):0;
   if(image){
    image.style.animation='none';image.style.transform=`scale(${1+.70*robotPulse})`;
    image.setAttribute('data-tempo-status',worker?'detecting':robotTempo?'ready':tempoError?'unavailable':'idle');
    image.setAttribute('aria-description',worker?(getLang()==='en'?'Automatic tempo detection in progress.':'Détection automatique du tempo en cours.'):robotTempo?(getLang()==='en'?`Pulse synced to ${robotTempo.bpm.toFixed(1)} BPM.`:`Pulsation synchronisée à ${robotTempo.bpm.toFixed(1)} BPM.`):tempoError||(getLang()==='en'?'No tempo available.':'Aucun tempo disponible.'));
   }
   const rebound=level*(1+.28*Math.sin((1-level)*Math.PI*3));
   if(snap&&snap.getAttribute('aria-pressed')==='true'){
    let stretch=rebound,r=255,g=255,b=255,glowAlpha=0.22;
    if(playing&&!reduced.matches){
     const spec=audioEngine.readSpectrumSnapshot();
     let bassPeak=0,midHighPeak=0,midHighSum=0;
     for(let k=2;k<=6&&k<spec.length;k++)if(spec[k]>bassPeak)bassPeak=spec[k];
     const midEnd=Math.min(spec.length,72);
     for(let k=7;k<midEnd;k++){const v=spec[k];midHighSum+=v;if(v>midHighPeak)midHighPeak=v;}
     const kickScore=Math.max(desired*1.15,level*0.95);
     const bassScore=Math.max(0,(bassPeak/255-0.34)*1.55);
     const midAvg=midEnd>7?midHighSum/((midEnd-7)*255):0;
     const melodyScore=Math.max(0,((midHighPeak/255)*0.68+midAvg*0.52-0.22)*1.65);
     const energy=Math.min(1.35,Math.max(rebound,kickScore,bassScore*0.95,melodyScore*0.85));
     stretch=energy;
     if(energy>0.12){
      let target:[number,number,number]=[255,255,255];
      if(kickScore>=bassScore*0.92&&kickScore>=melodyScore*0.88&&kickScore>0.18){
       target=[204,88,255]; // Kick: violet
      }else if(bassScore>=melodyScore*0.85&&bassScore>0.16){
       target=[255,82,188]; // Basse: rose
      }else if(melodyScore>0.12){
       const mix=0.5+0.5*Math.sin(now*0.022);
       target=[Math.round(57+(241-57)*mix),Math.round(255+(250-255)*mix),Math.round(20+(140-20)*mix)]; // Chant / instruments: vert <-> jaune
      }
      const blend=Math.min(1,0.45+energy*0.55);
      r=Math.round(255+(target[0]-255)*blend);
      g=Math.round(255+(target[1]-255)*blend);
      b=Math.round(255+(target[2]-255)*blend);
      glowAlpha=Math.min(0.95,0.35+energy*0.55);
     }
    }
    snap.style.setProperty('--zonyx-kick-pulse',Math.max(0,Math.min(1.35,stretch)).toFixed(3));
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
 let current:HTMLElement|null=null,title:string|null=null,described:string|null=null,timer=0;
 const hide=()=>{window.clearTimeout(timer);tip.remove();if(current){if(title!==null)current.setAttribute('title',title);if(described===null)current.removeAttribute('aria-describedby');else current.setAttribute('aria-describedby',described);}current=null;};
 const show=(event:Event)=>{
  if(event.target instanceof Element&&event.target.closest('.zonyx-knob,.zonyx-parameter')){hide();return;}
  if(!(event.target instanceof Element)||current?.contains(event.target))return;
  const node=event.target.closest<HTMLElement>('[title]');if(!node||!root.contains(node))return;
  hide();current=node;title=node.getAttribute('title');described=node.getAttribute('aria-describedby');node.removeAttribute('title');
  tip.textContent=title==='Volume'?(getLang()==='en'?'Volume: adjust the sound level of the selection or the track.':'Volume : régler le niveau sonore de la sélection ou du morceau.'):title;
  timer=window.setTimeout(()=>{if(current!==node)return;document.body.appendChild(tip);node.setAttribute('aria-describedby',[described,tip.id].filter(Boolean).join(' '));const r=node.getBoundingClientRect(),box=tip.getBoundingClientRect();tip.style.left=`${Math.max(8,Math.min(innerWidth-box.width-8,r.left+r.width/2-box.width/2))}px`;tip.style.top=`${r.bottom+box.height+12<innerHeight?r.bottom+8:Math.max(8,r.top-box.height-8)}px`;},300);
 };
 const out=(event:PointerEvent)=>{if(current&&(!(event.relatedTarget instanceof Node)||!current.contains(event.relatedTarget)))hide();};
 const key=(event:KeyboardEvent)=>{if(event.key==='Escape')hide();};
 root.addEventListener('pointerover',show);root.addEventListener('pointerout',out);root.addEventListener('focusin',show);root.addEventListener('focusout',hide);window.addEventListener('scroll',hide,true);window.addEventListener('keydown',key);
 return()=>{removeSpaceTransport();hide();root.removeEventListener('pointerover',show);root.removeEventListener('pointerout',out);root.removeEventListener('focusin',show);root.removeEventListener('focusout',hide);window.removeEventListener('scroll',hide,true);window.removeEventListener('keydown',key);};
}
