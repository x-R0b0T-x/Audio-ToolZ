import React from 'react';
import { tx } from '../i18n/uiStrings';
import type {Band} from '../audio/advancedDsp';
import {colors} from '../audio/advancedDsp';
import {useI18n} from '../i18n';
import {useThemePalette} from '../utils/themePalette';
import './filterShapeColors.css';
const isMatrix=()=>document.documentElement.getAttribute('data-theme')==='matrix';
export const MATRIX_BAND_COLORS=['#00ff41','#b8ff57','#7dffa0','#00c83a','#9dff7a','#39ff88','#d4ff8a'];
const shapes=[['off','Désactivé','Off','M8 6L56 26M8 26L56 6'],['peaking','Cloche','Bell','M2 26H15C24 26 24 5 32 5S40 26 49 26H62'],['lowshelf','Plateau grave','Low shelf','M2 6H20C32 6 29 26 43 26H62'],['highshelf','Plateau aigu','High shelf','M2 26H20C32 26 29 6 43 6H62'],['highpass','Coupe-bas','High-pass','M2 28C18 28 18 6 33 6H62'],['lowpass','Coupe-haut','Low-pass','M2 6H31C46 6 46 28 62 28'],['bandpass','Passe-bande','Band-pass','M2 28C20 28 20 6 32 6S44 28 62 28'],['notch','Notch','Notch','M2 6H15C25 6 24 28 32 28S39 6 49 6H62']] as const;
export function FilterShape(p:{value:NonNullable<Band['type']>;index:number;initial?:NonNullable<Band['type']>;onChange:(v:NonNullable<Band['type']>)=>void}){
 const {lang}=useI18n(),pal=useThemePalette(),palette=pal.eqBands,col=palette[p.index]??colors[p.index];
  const current=shapes.find(s=>s[0]===p.value)??shapes[1];
 const icon=(d:string)=><svg viewBox="0 0 64 32" aria-hidden="true"><path d={d} fill="none" stroke={col} strokeWidth="2.5" strokeLinecap="round"/></svg>;
 return <details className="zonyx-filter-shape" style={{'--zonyx-band-color':col} as React.CSSProperties}><summary aria-label={`${tx("Bande", "Band", lang)} ${p.index+1} : ${tx(current[1],current[2],lang)}`} title={tx(current[1],current[2],lang)} onDoubleClick={e=>{if(!p.initial)return;e.preventDefault();p.onChange(p.initial);e.currentTarget.closest('details')?.removeAttribute('open');}}>{icon(current[3])}</summary><div className="zonyx-shape-options" role="group" aria-label={tx("Forme du filtre", "Filter shape", lang)}>{shapes.map(([value,labelFr,labelEn,d])=>{const label=tx(labelFr,labelEn,lang);return <button type="button" key={value} aria-label={label} title={label} aria-pressed={p.value===value} onClick={e=>{p.onChange(value);e.currentTarget.closest('details')?.removeAttribute('open');}}>{icon(d)}</button>;})}</div></details>;
}
