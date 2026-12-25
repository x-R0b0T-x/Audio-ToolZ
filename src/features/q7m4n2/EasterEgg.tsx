import {NeonWave} from './NeonWave';
import React,{useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {desktop} from '../../utils/desktop';
import {useI18n,type Lang} from '../../i18n';
import {nextSecretClick} from './clickCounter.mjs';
import './easterEgg.css';
import {ParticleField} from './ParticleField';
import {useEasterMedia} from './useEasterMedia';
import {discoverEasterEgg} from '../../utils/easterEggTracker.mjs';
const CHANNEL='https://www.youtube.com/@AldenMagiX';
interface PartyCopy{
 close:string;
 bravo:string;
 found:string;
 gift:string;
 alt:string;
 ytTag:string;
 ytName:string;
 ytCta:string;
 errLink:string;
 errArt:string;
 retry:string;
}
const COPY:Record<Lang,PartyCopy>={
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
 es:{
  close:'Cerrar',
  bravo:'¡¡¡BRAVO!!!',
  found:'Has encontrado el escondite secreto de ZØNYX.',
  gift:'Como regalo, aquí tienes un enlace de YouTube que debes visitar cuanto antes.',
  alt:'ZØNYX, el robot morado de ojos verdes',
  ytTag:'Canal oficial de YouTube',
  ytName:'Alden MagiX',
  ytCta:'Abrir YouTube',
  errLink:'No se pudo abrir el navegador.',
  errArt:'Ilustración no disponible.',
  retry:'Reintentar reproducción',
 },
 de:{
  close:'Schließen',
  bravo:'BRAVO!!!',
  found:'Du hast das geheime Versteck von ZØNYX gefunden.',
  gift:'Als Geschenk wartet hier ein YouTube-Link, den du unbedingt besuchen solltest.',
  alt:'ZØNYX, der violette Roboter mit grünen Augen',
  ytTag:'Offizieller YouTube-Kanal',
  ytName:'Alden MagiX',
  ytCta:'YouTube öffnen',
  errLink:'Browser konnte nicht geöffnet werden.',
  errArt:'Illustration nicht verfügbar.',
  retry:'Wiedergabe erneut versuchen',
 },
 it:{
  close:'Chiudi',
  bravo:'BRAVO!!!',
  found:'Hai trovato il nascondiglio segreto di ZØNYX.',
  gift:'In regalo, ecco un link YouTube da visitare subito.',
  alt:'ZØNYX, il robot viola dagli occhi verdi',
  ytTag:'Canale YouTube ufficiale',
  ytName:'Alden MagiX',
  ytCta:'Apri YouTube',
  errLink:'Impossibile aprire il browser.',
  errArt:'Illustrazione non disponibile.',
  retry:'Riprova la riproduzione',
 },
 pt:{
  close:'Fechar',
  bravo:'BRAVO!!!',
  found:'Encontraste o esconderijo secreto do ZØNYX.',
  gift:'Como presente, eis um link do YouTube que tens de visitar já.',
  alt:'ZØNYX, o robô roxo de olhos verdes',
  ytTag:'Canal oficial do YouTube',
  ytName:'Alden MagiX',
  ytCta:'Abrir YouTube',
  errLink:'Não foi possível abrir o navegador.',
  errArt:'Ilustração indisponível.',
  retry:'Tentar reproduzir novamente',
 },
 nl:{
  close:'Sluiten',
  bravo:'BRAVO!!!',
  found:'Je hebt de geheime schuilplaats van ZØNYX gevonden.',
  gift:'Als cadeau is hier een YouTube-link die je meteen moet bekijken.',
  alt:'ZØNYX, de paarse robot met groene ogen',
  ytTag:'Officieel YouTube-kanaal',
  ytName:'Alden MagiX',
  ytCta:'YouTube openen',
  errLink:'Kan de browser niet openen.',
  errArt:'Illustratie niet beschikbaar.',
  retry:'Afspelen opnieuw proberen',
 },
 ja:{
  close:'閉じる',
  bravo:'ブラボー！！！',
  found:'ZØNYXの秘密の隠れ家を見つけました！',
  gift:'ご褒美に、今すぐチェックしたいYouTubeリンクをどうぞ。',
  alt:'緑色の瞳を持つ紫色のロボット、ZØNYX',
  ytTag:'公式YouTubeチャンネル',
  ytName:'Alden MagiX',
  ytCta:'YouTubeを開く',
  errLink:'ブラウザを開けませんでした。',
  errArt:'イラストを表示できません。',
  retry:'再生を再試行',
 },
 zh:{
  close:'关闭',
  bravo:'太棒了！！！',
  found:'你找到了 ZØNYX 的秘密藏身处。',
  gift:'作为礼物，这里有一个你必须立刻访问的 YouTube 链接。',
  alt:'ZØNYX，绿色眼睛的紫色机器人',
  ytTag:'官方 YouTube 频道',
  ytName:'Alden MagiX',
  ytCta:'打开 YouTube',
  errLink:'无法打开浏览器。',
  errArt:'插图暂不可用。',
  retry:'重试播放',
 },
 ko:{
  close:'닫기',
  bravo:'브라보!!!',
  found:'ZØNYX의 비밀 아지트를 찾았습니다.',
  gift:'선물로 지금 바로 방문해야 할 YouTube 링크를 드립니다.',
  alt:'초록빛 눈을 가진 보라색 로봇 ZØNYX',
  ytTag:'공식 YouTube 채널',
  ytName:'Alden MagiX',
  ytCta:'YouTube 열기',
  errLink:'브라우저를 열 수 없습니다.',
  errArt:'아트워크를 불러올 수 없습니다.',
  retry:'재생 다시 시도',
 },
};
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
