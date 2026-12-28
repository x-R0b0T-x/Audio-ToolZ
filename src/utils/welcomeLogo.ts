import logoUrl from '../medias/logo.webp?url';
import { resolveThemedZonyxSrc } from './themedZonyx';
export function installWelcomeLogo(root:HTMLElement):()=>void{
 let source:SVGSVGElement|HTMLImageElement|null=null,overlay:HTMLImageElement|null=null,resize:ResizeObserver|null=null,restore:(()=>void)|null=null;
 const cleanup=()=>{resize?.disconnect();resize=null;overlay?.remove();overlay=null;restore?.();restore=null;source=null;};
 const syncOverlaySrc=()=>{if(overlay)overlay.src=resolveThemedZonyxSrc('logo',logoUrl);};
 const update=()=>{
  if(source?.isConnected&&overlay?.isConnected){syncOverlaySrc();return;}
  cleanup();
  const excluded='header,nav,aside,[role="menu"],[role="dialog"]';
  const area=root.querySelector<HTMLElement>('[data-zonyx-welcome-art]')??root.querySelector<HTMLElement>('[data-testid="empty-workspace"]');
  if(!area)return;
  const candidates=Array.from(area.querySelectorAll<SVGSVGElement>('svg')).filter(svg=>!svg.closest(`button,${excluded}`));
  const svg=candidates.find(s=>s.classList.contains('zonyx-brand-logo')||s.querySelector('circle'))??candidates[0];
  const image=Array.from(area.querySelectorAll<HTMLImageElement>('img')).find(img=>!img.closest(`button,${excluded}`)&&(img.classList.contains('zonyx-brand-logo')||/logo|icon/i.test(img.src)));
  const node=svg??image,parent=node?.parentElement;if(!node||!parent)return;
  source=node;const oldVisibility=node.style.visibility,oldPosition=parent.style.position;
  if(getComputedStyle(parent).position==='static')parent.style.position='relative';
  const img=document.createElement('img');overlay=img;img.src=resolveThemedZonyxSrc('logo',logoUrl);img.alt='';img.setAttribute('aria-hidden','true');img.draggable=false;img.className='zonyx-welcome-vinyl zonyx-brand-logo';
  Object.assign(img.style,{position:'absolute',maxWidth:'none',objectFit:'contain'});
  const measure=()=>{const a=node.getBoundingClientRect(),b=parent.getBoundingClientRect();Object.assign(img.style,{left:`${a.left-b.left-parent.clientLeft+parent.scrollLeft}px`,top:`${a.top-b.top-parent.clientTop+parent.scrollTop}px`,width:`${a.width}px`,height:`${a.height}px`});};
  node.style.visibility='hidden';parent.appendChild(img);measure();resize=new ResizeObserver(measure);resize.observe(node);resize.observe(parent);
  restore=()=>{node.style.visibility=oldVisibility;parent.style.position=oldPosition;};
 };
 const observer=new MutationObserver(records=>{if(records.some(r=>Array.from(r.addedNodes).concat(Array.from(r.removedNodes)).some(n=>n instanceof Element)))update();});
 const themeObs=new MutationObserver(syncOverlaySrc);
 themeObs.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 observer.observe(root,{childList:true,subtree:true});update();return()=>{observer.disconnect();themeObs.disconnect();cleanup();};
}
