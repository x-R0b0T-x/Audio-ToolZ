import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {audioEngine} from '../audio/engine';
import {renderSignalsmith} from '../audio/signalsmithPitcher';
import {advanceScanScroll,scanVerdict} from './scanPresentation.mjs';
import {reportDetectedGpuData} from '../utils/gpuBloom';
import {useI18n} from '../i18n';
import {configScanText} from '../i18n/configScan';
import './configurationScan.css';
type Row={title:string;lines:string[];state:'info'|'ok'|'unknown'|'error'|'warning'};
function lines(value:unknown,headings:Record<string,string>,colon:string):string[]{const entries=Array.isArray(value)?value:value&&typeof value==='object'?[value]:[];return entries.flatMap(entry=>entry&&typeof entry==='object'?Object.entries(entry).filter(([,v])=>v!==null&&v!==undefined&&String(v).trim()!=='').map(([k,v])=>`${headings[k]??k}${colon}${String(v)}`):[]);}
export function ConfigurationScan(){
 const {lang}=useI18n();
 const T=configScanText[lang];
 const [rows,setRows]=useState<Row[]>([]),[phase,setPhase]=useState(T.init),[scanDone,setScanDone]=useState(false),[finished,setFinished]=useState(false),[verdict,setVerdict]=useState<'pending'|'success'|'warning'|'error'>('pending'),[detail,setDetail]=useState(''),[host,setHost]=useState<HTMLElement|null>(null),[sbActive,setSbActive]=useState(false);
 const viewport=useRef<HTMLDivElement>(null),follow=useRef(true),scanDoneRef=useRef(false);
 useEffect(()=>{setHost(viewport.current?.closest('.zonyx-tuto')?.querySelector<HTMLElement>('.zonyx-tuto-art')??null);},[]);
 useEffect(()=>{
  const aborter=new AbortController();
  const append=(r:Row)=>{if(!aborter.signal.aborted)setRows(old=>[...old,r]);};
  const scan=async()=>{
   const bridge=window.__TAURI_INTERNALS__;
   if(!bridge){append({title:T.pcTitle,lines:[T.winOnly],state:'unknown'});setVerdict('error');setDetail(T.unavailableDetail);setPhase(T.unavailablePhase);scanDoneRef.current=true;setScanDone(true);return;}
   for(const [section,title] of [['board',T.board],['cpu',T.cpu],['ram',T.ram],['gpu',T.gpu],['audio',T.audio]]){
    if(aborter.signal.aborted)return;setPhase(T.reading(title));
    try{const data=await bridge.invoke('scan_configuration_section',{section});if(aborter.signal.aborted)return;if(section==='gpu')reportDetectedGpuData(data);const detected=lines(data,T.headings,T.colon);append({title,lines:detected.length?detected:[T.notDetected],state:detected.length?'info':'unknown'});}
    catch{append({title,lines:[T.notDetectedOrUnavailable],state:'unknown'});}
   }
   if(aborter.signal.aborted)return;setPhase(T.engineCheck);
   try{
    const devices=await audioEngine.listAudioDevices();if(aborter.signal.aborted)return;
    append({title:T.devices,lines:[...devices.outputs.map(d=>`${d.deviceId==='default'?T.outDefault:T.out}${T.colon}${d.label||T.unnamed}`),...devices.inputs.map(d=>`${d.deviceId==='default'?T.inDefault:T.inp}${T.colon}${d.label||T.unnamed}`)],state:devices.outputs.length?'info':'unknown'});
    if(!devices.outputs.length)throw Error(T.noOutput);
    const silent=[new Float32Array(24000),new Float32Array(24000)];
    const rendered=await renderSignalsmith(silent,48000,1,0,aborter.signal);if(aborter.signal.aborted)return;
    if(rendered.length!==2||rendered.some(c=>c.length!==24000||c.some(v=>!Number.isFinite(v))))throw Error(T.invalidAudio);
    append({title:T.engineTitle,lines:[T.engineOk],state:'ok'});
    setPhase(T.benchPhase);
    const probe=Array.from({length:2},()=>Float32Array.from({length:48000},(_,i)=>.1*Math.sin(2*Math.PI*440*i/48000)));
    const started=performance.now(),bench=await renderSignalsmith(probe,48000,1,3,aborter.signal),elapsed=performance.now()-started;if(aborter.signal.aborted)return;
    if(bench.length!==2||bench.some(c=>c.length!==48000||c.some(v=>!Number.isFinite(v))))throw Error(T.invalidBench);
    const decision=scanVerdict(true,elapsed,1000);
    append({title:T.timeTitle,lines:[T.timeLine((elapsed/1000).toLocaleString(T.locale,{maximumFractionDigits:2})),T.timeNote],state:decision==='warning'?'warning':'info'});
    setVerdict(decision);setPhase(T.done);
   }catch(e){if(aborter.signal.aborted)return;const reason=e instanceof Error?e.message:String(e);append({title:T.auditTitle,lines:[reason,T.auditFail],state:'error'});setVerdict('error');setDetail(reason);setPhase(T.incomplete);}
   if(!aborter.signal.aborted){scanDoneRef.current=true;setScanDone(true);}
  };void scan();return()=>aborter.abort();
 },[]);
 useEffect(()=>{
  const node=viewport.current;if(!node)return;
  const leave=()=>{follow.current=false;if(scanDoneRef.current)setFinished(true);};
  const atEnd=()=>node.scrollHeight-node.clientHeight-node.scrollTop<4;
  const wheel=(e:WheelEvent)=>{if(e.deltaY<0)leave();};
  const keys=(e:KeyboardEvent)=>{if(['ArrowUp','PageUp','Home'].includes(e.key))leave();};
  const press=(e:PointerEvent)=>{if(e.target===node&&e.offsetX>=node.clientWidth)leave();};
  const scrolled=()=>{if(atEnd())follow.current=true;};
  let barHover=false,barDrag=false;
  const onBar=(x:number,y:number)=>{const r=node.getBoundingClientRect();return node.scrollHeight>node.clientHeight&&x>=r.left+node.clientLeft+node.clientWidth-4&&x<=r.right+6&&y>=r.top&&y<=r.bottom;};
  const syncBar=()=>setSbActive(barDrag||barHover);
  const moveBar=(e:MouseEvent|PointerEvent)=>{if(barDrag&&(e.buttons&1)===0)barDrag=false;barHover=onBar(e.clientX,e.clientY);syncBar();};
  const leaveBar=()=>{if(barDrag)barDrag=false;barHover=false;syncBar();};
  const downBar=(e:MouseEvent|PointerEvent)=>{if(e.button===0&&onBar(e.clientX,e.clientY)){barDrag=true;syncBar();}};
  const upBar=(e?:MouseEvent|PointerEvent)=>{if(!barDrag)return;barDrag=false;if(e&&'clientX'in e)barHover=onBar(e.clientX,e.clientY);else barHover=false;syncBar();};
  const onBlurBar=()=>upBar();
  node.addEventListener('wheel',wheel,{passive:true});node.addEventListener('touchmove',leave,{passive:true});node.addEventListener('keydown',keys);node.addEventListener('pointerdown',press);node.addEventListener('scroll',scrolled,{passive:true});
  node.addEventListener('pointermove',moveBar,{passive:true});node.addEventListener('mousemove',moveBar,{passive:true});node.addEventListener('pointerover',moveBar,{passive:true});node.addEventListener('mouseover',moveBar,{passive:true});node.addEventListener('pointerleave',leaveBar);node.addEventListener('mouseleave',leaveBar);node.addEventListener('pointerdown',downBar);node.addEventListener('mousedown',downBar);window.addEventListener('mousemove',moveBar,{capture:true,passive:true});window.addEventListener('pointerup',upBar,true);window.addEventListener('mouseup',upBar,true);window.addEventListener('pointercancel',upBar,true);window.addEventListener('blur',onBlurBar);
  return()=>{node.removeEventListener('wheel',wheel);node.removeEventListener('touchmove',leave);node.removeEventListener('keydown',keys);node.removeEventListener('pointerdown',press);node.removeEventListener('scroll',scrolled);node.removeEventListener('pointermove',moveBar);node.removeEventListener('mousemove',moveBar);node.removeEventListener('pointerover',moveBar);node.removeEventListener('mouseover',moveBar);node.removeEventListener('pointerleave',leaveBar);node.removeEventListener('mouseleave',leaveBar);node.removeEventListener('pointerdown',downBar);node.removeEventListener('mousedown',downBar);window.removeEventListener('mousemove',moveBar,true);window.removeEventListener('pointerup',upBar,true);window.removeEventListener('mouseup',upBar,true);window.removeEventListener('pointercancel',upBar,true);window.removeEventListener('blur',onBlurBar);};
 },[]);
 useEffect(()=>{
  if(!scanDone||finished)return;
  const timer=window.setTimeout(()=>{
   const node=viewport.current;
   if(node)node.scrollTop=Math.max(0,node.scrollHeight-node.clientHeight);
   setFinished(true);
  },900);
  return()=>window.clearTimeout(timer);
 },[scanDone,finished]);
 useEffect(()=>{
  const node=viewport.current;if(!node)return;let frame=0,last:number|null=null;
  const completeIfReady=()=>{if(scanDoneRef.current)setFinished(true);};
  if(!follow.current){completeIfReady();return;}
  const tick=(now:number)=>{if(!follow.current)return;const target=Math.max(0,node.scrollHeight-node.clientHeight);if(matchMedia('(prefers-reduced-motion: reduce)').matches){node.scrollTo({top:target,behavior:'auto'});completeIfReady();return;}const elapsed=last===null?0:now-last;last=now;const before=node.scrollTop,next=advanceScanScroll(before,target,elapsed);node.scrollTop=next;const stuck=next>before&&Math.abs(node.scrollTop-before)<.05;if(target-node.scrollTop>2&&!stuck)frame=requestAnimationFrame(tick);else{node.scrollTop=target;completeIfReady();}};
  frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame);
 },[rows,scanDone]);
 const result=verdict==='success'?T.success:verdict==='warning'?T.warning:T.error;
 return <><div className="zonyx-tuto-bubble"><div className="zonyx-config-frame"><p className="zonyx-config-private">{T.private}</p><div className="zonyx-config-status" role="status" aria-live="polite">{!finished?<><span>{T.checkingFirst}</span><span className="zonyx-scan-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></>:phase}</div><p className="zonyx-config-phase">{!finished?phase:T.viewResults}</p><div ref={viewport} className="zonyx-config-list" data-scan-finished={finished?'true':undefined} data-sb-active={finished&&sbActive?'true':undefined} tabIndex={0} aria-label={T.ariaResults} aria-busy={!finished}>{rows.map((row,i)=><section key={i} data-state={row.state}><h4>{row.title}</h4>{row.lines.map((line,j)=><p key={j}>{line}</p>)}</section>)}</div></div></div>{finished&&host&&createPortal(<div className="zonyx-config-result" data-verdict={verdict} title={verdict==='error'?detail:verdict==='warning'?T.slow:undefined} role="status" aria-live="polite"><p>{result}</p></div>,host)}</>;
}
