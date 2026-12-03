import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import robotRawUrl from '../vault/x9c4j6p2?url';
import { RELEASE_ADDITIONS, RELEASE_FIXES } from '../releaseNotes';
import { aboutText, RELEASE_ADDITIONS_EN, RELEASE_FIXES_EN } from '../i18n/about';
import { useI18n } from '../i18n';
import { useVaultUrl } from '../utils/vault';
import { AboutRobot } from './AboutRobot';
import { AboutMusicWave } from './AboutMusicWave';
import { IconGithub, IconPaypal, IconTelegram } from './BrandIcons';
import { useMascotMood } from '../utils/zonyxMood';
import './aboutPresentation.css';
import './aboutLayout.css';
import './aboutFx.css';
import './zonyxMood.css';

interface InfoModalProps { open: boolean; onClose: () => void; }
export const APP_VERSION = 'v2.0';
const DEFAULT_WIDTH = 500;

export const InfoModal: React.FC<InfoModalProps> = ({ open, onClose }) => {
  const { lang } = useI18n();
  const mood = useMascotMood();
  const robotUrl = useVaultUrl(robotRawUrl, 'image/webp');
  const T = aboutText[lang];
  const additions = lang === 'en' ? RELEASE_ADDITIONS_EN : RELEASE_ADDITIONS;
  const fixes = lang === 'en' ? RELEASE_FIXES_EN : RELEASE_FIXES;
  const [communityError, setCommunityError] = useState(false);
  const [resizing, setResizing] = useState(false);
  const openCommunity = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const bridge = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (command: string, args: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
    if (!bridge) return;
    event.preventDefault();
    setCommunityError(false);
    void bridge.invoke('open_community_url', { url: event.currentTarget.href }).catch(() => setCommunityError(true));
  };
  const [box, setBox] = useState({ x: 0, y: 0, w: DEFAULT_WIDTH, h: 680 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const resize = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const w = Math.max(360, Math.min(DEFAULT_WIDTH, window.innerWidth - 24));
    const h = Math.max(320, Math.min(680, window.innerHeight - 24));
    setResizing(false);
    setBox({ w, h, x: Math.max(0, (window.innerWidth - w) / 2), y: Math.max(0, (window.innerHeight - h) / 2) });
    const clampToViewport = () => {
      setBox((b) => {
        const nw = Math.max(360, Math.min(b.w, window.innerWidth - 16));
        const nh = Math.max(320, Math.min(b.h, window.innerHeight - 16));
        return { w: nw, h: nh, x: Math.max(0, Math.min(window.innerWidth - nw, b.x)), y: Math.max(0, Math.min(window.innerHeight - nh, b.y)) };
      });
    };
    window.addEventListener('resize', clampToViewport);
    return () => { window.removeEventListener('resize', clampToViewport); drag.current = null; resize.current = null; };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const move = (e: MouseEvent) => {
      const d = drag.current;
      if (d) setBox((b) => ({ ...b, x: Math.max(0, Math.min(window.innerWidth - b.w, e.clientX - d.x)), y: Math.max(0, Math.min(window.innerHeight - b.h, e.clientY - d.y)) }));
      const r = resize.current;
      if (r) setBox((b) => ({ ...b, w: Math.max(360, Math.min(window.innerWidth - b.x - 8, r.w + e.clientX - r.x)), h: Math.max(320, Math.min(window.innerHeight - b.y - 8, r.h + e.clientY - r.y)) }));
    };
    const stop = () => { drag.current = null; resize.current = null; setResizing(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
    window.addEventListener('blur', stop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('blur', stop);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);
  if (!open) return null;
  return <div role="dialog" aria-modal="true" aria-labelledby="about-title" className="zonyx-about-dialog fixed z-50 rounded-xl border border-[var(--border-strong)] shadow-2xl flex flex-col overflow-hidden bg-[var(--bg-surface)] text-[var(--text-primary)]" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-grab select-none" onMouseDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; drag.current = { x: e.clientX - box.x, y: e.clientY - box.y }; }}>
      <h2 id="about-title" className="text-lg font-display font-bold"><span data-zonyx-brand="audio">Audio </span><span data-zonyx-brand="tool">Tool</span><span data-zonyx-brand="z">Z</span> <span className="zonyx-about-version">{APP_VERSION.split(' ')[0]}</span></h2>
      <button type="button" aria-label={T.close} onClick={onClose}><X size={18} /></button>
    </div>
    <div className="zonyx-about-body">
      <div className="zonyx-about-brand">
        <p className="zonyx-about-mood-phrase">{mood.thought[lang]}</p>
        <div className="zonyx-about-hero">
          <div className="zonyx-about-stage">
            <div className="zonyx-about-fx" aria-hidden="true"><span className="zonyx-about-fx-wave"><AboutMusicWave /></span></div>
            {(mood.image ?? robotUrl) && <AboutRobot src={(mood.image ?? robotUrl)!} alt={mood.alt[lang]} />}
          </div>
          <div className="zonyx-about-actions">
            <a className="zonyx-about-community" href="https://t.me/Audio_ToolZ" target="_blank" rel="noopener noreferrer" aria-label={T.telegram} title={T.telegram} onClick={openCommunity}><IconTelegram /><span>Telegram</span></a>
            <a className="zonyx-about-community" href="https://github.com/x-R0b0T-x/Audio-ToolZ" target="_blank" rel="noopener noreferrer" aria-label={T.github} title={T.github} onClick={openCommunity}><IconGithub /><span>GitHub</span></a>
            <a className="zonyx-about-community" href="https://www.paypal.com/ncp/payment/GAUJE54VM28T8" target="_blank" rel="noopener noreferrer" aria-label={T.donate} title={T.donate} onClick={openCommunity}><IconPaypal /><span>PayPal</span></a>
          </div>
        </div>
        {communityError && <p className="zonyx-about-community-error" role="alert">{T.linkError}</p>}
      </div>
      <section aria-labelledby="about-changelog-title" className="zonyx-about-changes">
        <h3 id="about-changelog-title" className="text-sm font-bold">{T.since}</h3>
        <div className="zonyx-about-scroll" role="region" aria-labelledby="about-changelog-title" tabIndex={0}>
          {([[T.additions, additions], [T.fixes, fixes]] as [string, string[]][]).map(([heading, items]) => <section key={heading}><h4 className="font-bold text-center mb-2 text-[var(--accent-secondary)]">{heading}</h4><ul className="list-disc pl-4 space-y-2">{items.map((item) => <li key={item}>{item}</li>)}</ul></section>)}
        </div>
      </section>
    </div>
    <div aria-label={T.resizeAria} title={T.resizeTitle} data-resizing={resizing ? 'true' : undefined} className="zonyx-about-resize absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize" onMouseDown={(e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      resize.current = { x: e.clientX, y: e.clientY, w: box.w, h: box.h };
      setResizing(true);
    }} />
  </div>;
};
