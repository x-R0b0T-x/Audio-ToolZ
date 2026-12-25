import {signedDb} from '../utils/presentationFormat';
import React,{useRef,useState} from 'react';
import {useI18n} from '../i18n';
import {tx} from '../i18n/uiStrings';
type Props={label:string;value:number;min:number;max:number;digits?:number;signed?:boolean;onCommit:(v:number)=>void};
export function NumericValue(p:Props){
 const {lang}=useI18n();
 const valWord=tx('valeur','value',lang);
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(''),done=useRef(false);
 const begin=()=>{done.current=false;setDraft(p.value.toFixed(p.digits??1));setEditing(true);};
 const finish=(cancel=false)=>{if(done.current)return;done.current=true;const text=draft.trim().replace(',','.'),v=Number(text);if(!cancel&&text&&Number.isFinite(v))p.onCommit(Math.max(p.min,Math.min(p.max,v)));setEditing(false);};
 return <span className="zonyx-value-entry" onDoubleClick={e=>{e.stopPropagation();if(!editing)begin();}}>{editing?<input type="text" inputMode="decimal" autoFocus aria-label={`${p.label} ${valWord}`} value={draft} onFocus={e=>e.currentTarget.select()} onChange={e=>setDraft(e.target.value)} onBlur={()=>finish()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();finish();}if(e.key==='Escape'){e.preventDefault();finish(true);}}}/>:<output tabIndex={0} aria-label={`${p.label} ${valWord}`} onKeyDown={e=>{if(e.key==='Enter'||e.key==='F2'){e.preventDefault();e.stopPropagation();begin();}}}>{p.signed?signedDb(p.value,p.digits??1):p.value.toFixed(p.digits??1)}</output>}</span>;
}
