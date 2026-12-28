import {WelcomeArtwork} from './WelcomeArtwork';
import {useThemePalette} from '../utils/themePalette';
import { getLocale, tx } from '../i18n/uiStrings';
import { DecemberSnow } from './DecemberSnow';
import React, { useCallback, useEffect, useRef } from 'react';
import { FileAudio, Plus, X } from 'lucide-react';
import { findTrackAtSample } from '../audio/cueSheet';
import { computeWaveformPeaks, formatTimecode } from '../audio/dsp';
import type { AudioDocument, AudioSelection, KickCandidateDiagnostic } from '../audio/types';
import { BrandLogo } from './BrandLogo';
import {EasterEggHost} from '../features/q7m4n2/EasterEgg';
import { useWaveformInteractions } from '../utils/useWaveformInteractions';
import {useOverviewNavigation} from '../utils/useOverviewNavigation';
import { drawShadedBar, makeShadeTable, zoomBlend } from '../utils/waveformShading';
import { queryWaveformMinMax } from '../utils/waveformMipmap';
import { refinedBpmInfo } from '../utils/refinedBpm';
import { useI18n } from '../i18n';
import foundryBrushedSteelUrl from '../assets/themes/foundry/armor-steel-seamless.webp';
import foundryBoltHexUrl from '../assets/themes/foundry/bolt-hex.webp';
import candyBubbleGemUrl from '../assets/themes/candy/bubble-gem.webp';
import metallicBrushedUrl from '../assets/themes/metallic/brushed-aluminum.webp';
import metallicWeldUrl from '../assets/themes/metallic/weld-corner.webp';
import matrixChassisUrl from '../assets/themes/matrix/crt-chassis-bg.webp';
import matrixEmblemUrl from '../assets/themes/matrix/matrix-emblem.webp';
import dreamEmblemUrl from '../assets/themes/dream/dream-emblem.webp';

let foundrySteelImg: HTMLImageElement | null = null;
let foundryBoltImg: HTMLImageElement | null = null;
let candyBubbleImg: HTMLImageElement | null = null;
let metallicBrushedImg: HTMLImageElement | null = null;
let metallicWeldImg: HTMLImageElement | null = null;
let matrixChassisImg: HTMLImageElement | null = null;
let matrixEmblemImg: HTMLImageElement | null = null;
let dreamEmblemImg: HTMLImageElement | null = null;
let foundryAssetsListeners = new Set<() => void>();
function ensureFoundryCanvasAssets(onLoad: () => void) {
  if (typeof Image === 'undefined') return;
  if (!foundrySteelImg) {
    foundrySteelImg = new Image();
    foundrySteelImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    foundrySteelImg.src = foundryBrushedSteelUrl;
  }
  if (!foundryBoltImg) {
    foundryBoltImg = new Image();
    foundryBoltImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    foundryBoltImg.src = foundryBoltHexUrl;
  }
  if (!candyBubbleImg) {
    candyBubbleImg = new Image();
    candyBubbleImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    candyBubbleImg.src = candyBubbleGemUrl;
  }
  if (!metallicBrushedImg) {
    metallicBrushedImg = new Image();
    metallicBrushedImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    metallicBrushedImg.src = metallicBrushedUrl;
  }
  if (!metallicWeldImg) {
    metallicWeldImg = new Image();
    metallicWeldImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    metallicWeldImg.src = metallicWeldUrl;
  }
  if (!matrixChassisImg) {
    matrixChassisImg = new Image();
    matrixChassisImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    matrixChassisImg.src = matrixChassisUrl;
  }
  if (!matrixEmblemImg) {
    matrixEmblemImg = new Image();
    matrixEmblemImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    matrixEmblemImg.src = matrixEmblemUrl;
  }
  if (!dreamEmblemImg) {
    dreamEmblemImg = new Image();
    dreamEmblemImg.onload = () => {
      foundryAssetsListeners.forEach((fn) => fn());
    };
    dreamEmblemImg.src = dreamEmblemUrl;
  }
  if (!foundrySteelImg.complete || !foundryBoltImg.complete || !candyBubbleImg.complete || !metallicBrushedImg.complete || !metallicWeldImg.complete || !matrixChassisImg.complete || !matrixEmblemImg.complete || !dreamEmblemImg.complete) {
    foundryAssetsListeners.add(onLoad);
  } else {
    foundryAssetsListeners.delete(onLoad);
  }
}

export type SelectionChangeReason =
  | 'new'
  | 'resize-start'
  | 'resize-end'
  | 'cursor'
  | 'cursor-drag';

interface WaveformViewProps {
  onRestartPlayback?: (sample:number)=>void;
  isLooping?: boolean;
  documents: AudioDocument[];
  activeDocId: string | null;
  isPlaying: boolean;
  isRecording: boolean;
  controlOpen?: boolean;
  showKickDiagnostics?: boolean;
  enabledChannels: [boolean, boolean];
  getPlayheadSample: () => number;
  getRecordingPreview: () => Float32Array;
  onToggleChannel: (channelIdx: 0 | 1) => void;
  onToggleSnapToBeats: () => void;
  onSelectDocument: (id: string) => void;
  onCloseDocument: (id: string) => void;
  onSelectionChange: (
    selection: AudioSelection,
    reason: SelectionChangeReason
  ) => void;
  onSelectionCommit?: (
    selection: AudioSelection,
    reason: SelectionChangeReason
  ) => void;
  onViewRangeChange: (viewStart: number, viewEnd: number) => void;
  onOpenFile: () => void;
  onNewEmpty: () => void;
  onStartRecord: () => void;
}

