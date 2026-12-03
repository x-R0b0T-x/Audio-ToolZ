import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {constrainPanel,type PanelBox} from './effectUiMath';
import {EffectHelp} from './EffectHelp';
import {EffectStatus} from './EffectStatus';
import {EffectPower} from './EffectPower';
import {colorEffectText} from './EffectName';
import {useEffectPower} from '../utils/effectPower';
import {useI18n} from '../i18n';
import './effectPanel.css';
import './effectPower.css';
type Props=React.ComponentPropsWithoutRef<'section'>&{minWidth?:number;minHeight?:number;exactMin?:boolean};
export function EffectPanel({children,minWidth=520,minHeight=320,exactMin=false,style,...props}:Props){
 const legacy=props.className?.includes('zonyx-legacy'),mw=exactMin?minWidth:Math.max(minWidth,legacy?520:900),mh=exactMin?minHeight:Math.max(minHeight,legacy?320:480);
 const power=useEffectPower(),{lang}=useI18n(),en=lang==='en';
 const ref=useRef<HTMLElement>(null),drag=useRef<{mode:'move'|'resize';x:number;y:number;box:PanelBox}|null>(null),[box,setBox]=useState<PanelBox|null>(null),[resizing,setResizing]=useState(false),[floor,setFloor]=useState<{w:number;h:number}|null>(null);
 useLayoutEffect(()=>{const r=ref.current?.getBoundingClientRect();if(r&&r.width>0&&r.height>0)setFloor({w:Math.ceil(r.width),h:Math.ceil(r.height)});},[]);
 useEffect(()=>{const main=ref.current?.querySelector(':scope > main');if(!main)return;if(power.on)main.removeAttribute('inert');else main.setAttribute('inert','');return()=>main.removeAttribute('inert');},[power.on]);
 const fw=Math.max(mw,floor?.w??0),fh=Math.max(mh,floor?.h??0);
 const fit=(b:PanelBox)=>constrainPanel(b,innerWidth,innerHeight,fw,fh);
 const measure=():PanelBox=>{const r=ref.current!.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};};
 useEffect(()=>{const resize=()=>setBox(b=>b?constrainPanel(b,innerWidth,innerHeight,fw,fh):null);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[fw,fh]);
 const begin=(e:React.PointerEvent<HTMLElement>,mode:'move'|'resize')=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);const b=fit(measure());setResizing(mode==='resize');drag.current={mode,x:e.clientX,y:e.clientY,box:b};setBox(b);};
 const end=()=>{drag.current=null;setResizing(false);};
 const content=React.Children.map(children,c=>{
  if(!React.isValidElement<{children?:React.ReactNode}>(c))return c;
  if(c.type==='footer'){
   let placed=false;const kids:React.ReactNode[]=[];
   React.Children.forEach(c.props.children,k=>{
    const el=React.isValidElement<{children?:React.ReactNode;disabled?:boolean}>(k)&&k.type==='button'?k:null;
    if(el&&!placed){kids.push(<EffectPower key="zonyx-power"/>);placed=true;}
    kids.push(el&&!power.on&&(el.props.children==='Appliquer'||el.props.children==='Apply')?React.cloneElement(el,{disabled:true}):k);
   });
   if(!placed)kids.push(<EffectPower key="zonyx-power"/>);
   return React.cloneElement(c,{},<EffectStatus panelRef={ref}/>,...kids);
  }
  if(c.type!=='header')return c;
  return React.cloneElement(c,{},React.Children.map(c.props.children,p=>React.isValidElement<{'aria-label'?:string}>(p)&&p.type==='button'&&(p.props['aria-label']?.startsWith('Fermer')||p.props['aria-label']?.startsWith('Close'))?<span className="zonyx-effect-header-actions"><EffectHelp panelRef={ref}/>{p}</span>:colorEffectText(p)));
 });
 return <section {...props} data-effect-power={power.on?'on':'off'} ref={ref} style={{...style,minWidth:`min(${fw}px, calc(100vw - 32px))`,minHeight:`min(${fh}px, calc(100vh - 32px))`,...(box?{position:'fixed',...box,maxWidth:'none',maxHeight:'none'}:{})}} onPointerDown={e=>{const t=e.target as Element;if(t.closest('header')?.parentElement===ref.current&&!t.closest('button,input,select,textarea,a,[role="slider"]'))begin(e,'move');}} onPointerMove={e=>{const d=drag.current;if(d)setBox(fit(d.mode==='move'?{...d.box,left:d.box.left+e.clientX-d.x,top:d.box.top+e.clientY-d.y}:{...d.box,width:d.box.width+e.clientX-d.x,height:d.box.height+e.clientY-d.y}));}} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>{content}<button type="button" className={`zonyx-resize-grip${resizing?' is-resizing':''}`} aria-label={en?'Resize effect window':'Redimensionner la fenêtre d’effet'} title={en?'Drag to resize · Arrows: adjust':'Glisser pour redimensionner · Flèches : ajuster'} onDoubleClick={()=>{end();setBox(null);}} onPointerDown={e=>begin(e,'resize')} onKeyDown={e=>{if(e.key==='Home'){e.preventDefault();setBox(null);return;}if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const b=box??measure(),s=e.shiftKey?2:12;setBox(fit({...b,width:b.width+(e.key==='ArrowRight'?s:e.key==='ArrowLeft'?-s:0),height:b.height+(e.key==='ArrowDown'?s:e.key==='ArrowUp'?-s:0)}));}}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M18 2V18H2Z" fill="currentColor"/></svg></button></section>;
}
