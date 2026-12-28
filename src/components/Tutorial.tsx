import {useCallback,useEffect,useRef,useState,type MouseEvent,type ReactElement} from 'react';
import {audioEngine} from '../audio/engine';
import {fadeOutDecodedLoops} from '../audio/bufferLoop.mjs';
import {NeonWave} from '../features/q7m4n2/NeonWave';
import musicUrl from '../medias/ZØNYX.ogg?url';
import {useThemedZonyxSrc,type ZonyxAssetKey} from '../utils/themedZonyx';
import img1 from '../medias/01.webp?url';
import img2 from '../medias/02.webp?url';
import img3 from '../medias/03.webp?url';
import img4 from '../medias/04.webp?url';
import img5 from '../medias/05.webp?url';
import professor from '../medias/pro.webp?url';
import scanner from '../medias/test.webp?url';
import gpuImage from '../medias/GPU.webp?url';
import mouseImage from '../medias/Mouse.webp?url';
import {ConfigurationScan} from './ConfigurationScan';
import {GpuBloomPanel} from './GpuBloomPanel';
import {IconGithub,IconPaypal,IconTelegram} from './BrandIcons';
import {useGpuBloom} from '../utils/gpuBloom';
import {useI18n} from '../i18n';
import {tutorialText} from '../i18n/tutorial';
import './tutorial.css';

export const TUTORIAL_EVENT='zonyx:show-tutorial';
const KEY='zonyx-tutorial-hidden';
const FADE_SECONDS=1.4;
const BOLD_PARTS=/\*\*([^*]+)\*\*/g;
const formatIntro=(line:string)=>line.split(BOLD_PARTS).map((part,i)=>i%2===1?<strong key={i} className="zonyx-tuto-key">{part}</strong>:part);
type Asset={key:ZonyxAssetKey;image:string;links?:{label:string;href:string;icon:()=>ReactElement}[]};
const ASSETS:Asset[]=[
 {key:'01',image:img1},
 {key:'test',image:scanner},
 {key:'GPU',image:gpuImage},
 {key:'02',image:img2},
 {key:'Mouse',image:mouseImage},
 {key:'pro',image:professor},
 {key:'03',image:img3},
 {key:'04',image:img4},
 {key:'05',image:img5,links:[{label:"Telegram",href:"https://t.me/Audio_ToolZ",icon:IconTelegram},{label:"Github",href:"https://github.com/x-R0b0T-x/Audio-ToolZ",icon:IconGithub},{label:"Paypal",href:"https://www.paypal.com/ncp/payment/GAUJE54VM28T8",icon:IconPaypal}]}
];
const readHidden=()=>{try{return window.localStorage.getItem(KEY)==='1';}catch{return false;}};
const writeHidden=(hidden:boolean)=>{try{if(hidden)window.localStorage.setItem(KEY,'1');else window.localStorage.removeItem(KEY);}catch{/* stockage indisponible */}};
const openExternal=(event:MouseEvent<HTMLAnchorElement>)=>{
 const bridge=(window as unknown as {__TAURI_INTERNALS__?:{invoke:(command:string,args:Record<string,unknown>)=>Promise<unknown>}}).__TAURI_INTERNALS__;
 if(!bridge)return;
 event.preventDefault();
 void bridge.invoke('open_community_url',{url:event.currentTarget.href}).catch(()=>{});
};