const WaveformContent: React.FC<WaveformViewProps> = ({
  documents,
  onRestartPlayback,
  isLooping,
  activeDocId,
  isPlaying,
  isRecording,
  showKickDiagnostics = false,
  enabledChannels,
  getPlayheadSample,
  getRecordingPreview,
  onToggleChannel,
  onToggleSnapToBeats,
  onSelectDocument,
  onCloseDocument,
  onSelectionChange,
  onSelectionCommit,
  onViewRangeChange,
  onNewEmpty,
}) => {
  const { lang } = useI18n();
  const langRef = useRef(lang);
  langRef.current = lang;
  const en = lang === 'en';
  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  const overviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const dragModeRef = useRef<
    'none' | 'resize-start' | 'resize-end' | 'overview'
  >('none');
  const dragAnchorSampleRef = useRef<number>(0);
  const latestSelectionRef = useRef<AudioSelection>({
    startSample: 0,
    endSample: 0,
  });
  const activeDocRef = useRef<AudioDocument | null>(activeDoc);
  activeDocRef.current = activeDoc;
  const onViewRangeChangeRef = useRef(onViewRangeChange);
  onViewRangeChangeRef.current = onViewRangeChange;

  const [hoverEdge, setHoverEdge] = React.useState<'start' | 'end' | null>(
    null
  );
  const [hoverSnapSample, setHoverSnapSample] = React.useState<number | null>(
    null
  );
  const [hoverDiag, setHoverDiag] = React.useState<{
    cand: KickCandidateDiagnostic;
    x: number;
  } | null>(null);

  useWaveformInteractions({ canvas: mainCanvasRef, doc: activeDoc, isRecording, isLooping,
    onSelectionChange, onSelectionCommit, onViewRangeChange, onRestartPlayback });

  const overviewRangeRef=useOverviewNavigation({canvas:overviewCanvasRef,doc:activeDoc,isRecording,isLooping,onViewRangeChange});

  const themeCacheRef = useRef({
    key: '',
    lastMs: -Infinity,
    bg: '#13151c',
    grid: 'rgba(127, 135, 166, 0.16)',
    waveL: '#bd93f9',
    waveR: '#45f882',
    selBg: 'rgba(189, 147, 249, 0.20)',
    selBorder: '#8be9fd',
    playheadColor: '#f8f8f2',
    borderSubtle: '#35394b',
    surfaceBg: '#1f222d',
    recordColor: '#fb4d6d',
    foundryTheme: false,
    candyTheme: false,
    metallicTheme: false,
    matrixTheme: false,
    dreamTheme: false,
  });
  const mainStaticCacheRef = useRef<{
    canvas: HTMLCanvasElement | null;
    key: string;
    channelsRef: Float32Array[] | null;
  }>({ canvas: null, key: '', channelsRef: null });
  const overviewStaticCacheRef = useRef<{
    canvas: HTMLCanvasElement | null;
    key: string;
    channelsRef: Float32Array[] | null;
  }>({ canvas: null, key: '', channelsRef: null });
  const peakScratchRef = useRef<{ min: Float32Array; max: Float32Array }>({
    min: new Float32Array(2048),
    max: new Float32Array(2048),
  });

  const readThemeColors = () => {
    const tc = themeCacheRef.current;
    if (typeof window === 'undefined') return tc;
    const now = performance.now();
    const root = document.documentElement;
    const key = `${root.getAttribute('data-theme') ?? ''}|${root.className}`;
    if (key === tc.key && now - tc.lastMs < 1000) return tc;
    const style = getComputedStyle(root);
    const get = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    tc.bg = get('--wave-bg', '#13151c');
    tc.grid = get('--wave-grid', 'rgba(127, 135, 166, 0.16)');
    tc.waveL = get('--wave-left', '#bd93f9');
    tc.waveR = get('--wave-right', '#45f882');
    tc.selBg = get('--wave-selection', 'rgba(189, 147, 249, 0.20)');
    tc.selBorder = get('--wave-selection-border', '#8be9fd');
    tc.playheadColor = get('--playhead', '#f8f8f2');
    tc.borderSubtle = get('--border-subtle', '#35394b');
    tc.surfaceBg = get('--bg-surface', '#1f222d');
    tc.recordColor = get('--record-color', '#fb4d6d');
    tc.foundryTheme = root.getAttribute('data-theme') === 'foundry';
    tc.candyTheme = root.getAttribute('data-theme') === 'candy';
    tc.metallicTheme = root.getAttribute('data-theme') === 'metallic';
    tc.matrixTheme = root.getAttribute('data-theme') === 'matrix';
    tc.dreamTheme = root.getAttribute('data-theme') === 'dream';
    tc.key = key;
    tc.lastMs = now;
    return tc;
  };

  const drawAll = useCallback(() => {
    const mainCanvas = mainCanvasRef.current;
    const overviewCanvas = overviewCanvasRef.current;
    if (!mainCanvas || !activeDoc) return;

    const theme = readThemeColors();
    const {
      bg,
      grid,
      waveL,
      waveR,
      selBg,
      selBorder,
      playheadColor,
      borderSubtle,
      surfaceBg,
      recordColor,
      foundryTheme,
      candyTheme,
      metallicTheme,
      matrixTheme,
      dreamTheme,
    } = theme;
    const textMuted = candyTheme ? '#0c0c12' : metallicTheme ? '#0d1117' : dreamTheme ? '#0e2038' : matrixTheme ? '#b8ffd0' : '#ffffff';

    const total = activeDoc.channels[0]?.length ?? 0;
    const dpr = window.devicePixelRatio || 1;
    const leftMargin = 52;

    const rect = mainCanvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const pw = Math.round(rect.width * dpr);
      const ph = Math.round(rect.height * dpr);
      if (mainCanvas.width !== pw || mainCanvas.height !== ph) {
        mainCanvas.width = pw;
        mainCanvas.height = ph;
      }

      const mainCtx = mainCanvas.getContext('2d');
      if (mainCtx) {
        const w = rect.width;
        const h = rect.height;
        const rulerHeight = 24;
        const plotW = Math.max(1, w - leftMargin);
        const plotH = Math.max(1, h - rulerHeight);
        const rulerTop = plotH;
        const paintSurface = (
          ctx: CanvasRenderingContext2D,
          x: number,
          y: number,
          width: number,
          height: number,
          sidePanel: boolean
        ) => {
          if (candyTheme) {
            ensureFoundryCanvasAssets(drawAll);
            const g = sidePanel
              ? ctx.createLinearGradient(x, y, x + width, y)
              : ctx.createLinearGradient(x, y, x, y + height);
            if (sidePanel) {
              g.addColorStop(0, 'rgba(255, 226, 245, 0.92)');
              g.addColorStop(0.5, 'rgba(232, 246, 255, 0.88)');
              g.addColorStop(1, 'rgba(244, 224, 255, 0.94)');
            } else {
              g.addColorStop(0, 'rgba(255, 246, 253, 0.94)');
              g.addColorStop(0.45, 'rgba(255, 220, 242, 0.90)');
              g.addColorStop(1, 'rgba(216, 244, 255, 0.94)');
            }
            ctx.fillStyle = g;
            ctx.fillRect(x, y, width, height);
            // Glossy top/left liquid highlight
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            if (sidePanel) ctx.fillRect(x, y, 2, height);
            else ctx.fillRect(x, y, width, 2);
            return;
          }

          if (metallicTheme) {
            ensureFoundryCanvasAssets(drawAll);
            const g = sidePanel
              ? ctx.createLinearGradient(x, y, x + width, y)
              : ctx.createLinearGradient(x, y, x, y + height);
            if (sidePanel) {
              g.addColorStop(0, '#c2ccd8');
              g.addColorStop(0.28, '#a6b1be');
              g.addColorStop(0.76, '#909ba9');
              g.addColorStop(1, '#adb7c4');
            } else {
              g.addColorStop(0, '#c8d2de');
              g.addColorStop(0.28, '#adb7c4');
              g.addColorStop(0.78, '#95a0ad');
              g.addColorStop(1, '#7f8b99');
            }
            ctx.fillStyle = g;
            ctx.fillRect(x, y, width, height);
            if (metallicBrushedImg && metallicBrushedImg.complete && metallicBrushedImg.naturalWidth > 0) {
              const pat = ctx.createPattern(metallicBrushedImg, 'repeat');
              if (pat) {
                ctx.save();
                ctx.globalAlpha = 0.56;
                ctx.fillStyle = pat;
                ctx.fillRect(x, y, width, height);
                ctx.restore();
              }
            }
            // Machined bevel highlight & dark weld seam undercut
            ctx.save();
            if (sidePanel) {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
              ctx.fillRect(x, y, 1, height);
              ctx.fillStyle = 'rgba(18, 24, 32, 0.72)';
              ctx.fillRect(x + width - 2, y, 2, height);
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
              ctx.fillRect(x, y, width, 1);
              ctx.fillStyle = 'rgba(18, 24, 32, 0.72)';
              ctx.fillRect(x, y + height - 2, width, 2);
            }
            ctx.restore();
            return;
          }

          if (matrixTheme) {
            ensureFoundryCanvasAssets(drawAll);
            ctx.fillStyle = '#030c06';
            ctx.fillRect(x, y, width, height);
            if (matrixChassisImg && matrixChassisImg.complete && matrixChassisImg.naturalWidth > 0) {
              const pat = ctx.createPattern(matrixChassisImg, 'repeat');
              if (pat) {
                ctx.save();
                ctx.globalAlpha = 0.85;
                ctx.fillStyle = pat;
                ctx.fillRect(x, y, width, height);
                ctx.restore();
              }
            }
            ctx.save();
            ctx.fillStyle = 'rgba(0, 255, 65, 0.42)';
            if (sidePanel) ctx.fillRect(x + width - 1, y, 1, height);
            else ctx.fillRect(x, y, width, 1);
            ctx.restore();
            return;
          }

          if (dreamTheme) {
            ensureFoundryCanvasAssets(drawAll);
            const dg = ctx.createLinearGradient(x, y, x + (sidePanel ? width : 0), y + (sidePanel ? 0 : height));
            dg.addColorStop(0, 'rgba(244, 250, 255, 0.88)');
            dg.addColorStop(0.55, 'rgba(218, 236, 252, 0.80)');
            dg.addColorStop(1, 'rgba(196, 224, 248, 0.82)');
            ctx.fillStyle = dg;
            ctx.fillRect(x, y, width, height);
            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
            if (sidePanel) {
              ctx.fillRect(x + width - 1, y, 1, height);
              ctx.fillStyle = 'rgba(92, 152, 212, 0.28)';
              ctx.fillRect(x, y, 1, height);
            } else {
              ctx.fillRect(x, y, width, 1);
              ctx.fillStyle = 'rgba(92, 152, 212, 0.28)';
              ctx.fillRect(x, y + height - 1, width, 1);
            }
            ctx.restore();
            return;
          }

          if (!foundryTheme) {
            ctx.fillStyle = surfaceBg;
            ctx.fillRect(x, y, width, height);
            return;
          }

          ensureFoundryCanvasAssets(drawAll);

          // Heavy weathered cast-iron armor base (matched to approved Foundry mock-up)
          const gradient = sidePanel
            ? ctx.createLinearGradient(x, y, x + width, y)
            : ctx.createLinearGradient(x, y, x, y + height);
          if (sidePanel) {
            gradient.addColorStop(0, '#2e2924');
            gradient.addColorStop(0.28, '#1e1b18');
            gradient.addColorStop(0.75, '#191613');
            gradient.addColorStop(1, '#26211c');
          } else {
            gradient.addColorStop(0, '#2f2a25');
            gradient.addColorStop(0.28, '#1d1a17');
            gradient.addColorStop(0.76, '#151210');
            gradient.addColorStop(1, '#2a1d14');
          }
          ctx.fillStyle = gradient;
          ctx.fillRect(x, y, width, height);

          // Real seamless oxidized forged cast-iron texture overlay
          if (foundrySteelImg && foundrySteelImg.complete && foundrySteelImg.naturalWidth > 0) {
            const pattern = ctx.createPattern(foundrySteelImg, 'repeat');
            if (pattern) {
              ctx.save();
              ctx.globalAlpha = 0.88;
              ctx.fillStyle = pattern;
              ctx.fillRect(x, y, width, height);
              ctx.restore();
            }
          }

          // Subtle bevel lip & furnace heat patina along bottom edge
          ctx.save();
          if (sidePanel) {
            ctx.fillStyle = 'rgba(215, 198, 174, 0.16)';
            ctx.fillRect(x, y, 1, height);
            ctx.fillStyle = 'rgba(130, 58, 16, 0.22)';
            ctx.fillRect(x + width - 3, y, 1, height);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
            ctx.fillRect(x + width - 2, y, 2, height);
          } else {
            const heat = ctx.createLinearGradient(x, y, x, y + height);
            heat.addColorStop(0, 'rgba(215, 198, 174, 0.14)');
            heat.addColorStop(0.62, 'rgba(0, 0, 0, 0.10)');
            heat.addColorStop(1, 'rgba(255, 101, 0, 0.30)');
            ctx.fillStyle = heat;
            ctx.fillRect(x, y, width, height);
          }
          ctx.restore();
        };
        const drawFrameEdges = (ctx: CanvasRenderingContext2D) => {
          ctx.strokeStyle = foundryTheme ? 'rgba(182, 170, 154, 0.42)' : candyTheme ? 'rgba(255, 130, 200, 0.55)' : metallicTheme ? 'rgba(232, 240, 248, 0.68)' : dreamTheme ? 'rgba(116, 178, 234, 0.56)' : matrixTheme ? 'rgba(0, 255, 65, 0.45)' : borderSubtle;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, rulerTop + 0.5);
          ctx.lineTo(w, rulerTop + 0.5);
          ctx.moveTo(leftMargin - 0.5, 0);
          ctx.lineTo(leftMargin - 0.5, h);
          ctx.stroke();
          if (candyTheme && candyBubbleImg && candyBubbleImg.complete && candyBubbleImg.naturalWidth > 0) {
            ctx.drawImage(candyBubbleImg, 4, 4, 13, 13);
            ctx.drawImage(candyBubbleImg, 4, rulerTop + rulerHeight / 2 - 6.5, 13, 13);
            ctx.drawImage(candyBubbleImg, w - 17, rulerTop + rulerHeight / 2 - 6.5, 13, 13);
          } else if (metallicTheme) {
            ctx.strokeStyle = 'rgba(14, 18, 24, 0.85)';
            ctx.beginPath();
            ctx.moveTo(0, rulerTop + 1.5);
            ctx.lineTo(w, rulerTop + 1.5);
            ctx.moveTo(leftMargin + 0.5, 0);
            ctx.lineTo(leftMargin + 0.5, h);
            ctx.stroke();
            if (metallicWeldImg && metallicWeldImg.complete && metallicWeldImg.naturalWidth > 0) {
              ctx.drawImage(metallicWeldImg, 3, 3, 16, 16);
              ctx.drawImage(metallicWeldImg, 3, rulerTop + rulerHeight / 2 - 8, 16, 16);
              ctx.drawImage(metallicWeldImg, w - 19, rulerTop + rulerHeight / 2 - 8, 16, 16);
            }
          } else if (dreamTheme) {
            if (dreamEmblemImg && dreamEmblemImg.complete && dreamEmblemImg.naturalWidth > 0) {
              ctx.drawImage(dreamEmblemImg, 4, 4, 14, 14);
              ctx.drawImage(dreamEmblemImg, 4, rulerTop + rulerHeight / 2 - 7, 14, 14);
              ctx.drawImage(dreamEmblemImg, w - 18, rulerTop + rulerHeight / 2 - 7, 14, 14);
            }
          } else if (matrixTheme) {
            if (matrixEmblemImg && matrixEmblemImg.complete && matrixEmblemImg.naturalWidth > 0) {
              ctx.drawImage(matrixEmblemImg, 4, 4, 14, 14);
              ctx.drawImage(matrixEmblemImg, 4, rulerTop + rulerHeight / 2 - 7, 14, 14);
              ctx.drawImage(matrixEmblemImg, w - 18, rulerTop + rulerHeight / 2 - 7, 14, 14);
            }
          } else if (foundryTheme) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
            ctx.beginPath();
            ctx.moveTo(0, rulerTop + 1.5);
            ctx.lineTo(w, rulerTop + 1.5);
            ctx.moveTo(leftMargin + 0.5, 0);
            ctx.lineTo(leftMargin + 0.5, h);
            ctx.stroke();
          }
        };

        if (isRecording) {
          const ctx = mainCtx;
          ctx.save();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);
          paintSurface(ctx, 0, 0, leftMargin, h, true);
          paintSurface(ctx, 0, rulerTop, w, rulerHeight, false);
          drawFrameEdges(ctx);

          const rec = getRecordingPreview();
          ctx.fillStyle = recordColor;
          ctx.font = '11px "JetBrains Mono", monospace';
          ctx.fillText('REC', 12, 18);

          const mid = plotH / 2;
          ctx.strokeStyle = grid;
          ctx.beginPath();
          ctx.moveTo(leftMargin, mid);
          ctx.lineTo(w, mid);
          ctx.stroke();

          if (rec.length > 0) {
            const peaks = computeWaveformPeaks(
              rec,
              Math.max(0, rec.length - Math.min(rec.length, 44100 * 8)),
              rec.length,
              Math.floor(plotW)
            );
            ctx.fillStyle = recordColor;
            for (let i = 0; i < peaks.length; i++) {
              const yTop = mid - peaks[i].max * (plotH * 0.44);
              const yBot = mid - peaks[i].min * (plotH * 0.44);
              ctx.fillRect(leftMargin + i, yTop, 1, Math.max(1, yBot - yTop));
            }
          }
          ctx.restore();
        } else {
          const viewStart = activeDoc.viewStartSample;
          const viewEnd = Math.max(viewStart + 1, activeDoc.viewEndSample);
          const viewLen = viewEnd - viewStart;
          const sr = activeDoc.sampleRate;
          const bpmKey = activeDoc.showBeatGrid
            ? `${activeDoc.bpmInfo?.bpm ?? 0}:${activeDoc.bpmInfo?.beatSamples.length ?? 0}:${activeDoc.bpmInfo?.kickSamples.length ?? 0}:${showKickDiagnostics ? 'diag' : 'std'}`
            : 'off';
          const mainCacheKey = [
            pw,
            ph,
            dpr,
            bg,
            grid,
            waveL,
            waveR,
            selBg,
            selBorder,
            borderSubtle,
            surfaceBg,
            foundryTheme ? 1 : 0,
            candyTheme ? 1 : 0,
            metallicTheme ? 1 : 0,
            matrixTheme ? 1 : 0,
            dreamTheme ? 1 : 0,
            activeDoc.id,
            total,
            sr,
            viewStart,
            viewEnd,
            activeDoc.selection.startSample,
            activeDoc.selection.endSample,
            enabledChannels[0] ? 1 : 0,
            enabledChannels[1] ? 1 : 0,
            bpmKey,
            activeDoc.cueTracks?.length ?? 0,
            hoverEdge ?? '',
            hoverSnapSample ?? '',
          ].join('|');

          const mCache = mainStaticCacheRef.current;
          if (!mCache.canvas) mCache.canvas = document.createElement('canvas');
          if (mCache.key !== mainCacheKey || mCache.channelsRef !== activeDoc.channels) {
            if (mCache.canvas.width !== pw || mCache.canvas.height !== ph) {
              mCache.canvas.width = pw;
              mCache.canvas.height = ph;
            }
            const ctx = mCache.canvas.getContext('2d');
            if (ctx) {
              ctx.save();
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

              ctx.clearRect(0, 0, w, h);
              ctx.fillStyle = bg;
              ctx.fillRect(0, 0, w, h);

              paintSurface(ctx, 0, 0, leftMargin, h, true);
              paintSurface(ctx, 0, rulerTop, w, rulerHeight, false);
              drawFrameEdges(ctx);

              const viewDuration = viewLen / sr;
              const targetTicks = Math.max(4, Math.floor(plotW / 100));
              const rawStep = viewDuration / targetTicks;
              const niceSteps = [
                0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120,
              ];
              const stepSec =
                niceSteps.find((s) => s >= rawStep) ?? Math.ceil(rawStep / 60) * 60;

              const startSec = viewStart / sr;
              const firstTickSec = Math.ceil(startSec / stepSec) * stepSec;

              ctx.font = '11px "JetBrains Mono", monospace';
              ctx.textBaseline = 'middle';
              for (let sec = firstTickSec; sec <= viewEnd / sr; sec += stepSec) {
                const x = leftMargin + ((sec * sr - viewStart) / viewLen) * plotW;
                ctx.strokeStyle = grid;
                ctx.beginPath();
                ctx.moveTo(Math.round(x) + 0.5, 0);
                ctx.lineTo(Math.round(x) + 0.5, plotH);
                ctx.stroke();

                ctx.strokeStyle = textMuted;
                ctx.beginPath();
                ctx.moveTo(Math.round(x) + 0.5, rulerTop);
                ctx.lineTo(Math.round(x) + 0.5, rulerTop + 5);
                ctx.stroke();

                ctx.fillStyle = textMuted;
                ctx.fillText(formatTimecode(sec), x + 4, rulerTop + rulerHeight / 2 + 1);
              }

              const numChannels = Math.min(2, activeDoc.channels.length);
              const laneH = plotH / Math.max(1, numChannels);
              const gridLevels = [0.8, 0.4, 0.0, -0.4, -0.8];

              for (let c = 0; c < numChannels; c++) {
                const laneTop = c * laneH;
                const laneMid = laneTop + laneH / 2;
                const ampScale = laneH * 0.44;
                const isEnabled = c === 0 ? enabledChannels[0] : enabledChannels[1];

                ctx.font = '10px "JetBrains Mono", monospace';
                ctx.textBaseline = 'middle';
                for (const lvl of gridLevels) {
                  const gy = Math.round(laneMid - lvl * ampScale) + 0.5;
                  ctx.strokeStyle = grid;
                  ctx.setLineDash(lvl === 0 ? [3, 3] : []);
                  ctx.beginPath();
                  ctx.moveTo(leftMargin, gy);
                  ctx.lineTo(w, gy);
                  ctx.stroke();
                  ctx.setLineDash([]);

                  ctx.fillStyle = textMuted;
                  ctx.fillText(
                    lvl === 0 ? ' 0.0' : lvl > 0 ? ` ${lvl.toFixed(1)}` : lvl.toFixed(1),
                    20,
                    gy
                  );
                }

                if (c > 0) {
                  ctx.strokeStyle = borderSubtle;
                  ctx.beginPath();
                  ctx.moveTo(0, Math.round(laneTop) + 0.5);
                  ctx.lineTo(w, Math.round(laneTop) + 0.5);
                  ctx.stroke();
                }

                if (total > 0) {
                  const ch = activeDoc.channels[c];
                  const color = c === 0 ? waveL : waveR;
                  const clipTop = laneTop + 1;
                  const clipBot = laneTop + laneH - 1;

                  ctx.save();
                  ctx.beginPath();
                  ctx.rect(leftMargin, clipTop, plotW, Math.max(1, laneH - 2));
                  ctx.clip();
                  if (!isEnabled) {
                    ctx.globalAlpha = 0.25;
                  }
                  if (viewLen <= plotW * 2) {
                    ctx.strokeStyle = candyTheme ? (c === 0 ? '#ec4ca4' : '#35a6f2') : metallicTheme ? (c === 0 ? '#28c8ff' : '#ff9824') : dreamTheme ? (c === 0 ? '#1b7de0' : '#1fa6c4') : matrixTheme ? (c === 0 ? '#00ff41' : '#00e898') : color;
                    ctx.lineWidth = candyTheme ? 1.8 : metallicTheme || dreamTheme ? 1.6 : 1.4;
                    ctx.beginPath();
                    const s0 = Math.max(0, Math.floor(viewStart));
                    const s1 = Math.min(total - 1, Math.ceil(viewEnd));
                    for (let s = s0; s <= s1; s++) {
                      const x = leftMargin + ((s - viewStart) / viewLen) * plotW;
                      const y = Math.max(clipTop, Math.min(clipBot, laneMid - ch[s] * ampScale));
                      if (s === s0) ctx.moveTo(x, y);
                      else ctx.lineTo(x, y);
                    }
                    ctx.stroke();
                  } else {
                    const buckets = Math.max(1, Math.floor(plotW));
                    if (peakScratchRef.current.min.length < buckets) {
                      peakScratchRef.current = {
                        min: new Float32Array(buckets),
                        max: new Float32Array(buckets),
                      };
                    }
                    const pMin = peakScratchRef.current.min;
                    const pMax = peakScratchRef.current.max;
                    queryWaveformMinMax(
                      ch,
                      viewStart,
                      Math.min(total, viewEnd),
                      buckets,
                      pMin,
                      pMax
                    );
                    if (candyTheme) {
                      const candyGrad = ctx.createLinearGradient(0, laneTop, 0, laneTop + laneH);
                      if (c === 0) {
                        candyGrad.addColorStop(0.0, '#e458a4');
                        candyGrad.addColorStop(0.28, '#ff90cc');
                        candyGrad.addColorStop(0.5, '#ffe0f2');
                        candyGrad.addColorStop(0.72, '#ff90cc');
                        candyGrad.addColorStop(1.0, '#e458a4');
                      } else {
                        candyGrad.addColorStop(0.0, '#4a9ee6');
                        candyGrad.addColorStop(0.28, '#84ccff');
                        candyGrad.addColorStop(0.5, '#dcf2ff');
                        candyGrad.addColorStop(0.72, '#84ccff');
                        candyGrad.addColorStop(1.0, '#4a9ee6');
                      }
                      const capColor = c === 0 ? 'rgba(218, 68, 152, 0.42)' : 'rgba(54, 146, 224, 0.42)';
                      ctx.fillStyle = candyGrad;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        const bh = Math.max(1, yBot - yTop);
                        ctx.fillRect(x, yTop, 1, bh);
                      }
                      ctx.fillStyle = capColor;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        if (yBot - yTop > 2) {
                          ctx.fillRect(x, yTop, 1, 1.2);
                          ctx.fillRect(x, yBot - 1.2, 1, 1.2);
                        }
                      }
                    } else if (metallicTheme) {
                      const metalGrad = ctx.createLinearGradient(0, laneTop, 0, laneTop + laneH);
                      if (c === 0) {
                        metalGrad.addColorStop(0.0, '#0e8be6');
                        metalGrad.addColorStop(0.24, '#38d2ff');
                        metalGrad.addColorStop(0.5, '#d8f7ff');
                        metalGrad.addColorStop(0.76, '#38d2ff');
                        metalGrad.addColorStop(1.0, '#0e8be6');
                      } else {
                        metalGrad.addColorStop(0.0, '#d96200');
                        metalGrad.addColorStop(0.24, '#ff9a24');
                        metalGrad.addColorStop(0.5, '#ffe4a8');
                        metalGrad.addColorStop(0.76, '#ff9a24');
                        metalGrad.addColorStop(1.0, '#d96200');
                      }
                      ctx.fillStyle = metalGrad;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
                      }
                    } else if (dreamTheme) {
                      const drGrad = ctx.createLinearGradient(0, laneTop, 0, laneTop + laneH);
                      if (c === 0) {
                        drGrad.addColorStop(0.0, '#1869b8');
                        drGrad.addColorStop(0.28, '#4fa3e0');
                        drGrad.addColorStop(0.5, '#bfe4fc');
                        drGrad.addColorStop(0.72, '#4fa3e0');
                        drGrad.addColorStop(1.0, '#1869b8');
                      } else {
                        drGrad.addColorStop(0.0, '#1d8ca8');
                        drGrad.addColorStop(0.28, '#62ccd8');
                        drGrad.addColorStop(0.5, '#d4f6fa');
                        drGrad.addColorStop(0.72, '#62ccd8');
                        drGrad.addColorStop(1.0, '#1d8ca8');
                      }
                      ctx.fillStyle = drGrad;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
                      }
                    } else if (foundryTheme) {
                      const fdGrad = ctx.createLinearGradient(0, laneTop, 0, laneTop + laneH);
                      if (c === 0) {
                        fdGrad.addColorStop(0.0, '#c03200');
                        fdGrad.addColorStop(0.26, '#ff6814');
                        fdGrad.addColorStop(0.5, '#ff9e36');
                        fdGrad.addColorStop(0.74, '#ff6814');
                        fdGrad.addColorStop(1.0, '#c03200');
                      } else {
                        fdGrad.addColorStop(0.0, '#b56e08');
                        fdGrad.addColorStop(0.26, '#e69918');
                        fdGrad.addColorStop(0.5, '#ffd147');
                        fdGrad.addColorStop(0.74, '#e69918');
                        fdGrad.addColorStop(1.0, '#b56e08');
                      }
                      ctx.fillStyle = fdGrad;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
                      }
                    } else if (matrixTheme) {
                      const mxGrad = ctx.createLinearGradient(0, laneTop, 0, laneTop + laneH);
                      if (c === 0) {
                        mxGrad.addColorStop(0.0, '#007a24');
                        mxGrad.addColorStop(0.24, '#00ff41');
                        mxGrad.addColorStop(0.5, '#e4ffec');
                        mxGrad.addColorStop(0.76, '#00ff41');
                        mxGrad.addColorStop(1.0, '#007a24');
                      } else {
                        mxGrad.addColorStop(0.0, '#006844');
                        mxGrad.addColorStop(0.24, '#00e898');
                        mxGrad.addColorStop(0.5, '#ccffea');
                        mxGrad.addColorStop(0.76, '#00e898');
                        mxGrad.addColorStop(1.0, '#006844');
                      }
                      ctx.fillStyle = mxGrad;
                      for (let i = 0; i < buckets; i++) {
                        const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                        const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                        const x = leftMargin + i;
                        ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
                      }
                    } else {
                      const blend = zoomBlend(viewLen, plotW);
                      if (blend < 0.01) {
                        ctx.fillStyle = color;
                        for (let i = 0; i < buckets; i++) {
                          const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                          const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                          const x = leftMargin + i;
                          ctx.fillRect(x, yTop, 1, Math.max(1, yBot - yTop));
                        }
                      } else {
                        const table = makeShadeTable(color, blend);
                        for (let i = 0; i < buckets; i++) {
                          const x = leftMargin + i;
                          const yTop = Math.max(clipTop, Math.min(clipBot, laneMid - pMax[i] * ampScale));
                          const yBot = Math.max(clipTop, Math.min(clipBot, laneMid - pMin[i] * ampScale));
                          const amp = Math.min(1, Math.max(Math.abs(pMax[i]), Math.abs(pMin[i])));
                          drawShadedBar(ctx, table, x, 1, yTop, yBot, laneMid, amp);
                        }
                      }
                    }
                  }
                  ctx.restore();
                }
              }

              const bpmInfo = refinedBpmInfo(activeDoc);
              if (
                total > 0 &&
                activeDoc.showBeatGrid &&
                bpmInfo &&
                bpmInfo.beatSamples.length > 0
              ) {
                const { beatSamples, kickSamples } = bpmInfo;
                const pxPerBeat =
                  beatSamples.length >= 2
                    ? ((beatSamples[1] - beatSamples[0]) / viewLen) * plotW
                    : plotW;
                const downbeatsOnly = pxPerBeat < 7;

                const marks: { x: number; sample: number; isDownbeat: boolean; measure: number }[] = [];
                for (let b = 0; b < beatSamples.length; b++) {
                  const isDownbeat = b % 4 === 0;
                  if (downbeatsOnly && !isDownbeat) continue;
                  const markerSample = kickSamples[b] ?? beatSamples[b];
                  if (markerSample < viewStart || markerSample > viewEnd) continue;
                  marks.push({
                    x: Math.round(leftMargin + ((markerSample - viewStart) / viewLen) * plotW) + 0.5,
                    sample: markerSample,
                    isDownbeat,
                    measure: Math.floor(b / 4) + 1,
                  });
                }

                ctx.save();

                ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
                ctx.lineWidth = 1;
                ctx.beginPath();
                for (const m of marks) {
                  ctx.moveTo(m.x, 0);
                  ctx.lineTo(m.x, plotH);
                }
                ctx.stroke();

                for (const m of marks) {
                  if (hoverSnapSample !== m.sample) continue;
                  ctx.strokeStyle = 'rgba(248, 248, 242, 0.28)';
                  ctx.lineWidth = 1;
                  ctx.setLineDash([3, 3]);
                  ctx.beginPath();
                  ctx.moveTo(m.x, 0);
                  ctx.lineTo(m.x, plotH);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }

                const triangles = (half: number, height: number, x: number) => {
                  ctx.beginPath();
                  ctx.moveTo(x - half, 0);
                  ctx.lineTo(x + half, 0);
                  ctx.lineTo(x, height);
                  ctx.closePath();
                  ctx.moveTo(x - half, plotH);
                  ctx.lineTo(x + half, plotH);
                  ctx.lineTo(x, plotH - height);
                  ctx.closePath();
                  ctx.fill();
                };
                ctx.fillStyle = foundryTheme ? '#ff6a00' : candyTheme ? '#ff5fae' : metallicTheme ? '#26c6ff' : dreamTheme ? '#2b90e8' : '#39ff14';
                for (const m of marks) {
                  if (hoverSnapSample === m.sample) continue;
                  triangles(m.isDownbeat ? 5 : 4, m.isDownbeat ? 7 : 6, m.x);
                }
                for (const m of marks) {
                  if (hoverSnapSample !== m.sample) continue;
                  ctx.fillStyle = '#ffffff';
                  triangles(7, 9, m.x);
                }

                ctx.fillStyle = candyTheme ? '#0c0c12' : dreamTheme ? '#0e2038' : '#ffffff';
                ctx.font = '10px "JetBrains Mono", monospace';
                ctx.textBaseline = 'top';
                for (const m of marks) {
                  if (!m.isDownbeat) continue;
                  ctx.fillText(`${m.measure}`, m.x + 9, 1);
                }

                // Optional Mode 2 diagnostic overlay: Musical Segments + Kick/Bass/Snare/Clap candidates
                if (showKickDiagnostics && bpmInfo.diagnostics) {
                  const diag = bpmInfo.diagnostics;

                  // 1. Subtle adaptive segment boundaries & labels along the bottom edge
                  if (diag.segments && diag.segments.length > 0) {
                    ctx.font = '600 9px "JetBrains Mono", monospace';
                    ctx.textBaseline = 'bottom';
                    for (const seg of diag.segments) {
                      if (seg.endSample < viewStart || seg.startSample > viewEnd) continue;
                      const sx =
                        Math.round(
                          leftMargin + ((Math.max(seg.startSample, viewStart) - viewStart) / viewLen) * plotW
                        ) + 0.5;
                      if (seg.startSample > viewStart) {
                        ctx.strokeStyle = foundryTheme
                          ? 'rgba(255, 111, 20, 0.58)'
                          : 'rgba(179, 77, 255, 0.45)';
                        ctx.lineWidth = 1;
                        ctx.setLineDash([5, 3]);
                        ctx.beginPath();
                        ctx.moveTo(sx, 0);
                        ctx.lineTo(sx, plotH);
                        ctx.stroke();
                        ctx.setLineDash([]);
                      }
                      const segTag =
                        seg.localBpm > 0
                          ? `${seg.label} (${seg.localBpm.toFixed(0)})`
                          : seg.label;
                      const tagW = ctx.measureText(segTag).width + 8;
                      ctx.fillStyle = 'rgba(17, 10, 28, 0.78)';
                      ctx.fillRect(sx + 2, plotH - 16, tagW, 13);
                      ctx.fillStyle = '#d68fff';
                      ctx.fillText(segTag, sx + 6, plotH - 5);
                    }
                  }

                  // 2. Per-candidate markers
                  ctx.font = '600 9px "JetBrains Mono", monospace';
                  ctx.textBaseline = 'top';
                  for (const cand of diag.candidates) {
                    if (cand.sample < viewStart || cand.sample > viewEnd) continue;
                    const cx =
                      Math.round(leftMargin + ((cand.sample - viewStart) / viewLen) * plotW) + 0.5;
                    if (cand.accepted) {
                      if (pxPerBeat >= 36) {
                        ctx.fillStyle = foundryTheme ? '#ffad1f' : '#39ff14';
                        ctx.fillText(`K ${Math.round(cand.confidence * 100)}%`, cx + 4, 14);
                      }
                      continue;
                    }
                    const color =
                      cand.classification === 'ornament'
                        ? 'rgba(56, 189, 248, 0.65)'
                        : cand.classification === 'bass'
                        ? 'rgba(179, 77, 255, 0.72)'
                        : cand.classification === 'snare' || cand.classification === 'clap'
                        ? 'rgba(255, 168, 52, 0.78)'
                        : cand.classification === 'uncertain'
                        ? 'rgba(96, 165, 250, 0.55)'
                        : 'rgba(160, 168, 190, 0.35)';
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 1;
                    ctx.setLineDash([3, 3]);
                    ctx.beginPath();
                    ctx.moveTo(cx, 0);
                    ctx.lineTo(cx, plotH);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    if (cand.classification !== 'other' && pxPerBeat >= 14) {
                      ctx.fillStyle = color;
                      const code =
                        cand.classification === 'ornament'
                          ? 'R'
                          : cand.classification === 'bass'
                          ? 'B'
                          : cand.classification === 'snare'
                          ? 'S'
                          : cand.classification === 'clap'
                          ? 'C'
                          : cand.classification === 'other-perc'
                          ? 'P'
                          : '?';
                      ctx.fillText(`${code} ${Math.round(cand.confidence * 100)}%`, cx + 3, 14);
                    }
                  }

                  // 3. Compact non-intrusive diagnostic summary badge in top-right corner
                  const segCount = diag.segments?.length ?? 0;
                  const gridLabel = diag.gridState ?? 'locked';
                  const ornCount = diag.rejectedOrnaments ?? 0;
                  const summary =
                    lang === 'en'
                      ? `Mode 2 · ${segCount} segs · grid:${gridLabel} · K:${diag.acceptedKicks} · R:${ornCount} · B:${diag.rejectedBass} · S:${diag.rejectedSnare + (diag.rejectedClap ?? 0)}`
                      : `Diag Mode 2 · ${segCount} seg. · grille:${gridLabel} · K:${diag.acceptedKicks} · R:${ornCount} · B:${diag.rejectedBass} · S:${diag.rejectedSnare + (diag.rejectedClap ?? 0)}`;
                  ctx.font = '600 10px "JetBrains Mono", monospace';
                  const tw = ctx.measureText(summary).width + 14;
                  const bx = Math.max(leftMargin + 6, leftMargin + plotW - tw - 8);
                  ctx.fillStyle = 'rgba(17, 10, 28, 0.88)';
                  ctx.fillRect(bx, 6, tw, 18);
                  ctx.strokeStyle = 'rgba(179, 77, 255, 0.7)';
                  ctx.lineWidth = 1;
                  ctx.strokeRect(bx + 0.5, 6.5, tw - 1, 17);
                  ctx.fillStyle = '#e8def8';
                  ctx.fillText(summary, bx + 7, 10);
                }
                ctx.restore();
              }

              if (
                total > 0 &&
                activeDoc.cueTracks &&
                activeDoc.cueTracks.length > 0
              ) {
                ctx.save();
                ctx.font = '600 10px "Inter", sans-serif';
                ctx.textBaseline = 'top';
                const badgeY = activeDoc.showBeatGrid ? 18 : 5;
                let lastLabelRight = -Infinity;

                for (const track of activeDoc.cueTracks) {
                  if (track.startSample < viewStart || track.startSample > viewEnd) {
                    continue;
                  }
                  const tx =
                    Math.round(
                      leftMargin + ((track.startSample - viewStart) / viewLen) * plotW
                    ) + 0.5;

                  ctx.strokeStyle = foundryTheme
                    ? 'rgba(255, 133, 24, 0.74)'
                    : 'rgba(241, 250, 140, 0.58)';
                  ctx.lineWidth = 1.2;
                  ctx.setLineDash([4, 3]);
                  ctx.beginPath();
                  ctx.moveTo(tx, 0);
                  ctx.lineTo(tx, plotH);
                  ctx.stroke();
                  ctx.setLineDash([]);

                  const rawLabel = `${String(track.trackNumber).padStart(2, '0')} · ${
                    track.performer ? `${track.performer} - ${track.title}` : track.title
                  }`;
                  const label =
                    rawLabel.length > 34 ? `${rawLabel.slice(0, 33)}…` : rawLabel;
                  const textW = ctx.measureText(label).width;
                  const boxW = textW + 10;
                  const boxX = Math.min(w - boxW - 4, tx + 4);

                  if (boxX > lastLabelRight + 6) {
                    ctx.fillStyle = 'rgba(19, 21, 28, 0.88)';
                    ctx.fillRect(boxX, badgeY, boxW, 17);
                    ctx.strokeStyle = foundryTheme
                      ? 'rgba(255, 151, 34, 0.82)'
                      : 'rgba(241, 250, 140, 0.65)';
                    ctx.lineWidth = 1;
                    ctx.strokeRect(boxX + 0.5, badgeY + 0.5, boxW - 1, 16);

                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(label, boxX + 5, badgeY + 3.5);
                    lastLabelRight = boxX + boxW;
                  }
                }
                ctx.restore();
              }

              if (total > 0) {
                const selStart = activeDoc.selection.startSample;
                const selEnd = activeDoc.selection.endSample;

                if (selEnd > selStart) {
                  const rawX0 = leftMargin + ((selStart - viewStart) / viewLen) * plotW;
                  const rawX1 = leftMargin + ((selEnd - viewStart) / viewLen) * plotW;
                  const cx0 = Math.max(leftMargin, Math.min(w, rawX0));
                  const cx1 = Math.max(leftMargin, Math.min(w, rawX1));

                  ctx.fillStyle = candyTheme ? 'rgba(135, 185, 235, 0.22)' : dreamTheme ? 'rgba(115, 162, 212, 0.20)' : 'rgba(6, 8, 13, 0.60)';
                  if (cx0 > leftMargin) {
                    ctx.fillRect(leftMargin, 0, cx0 - leftMargin, plotH);
                  }
                  if (cx1 < w) {
                    ctx.fillRect(cx1, 0, w - cx1, plotH);
                  }

                  if (cx1 > cx0) {
                    ctx.fillStyle = selBg;
                    ctx.fillRect(cx0, 0, cx1 - cx0, plotH);
                  }

                  const drawBoundaryLine = (lx: number, isHovered: boolean) => {
                    if (isHovered) {
                      ctx.fillStyle = foundryTheme
                        ? 'rgba(255, 88, 0, 0.2)'
                        : candyTheme
                          ? 'rgba(255, 95, 174, 0.24)'
                          : metallicTheme
                            ? 'rgba(38, 198, 255, 0.24)'
                            : dreamTheme
                              ? 'rgba(43, 144, 232, 0.24)'
                              : 'rgba(57, 255, 20, 0.18)';
                      ctx.fillRect(lx - 3, 0, 6, plotH);
                    }
                    ctx.strokeStyle = selBorder;
                    ctx.lineWidth = isHovered ? 2.6 : 1.8;
                    ctx.beginPath();
                    ctx.moveTo(lx, 0);
                    ctx.lineTo(lx, plotH);
                    ctx.stroke();

                    const midY = plotH / 2;
                    ctx.fillStyle = selBorder;
                    ctx.fillRect(lx - 1.5, midY - 12, 3, 24);
                  };

                  if (rawX0 >= leftMargin && rawX0 <= w) {
                    drawBoundaryLine(rawX0, hoverEdge === 'start');
                  }
                  if (rawX1 >= leftMargin && rawX1 <= w) {
                    drawBoundaryLine(rawX1, hoverEdge === 'end');
                  }
                } else {
                  const cx = leftMargin + ((selStart - viewStart) / viewLen) * plotW;
                  if (cx >= leftMargin && cx <= w) {
                    ctx.strokeStyle = selBorder;
                    ctx.lineWidth = 1.5;
                    ctx.setLineDash([4, 3]);
                    ctx.beginPath();
                    ctx.moveTo(cx, 0);
                    ctx.lineTo(cx, plotH);
                    ctx.stroke();
                    ctx.setLineDash([]);

                    if (numChannels === 2) {
                      ctx.fillStyle = selBorder;
                      ctx.beginPath();
                      ctx.moveTo(cx, laneH - 5);
                      ctx.lineTo(cx + 8, laneH);
                      ctx.lineTo(cx, laneH + 5);
                      ctx.closePath();
                      ctx.fill();
                    }
                  }
                }
              }

              ctx.restore();
            }
            mCache.key = mainCacheKey;
            mCache.channelsRef = activeDoc.channels;
          }

          mainCtx.setTransform(1, 0, 0, 1, 0, 0);
          mainCtx.clearRect(0, 0, pw, ph);
          mainCtx.drawImage(mCache.canvas, 0, 0);

          if (isPlaying && total > 0) {
            mainCtx.save();
            mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const playSample = getPlayheadSample();
            const px = leftMargin + ((playSample - viewStart) / viewLen) * plotW;
            if (px >= leftMargin && px <= w) {
              mainCtx.strokeStyle = playheadColor;
              mainCtx.lineWidth = 2;
              mainCtx.beginPath();
              mainCtx.moveTo(px, 0);
              mainCtx.lineTo(px, h);
              mainCtx.stroke();

              mainCtx.fillStyle = playheadColor;
              mainCtx.beginPath();
              mainCtx.moveTo(px - 5, rulerTop);
              mainCtx.lineTo(px + 5, rulerTop);
              mainCtx.lineTo(px, rulerTop + 7);
              mainCtx.closePath();
              mainCtx.fill();
            }
            mainCtx.restore();
          }
        }
      }
    }

    if (overviewCanvas) {
      const r = overviewCanvas.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const pw = Math.round(r.width * dpr);
        const ph = Math.round(r.height * dpr);
        if (overviewCanvas.width !== pw || overviewCanvas.height !== ph) {
          overviewCanvas.width = pw;
          overviewCanvas.height = ph;
        }
        const ovCtx = overviewCanvas.getContext('2d');
        if (ovCtx) {
          const w = r.width, h = r.height;
          // Static overview waveform cache (independent of viewport/selection so panning never rescans PCM)
          const ovKey = [
            pw,
            ph,
            dpr,
            bg,
            grid,
            waveL,
            waveR,
            borderSubtle,
            candyTheme ? 1 : 0,
            metallicTheme ? 1 : 0,
            matrixTheme ? 1 : 0,
            dreamTheme ? 1 : 0,
            activeDoc.id,
            total,
            activeDoc.channels.length,
          ].join('|');

          const oCache = overviewStaticCacheRef.current;
          if (!oCache.canvas) oCache.canvas = document.createElement('canvas');
          if (oCache.key !== ovKey || oCache.channelsRef !== activeDoc.channels) {
            if (oCache.canvas.width !== pw || oCache.canvas.height !== ph) {
              oCache.canvas.width = pw;
              oCache.canvas.height = ph;
            }
            const ctx = oCache.canvas.getContext('2d');
            if (ctx) {
              ctx.save();
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              ctx.clearRect(0, 0, w, h);
              ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
              if (total > 0) {
                const lanes = Math.min(2, activeDoc.channels.length), laneH = h / Math.max(1, lanes);
                const buckets = Math.max(1, Math.min(700, Math.floor(w)));
                const ovMin = new Float32Array(buckets);
                const ovMax = new Float32Array(buckets);
                for (let ch = 0; ch < lanes; ch++) {
                  const top = ch * laneH, middle = top + laneH / 2;
                  queryWaveformMinMax(activeDoc.channels[ch], 0, total, buckets, ovMin, ovMax);
                  const barW = w / Math.max(1, buckets);
                  ctx.save(); ctx.beginPath(); ctx.rect(0, top, w, laneH); ctx.clip();
                  ctx.strokeStyle = grid; ctx.lineWidth = 1;
                  ctx.beginPath(); ctx.moveTo(0, middle + 0.5); ctx.lineTo(w, middle + 0.5); ctx.stroke();
                  if (candyTheme) {
                    const og = ctx.createLinearGradient(0, top, 0, top + laneH);
                    if (ch === 0) {
                      og.addColorStop(0, '#ff7ac6');
                      og.addColorStop(0.5, '#ffd4ee');
                      og.addColorStop(1, '#ff7ac6');
                    } else {
                      og.addColorStop(0, '#5ec2ff');
                      og.addColorStop(0.5, '#ccecff');
                      og.addColorStop(1, '#5ec2ff');
                    }
                    ctx.fillStyle = og;
                  } else if (metallicTheme) {
                    const og = ctx.createLinearGradient(0, top, 0, top + laneH);
                    if (ch === 0) {
                      og.addColorStop(0, '#0e8be6');
                      og.addColorStop(0.5, '#b8f0ff');
                      og.addColorStop(1, '#0e8be6');
                    } else {
                      og.addColorStop(0, '#d96200');
                      og.addColorStop(0.5, '#ffe2a2');
                      og.addColorStop(1, '#d96200');
                    }
                    ctx.fillStyle = og;
                  } else if (dreamTheme) {
                    const og = ctx.createLinearGradient(0, top, 0, top + laneH);
                    if (ch === 0) {
                      og.addColorStop(0, '#1869b8');
                      og.addColorStop(0.5, '#bfe4fc');
                      og.addColorStop(1, '#1869b8');
                    } else {
                      og.addColorStop(0, '#1d8ca8');
                      og.addColorStop(0.5, '#d4f6fa');
                      og.addColorStop(1, '#1d8ca8');
                    }
                    ctx.fillStyle = og;
                  } else if (foundryTheme) {
                    const og = ctx.createLinearGradient(0, top, 0, top + laneH);
                    if (ch === 0) {
                      og.addColorStop(0, '#c03200');
                      og.addColorStop(0.5, '#ff9e36');
                      og.addColorStop(1, '#c03200');
                    } else {
                      og.addColorStop(0, '#b56e08');
                      og.addColorStop(0.5, '#ffd147');
                      og.addColorStop(1, '#b56e08');
                    }
                    ctx.fillStyle = og;
                  } else if (matrixTheme) {
                    const og = ctx.createLinearGradient(0, top, 0, top + laneH);
                    if (ch === 0) {
                      og.addColorStop(0, '#007a24');
                      og.addColorStop(0.5, '#caffdb');
                      og.addColorStop(1, '#007a24');
                    } else {
                      og.addColorStop(0, '#006844');
                      og.addColorStop(0.5, '#b8ffe6');
                      og.addColorStop(1, '#006844');
                    }
                    ctx.fillStyle = og;
                  } else {
                    ctx.fillStyle = ch === 0 ? waveL : waveR;
                  }
                  for (let i = 0; i < buckets; i++) {
                    const y0 = middle - ovMax[i] * laneH * 0.40;
                    const y1 = middle - ovMin[i] * laneH * 0.40;
                    ctx.fillRect(i * barW, y0, Math.max(1, barW), Math.max(1, y1 - y0));
                  }
                  ctx.restore();
                }
                if (lanes === 2) {
                  ctx.strokeStyle = borderSubtle;
                  ctx.beginPath(); ctx.moveTo(0, Math.floor(laneH) + 0.5); ctx.lineTo(w, Math.floor(laneH) + 0.5); ctx.stroke();
                }
              }
              ctx.restore();
            }
            oCache.key = ovKey;
            oCache.channelsRef = activeDoc.channels;
          }

          ovCtx.setTransform(1, 0, 0, 1, 0, 0);
          ovCtx.clearRect(0, 0, pw, ph);
          ovCtx.drawImage(oCache.canvas, 0, 0);

          if (total > 0) {
            ovCtx.save();
            ovCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            if (activeDoc.selection.endSample > activeDoc.selection.startSample) {
              const x0 = activeDoc.selection.startSample / total * w, x1 = activeDoc.selection.endSample / total * w;
              ovCtx.fillStyle = candyTheme ? 'rgba(135, 185, 235, 0.24)' : dreamTheme ? 'rgba(115, 162, 212, 0.22)' : 'rgba(6,8,13,.45)';
              if (x0 > 0) ovCtx.fillRect(0, 0, x0, h);
              if (x1 < w) ovCtx.fillRect(x1, 0, w - x1, h);
            }
            const vx0 = overviewRangeRef.current[0] / total * w, vx1 = overviewRangeRef.current[1] / total * w;
            ovCtx.fillStyle = selBg; ovCtx.fillRect(vx0, 0, Math.max(3, vx1 - vx0), h);
            const gpuOn = document.documentElement.getAttribute('data-gpu') !== 'off';
            const selectionColor = foundryTheme || candyTheme || metallicTheme || matrixTheme || dreamTheme ? selBorder : '#39ff14';
            ovCtx.strokeStyle = selectionColor; ovCtx.lineWidth = 2;
            if (gpuOn) { ovCtx.shadowColor = selectionColor; ovCtx.shadowBlur = 7; }
            ovCtx.strokeRect(vx0 + 0.5, 0.5, Math.max(3, vx1 - vx0) - 1, h - 1);
            ovCtx.shadowBlur = 0;

            if (isPlaying) {
              const pxOv = (getPlayheadSample() / total) * w;
              ovCtx.strokeStyle = candyTheme ? '#d41c7d' : dreamTheme ? '#1264b8' : '#ffffff';
              ovCtx.lineWidth = 1.6;
              ovCtx.beginPath();
              ovCtx.moveTo(pxOv, 0);
              ovCtx.lineTo(pxOv, h);
              ovCtx.stroke();
            }
            ovCtx.restore();
          }
        }
      }
    }
  }, [
    overviewRangeRef.current[0],
    overviewRangeRef.current[1],
    activeDoc,
    enabledChannels,
    getPlayheadSample,
    getRecordingPreview,
    hoverEdge,
    hoverSnapSample,
    isPlaying,
    isRecording,
    showKickDiagnostics,
    lang,
  ]);

  useEffect(() => {
    drawAll();
  }, [drawAll]);

  useEffect(() => {
    if (!isPlaying && !isRecording) return;
    let rafId = 0;
    const tick = () => {
      drawAll();
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [drawAll, isPlaying, isRecording]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => drawAll());
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawAll]);

  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const doc = activeDocRef.current;
      if (!doc) return;
      const total = doc.channels[0]?.length ?? 0;
      if (total === 0) return;

      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      if (Math.abs(delta) < 0.01) return;

      const rect = canvas.getBoundingClientRect();
      const leftMargin = 52;
      const plotW = Math.max(1, rect.width - leftMargin);
      const mouseRatio = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left - leftMargin) / plotW)
      );
      const viewStart = doc.viewStartSample;
      const viewEnd = Math.max(viewStart + 1, doc.viewEndSample);
      const viewLen = viewEnd - viewStart;
      const anchorSample = viewStart + mouseRatio * viewLen;

      const zoomFactor = Math.pow(1.0022, Math.max(-240, Math.min(240, delta)));
      let nextLen = Math.max(
        64,
        Math.min(total, Math.round(viewLen * zoomFactor))
      );
      if (delta < 0 && nextLen >= viewLen && viewLen > 64) {
        nextLen = Math.max(64, viewLen - Math.max(1, Math.floor(viewLen * 0.04)));
      } else if (delta > 0 && nextLen <= viewLen && viewLen < total) {
        nextLen = Math.min(total, viewLen + Math.max(1, Math.ceil(viewLen * 0.04)));
      }
      const nextStart = Math.max(
        0,
        Math.min(total - nextLen, Math.round(anchorSample - mouseRatio * nextLen))
      );
      onViewRangeChangeRef.current(nextStart, Math.min(total, nextStart + nextLen));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [activeDocId]);

  const xToSampleWithSnapInfo = (
    clientX: number,
    allowSnap = false,
    altKey = false
  ): { sample: number; snappedSample: number | null } => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !activeDoc) return { sample: 0, snappedSample: null };
    const rect = canvas.getBoundingClientRect();
    const leftMargin = 52;
    const plotW = Math.max(1, rect.width - leftMargin);
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left - leftMargin) / plotW));
    const viewLen = activeDoc.viewEndSample - activeDoc.viewStartSample;
    const rawSample = Math.round(activeDoc.viewStartSample + ratio * viewLen);

    if (
      allowSnap &&
      !altKey &&
      activeDoc.snapToBeats &&
      activeDoc.showBeatGrid &&
      activeDoc.bpmInfo
    ) {
      const info = refinedBpmInfo(activeDoc) ?? activeDoc.bpmInfo;
      const targets =
        info.kickSamples.length > 0
          ? info.kickSamples
          : info.beatSamples;
      if (targets.length > 0) {
        const thresholdSamples = Math.max(1, Math.round((7 / plotW) * viewLen));
        let closest = rawSample;
        let bestDist = thresholdSamples + 1;
        for (let i = 0; i < targets.length; i++) {
          const d = Math.abs(targets[i] - rawSample);
          if (d < bestDist) {
            bestDist = d;
            closest = targets[i];
          }
        }
        if (bestDist <= thresholdSamples) {
          return { sample: closest, snappedSample: closest };
        }
      }
    }

    return { sample: rawSample, snappedSample: null };
  };

  const xToSample = (clientX: number, allowSnap = false, altKey = false): number => {
    return xToSampleWithSnapInfo(clientX, allowSnap, altKey).sample;
  };

  const hitTestSelectionEdge = (clientX: number): 'start' | 'end' | null => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !activeDoc) return null;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return null;

    const rect = canvas.getBoundingClientRect();
    const leftMargin = 52;
    const plotW = Math.max(1, rect.width - leftMargin);
    const viewStart = activeDoc.viewStartSample;
    const viewLen = Math.max(1, activeDoc.viewEndSample - viewStart);
    const x0 = rect.left + leftMargin + ((startSample - viewStart) / viewLen) * plotW;
    const x1 = rect.left + leftMargin + ((endSample - viewStart) / viewLen) * plotW;

    const distStart = Math.abs(clientX - x0);
    const distEnd = Math.abs(clientX - x1);
    const threshold = 12;
    if (distStart <= threshold && distStart <= distEnd) return 'start';
    if (distEnd <= threshold) return 'end';
    return null;
  };

  const handleMainMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeDoc || isRecording) return;
    if (e.button !== 0 && e.button !== 2) return;

    const sample = xToSample(e.clientX, true, e.altKey);
    const { startSample, endSample } = activeDoc.selection;

    if (e.button === 2) {
      e.preventDefault();
      dragModeRef.current = 'none';
      const next: AudioSelection =
        sample >= startSample
          ? { startSample, endSample: sample }
          : { startSample: sample, endSample: startSample };
      const reason: SelectionChangeReason =
        next.endSample > next.startSample ? 'new' : 'cursor';
      latestSelectionRef.current = next;
      onSelectionChange(next, reason);
      onSelectionCommit?.(next, reason);
      return;
    }

    const edge = hitTestSelectionEdge(e.clientX);
    if (edge === 'start') {
      dragModeRef.current = 'resize-start';
      dragAnchorSampleRef.current = endSample;
      const next = {
        startSample: Math.min(sample, endSample),
        endSample: Math.max(sample, endSample),
      };
      latestSelectionRef.current = next;
      onSelectionChange(next, 'resize-start');
      return;
    }

    if (edge === 'end') {
      dragModeRef.current = 'resize-end';
      dragAnchorSampleRef.current = startSample;
      const next = {
        startSample: Math.min(startSample, sample),
        endSample: Math.max(startSample, sample),
      };
      latestSelectionRef.current = next;
      onSelectionChange(next, 'resize-end');
      return;
    }

    dragModeRef.current = 'none';
    const next: AudioSelection =
      endSample > sample
        ? { startSample: sample, endSample }
        : { startSample: sample, endSample: sample };
    const reason: SelectionChangeReason =
      next.endSample > next.startSample ? 'new' : 'cursor';
    latestSelectionRef.current = next;
    onSelectionChange(next, reason);
    onSelectionCommit?.(next, reason);
  };

  const handleMainMouseMoveHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragModeRef.current !== 'none') return;
    const edge = hitTestSelectionEdge(e.clientX);
    if (edge !== hoverEdge) setHoverEdge(edge);
    const { snappedSample } = xToSampleWithSnapInfo(e.clientX, true, e.altKey);
    if (snappedSample !== hoverSnapSample) setHoverSnapSample(snappedSample);

    if (showKickDiagnostics && activeDoc?.showBeatGrid && activeDoc.bpmInfo?.diagnostics && mainCanvasRef.current) {
      const rect = mainCanvasRef.current.getBoundingClientRect();
      const leftMargin = 34;
      const plotW = Math.max(1, rect.width - leftMargin);
      const localX = e.clientX - rect.left;
      const viewStart = activeDoc.viewStartSample;
      const viewLen = Math.max(1, activeDoc.viewEndSample - viewStart);
      let best: KickCandidateDiagnostic | null = null;
      let bestDist = 11;
      for (const c of activeDoc.bpmInfo.diagnostics.candidates) {
        if (c.sample < viewStart || c.sample > activeDoc.viewEndSample) continue;
        const cx = leftMargin + ((c.sample - viewStart) / viewLen) * plotW;
        const d = Math.abs(cx - localX);
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      setHoverDiag(best ? { cand: best, x: Math.min(rect.width - 280, Math.max(leftMargin + 8, localX + 10)) } : null);
    } else if (hoverDiag) {
      setHoverDiag(null);
    }
  };

  const handleOverviewMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeDoc || !overviewCanvasRef.current || e.button !== 0) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    if (total === 0) return;
    const rect = overviewCanvasRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const center = Math.round(ratio * total);
    const viewLen = activeDoc.viewEndSample - activeDoc.viewStartSample;
    const newStart = Math.max(0, Math.min(total - viewLen, Math.round(center - viewLen / 2)));
    onViewRangeChange(newStart, Math.min(total, newStart + viewLen));
    dragModeRef.current = 'overview';
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!activeDoc) return;
      const mode = dragModeRef.current;
      if (mode === 'resize-start' || mode === 'resize-end') {
        const { sample: s, snappedSample } = xToSampleWithSnapInfo(e.clientX, true, e.altKey);
        if (snappedSample !== hoverSnapSample) setHoverSnapSample(snappedSample);
        const anchor = dragAnchorSampleRef.current;
        const next: AudioSelection = {
          startSample: Math.min(anchor, s),
          endSample: Math.max(anchor, s),
        };
        latestSelectionRef.current = next;
        const reason: SelectionChangeReason =
          mode === 'resize-start' ? 'resize-start' : 'resize-end';
        onSelectionChange(next, reason);
      } else if (mode === 'overview' && overviewCanvasRef.current) {
        const total = activeDoc.channels[0]?.length ?? 0;
        if (total === 0) return;
        const rect = overviewCanvasRef.current.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const center = Math.round(ratio * total);
        const viewLen = activeDoc.viewEndSample - activeDoc.viewStartSample;
        const newStart = Math.max(0, Math.min(total - viewLen, Math.round(center - viewLen / 2)));
        onViewRangeChange(newStart, Math.min(total, newStart + viewLen));
      }
    };
    const handleMouseUp = (e: MouseEvent) => {
      const mode = dragModeRef.current;
      dragModeRef.current = 'none';
      if (mode === 'resize-start' || mode === 'resize-end') {
        const sel = latestSelectionRef.current;
        const reason: SelectionChangeReason =
          mode === 'resize-start' ? 'resize-start' : 'resize-end';
        onSelectionCommit?.(sel, reason);
        const edge = hitTestSelectionEdge(e.clientX);
        setHoverEdge(edge);
      }
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  });

  if (!activeDoc) {
    return (
      <main
        data-testid="empty-workspace"
        className="relative overflow-hidden flex-1 flex flex-col items-center justify-center p-8 text-center"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <DecemberSnow />
        <div className="relative z-10 flex flex-col items-center gap-5">
          <div data-zonyx-welcome-art className="flex flex-col items-center gap-3">
            <WelcomeArtwork/>
            <BrandLogo size={84} showWordmark wordmarkClassName="text-4xl" spin />
          </div>
        </div>
      </main>
    );
  }

  const totalSamples = activeDoc.channels[0]?.length ?? 0;
  const totalSec = activeDoc.sampleRate > 0 ? totalSamples / activeDoc.sampleRate : 0;
  const selStartSec = activeDoc.selection.startSample / activeDoc.sampleRate;
  const selEndSec = activeDoc.selection.endSample / activeDoc.sampleRate;
  const selDurSec = Math.max(0, selEndSec - selStartSec);
  const isStereo = activeDoc.channels.length > 1;
  const currentCueTrack = findTrackAtSample(
    activeDoc.cueTracks,
    isPlaying ? getPlayheadSample() : activeDoc.selection.startSample
  );

  return (
    <main
      ref={containerRef}
      className="flex-1 flex flex-col min-h-0 min-w-0"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <div className="zonyx-music-monoblock flex-1 flex flex-col min-h-0 min-w-0">
      <div
        className="flex items-center gap-1 px-2 pt-1.5 border-b overflow-x-auto shrink-0"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {documents.map((doc) => {
          const isActive = doc.id === activeDoc.id;
          return (
            <div
              key={doc.id}
              className="zonyx-doc-tab group flex items-center gap-1.5 px-3 py-1.5 rounded-t-md border-t border-x text-xs font-medium shrink-0"
              style={{
                backgroundColor: isActive
                  ? 'var(--bg-canvas)'
                  : 'var(--bg-elevated)',
                borderColor: isActive
                  ? 'var(--border-strong)'
                  : 'var(--border-subtle)',
                color: isActive
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
              }}
            >
              <button
                type="button"
                onClick={() => onSelectDocument(doc.id)}
                className="zonyx-doc-tab-btn inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileAudio
                  className="w-3.5 h-3.5 shrink-0"
                  style={{
                    color: isActive
                      ? 'var(--accent-secondary)'
                      : 'var(--text-muted)',
                  }}
                />
                <span>
                  {doc.name}
                  {doc.dirty ? ' *' : ''}
                </span>
              </button>
              <button
                type="button"
                aria-label={`${tx('Fermer', 'Close', lang)} ${doc.name}`}
                onClick={() => onCloseDocument(doc.id)}
                className="p-0.5 rounded opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          type="button"
          onClick={onNewEmpty}
          title={tx("Nouveau document", "New document", lang)}
          aria-label={tx("Nouveau document", "New document", lang)}
          className="inline-flex items-center justify-center w-7 h-7 mb-0.5 rounded cursor-pointer hover:bg-[var(--bg-hover)] shrink-0"
          style={{ color: 'var(--icon-stroke)' }}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 relative">
        <canvas
          ref={mainCanvasRef}
          data-testid="waveform-canvas"
          onMouseDown={handleMainMouseDown}
          onContextMenu={(e) => e.preventDefault()}
          onMouseMove={handleMainMouseMoveHover}
          onMouseLeave={() => {
            setHoverEdge(null);
            setHoverSnapSample(null);
            setHoverDiag(null);
          }}
          className={`w-full h-full block ${
            hoverEdge ? 'cursor-ew-resize' : 'cursor-crosshair'
          }`}
        />

        {showKickDiagnostics && hoverDiag && (
          <div
            className="pointer-events-none absolute top-7 z-30 max-w-[270px] rounded-md px-2.5 py-1.5 text-[11px] shadow-lg font-mono-tabular"
            style={{
              left: hoverDiag.x,
              border: `1px solid ${useThemePalette().border}`,
              background: useThemePalette().tooltipBg,
              color: useThemePalette().tooltipText,
            }}
          >
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span
                style={{
                  color: hoverDiag.cand.accepted
                    ? useThemePalette().primary
                    : hoverDiag.cand.classification === 'ornament'
                    ? '#38bdf8'
                    : hoverDiag.cand.classification === 'bass'
                    ? useThemePalette().secondary
                    : hoverDiag.cand.classification === 'snare'
                    ? '#ffa834'
                    : useThemePalette().axisText,
                }}
              >
                {hoverDiag.cand.classification.toUpperCase()} ·{' '}
                {hoverDiag.cand.accepted
                  ? tx("ACCEPTÉ", "ACCEPTED", lang)
                  : tx("REJETÉ", "REJECTED", lang)}
              </span>
              <span>{Math.round(hoverDiag.cand.confidence * 100)}%</span>
            </div>
            <div className="mt-0.5 text-[10px] text-[#c4c9dc] font-sans leading-snug">
              {hoverDiag.cand.reason}
            </div>
            <div className="mt-0.5 text-[9.5px] text-[#9299ad]">
              {hoverDiag.cand.gridRole} · Δ {hoverDiag.cand.attackShiftMs.toFixed(1)} ms · sub/body{' '}
              {(hoverDiag.cand.features.subToBodyRatio * 100).toFixed(0)}% · snare{' '}
              {(hoverDiag.cand.features.snareNoiseRatio * 100).toFixed(0)}%
            </div>
          </div>
        )}

        {!isRecording && (
          <div className="absolute left-1 top-0 bottom-6 flex flex-col justify-around pointer-events-none">
            <label
              title={tx("Activer le canal gauche (G)", "Enable left channel (L)", lang)}
              className="pointer-events-auto flex flex-col items-center gap-0.5 cursor-pointer"
            >
              <input
                type="checkbox"
                aria-label={tx("Canal gauche actif", "Left channel active", lang)}
                checked={enabledChannels[0]}
                onChange={() => onToggleChannel(0)}
                className="w-3.5 h-3.5 accent-[#b34dff] cursor-pointer"
              />
              <span
                className="font-mono-tabular text-[10px] font-semibold"
                style={{ color: 'var(--wave-left)' }}
              >
                {isStereo ? (tx("G", "L", lang)) : 'M'}
              </span>
            </label>

            {isStereo && (
              <label
                title={tx("Activer le canal droit (D)", "Enable right channel (R)", lang)}
                className="pointer-events-auto flex flex-col items-center gap-0.5 cursor-pointer"
              >
                <input
                  type="checkbox"
                  aria-label={tx("Canal droit actif", "Right channel active", lang)}
                  checked={enabledChannels[1]}
                  onChange={() => onToggleChannel(1)}
                  className="w-3.5 h-3.5 accent-[#39ff14] cursor-pointer"
                />
                <span
                  className="font-mono-tabular text-[10px] font-semibold"
                  style={{ color: 'var(--wave-right)' }}
                >
                  {tx("D", "R", lang)}
                </span>
              </label>
            )}
          </div>
        )}
      </div>
      </div>

      <div className="zonyx-bottom-monoblock shrink-0">
      <div
        className="h-11 px-2 py-1 border-t shrink-0 flex items-center gap-2"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span
          className="text-[11px] font-medium whitespace-nowrap shrink-0 px-1"
          style={{ color: 'var(--text-muted)' }}
        >
          {tx("Aperçu", "Overview", lang)}
        </span>
        <canvas
          ref={overviewCanvasRef}
          data-testid="overview-canvas"
          onMouseDown={handleOverviewMouseDown}
          className="w-full h-full rounded border cursor-ew-resize"
          style={{ borderColor: 'var(--border-subtle)' }}
        />
      </div>

      <div
        className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-4 py-1.5 border-t text-xs shrink-0"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <div className="flex flex-wrap items-center gap-3 font-mono-tabular min-w-0">
          <span>
            <span className="font-semibold" style={{ color: 'var(--accent-secondary)' }}>
              {activeDoc.channels.length === 1 ? 'Mono' : (tx("Stéréo", "Stereo", lang))}
            </span>{' '}
            · {activeDoc.sampleRate.toLocaleString(getLocale(lang))} Hz · 32-bit float
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <span className="font-semibold" style={{ color: 'var(--accent-secondary)' }}>{tx("Durée", "Duration", lang)}</span>{' '}
            {formatTimecode(totalSec)}
          </span>
          {activeDoc.bpmInfo && activeDoc.bpmInfo.bpm > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span
                data-testid="bpm-readout"
                className="font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                {activeDoc.bpmInfo.bpm.toFixed(1)} BPM
              </span>
            </>
          )}
          {currentCueTrack && (
            <>
              <span aria-hidden="true">·</span>
              <span
                data-testid="active-cue-track"
                className="font-semibold truncate max-w-[260px]"
                style={{ color: '#f1fa8c' }}
                title={
                  currentCueTrack.performer
                    ? `${currentCueTrack.performer} - ${currentCueTrack.title}`
                    : currentCueTrack.title
                }
              >
                {String(currentCueTrack.trackNumber).padStart(2, '0')} ·{' '}
                {currentCueTrack.performer
                  ? `${currentCueTrack.performer} - ${currentCueTrack.title}`
                  : currentCueTrack.title}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center justify-center justify-self-center">
          {activeDoc.bpmInfo && activeDoc.bpmInfo.bpm > 0 && (
            <button
              type="button"
              data-testid="snap-kicks-toggle"
              aria-pressed={Boolean(activeDoc.snapToBeats)}
              onClick={onToggleSnapToBeats}
              title={tx("Magnétiser les sélections et bords sur les attaques de kicks (maintenir Alt pour désactiver temporairement)", "Snap selections and edges to kick attacks (hold Alt to disable temporarily)", lang)}
              className="px-1.5 py-0.5 text-[11px] font-semibold cursor-pointer bg-transparent border-0"
              style={{
                color: activeDoc.snapToBeats
                  ? '#ffffff'
                  : 'var(--text-muted)',
              }}
            >
              {activeDoc.snapToBeats ? tx('Aimant kicks actif', 'Kick snap on', lang) : tx('Aimant kicks inactif', 'Kick snap off', lang)}
            </button>
          )}
        </div>

        <div className="flex items-center justify-end justify-self-end gap-3 font-mono-tabular">
          <span><span data-zonyx-position-label>{tx("Curseur", "Cursor", lang)}</span> {formatTimecode(selStartSec)}</span>
          <span aria-hidden="true">·</span>
          <span>
            <span data-zonyx-position-label>{tx("Sélection", "Selection", lang)}</span>{' '}
            {selDurSec > 0
              ? `${formatTimecode(selStartSec)} ${tx("à", "to", lang)} ${formatTimecode(selEndSec)} (${formatTimecode(selDurSec)})`
              : (tx("Aucune", "None", lang))}
          </span>
        </div>
      </div>
      </div>
    </main>
  );
};

export const WaveformView:React.FC<WaveformViewProps>=p=><EasterEggHost enabled={p.documents.length===0&&!p.isRecording}><WaveformContent {...p}/></EasterEggHost>;
