import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Check,Mic,RefreshCw,Settings,ShieldCheck,Speaker,X} from 'lucide-react';
import {audioEngine,type AudioInputDevice,type AudioOutputDevice} from '../audio/engine';
import type {RecordingPreferences} from '../utils/uiStateStorage';
import {t,useI18n} from '../i18n';
import {gpuText} from '../i18n/gpu';
import {useGpuBloom} from '../utils/gpuBloom';
import {useAppPrefs} from '../utils/appPrefs';
import {LanguageSelect} from './LanguageSelect';
import {ThemeSelect} from './ThemeSelect';
import {AngryMascotEasterEgg} from './AngryMascotEasterEgg';
import './interfaceConsistency.css';
const ANGRY_EGG_CLICKS=10;
const ANGRY_EGG_WINDOW_MS=8000;
interface SettingsModalProps{open:boolean;selectedInputDeviceId:string;selectedOutputDeviceId:string;recordingSettings:RecordingPreferences;onSelectInputDevice:(id:string)=>void;onSelectOutputDevice:(id:string)=>void;onChangeRecordingSettings:(patch:Partial<RecordingPreferences>)=>void;onClose:()=>void;}
export const SettingsModal:React.FC<SettingsModalProps>=p=>{
 const {lang}=useI18n();
 const gpuCopy=gpuText[lang];
 const {active:gpuActive,info:gpuInfo,setEnabled:setGpuEnabled,refresh:refreshGpu}=useGpuBloom();
 const [appPrefs,patchAppPrefs]=useAppPrefs();
 const [inputs,setInputs]=useState<AudioInputDevice[]>([]),[outputs,setOutputs]=useState<AudioOutputDevice[]>([]),[supportsOutputSelect,setSupportsOutputSelect]=useState(false),[loading,setLoading]=useState(false),[statusMessage,setStatusMessage]=useState<string|null>(null),[angryEggOpen,setAngryEggOpen]=useState(false);
 const detectClicksRef=useRef({count:0,lastAt:0});
 const refreshDevices=useCallback(async()=>{
  setLoading(true);
  try{const res=await audioEngine.listAudioDevices();setInputs(res.inputs);setOutputs(res.outputs);setSupportsOutputSelect(res.supportsOutputSelect);
   if(res.inputs.length&&(!p.selectedInputDeviceId||!res.inputs.some(d=>d.deviceId===p.selectedInputDeviceId)))p.onSelectInputDevice(res.inputs[0].deviceId);
   if(res.outputs.length&&(!p.selectedOutputDeviceId||!res.outputs.some(d=>d.deviceId===p.selectedOutputDeviceId)))p.onSelectOutputDevice(res.outputs[0].deviceId);
  }catch{setStatusMessage(t('settings.listFail'));}finally{setLoading(false);}
 },[p.selectedInputDeviceId,p.selectedOutputDeviceId,p.onSelectInputDevice,p.onSelectOutputDevice]);
 useEffect(()=>{detectClicksRef.current={count:0,lastAt:0};if(!p.open)setAngryEggOpen(false);},[p.open]);
 useEffect(()=>{if(p.open){setStatusMessage(null);void refreshDevices();if(!gpuInfo.checked)void refreshGpu();}},[p.open,refreshDevices,gpuInfo.checked,refreshGpu]);
 const request=async()=>{
  const now=Date.now();
  const prev=detectClicksRef.current;
  const nextCount=now-prev.lastAt<=ANGRY_EGG_WINDOW_MS?prev.count+1:1;
  detectClicksRef.current={count:nextCount,lastAt:now};
  if(!appPrefs.disableEasterEggs&&nextCount>=ANGRY_EGG_CLICKS){
   detectClicksRef.current={count:0,lastAt:0};
   setAngryEggOpen(true);
   return;
  }
  if(loading)return;
  setLoading(true);setStatusMessage(null);try{const granted=await audioEngine.requestMicrophonePermission(p.selectedInputDeviceId||undefined);await refreshDevices();setStatusMessage(granted?t('settings.found'):t('settings.noMic'));}catch{setStatusMessage(t('settings.micFail'));}finally{setLoading(false);}
 };
 if(!p.open)return null;
 return <div role="dialog" aria-modal="true" aria-labelledby="settings-modal-title" className="zonyx-settings fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"><div className="zonyx-settings-panel">
  <header><Settings className="zonyx-settings-icon"/><h2 id="settings-modal-title">{t('settings.title')}</h2><button type="button" className="zonyx-settings-close" aria-label={t('settings.close')} onClick={p.onClose}><X/></button></header>
  <main>
   <section>
    <h3>{t('settings.interface')}</h3>
    <div className="zonyx-settings-grid"><LanguageSelect/><ThemeSelect/></div>
    <label className="zonyx-settings-check"><span>{gpuCopy.settingsLabel}</span><input type="checkbox" checked={gpuActive} disabled={!gpuInfo.capable} onChange={e=>setGpuEnabled(e.target.checked)}/></label>
    <p className="zonyx-settings-hint">{gpuInfo.capable?gpuCopy.settingsHelpCapable(gpuInfo.name):gpuCopy.settingsHelpUnavailable}</p>
   </section>
   <section>
    <h3>{t('settings.comfortTitle')}</h3>
    <div className="zonyx-settings-checks">
     {([
      ['disableEasterEggs',t('settings.disableEasterEggs')],
      ['disableZonyxAnimations',t('settings.disableZonyxAnim')],
      ['disableVisualFx',t('settings.disableVisualFx')],
      ['disableDecemberSnow',t('settings.disableDecemberSnow')],
      ['hideStudioClock',t('settings.hideStudioClock')],
      ['confirmBeforeClose',t('settings.confirmBeforeClose')],
     ] as const).map(([key,label])=><label className="zonyx-settings-check" key={key}><span>{label}</span><input type="checkbox" checked={appPrefs[key]} onChange={e=>patchAppPrefs({[key]:e.target.checked})}/></label>)}
    </div>
   </section>
   <section>
    <h3><Mic className="zonyx-settings-icon"/>{t('settings.inputTitle')}</h3>
    <div className="zonyx-settings-actions"><button type="button" onClick={()=>void request()}><ShieldCheck/><span>{t('settings.detect')}</span></button><button type="button" className="zonyx-settings-icon-btn" disabled={loading} aria-label={t('settings.refreshAria')} title={t('settings.refreshTitle')} onClick={()=>void refreshDevices()}><RefreshCw className={loading?'animate-spin':''}/></button></div>
    {statusMessage&&<p className="zonyx-settings-status" role="status">{statusMessage}</p>}
    <label className="zonyx-settings-field" htmlFor="settings-audio-input-select"><span>{t('settings.activeInput')}</span><select id="settings-audio-input-select" data-testid="settings-audio-input-select" value={p.selectedInputDeviceId} disabled={loading} onChange={e=>p.onSelectInputDevice(e.target.value)}>{inputs.length?inputs.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label}</option>):<option value="">{t('settings.defaultInput')}</option>}</select></label>
    {inputs.length>0&&<div className="zonyx-settings-devices">{inputs.map(d=><button type="button" key={d.deviceId} aria-pressed={d.deviceId===p.selectedInputDeviceId} onClick={()=>p.onSelectInputDevice(d.deviceId)}><span>{d.label}</span>{d.deviceId===p.selectedInputDeviceId&&<Check className="zonyx-settings-check-mark"/>}</button>)}</div>}
   </section>
   <section>
    <h3><Speaker className="zonyx-settings-icon"/>{t('settings.outputTitle')}</h3>
    <select id="settings-audio-output-select" data-testid="settings-audio-output-select" aria-label={t('settings.outputAria')} value={p.selectedOutputDeviceId} disabled={loading||!supportsOutputSelect||!outputs.length} onChange={e=>p.onSelectOutputDevice(e.target.value)}>{outputs.length?outputs.map(d=><option key={d.deviceId} value={d.deviceId}>{d.label}</option>):<option value="">{t('settings.defaultOutput')}</option>}</select>
    {!supportsOutputSelect&&<p className="zonyx-settings-hint">{t('settings.outputAuto')}</p>}
   </section>
   <section>
    <h3>{t('settings.processing')}</h3>
    <div className="zonyx-settings-checks">{([['echoCancellation',t('settings.echo')],['noiseSuppression',t('settings.noise')],['autoGainControl',t('settings.agc')]] as const).map(([key,label])=><label className="zonyx-settings-check" key={key}><span>{label}</span><input type="checkbox" checked={p.recordingSettings[key]} onChange={e=>p.onChangeRecordingSettings({[key]:e.target.checked})}/></label>)}</div>
   </section>
   <section>
    <h3>{t('settings.tutorialTitle')}</h3>
    <div className="zonyx-settings-tuto-row"><p className="zonyx-settings-hint">{t('settings.tutorialText')}</p><button type="button" onClick={()=>{p.onClose();window.dispatchEvent(new Event('zonyx:show-tutorial'));}}>{t('settings.tutorialBtn')}</button></div>
   </section>
  </main><footer><button type="button" className="zonyx-settings-ok" onClick={p.onClose}>{t('settings.ok')}</button></footer>
 </div><AngryMascotEasterEgg open={angryEggOpen} onClose={()=>setAngryEggOpen(false)}/></div>;
};
