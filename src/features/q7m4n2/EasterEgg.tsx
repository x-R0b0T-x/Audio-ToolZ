import {NeonWave} from './NeonWave';
import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {desktop} from '../../utils/desktop';
import {useI18n} from '../../i18n';
import {nextSecretClick} from './clickCounter.mjs';
import './easterEgg.css';
import {ParticleField} from './ParticleField';
import {useEasterMedia} from './useEasterMedia';
import {discoverEasterEgg} from '../../utils/easterEggTracker.mjs';
const CHANNEL='https://www.youtube.com/@AldenMagiX';
const COPY={
 fr:{
  close:'Fermer',
  bravo:'BRAVO !!!',
  found:'Vous avez trouvé la cachette secrète de ZØNYX.',
  gift:'En cadeau, voici un lien YouTube à visiter d’urgence.',
  alt:'ZØNYX, le robot violet aux yeux verts',
  ytTag:'Chaîne YouTube officielle',
  ytName:'Alden MagiX',
  ytCta:'Ouvrir YouTube',
  errLink:'Impossible d’ouvrir le navigateur.',
  errArt:'Illustration indisponible.',
  retry:'Réessayer la lecture',
 },
 en:{
  close:'Close',
  bravo:'BRAVO!!!',
  found:'You found ZØNYX’s secret hideout.',
  gift:'As a gift, here is a YouTube link you need to visit right away.',
  alt:'ZØNYX, the purple robot with green eyes',
  ytTag:'Official YouTube channel',
  ytName:'Alden MagiX',
  ytCta:'Open YouTube',
  errLink:'Unable to open browser.',
  errArt:'Artwork unavailable.',
  retry:'Retry playback',
 },
} as const;
export function EasterEggHost(p:{enabled:boolean;children:React.ReactNode}){
 const clicks=useRef(0),[open,setOpen]=useState(false);
 useEffect(()=>{if(!p.enabled){clicks.current=0;setOpen(false);}},[p.enabled]);
 return <div className="zonyx-grid-readable" onClickCapture={e=>{if(!p.enabled||open||e.button!==0||e.detail===0||!(e.target instanceof Element)||!e.target.closest('.zonyx-brand-logo'))return;clicks.current=nextSecretClick(clicks.current,true);if(clicks.current===30){clicks.current=0;discoverEasterEgg('logo-party');setOpen(true);}}}>{p.children}{open&&p.enabled&&<EasterEgg onClose={()=>{clicks.current=0;setOpen(false);}}/>}</div>;
}
function EasterEgg(p:{onClose:()=>void}){
 const {lang}=useI18n();
 const T=COPY[lang];
 const dialog=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null),link=useRef<HTMLAnchorElement>(null),callback=useRef(p.onClose);callback.current=p.onClose;
 const [error,setError]=useState('');
 const [phase,setPhase]=useState<0|1|2|3>(0);
 const [linkArmed,setLinkArmed]=useState(false);
 const media=useEasterMedia();
 useEffect(()=>{
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const timers=reduced?[window.setTimeout(()=>{setPhase(3);setLinkArmed(true);},1000)]:[window.setTimeout(()=>setPhase(1),1350),window.setTimeout(()=>setPhase(2),2650),window.setTimeout(()=>setPhase(3),3550),window.setTimeout(()=>setLinkArmed(true),3950)];
  return()=>timers.forEach(id=>window.clearTimeout(id));
 },[]);
 useEffect(()=>{
  const previous=document.activeElement,root=document.getElementById('root'),wasInert=root?.inert??false,wasVisibility=root?.style.visibility??'';
  if(root){root.inert=true;root.style.visibility='hidden';}dialog.current?.focus({preventScroll:true});
  const key=(e:KeyboardEvent)=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();callback.current();}else if(e.key==='Tab'){e.preventDefault();const items=Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')??[]);if(items.length){const index=items.indexOf(document.activeElement as HTMLElement);items[index<0?(e.shiftKey?items.length-1:0):(index+(e.shiftKey?-1:1)+items.length)%items.length].focus();}}};
  window.addEventListener('keydown',key,true);
  return()=>{window.removeEventListener('keydown',key,true);if(root){root.inert=wasInert;root.style.visibility=wasVisibility;}if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[]);

 return createPortal(<div ref={dialog} tabIndex={-1} className="zonyx-party" data-phase={phase} role="dialog" aria-modal="true" aria-labelledby="zonyx-party-title">
  <ParticleField fireworksActive={phase>=3}/>
  <NeonWave samples={media.samples} pulse={media.pulse}/>
  <button ref={close} className="zonyx-party-close" type="button" aria-label={T.close} onClick={()=>callback.current()}>×</button>
  <div className="zonyx-party-content">
   <h1 id="zonyx-party-title" className="zonyx-party-heading">
    <span className="zonyx-party-lasers" aria-hidden="true"/>
    <span className="zonyx-party-bravo-text">{T.bravo}</span>
    {phase>=1&&<span className="zonyx-party-subtitle">{T.found}</span>}
   </h1>
   {phase>=1&&media.robotSrc&&<img ref={media.robot} className="zonyx-party-media" src={media.robotSrc} alt={T.alt} onError={()=>media.reportError(T.errArt)}/>}
   {phase>=2&&<div className="zonyx-party-gift-wrap">
    <p className="zonyx-party-gift">{T.gift}</p>
    {phase>=3&&<a ref={link} className={`zonyx-party-yt-card${linkArmed?'':' is-arming'}`} href={CHANNEL} target="_blank" rel="noopener noreferrer" onClick={async e=>{if(!linkArmed){e.preventDefault();return;}const api=desktop();if(api?.openExternalUrl){e.preventDefault();try{await api.openExternalUrl(CHANNEL);callback.current();}catch{setError(T.errLink);}}else{callback.current();}}}>
     <span className="zonyx-party-yt-icon" aria-hidden="true">
      <svg viewBox="0 0 36 26"><rect x="1" y="1" width="34" height="24" rx="7" fill="#ff1e42"/><polygon points="15,8 25,13 15,18" fill="#ffffff"/></svg>
     </span>
     <span className="zonyx-party-yt-copy">
      <small>{T.ytTag}</small>
      <strong>{T.ytName}</strong>
     </span>
     <span className="zonyx-party-yt-cta">{T.ytCta} →</span>
    </a>}
   </div>}
   {error&&<p role="alert">{error}</p>}{media.problem&&<div role="alert"><p>{media.problem}</p><button type="button" onClick={media.retry}>{T.retry}</button></div>}
  </div>
 </div>,document.body);
}
