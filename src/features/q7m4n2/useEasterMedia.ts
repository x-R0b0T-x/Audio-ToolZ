import {useEffect,useRef,useState} from 'react';
import {audioEngine} from '../../audio/engine';
import {getLang} from '../../i18n';
import robotRawUrl from '../../vault/x9c4j6p2?url';
import musicRawUrl from '../../vault/b2w5t8v3?url';
import {resolveVaultBuffer,useVaultUrl} from '../../utils/vault';
export const EASTER_MEDIA={robot:robotRawUrl,audio:musicRawUrl};
export function useEasterMedia(){
 const [attempt,setAttempt]=useState(0),[problem,setProblem]=useState('');
 const robot=useRef<HTMLImageElement>(null),samples=useRef<Float32Array|null>(null),pulse=useRef(0);
 const robotSrc=useVaultUrl(robotRawUrl,'image/webp');
 useEffect(()=>{
  const controller=new AbortController(),reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
  let stop:(()=>void)|undefined,lastScale=-1;setProblem('');
  void(async()=>{
   const decodedAudio=await resolveVaultBuffer(musicRawUrl,controller.signal);
   const end=await audioEngine.playAuxiliaryLoop(decodedAudio,{signal:controller.signal,onWaveform:value=>{samples.current=value;},onPulse:value=>{
    pulse.current=value;
    const scale=1+(reduced.matches?0:.24*value);
    if(robot.current&&Math.abs(scale-lastScale)>.004){lastScale=scale;robot.current.style.setProperty('scale',String(scale));}
   }});
   if(controller.signal.aborted)end();else stop=end;
  })().catch(()=>{if(!controller.signal.aborted)setProblem(getLang()==='en'?'Audio playback unavailable. Try again.':'Lecture du son indisponible. Réessayez.');});
  return()=>{controller.abort();stop?.();robot.current?.style.removeProperty('scale');};
 },[attempt]);
 return {robot,robotSrc,samples,pulse,problem,retry:()=>setAttempt(n=>n+1),reportError:setProblem};
}