export function Tutorial(){
 const {lang}=useI18n();
 const {info:gpuInfo}=useGpuBloom();
 const text=tutorialText[lang];
 const visibleSteps=ASSETS.map((_,i)=>i).filter(i=>i!==2||gpuInfo.capable);
 const [open,setOpen]=useState(()=>!readHidden()),[step,setStep]=useState(0),[skip,setSkip]=useState(readHidden),[closing,setClosing]=useState(false);
 const dialog=useRef<HTMLDivElement>(null),skipRef=useRef(skip),closingRef=useRef(false),stepsRef=useRef(visibleSteps),timer=useRef(0),samples=useRef<Float32Array|null>(null),pulse=useRef(0);
 skipRef.current=skip;
 stepsRef.current=visibleSteps;
 const moveStep=useCallback((delta:1|-1)=>{
  setStep(s=>{const list=stepsRef.current,i=list.indexOf(s);if(i<0)return 0;const next=i+delta;return next>=0&&next<list.length?list[next]:s;});
 },[]);
 useEffect(()=>{if(step===2&&gpuInfo.checked&&!gpuInfo.capable)setStep(3);},[step,gpuInfo.checked,gpuInfo.capable]);
 const close=useCallback(()=>{
  if(closingRef.current)return;
  writeHidden(skipRef.current);
  closingRef.current=true;setClosing(true);
  fadeOutDecodedLoops(FADE_SECONDS);
  timer.current=window.setTimeout(()=>{closingRef.current=false;setClosing(false);setOpen(false);},FADE_SECONDS*1000+60);
 },[]);
 useEffect(()=>{
  const show=()=>{window.clearTimeout(timer.current);closingRef.current=false;setClosing(false);setSkip(readHidden());setStep(0);setOpen(true);};
  window.addEventListener(TUTORIAL_EVENT,show);
  return()=>{window.removeEventListener(TUTORIAL_EVENT,show);window.clearTimeout(timer.current);};
 },[]);
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  let stop:(()=>void)|undefined,starting=false,silenced=audioEngine.isPlaying;
  const silence=()=>{
   silenced=true;
   if(!stop)return;
   const end=stop;stop=undefined;
   fadeOutDecodedLoops(.5);
   window.setTimeout(end,550);
  };
  const start=async()=>{
   if(audioEngine.isPlaying)silenced=true;
   if(silenced||starting||stop||controller.signal.aborted)return;
   starting=true;
   try{
    const response=await fetch(musicUrl,{signal:controller.signal});
    if(!response.ok)throw new Error('OGG unavailable');
    const end=await audioEngine.playAuxiliaryLoop(await response.arrayBuffer(),{signal:controller.signal,onWaveform:value=>{samples.current=value;},onPulse:value=>{pulse.current=value;}});
    if(controller.signal.aborted||silenced||audioEngine.isPlaying)end();else stop=end;
   }catch{/* nouvel essai au prochain clic */}finally{starting=false;}
  };
  const retry=()=>{audioEngine.resumeContext();void start();};
  const watch=window.setInterval(()=>{if(audioEngine.isPlaying)silence();},150);
  void start();
  window.addEventListener('pointerdown',retry,true);
  return()=>{controller.abort();window.clearInterval(watch);window.removeEventListener('pointerdown',retry,true);stop?.();stop=undefined;samples.current=null;pulse.current=0;};
 },[open]);
 useEffect(()=>{
  if(!open)return;
  const previous=document.activeElement,root=document.getElementById('root'),wasInert=root?.inert??false;
  if(root)root.inert=true;
  dialog.current?.focus({preventScroll:true});
  const key=(e:KeyboardEvent)=>{
   if(e.code==='Space'&&!closingRef.current&&!(e.target instanceof HTMLElement&&e.target.closest('button,input,a,textarea,select')))return;
   e.stopPropagation();
   if(closingRef.current)return;
   if(e.key==='Escape'){e.preventDefault();close();}
   else if(e.key==='ArrowRight'){e.preventDefault();moveStep(1);}
   else if(e.key==='ArrowLeft'){e.preventDefault();moveStep(-1);}
   else if(e.key==='Tab'){
    e.preventDefault();
    const items=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,a[href]')??[]);
    if(items.length){const i=items.indexOf(document.activeElement as HTMLElement);items[i<0?(e.shiftKey?items.length-1:0):(i+(e.shiftKey?-1:1)+items.length)%items.length].focus();}
   }
  };
  window.addEventListener('keydown',key,true);
  return()=>{window.removeEventListener('keydown',key,true);if(root)root.inert=wasInert;if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[open,close,moveStep]);
 const asset=ASSETS[step];
 const themedStepImg=useThemedZonyxSrc(asset.key,asset.image);
 if(!open)return null;
 const copy=text.steps[step],stepPos=Math.max(0,visibleSteps.indexOf(step)),last=step===visibleSteps[visibleSteps.length-1];
 return <div className={`zonyx-tuto-backdrop${closing?' is-closing':''}`}>
  <NeonWave samples={samples} pulse={pulse}/>
  <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="zonyx-tuto-title" className="zonyx-tuto">
   <header className="zonyx-tuto-head">
    <h2 id="zonyx-tuto-title"><span className="zonyx-tuto-w">Audio </span><span className="zonyx-tuto-g">Tool</span><span className="zonyx-tuto-v">Z</span></h2>
    <button type="button" className="zonyx-tuto-close" aria-label={text.ui.close} onClick={close}>×</button>
   </header>
   <div className="zonyx-tuto-main">
    <div className="zonyx-tuto-art" data-step={step}><div className="zonyx-tuto-mascot-name"><span className="zonyx-tuto-mascot-word">ZØNYX</span></div><img key={step} src={themedStepImg} alt={copy.alt} draggable={false}/></div>
    <div className="zonyx-tuto-copy" key={step} data-step={step} aria-live="polite">
     <h3>{copy.title}</h3>
     {step===1&&<ConfigurationScan/>}
     {step!==1&&<div className="zonyx-tuto-bubble"><div className="zonyx-tuto-card" tabIndex={0}>
      {copy.intro.map(line=><p key={line}>{formatIntro(line)}</p>)}
      {step===2&&<GpuBloomPanel/>}
      {copy.sections?.map((section,index)=><section key={section.heading??index}>
       {section.heading&&<h4>{section.heading}</h4>}
       <ul>{section.items.map(([label,body])=><li key={label}><strong>{label}</strong> {body}</li>)}</ul>
      </section>)}
      {copy.closing?.map(line=><p key={line}>{formatIntro(line)}</p>)}
      {asset.links&&copy.linksHeading&&<section>
       <h4>{copy.linksHeading}</h4>
       <p>{copy.linksText}</p>
       <div className="zonyx-tuto-links">{asset.links.map(link=><a key={link.href} className="zonyx-tuto-link" href={link.href} target="_blank" rel="noopener noreferrer" onClick={openExternal}><link.icon/><span>{link.label}</span></a>)}</div>
      </section>}
      {copy.outro&&<p className="zonyx-tuto-outro">{copy.outro}</p>}
     </div></div>}
    </div>
   </div>
   <footer className="zonyx-tuto-foot">
    <label className="zonyx-tuto-skip"><input type="checkbox" checked={skip} onChange={e=>setSkip(e.target.checked)}/>{text.ui.skip}</label>
    <div className="zonyx-tuto-dots" role="img" aria-label={text.ui.stepOf(stepPos+1,visibleSteps.length)}>{visibleSteps.map(id=><span key={id} data-active={id===step?'true':undefined}/>)}</div>
    <div className="zonyx-tuto-nav">
     <button type="button" disabled={stepPos===0} onClick={()=>moveStep(-1)}>{text.ui.prev}</button>
     <button type="button" className="zonyx-tuto-primary" onClick={()=>{if(last)close();else moveStep(1);}}>{last?text.ui.done:text.ui.next}</button>
    </div>
   </footer>
  </div>
 </div>;
}
