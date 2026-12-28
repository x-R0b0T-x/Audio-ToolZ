import {useSyncExternalStore} from 'react';
import { tx } from '../i18n/uiStrings';
import {createPortal} from 'react-dom';
import waitImage from '../medias/wait.webp?url';
import {useI18n} from '../i18n';
import {useThemedZonyxSrc} from '../utils/themedZonyx';
import {subscribeFileOpening,getOpeningSnapshot,getWelcomeSnapshot} from '../utils/fileOpening.mjs';
export const FILE_OPENING_MESSAGE='Chargement du fichier en cours, veuillez patienter...';
export function FileOpeningMessage(){const {lang}=useI18n();return <p className="zonyx-opening-message" role="status" aria-live="polite" aria-atomic="true"><span className="zonyx-opening-sr">{tx(FILE_OPENING_MESSAGE,'Loading audio file, please wait...',lang)}</span><span aria-hidden="true">{tx("Chargement du fichier en cours, veuillez patienter", "Loading audio file, please wait", lang)}<span className="zonyx-opening-dots"><span>.</span><span>.</span><span>.</span></span></span></p>;}
export function FileOpeningOverlay(){
 const count=useSyncExternalStore(subscribeFileOpening,getOpeningSnapshot,()=>0),welcome=useSyncExternalStore(subscribeFileOpening,getWelcomeSnapshot,()=>false);
 const themedWait=useThemedZonyxSrc('wait',waitImage);
 return count&&!welcome?createPortal(<div className="zonyx-opening-progress" aria-busy="true"><img src={themedWait} alt="" draggable={false}/><FileOpeningMessage/></div>,document.body):null;
}
