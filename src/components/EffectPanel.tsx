import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import { isApplyLabel, isCancelLabel, isCloseAriaLabel, tx } from '../i18n/uiStrings';
import {constrainPanel,type PanelBox} from './effectUiMath';
import {EffectHelp} from './EffectHelp';
import {EffectStatus} from './EffectStatus';
import {EffectPower} from './EffectPower';
import {colorEffectText} from './EffectName';
import {useEffectPower} from '../utils/effectPower';
import {useMasteringHost} from '../utils/masteringHost';
import {useI18n} from '../i18n';
import './effectPanel.css';
import './effectPower.css';
type Props=React.ComponentPropsWithoutRef<'section'>&{minWidth?:number;minHeight?:number;exactMin?:boolean};
 export function EffectPanel({children,minWidth=520,minHeight=320,exactMin=false,style,...props}:Props){
 const legacy=props.className?.includes('zonyx-legacy'),mw=exactMin?minWidth:Math.max(minWidth,legacy?520:900),mh=exactMin?minHeight:Math.max(minHeight,legacy?320:480);
 const power=useEffectPower(),masteringHost=useMasteringHost(),embedded=Boolean(masteringHost?.embedded),{lang}=useI18n();
 const ref=useRef<HTMLElement>(null),drag=useRef<{mode:'move'|'resize';x:number;y:number;box:PanelBox}|null>(null),[box,setBox]=useState<PanelBox|null>(null),[resizing,setResizing]=useState(false),[floor,setFloor]=useState<{w:number;h:number}|null>(null);
 useLayoutEffect(()=>{if(embedded||exactMin)return;const r=ref.current?.getBoundingClientRect();if(r&&r.width>0&&r.height>0)setFloor({w:Math.ceil(r.width),h:Math.ceil(r.height)});},[embedded,exactMin]);
 useEffect(()=>{const main=ref.current?.querySelector(':scope > main');if(!main)return;if(power.on)main.removeAttribute('inert');else main.setAttribute('inert','');return()=>main.removeAttribute('inert');},[power.on]);
 const fw=exactMin?mw:Math.max(mw,floor?.w??0),fh=exactMin?mh:Math.max(mh,floor?.h??0);
 const fit=(b:PanelBox)=>constrainPanel(b,innerWidth,innerHeight,fw,fh);
 const measure=():PanelBox=>{const r=ref.current!.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width,height:r.height};};
 useEffect(()=>{if(embedded)return;const resize=()=>setBox(b=>b?constrainPanel(b,innerWidth,innerHeight,fw,fh):null);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize);},[fw,fh,embedded]);
 const begin=(e:React.PointerEvent<HTMLElement>,mode:'move'|'resize')=>{if(embedded||e.button!==0)return;e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);const b=fit(measure());setResizing(mode==='resize');drag.current={mode,x:e.clientX,y:e.clientY,box:b};setBox(b);};
 const end=()=>{drag.current=null;setResizing(false);};
 let applyAction:((e:React.MouseEvent<HTMLButtonElement>)=>void)|null=null;
 React.Children.forEach(children,c=>{
  if(!React.isValidElement<{children?:React.ReactNode}>(c)||c.type!=='footer')return;
  React.Children.forEach(c.props.children,k=>{
   const el=React.isValidElement<{children?:React.ReactNode;disabled?:boolean;onClick?:React.MouseEventHandler<HTMLButtonElement>}>(k)&&k.type==='button'?k:null;
   const label=typeof el?.props.children==='string'?el.props.children.trim():'';
   if(el&&isApplyLabel(label)){
    const wasDisabled=Boolean(el.props.disabled),origClick=el.props.onClick;
    applyAction=(e:React.MouseEvent<HTMLButtonElement>)=>{if(!wasDisabled&&origClick)origClick(e);else masteringHost?.onMinimizeFallback();};
   }
  });
 });
 const content=React.Children.map(children,c=>{
  if(!React.isValidElement<{children?:React.ReactNode}>(c))return c;
  if(c.type==='footer'){
   let placed=false;const kids:React.ReactNode[]=[];
   React.Children.forEach(c.props.children,k=>{
    const el=React.isValidElement<{children?:React.ReactNode;disabled?:boolean;onClick?:React.MouseEventHandler<HTMLButtonElement>}>(k)&&k.type==='button'?k:null;
    const label=typeof el?.props.children==='string'?el.props.children.trim():'';
    if(masteringHost&&el&&isCancelLabel(label))return;
    if(el&&!placed){kids.push(<EffectPower key="zonyx-power"/>);placed=true;}
    if(masteringHost&&el&&isApplyLabel(label)){const wasDisabled=Boolean(el.props.disabled),origClick=el.props.onClick;kids.push(React.cloneElement(el,{disabled:false,children:masteringHost.minimizeLabel,onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{if(!wasDisabled&&origClick)origClick(e);else masteringHost.onMinimizeFallback();}}));return;}
    kids.push(el&&!power.on&&isApplyLabel(label)?React.cloneElement(el,{disabled:true}):k);
   });
   if(!placed)kids.push(<EffectPower key="zonyx-power"/>);
   return React.cloneElement(c,{},<EffectStatus panelRef={ref}/>,...kids);
  }
  if(c.type!=='header')return c;
  return React.cloneElement(c,{},React.Children.map(c.props.children,p=>{
   if(React.isValidElement<{'aria-label'?:string;onClick?:React.MouseEventHandler<HTMLButtonElement>}>(p)&&p.type==='button'&&isCloseAriaLabel(p.props['aria-label'])){
    if(embedded)return <span className="zonyx-effect-header-actions"><EffectHelp panelRef={ref}/></span>;
    const closeBtn=masteringHost&&applyAction?React.cloneElement(p,{onClick:(e:React.MouseEvent<HTMLButtonElement>)=>applyAction!(e)}):p;
    return <span className="zonyx-effect-header-actions"><EffectHelp panelRef={ref}/>{closeBtn}</span>;
   }
   return colorEffectText(p);
  }));
 });
 const panelClass=`${props.className??''}${embedded?' zonyx-embedded-panel':''}`.trim();
 const panelStyle=embedded?style:{...style,minWidth:`min(${fw}px, calc(100vw - 32px))`,minHeight:`min(${fh}px, calc(100vh - 32px))`,...(box?{position:'fixed' as const,...box,maxWidth:'none',maxHeight:'none'}:{})};
 return <section {...props} className={panelClass} data-effect-power={power.on?'on':'off'} ref={ref} style={panelStyle} onPointerDown={e=>{if(embedded)return;const t=e.target as Element;if(t.closest('header')?.parentElement===ref.current&&!t.closest('button,input,select,textarea,a,[role="slider"]'))begin(e,'move');}} onPointerMove={e=>{const d=drag.current;if(d)setBox(fit(d.mode==='move'?{...d.box,left:d.box.left+e.clientX-d.x,top:d.box.top+e.clientY-d.y}:{...d.box,width:d.box.width+e.clientX-d.x,height:d.box.height+e.clientY-d.y}));}} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>{content}{!embedded&&<button type="button" className={`zonyx-resize-grip${resizing?' is-resizing':''}`} aria-label={tx("Redimensionner la fenêtre d’effet", "Resize effect window", lang)} title={tx("Glisser pour redimensionner · Flèches : ajuster", "Drag to resize · Arrows: adjust", lang)} onDoubleClick={()=>{end();setBox(null);}} onPointerDown={e=>begin(e,'resize')} onKeyDown={e=>{if(e.key==='Home'){e.preventDefault();setBox(null);return;}if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const b=box??measure(),s=e.shiftKey?2:12;setBox(fit({...b,width:b.width+(e.key==='ArrowRight'?s:e.key==='ArrowLeft'?-s:0),height:b.height+(e.key==='ArrowDown'?s:e.key==='ArrowUp'?-s:0)}));}}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M18 2V18H2Z" fill="currentColor"/></svg></button>}</section>;
}
