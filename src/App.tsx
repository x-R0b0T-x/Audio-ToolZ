import {useBeatSync} from './utils/finalUi';
import {withFileOpening} from './utils/fileOpening.mjs';
import { installMenuHover } from './utils/uiPolish';
import './polish.css';
import { decodeAudioFallback } from './utils/desktop';
/**
 * @license
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getLang, t, useI18n } from './i18n';
import { tx } from './i18n/uiStrings';
import { detectSilenceCuePoints, splitChannelsByCues } from './audio/autoCueSplit';
import { buildCueSheet, parseCueSheet } from './audio/cueSheet';
import { resolveCursorSeekPlan, resolvePlaybackLoopPlan } from './audio/playbackLoopPlan';
import { encodeWav } from './audio/encoders/wav';
import {
  invertPhase,
  mixPasteAt,
  removeDcOffset,
  reverseSelection,
  swapStereoChannels,
  type NoiseProfile,
} from './audio/studioDsp';
import {
  cloneChannels,
  cutRange,
  copyRange,
  detectBpmAndBeats,
  detectAdaptiveKicks,
  type BpmDetectionMode,
  pasteAt,
  resolveTargetRange,
  silenceRange,
  trimToRange,
} from './audio/dsp';
import { audioEngine } from './audio/engine';
import { encodeAudioDocument } from './audio/encoders';
import { applyPreservedTags, extractPreservedTags } from './audio/preserveTags';
import {targetRange,toPreview,fromPreview,splicePreview} from './audio/effectsModel.mjs';
import { desktop, notifyRecentFilesChanged, fileFromDesktop } from './utils/desktop';
import type {
  AudioDocument,
  AudioExportFormat,
  AudioSelection,
  CueTrackEntry,
  EffectModalId,
  WritableFileHandleLike,
} from './audio/types';
import { BatchModal } from './components/BatchModal';
import { ZRipperModal } from './components/ZRipperModal';
import { ZTagModal } from './components/ZTagModal';
import { ZSplitterModal } from './components/ZSplitterModal';
import { ControlWindow, type TransportPlayMode } from './components/ControlWindow';
import { EffectModal } from './components/EffectModal';
import { ExportModal } from './components/ExportModal';
import { InfoModal } from './components/InfoModal';
import { ToastyEasterEgg } from './components/ToastyEasterEgg';
import { downloadTextFile, JoinFilesModal } from './components/JoinFilesModal';
import { SettingsModal } from './components/SettingsModal';
import { TopMenuBar } from './components/TopMenuBar';
import { ZMasteringModal } from './components/ZMasteringModal';
import {
  WaveformView,
  type SelectionChangeReason,
} from './components/WaveformView';
import {
  loadPersistedUiState,
  savePersistedUiState,
  type RecordingPreferences,
} from './utils/uiStateStorage';

function makeDocId(): string {
  return `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  useI18n();

  useEffect(() => {
    const root = document.getElementById('root');
    document.title = t('app.title');
    return root ? installMenuHover(root) : undefined;
  }, []);

  const [documents, setDocuments] = useState<AudioDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<Float32Array[] | null>(null);

  const controlOpen = true;
  const [activeEffect, setActiveEffect] = useState<EffectModalId>(null);
  const [masteringOpen, setMasteringOpen] = useState(false);
  const [noiseProfile, setNoiseProfile] = useState<NoiseProfile | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [ripperOpen, setRipperOpen] = useState(false);
  const [zTagOpen, setZTagOpen] = useState(false);
  const [zSplitterOpen, setZSplitterOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [deviceRefreshKey, setDeviceRefreshKey] = useState(0);

  const [selectedInputDeviceId, setSelectedInputDeviceId] = useState<string>(
    () => loadPersistedUiState().selectedInputDeviceId
  );
  const [selectedOutputDeviceId, setSelectedOutputDeviceId] = useState<string>(
    () => loadPersistedUiState().selectedOutputDeviceId
  );
  const [recordingSettings, setRecordingSettings] =
    useState<RecordingPreferences>(() => loadPersistedUiState().recordingSettings);

  useEffect(() => {
    savePersistedUiState({
      controlOpen,
      selectedInputDeviceId,
      selectedOutputDeviceId,
      recordingSettings,
    });
  }, [
    controlOpen,
    selectedInputDeviceId,
    selectedOutputDeviceId,
    recordingSettings,
  ]);

  useEffect(() => {
    if (selectedOutputDeviceId) {
      void audioEngine.setOutputDevice(selectedOutputDeviceId);
    }
  }, [selectedOutputDeviceId]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [playMode, setPlayMode] = useState<TransportPlayMode>('idle');
  const [isRecording, setIsRecording] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  const [volumeDb, setVolumeDb] = useState(0);
  const [balance, setBalance] = useState(0);
  const [speedRatio, setSpeedRatio] = useState(1);
  const [enabledChannels, setEnabledChannels] = useState<[boolean, boolean]>([
    true,
    true,
  ]);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastOpenHandleRef = useRef<WritableFileHandleLike | null>(null);
  const cueInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  useBeatSync(activeDoc);

  useEffect(() => {
    document.documentElement.setAttribute('data-has-audio', documents.length > 0 ? 'true' : 'false');
    return () => {
      document.documentElement.removeAttribute('data-has-audio');
    };
  }, [documents.length]);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  const updateActiveDoc = useCallback(
    (updater: (doc: AudioDocument) => AudioDocument) => {
      if (!activeDocId) return;
      setDocuments((prev) =>
        prev.map((d) => (d.id === activeDocId ? updater(d) : d))
      );
    },
    [activeDocId]
  );

  const commitAudioEdit = useCallback(
    (
      nextChannels: Float32Array[],
      label: string,
      nextSelection?: AudioSelection,
      respectChannelMask = false,
      resetView = false,
      keepPlayback = false
    ) => {
      if (!activeDocId) return;
      if(!keepPlayback){audioEngine.stop(true);setIsPlaying(false);setIsPaused(false);setIsLooping(false);}

      setDocuments((prev) =>
        prev.map((doc) => {
          if (doc.id !== activeDocId) return doc;
          const snapshot = {
            channels: cloneChannels(doc.channels),
            sampleRate: doc.sampleRate,
            selection: { ...doc.selection },
            label,
          };
          // If only one stereo channel is checked, keep the unchecked channel unmodified when lengths match
          const mergedChannels =
            respectChannelMask &&
            doc.channels.length === 2 &&
            nextChannels.length === 2 &&
            doc.channels[0].length === nextChannels[0].length
              ? [
                  enabledChannels[0] ? nextChannels[0] : new Float32Array(doc.channels[0]),
                  enabledChannels[1] ? nextChannels[1] : new Float32Array(doc.channels[1]),
                ]
              : nextChannels;

          const total = mergedChannels[0]?.length ?? 0;
          const lengthChanged = (doc.channels[0]?.length ?? 0) !== total;
          const sel = nextSelection ?? {
            startSample: Math.min(doc.selection.startSample, total),
            endSample: Math.min(doc.selection.endSample, total),
          };
          const bpmWasEnabled = Boolean(doc.bpmInfo || doc.showBeatGrid);
          const recomputedBpm =
            bpmWasEnabled && (lengthChanged || resetView)
              ? doc.bpmInfo?.mode === 'kicks'
                ? detectAdaptiveKicks(mergedChannels, doc.sampleRate)
                : detectBpmAndBeats(mergedChannels, doc.sampleRate)
              : null;
          return {
            ...doc,
            channels: mergedChannels,
            selection: sel,
            viewStartSample: resetView ? 0 : Math.min(doc.viewStartSample, total),
            viewEndSample: resetView
              ? total
              : doc.viewEndSample > total || doc.viewEndSample === doc.channels[0]?.length
              ? total
              : Math.max(Math.min(total, doc.viewEndSample), 1),
            undoStack: [...doc.undoStack.slice(-29), snapshot],
            redoStack: [],
            dirty: true,
            ...(recomputedBpm
              ? {
                  bpmInfo: recomputedBpm.bpm > 0 ? recomputedBpm : null,
                  showBeatGrid: recomputedBpm.bpm > 0 && Boolean(doc.showBeatGrid),
                  snapToBeats: recomputedBpm.bpm > 0 && Boolean(doc.snapToBeats),
                }
              : {}),
          };
        })
      );
    },
    [activeDocId, enabledChannels]
  );

  const handleUndo = useCallback(() => {
    if (!activeDoc || activeDoc.undoStack.length === 0) return;
    audioEngine.stop(true);
    setIsPlaying(false);
    setIsPaused(false);
    updateActiveDoc((doc) => {
      const prevSnap = doc.undoStack[doc.undoStack.length - 1];
      const redoSnap = {
        channels: cloneChannels(doc.channels),
        sampleRate: doc.sampleRate,
        selection: { ...doc.selection },
        label: prevSnap.label,
      };
      const restoredChannels = cloneChannels(prevSnap.channels);
      const nextTotal = restoredChannels[0]?.length ?? 0;
      const lengthChanged = (doc.channels[0]?.length ?? 0) !== nextTotal;
      const bpmWasEnabled = Boolean(doc.bpmInfo || doc.showBeatGrid);
      const recomputedBpm =
        bpmWasEnabled && lengthChanged
          ? doc.bpmInfo?.mode === 'kicks'
            ? detectAdaptiveKicks(restoredChannels, prevSnap.sampleRate)
            : detectBpmAndBeats(restoredChannels, prevSnap.sampleRate)
          : null;
      return {
        ...doc,
        channels: restoredChannels,
        sampleRate: prevSnap.sampleRate,
        selection: { ...prevSnap.selection },
        viewStartSample: 0,
        viewEndSample: nextTotal,
        undoStack: doc.undoStack.slice(0, -1),
        redoStack: [...doc.redoStack, redoSnap],
        dirty: true,
        ...(recomputedBpm
          ? {
              bpmInfo: recomputedBpm.bpm > 0 ? recomputedBpm : null,
              showBeatGrid: recomputedBpm.bpm > 0 && Boolean(doc.showBeatGrid),
              snapToBeats: recomputedBpm.bpm > 0 && Boolean(doc.snapToBeats),
            }
          : {}),
      };
    });
    showToast(t('toast.undone'));
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleRedo = useCallback(() => {
    if (!activeDoc || activeDoc.redoStack.length === 0) return;
    audioEngine.stop(true);
    setIsPlaying(false);
    setIsPaused(false);
    updateActiveDoc((doc) => {
      const nextSnap = doc.redoStack[doc.redoStack.length - 1];
      const undoSnap = {
        channels: cloneChannels(doc.channels),
        sampleRate: doc.sampleRate,
        selection: { ...doc.selection },
        label: nextSnap.label,
      };
      const restoredChannels = cloneChannels(nextSnap.channels);
      const nextTotal = restoredChannels[0]?.length ?? 0;
      const lengthChanged = (doc.channels[0]?.length ?? 0) !== nextTotal;
      const bpmWasEnabled = Boolean(doc.bpmInfo || doc.showBeatGrid);
      const recomputedBpm =
        bpmWasEnabled && lengthChanged
          ? doc.bpmInfo?.mode === 'kicks'
            ? detectAdaptiveKicks(restoredChannels, nextSnap.sampleRate)
            : detectBpmAndBeats(restoredChannels, nextSnap.sampleRate)
          : null;
      return {
        ...doc,
        channels: restoredChannels,
        sampleRate: nextSnap.sampleRate,
        selection: { ...nextSnap.selection },
        viewStartSample: 0,
        viewEndSample: nextTotal,
        undoStack: [...doc.undoStack, undoSnap],
        redoStack: doc.redoStack.slice(0, -1),
        dirty: true,
        ...(recomputedBpm
          ? {
              bpmInfo: recomputedBpm.bpm > 0 ? recomputedBpm : null,
              showBeatGrid: recomputedBpm.bpm > 0 && Boolean(doc.showBeatGrid),
              snapToBeats: recomputedBpm.bpm > 0 && Boolean(doc.snapToBeats),
            }
          : {}),
      };
    });
    showToast(t('toast.redone'));
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleCut = useCallback(() => {
    if (!activeDoc) return;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return;
    const res = cutRange(activeDoc.channels, startSample, endSample);
    setClipboard(res.copied);
    commitAudioEdit(res.channels, t('act.cut'), {
      startSample: res.cursorSample,
      endSample: res.cursorSample,
    });
    showToast(t('toast.cut'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleCopy = useCallback(() => {
    if (!activeDoc) return;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return;
    setClipboard(copyRange(activeDoc.channels, startSample, endSample));
    showToast(t('toast.copied'));
  }, [activeDoc, showToast]);

  const handlePaste = useCallback(() => {
    if (!activeDoc || !clipboard) return;
    const { startSample, endSample } = activeDoc.selection;
    const res = pasteAt(
      activeDoc.channels,
      clipboard,
      startSample,
      endSample > startSample ? endSample : undefined
    );
    commitAudioEdit(res.channels, t('act.paste'), res.selection);
    showToast(t('toast.pasted'));
  }, [activeDoc, clipboard, commitAudioEdit, showToast]);

  const handleMixPaste = useCallback(() => {
    if (!activeDoc || !clipboard || clipboard.length === 0) return;
    const res = mixPasteAt(
      activeDoc.channels,
      clipboard,
      activeDoc.sampleRate,
      activeDoc.selection.startSample
    );
    commitAudioEdit(res.channels, t('act.mixPaste'), {
      startSample: activeDoc.selection.startSample,
      endSample: res.endSample,
    });
    showToast(t('toast.mixPasted'));
  }, [activeDoc, clipboard, commitAudioEdit, showToast]);

  const handleInvertPhase = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    const { start, end } = resolveTargetRange(activeDoc.selection, total);
    const next = invertPhase(activeDoc.channels, start, end);
    commitAudioEdit(next, t('act.invertPhase'), undefined, true);
    showToast(t('toast.phaseInverted'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleReverse = useCallback(() => {
    if (!activeDoc) return;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return;
    const next = reverseSelection(activeDoc.channels, startSample, endSample);
    commitAudioEdit(next, t('act.reverse'), undefined, true);
    showToast(t('toast.reversed'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleSwapChannels = useCallback(() => {
    if (!activeDoc || activeDoc.channels.length < 2) {
      showToast(t('toast.swapNeedStereo'), true);
      return;
    }
    const next = swapStereoChannels(activeDoc.channels);
    commitAudioEdit(next, t('act.swapChannels'));
    showToast(t('toast.swapped'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleRemoveDcOffset = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    const { start, end } = resolveTargetRange(activeDoc.selection, total);
    const next = removeDcOffset(activeDoc.channels, start, end);
    commitAudioEdit(next, t('act.removeDc'), undefined, true);
    showToast(t('toast.dcRemoved'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleSilence = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    const { start, end } = resolveTargetRange(activeDoc.selection, total);
    const next = silenceRange(activeDoc.channels, start, end);
    commitAudioEdit(next, t('act.silence'), undefined, true);
    showToast(t('toast.silenced'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const handleTrim = useCallback(() => {
    if (!activeDoc) return;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return;
    const next = trimToRange(activeDoc.channels, startSample, endSample);
    commitAudioEdit(
      next,
      t('act.trim'),
      {
        startSample: 0,
        endSample: 0,
      },
      false,
      true
    );
    showToast(t('toast.trimmed'));
  }, [activeDoc, commitAudioEdit, showToast]);

  const [showKickDiagnostics, setShowKickDiagnostics] = useState(false);
  const rhythmWorkerRef = useRef<Worker | null>(null);
  const rhythmReqIdRef = useRef(0);

  useEffect(() => {
    return () => {
      rhythmWorkerRef.current?.terminate();
      rhythmWorkerRef.current = null;
    };
  }, []);

  const handleDetectBpmMode = useCallback((mode: BpmDetectionMode | 'hide') => {
    if (!activeDoc) return;
    const targetDocId = activeDoc.id;
    rhythmReqIdRef.current += 1;
    const reqId = rhythmReqIdRef.current;

    if (mode === 'hide') {
      setShowKickDiagnostics(false);
      updateActiveDoc((doc) => ({
        ...doc,
        bpmInfo: null,
        showBeatGrid: false,
        snapToBeats: false,
      }));
      showToast(t('toast.gridHidden'));
      return;
    }

    if (mode === 'tempo') {
      setShowKickDiagnostics(false);
    }

    const applyResult = (res: ReturnType<typeof detectBpmAndBeats>) => {
      if (rhythmReqIdRef.current !== reqId) return;
      if (res.bpm <= 0 || res.kickSamples.length === 0) {
        showToast(t('toast.bpmFail'), true);
        return;
      }
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === targetDocId
            ? { ...doc, bpmInfo: res, showBeatGrid: true, snapToBeats: true }
            : doc
        )
      );
      showToast(
        t('toast.bpmDetected', { bpm: res.bpm.toFixed(1), kicks: res.kickSamples.length })
      );
    };

    // Run full integral STFT/HPSS/segmentation/tempo analysis off the UI thread when Worker is available
    if (typeof Worker !== 'undefined') {
      try {
        if (!rhythmWorkerRef.current) {
          rhythmWorkerRef.current = new Worker(
            new URL('./audio/rhythmAnalysis.worker.ts', import.meta.url),
            { type: 'module' }
          );
        }
        const worker = rhythmWorkerRef.current;
        worker.onmessage = (ev: MessageEvent<{ requestId: number; result: ReturnType<typeof detectBpmAndBeats> }>) => {
          if (ev.data.requestId !== reqId) return;
          applyResult(ev.data.result);
        };
        worker.onerror = () => {
          worker.terminate();
          rhythmWorkerRef.current = null;
          const fallback =
            mode === 'kicks'
              ? detectAdaptiveKicks(activeDoc.channels, activeDoc.sampleRate)
              : detectBpmAndBeats(activeDoc.channels, activeDoc.sampleRate);
          applyResult(fallback);
        };
        // Send cloned buffers so activeDoc.channels remain untouched in UI/AudioEngine
        const cloned = activeDoc.channels.map((ch) => new Float32Array(ch));
        worker.postMessage(
          { requestId: reqId, mode, sampleRate: activeDoc.sampleRate, channels: cloned },
          cloned.map((c) => c.buffer)
        );
        return;
      } catch {
        // Fallback to synchronous execution below
      }
    }

    const res =
      mode === 'kicks'
        ? detectAdaptiveKicks(activeDoc.channels, activeDoc.sampleRate)
        : detectBpmAndBeats(activeDoc.channels, activeDoc.sampleRate);
    applyResult(res);
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleDetectBpm = useCallback(() => {
    if (!activeDoc) return;
    if (activeDoc.bpmInfo && activeDoc.bpmInfo.bpm > 0) {
      const nextShow = !activeDoc.showBeatGrid;
      updateActiveDoc((doc) => ({
        ...doc,
        showBeatGrid: nextShow,
      }));
      showToast(
        nextShow
          ? t('toast.gridShown', { bpm: activeDoc.bpmInfo.bpm.toFixed(1) })
          : t('toast.gridHidden')
      );
      return;
    }
    handleDetectBpmMode('tempo');
  }, [activeDoc, handleDetectBpmMode, showToast, updateActiveDoc]);

  const handleToggleSnapToBeats = useCallback(() => {
    if (!activeDoc) return;
    const nextSnap = !activeDoc.snapToBeats;
    updateActiveDoc((doc) => ({
      ...doc,
      snapToBeats: nextSnap,
    }));
    showToast(
      nextSnap ? t('toast.snapOn') : t('toast.snapOff')
    );
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleSelectAll = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    updateActiveDoc((doc) => ({
      ...doc,
      selection: { startSample: 0, endSample: total },
    }));
    if (isPlaying && isLooping) {
      audioEngine.updateLoopRegion(0, total, true);
    }
  }, [activeDoc, isLooping, isPlaying, updateActiveDoc]);

  const handleZoomIn = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    const len = activeDoc.viewEndSample - activeDoc.viewStartSample;
    const nextLen = Math.max(128, Math.round(len * 0.55));
    const center =
      activeDoc.selection.endSample > activeDoc.selection.startSample
        ? (activeDoc.selection.startSample + activeDoc.selection.endSample) / 2
        : activeDoc.selection.startSample ||
          (activeDoc.viewStartSample + activeDoc.viewEndSample) / 2;
    const start = Math.max(0, Math.min(total - nextLen, Math.round(center - nextLen / 2)));
    updateActiveDoc((doc) => ({
      ...doc,
      viewStartSample: start,
      viewEndSample: Math.min(total, start + nextLen),
    }));
  }, [activeDoc, updateActiveDoc]);

  const handleZoomOut = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    const len = activeDoc.viewEndSample - activeDoc.viewStartSample;
    const nextLen = Math.min(total, Math.round(len * 1.8));
    const center = (activeDoc.viewStartSample + activeDoc.viewEndSample) / 2;
    const start = Math.max(0, Math.min(total - nextLen, Math.round(center - nextLen / 2)));
    updateActiveDoc((doc) => ({
      ...doc,
      viewStartSample: start,
      viewEndSample: Math.min(total, start + nextLen),
    }));
  }, [activeDoc, updateActiveDoc]);

  const handleZoomSelection = useCallback(() => {
    if (!activeDoc) return;
    const { startSample, endSample } = activeDoc.selection;
    if (endSample <= startSample) return;
    updateActiveDoc((doc) => ({
      ...doc,
      viewStartSample: startSample,
      viewEndSample: endSample,
    }));
  }, [activeDoc, updateActiveDoc]);

  const handleZoomReset = useCallback(() => {
    if (!activeDoc) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    updateActiveDoc((doc) => ({
      ...doc,
      viewStartSample: 0,
      viewEndSample: total,
    }));
  }, [activeDoc, updateActiveDoc]);

  const handleNewEmpty = useCallback(() => {
    const sampleRate = 44100;
    const len = sampleRate * 5;
    const doc: AudioDocument = {
      id: makeDocId(),
      name: t('doc.untitled', { n: documents.length + 1 }),
      sampleRate,
      channels: [new Float32Array(len), new Float32Array(len)],
      selection: { startSample: 0, endSample: 0 },
      viewStartSample: 0,
      viewEndSample: len,
      undoStack: [],
      redoStack: [],
      dirty: false,
      sourceFormat: 'WAV',
    };
    setDocuments((prev) => [...prev, doc]);
    setActiveDocId(doc.id);
    showToast(t('toast.emptyCreated', { name: doc.name }));
  }, [documents.length, showToast]);

  const handleApplyCueFile = useCallback(
    async (file: File) => {
      if (!activeDoc) {
        showToast(
          t('toast.cueNeedFile'),
          true
        );
        return;
      }
      try {
        const text = await file.text();
        const total = activeDoc.channels[0]?.length ?? 0;
        const parsed = parseCueSheet(text, activeDoc.sampleRate, total);
        if (parsed.tracks.length === 0) {
          showToast(t('toast.cueInvalid'), true);
          return;
        }
        updateActiveDoc((doc) => ({
          ...doc,
          cueTracks: parsed.tracks,
        }));
        showToast(
          t('toast.cueImported', { count: parsed.tracks.length, file: file.name })
        );
      } catch {
        showToast(t('toast.cueReadFail', { file: file.name }), true);
      }
    },
    [activeDoc, showToast, updateActiveDoc]
  );

  const handleExportCue = useCallback(() => {
    if (!activeDoc || !activeDoc.cueTracks || activeDoc.cueTracks.length === 0) {
      return;
    }
    const baseName = activeDoc.name.replace(/\.[^.]+$/, '') || 'Mix_AudioToolZ';
    const cueContent = buildCueSheet({
      mixTitle: baseName,
      audioFileName: activeDoc.name,
      sampleRate: activeDoc.sampleRate,
      tracks: activeDoc.cueTracks,
    });
    downloadTextFile(`${baseName}.cue`, cueContent);
    showToast(t('toast.cueExported', { name: baseName }));
  }, [activeDoc, showToast]);

  const handleQuickSave = useCallback(async () => {
    if (!activeDoc) return;
    const extMatch = activeDoc.name.toLowerCase().match(/\.([a-z0-9]+)$/);
    const rawExt = extMatch?.[1] ?? '';
    const format: AudioExportFormat =
      rawExt === 'mp3' || rawExt === 'flac' || rawExt === 'ogg' || rawExt === 'wav'
        ? rawExt
        : 'wav';
    const baseName =
      (activeDoc.name.replace(/\.[^.]+$/, '') || 'audio').replace(/[\\/:*?"<>|]/g, '_');

    try {
      const encoded = await encodeAudioDocument(activeDoc.channels, activeDoc.sampleRate, {
        format,
        fileName: baseName,
        wavBitDepth: 16,
        mp3Bitrate: 192,
        flacCompression: 2,
        oggQuality: 6,
        exportSelectionOnly: false,
      });

      // Re-inject original tags (ID3v2/ID3v1 for MP3, Vorbis/Picture for FLAC, LIST/INFO for WAV)
      const taggedBytes = applyPreservedTags(encoded.bytes, format, activeDoc.preservedTags);
      const finalName = `${baseName}.${encoded.extension}`;
      const blob = new Blob([taggedBytes as Uint8Array<ArrayBuffer>], {
        type: encoded.mimeType,
      });

      // 1) Tauri Desktop: overwrite exact opened path directly on disk (zero dialog!)
      const api = desktop();
      if (api?.saveAudioFile && activeDoc.sourcePath) {
        await api.saveAudioFile(activeDoc.sourcePath, taggedBytes);
        window.dispatchEvent(new Event('audio-toolz:exported'));
        updateActiveDoc((doc) => ({ ...doc, dirty: false }));
        showToast(t('toast.exported', { fmt: format.toUpperCase(), name: activeDoc.name }));
        return;
      }

      // 2) Browser File System Access: overwrite exact opened fileHandle directly in-place (zero dialog!)
      if (activeDoc.fileHandle) {
        try {
          let granted = true;
          if (typeof activeDoc.fileHandle.queryPermission === 'function') {
            const state = await activeDoc.fileHandle.queryPermission({ mode: 'readwrite' });
            if (state !== 'granted' && typeof activeDoc.fileHandle.requestPermission === 'function') {
              granted = (await activeDoc.fileHandle.requestPermission({ mode: 'readwrite' })) === 'granted';
            }
          }
          if (granted) {
            const writable = await activeDoc.fileHandle.createWritable();
            await writable.write(blob);
            await writable.close();
            window.dispatchEvent(new Event('audio-toolz:exported'));
            updateActiveDoc((doc) => ({ ...doc, dirty: false }));
            showToast(t('toast.exported', { fmt: format.toUpperCase(), name: activeDoc.name }));
            return;
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          // Fall through to Save-As picker if handle became stale
        }
      }

      const win = window as unknown as {
        showSaveFilePicker?: (opts: {
          suggestedName?: string;
          startIn?: string;
          types?: Array<{ description: string; accept: Record<string, string[]> }>;
        }) => Promise<WritableFileHandleLike>;
      };

      if (typeof win.showSaveFilePicker === 'function') {
        try {
          const handle = await win.showSaveFilePicker({
            suggestedName: finalName,
            startIn: 'desktop',
            types: [
              {
                description: `Audio ${format.toUpperCase()}`,
                accept: { [encoded.mimeType]: [`.${encoded.extension}`] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          window.dispatchEvent(new Event('audio-toolz:exported'));
          updateActiveDoc((doc) => ({ ...doc, dirty: false, fileHandle: handle }));
          showToast(t('toast.exported', { fmt: format.toUpperCase(), name: finalName }));
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = finalName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);

      window.dispatchEvent(new Event('audio-toolz:exported'));
      updateActiveDoc((doc) => ({ ...doc, dirty: false }));
      showToast(t('toast.exported', { fmt: format.toUpperCase(), name: finalName }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : tx('Erreur lors de la sauvegarde.', 'Error while saving.', getLang()), true);
    }
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleAutoCue = useCallback(() => {
    if (!activeDoc) return;
    const cues = detectSilenceCuePoints(activeDoc.channels, activeDoc.sampleRate);
    if (cues.length === 0) {
      showToast(t('toast.autoCueNone'), true);
      return;
    }
    updateActiveDoc((doc) => ({
      ...doc,
      cueTracks: cues,
    }));
    showToast(t('toast.autoCueFound', { count: cues.length }));
  }, [activeDoc, showToast, updateActiveDoc]);

  const handleSplitByCue = useCallback(() => {
    if (!activeDoc || !activeDoc.cueTracks || activeDoc.cueTracks.length === 0) {
      showToast(t('toast.splitNoCue'), true);
      return;
    }
    const baseName = activeDoc.name.replace(/\.[^.]+$/, '') || 'AudioToolZ';
    const segments = splitChannelsByCues(
      activeDoc.channels,
      activeDoc.sampleRate,
      activeDoc.cueTracks,
      baseName
    );
    if (segments.length === 0) {
      showToast(t('toast.splitNoSegment'), true);
      return;
    }
    for (const seg of segments) {
      const wavBytes = encodeWav(seg.channels, activeDoc.sampleRate, 16);
      const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${seg.fileName}.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    showToast(t('toast.splitDone', { count: segments.length }));
  }, [activeDoc, showToast]);

  const handleJoinComplete = useCallback(
    (result: {
      mixTitle: string;
      mixPerformer: string;
      channels: Float32Array[];
      sampleRate: number;
      cueTracks: CueTrackEntry[];
    }) => {
      const total = result.channels[0]?.length ?? 0;
      const safeName = `${result.mixTitle.replace(/[\\/:*?"<>|]/g, '_')}.wav`;
      const doc: AudioDocument = {
        id: makeDocId(),
        name: safeName,
        sampleRate: result.sampleRate,
        channels: result.channels,
        selection: { startSample: 0, endSample: 0 },
        viewStartSample: 0,
        viewEndSample: total,
        undoStack: [],
        redoStack: [],
        dirty: true,
        sourceFormat: 'WAV',
        bpmInfo: null,
        showBeatGrid: false,
        snapToBeats: false,
        cueTracks: result.cueTracks,
      };
      setDocuments((prev) => [...prev, doc]);
      setActiveDocId(doc.id);
      showToast(
        t('toast.mixCreated', { count: result.cueTracks.length, name: safeName })
      );
    },
    [showToast]
  );

  const decodeAndOpenFile = useCallback(
    async (
      file: File,
      recentToken?: string,
      sourcePath?: string,
      fileHandle?: WritableFileHandleLike | null
    ) => withFileOpening(async () => {
      try {
        const buffer = await file.arrayBuffer();
        const decoded = await audioEngine.decodeFile(buffer).catch(async (error) => {
          if (!window.__TAURI_INTERNALS__) throw error;
          try {
            return await decodeAudioFallback(buffer);
          } catch (fallbackError) {
            const detail = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
            throw new Error(t('toast.audioNotImported', { detail }));
          }
        });
        const total = decoded.channels[0]?.length ?? 0;
        const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
        const preservedTags = extractPreservedTags(new Uint8Array(buffer), ext);
        const resolvedPath = sourcePath || (file as File & { path?: string }).path || undefined;
        const doc: AudioDocument = {
          id: makeDocId(),
          name: file.name,
          sampleRate: decoded.sampleRate,
          channels: decoded.channels,
          selection: { startSample: 0, endSample: 0 },
          viewStartSample: 0,
          viewEndSample: total,
          undoStack: [],
          redoStack: [],
          dirty: false,
          sourceFormat: ext,
          bpmInfo: null,
          showBeatGrid: false,
          snapToBeats: false,
          sourcePath: resolvedPath,
          fileHandle: fileHandle ?? null,
          preservedTags,
        };
        setDocuments((prev) => [...prev, doc]);
        setActiveDocId(doc.id);
        showToast(t('toast.fileOpened', { name: file.name }));
        try {
          if (recentToken) await desktop()?.confirmOpened(recentToken);
          else await desktop()?.rememberFile(file);
          notifyRecentFilesChanged();
        } catch (error) { console.warn('Historique non enregistre', error); }
      } catch {
        showToast(
          t('toast.decodeFail', { name: file.name }),
          true
        );
      }
    }),
    [showToast]
  );

  const handleOpenRecent = useCallback(async (id: string) => {
    try {
      const api = desktop();
      if (!api) return;
      const payload = await withFileOpening(()=>api.openRecent(id));
      await decodeAndOpenFile(fileFromDesktop(payload), payload.token, payload.path);
    } catch {
      showToast(t('toast.recentMissing'), true);
    }
  }, [decodeAndOpenFile, showToast]);

  const handleOpenFile = useCallback(async () => {
    const api = desktop();
    if (api) {
      try {
        for (const payload of await withFileOpening(()=>api.pickAudioFiles())) {
          await decodeAndOpenFile(fileFromDesktop(payload), payload.token, payload.path);
        }
      } catch { showToast(t('toast.openFail'), true); }
      return;
    }
    const win = window as unknown as {
      showOpenFilePicker?: (opts: {
        id?: string;
        startIn?: string | WritableFileHandleLike;
        multiple?: boolean;
        types?: Array<{
          description: string;
          accept: Record<string, string[]>;
        }>;
      }) => Promise<Array<WritableFileHandleLike & { getFile: () => Promise<File> }>>;
    };

    if (typeof win.showOpenFilePicker === 'function') {
      try {
        const pickerOpts: {
          id?: string;
          startIn?: string | WritableFileHandleLike;
          multiple?: boolean;
          types?: Array<{
            description: string;
            accept: Record<string, string[]>;
          }>;
        } = {
          id: 'audio-toolz-open',
          multiple: true,
          types: [
            {
              description: t('filePicker.audio'),
              accept: {
                'audio/*': ['.wav', '.mp3', '.flac', '.ogg'],
              },
            },
          ],
        };
        if (lastOpenHandleRef.current) {
          pickerOpts.startIn = lastOpenHandleRef.current;
        }
        const handles = await win.showOpenFilePicker(pickerOpts);
        for (const h of handles) {
          lastOpenHandleRef.current = h;
          const f = await h.getFile();
          await decodeAndOpenFile(f, undefined, undefined, h);
        }
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        // Fallback to hidden file input if blocked
      }
    }
    fileInputRef.current?.click();
  }, [decodeAndOpenFile]);

  const handlePlay = useCallback(
    (loop = false) => {
      if (!activeDoc || isRecording) return;
      const total = activeDoc.channels[0]?.length ?? 0;
      if (total === 0) return;

      const { startSample, endSample } = activeDoc.selection;
      const curSample = Math.max(0, Math.min(total - 1, Math.round(audioEngine.getCurrentSample())));
      const resumingFromFast = isPlaying && playMode === 'fast';

      const plan = resolvePlaybackLoopPlan({
        totalSamples: total,
        selectionStart: startSample,
        selectionEnd: endSample,
        loopRequested: loop,
        isPaused,
        isResumingFromFast: resumingFromFast,
        currentSample: curSample,
        playMode,
      });

      const targetMode: TransportPlayMode = plan.loop ? 'loop' : 'play';
      setPlayMode(targetMode);
      setIsLooping(plan.loop);
      setIsPlaying(true);
      setIsPaused(false);
      audioEngine.play(activeDoc.channels, activeDoc.sampleRate, plan.playStart, plan.playEnd, {
        loop: plan.loop,
        reverse: false,
        offsetSamples: plan.offsetSamples,
        volumeDb,
        balance,
        speedRatio,
        enabledChannels,
        onEnded: () => {
          setIsPlaying(false);
          setIsPaused(false);
          setIsLooping(false);
          setPlayMode('idle');
        },
      });
    },
    [
      activeDoc,
      balance,
      enabledChannels,
      isPaused,
      isPlaying,
      isRecording,
      playMode,
      speedRatio,
      volumeDb,
    ]
  );

  const handlePlayReverse = useCallback(() => {
    if (!activeDoc || isRecording) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    if (total === 0) return;
    const { startSample, endSample } = activeDoc.selection;
    const hasSelection = endSample > startSample;
    const reverseLoop = hasSelection;
    const playStart = hasSelection ? startSample : 0;
    const playEnd = hasSelection
      ? endSample
      : isPaused && playMode === 'reverse'
      ? Math.max(1, Math.min(total, Math.round(audioEngine.getCurrentSample())))
      : startSample > 0
      ? startSample
      : total;
    const pausedSample = Math.round(audioEngine.getCurrentSample());
    const offsetSamples =
      reverseLoop && isPaused && playMode === 'reverse' && pausedSample > playStart && pausedSample <= playEnd
        ? Math.max(0, playEnd - pausedSample)
        : 0;
    setPlayMode('reverse');
    setIsLooping(reverseLoop);
    setIsPlaying(true);
    setIsPaused(false);
    audioEngine.play(activeDoc.channels, activeDoc.sampleRate, playStart, playEnd, {
      loop: reverseLoop,
      reverse: true,
      offsetSamples,
      volumeDb,
      balance,
      speedRatio,
      enabledChannels,
      onEnded: () => {
        setIsPlaying(false);
        setIsPaused(false);
        setIsLooping(false);
        setPlayMode('idle');
      },
    });
  }, [
    activeDoc,
    balance,
    enabledChannels,
    isPaused,
    isPlaying,
    isRecording,
    playMode,
    speedRatio,
    volumeDb,
  ]);

  const handlePlayFastForward = useCallback(() => {
    if (!activeDoc || isRecording) return;
    const total = activeDoc.channels[0]?.length ?? 0;
    if (total === 0) return;

    const { startSample } = activeDoc.selection;
    const fastStart =
      isPlaying || (isPaused && playMode === 'fast')
        ? Math.max(0, Math.min(total - 1, Math.round(audioEngine.getCurrentSample())))
        : startSample;
    const fastRate = Math.min(4, Math.max(2, speedRatio * 2));

    setPlayMode('fast');
    setIsLooping(false);
    setIsPlaying(true);
    setIsPaused(false);
    audioEngine.play(activeDoc.channels, activeDoc.sampleRate, fastStart, total, {
      loop: false,
      reverse: false,
      volumeDb,
      balance,
      speedRatio: fastRate,
      enabledChannels,
      onEnded: () => {
        setIsPlaying(false);
        setIsPaused(false);
        setIsLooping(false);
        setPlayMode('idle');
      },
    });
  }, [
    activeDoc,
    balance,
    enabledChannels,
    isPaused,
    isPlaying,
    isRecording,
    playMode,
    speedRatio,
    volumeDb,
  ]);

  const handlePause = useCallback(() => {
    if (!isPlaying) return;
    audioEngine.pause();
    setIsPlaying(false);
    setIsPaused(true);
  }, [isPlaying]);

  const handleStop = useCallback(() => {
    if (isRecording) {
      const rec = audioEngine.stopRecording();
      setIsRecording(false);
      const len = rec.channels[0]?.length ?? 0;
      if (len > 0) {
        const doc: AudioDocument = {
          id: makeDocId(),
          name: `${tx('Enregistrement', 'Recording', getLang())}_${documents.length + 1}.wav`,
          sampleRate: rec.sampleRate,
          channels: rec.channels,
          selection: { startSample: 0, endSample: 0 },
          viewStartSample: 0,
          viewEndSample: len,
          undoStack: [],
          redoStack: [],
          dirty: true,
          sourceFormat: 'WAV',
          bpmInfo: null,
          showBeatGrid: false,
          snapToBeats: false,
        };
        setDocuments((prev) => [...prev, doc]);
        setActiveDocId(doc.id);
        showToast(t('toast.recordDone'));
      }
      return;
    }
    audioEngine.stop(true);
    setIsPlaying(false);
    setIsPaused(false);
    setIsLooping(false);
    setPlayMode('idle');
  }, [documents.length, isRecording, showToast]);

  useEffect(() => {
    const onForceStop = () => {
      audioEngine.stop(true);
      setIsPlaying(false);
      setIsPaused(false);
      setIsLooping(false);
      setPlayMode('idle');
    };
    window.addEventListener('zonyx:force-stop-playback', onForceStop);
    return () => window.removeEventListener('zonyx:force-stop-playback', onForceStop);
  }, []);

  const handleToggleRecord = useCallback(
    async (deviceId?: string) => {
      if (isRecording) {
        handleStop();
        return;
      }
      const chosenDeviceId = deviceId ?? (selectedInputDeviceId || undefined);
      try {
        setIsPlaying(false);
        setIsPaused(false);
        setPlayMode('idle');
        await audioEngine.startRecording(chosenDeviceId, recordingSettings);
        setIsRecording(true);
        showToast(t('toast.recordStart'));
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : t('toast.micDenied'),
          true
        );
      }
    },
    [
      handleStop,
      isRecording,
      recordingSettings,
      selectedInputDeviceId,
      showToast,
    ]
  );

  const handleCloseDoc = useCallback(
    (id: string) => {
      if (id === activeDocId) {
        audioEngine.stop(true);
        setIsPlaying(false);
        setIsPaused(false);
      }
      setDocuments((prev) => {
        const filtered = prev.filter((d) => d.id !== id);
        if (id === activeDocId) {
          setActiveDocId(filtered[0]?.id ?? null);
        }
        return filtered;
      });
    },
    [activeDocId]
  );

  // Global keyboard shortcuts (studio style)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (
        e.code === 'Space' &&
        !activeEffect &&
        !exportOpen &&
        !joinOpen &&
        !settingsOpen &&
        !infoOpen &&
        !batchOpen
      ) {
        e.preventDefault();
        if (isPlaying) handlePause();
        else handlePlay(isPaused && playMode === 'loop');
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        handleCut();
      } else if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopy();
      } else if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        handlePaste();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        if (!isRecording) {
          setMasteringOpen(true);
        }
      } else if (mod && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        handleMixPaste();
      } else if (mod && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleTrim();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleDetectBpm();
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
      } else if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void handleOpenFile();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeDoc) void handleQuickSave();
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (activeDoc) setExportOpen(true);
      } else if (
        e.key === 'Delete' &&
        !activeEffect &&
        !exportOpen &&
        !joinOpen &&
        !settingsOpen &&
        !batchOpen
      ) {
        e.preventDefault();
        handleSilence();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDoc,
    activeEffect,
    exportOpen,
    handleCopy,
    handleCut,
    handleDetectBpm,
    batchOpen,
    handleMixPaste,
    handleOpenFile,
    handleQuickSave,
    handlePaste,
    handlePause,
    handlePlay,
    handleRedo,
    handleSelectAll,
    handleSilence,
    handleTrim,
    handleUndo,
    infoOpen,
    isPlaying,
    joinOpen,
    settingsOpen,
  ]);

  const hasSelection = Boolean(
    activeDoc && activeDoc.selection.endSample > activeDoc.selection.startSample
  );

  const playheadSec = activeDoc
    ? (isPlaying || isPaused
        ? audioEngine.getCurrentSample()
        : activeDoc.selection.startSample) / activeDoc.sampleRate
    : 0;

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const files = Array.from(e.dataTransfer.files);
        for (const f of files) {
          if (f.name.toLowerCase().endsWith('.cue')) {
            void handleApplyCueFile(f);
          } else {
            void decodeAndOpenFile(f);
          }
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".wav,.mp3,.flac,.ogg,audio/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          for (const f of files) {
            void decodeAndOpenFile(f);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={cueInputRef}
        data-testid="cue-file-input"
        type="file"
        accept=".cue,text/plain"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleApplyCueFile(file);
          e.target.value = '';
        }}
      />

      <TopMenuBar
        onOpenRecent={(id) => void handleOpenRecent(id)}
        hasDocument={Boolean(activeDoc)}
        hasSelection={hasSelection}
        hasClipboard={Boolean(clipboard && clipboard[0]?.length)}
        hasCueTracks={Boolean(activeDoc?.cueTracks && activeDoc.cueTracks.length > 0)}
        hasStereo={Boolean(activeDoc && activeDoc.channels.length >= 2)}
        canUndo={Boolean(activeDoc && activeDoc.undoStack.length > 0)}
        canRedo={Boolean(activeDoc && activeDoc.redoStack.length > 0)}
        hasBpm={Boolean(activeDoc?.bpmInfo && activeDoc.bpmInfo.bpm > 0)}
        showBeatGrid={Boolean(activeDoc?.showBeatGrid)}
        hasKickDiagnostics={Boolean(activeDoc?.bpmInfo?.diagnostics)}
        showKickDiagnostics={showKickDiagnostics}
        onToggleKickDiagnostics={() => setShowKickDiagnostics((v) => !v)}
        onDetectBpm={handleDetectBpm}
        onDetectBpmMode={handleDetectBpmMode}
        onNewEmpty={handleNewEmpty}
        onOpenFile={() => void handleOpenFile()}
        onQuickSave={() => void handleQuickSave()}
        onOpenExport={() => setExportOpen(true)}
        onOpenJoinFiles={() => setJoinOpen(true)}
        onImportCue={() => cueInputRef.current?.click()}
        onExportCue={handleExportCue}
        onAutoCue={handleAutoCue}
        onSplitByCue={handleSplitByCue}
        onOpenBatch={() => setBatchOpen(true)}
        onOpenRipper={() => setRipperOpen(true)}
        onOpenZTag={() => setZTagOpen(true)}
        onOpenZSplitter={() => setZSplitterOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onCut={handleCut}
        onCopy={handleCopy}
        onPaste={handlePaste}
        onMixPaste={handleMixPaste}
        onInvertPhase={handleInvertPhase}
        onReverse={handleReverse}
        onSwapChannels={handleSwapChannels}
        onRemoveDcOffset={handleRemoveDcOffset}
        onSilence={handleSilence}
        onTrim={handleTrim}
        onSelectAll={handleSelectAll}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomSelection={handleZoomSelection}
        onZoomReset={handleZoomReset}
        onOpenEffect={(eff) => {
          if(!activeDoc||isRecording||!activeDoc.channels[0]?.length)return;
          setActiveEffect(eff);
        }}
        onOpenMastering={() => {
          if (isRecording) return;
          setMasteringOpen(true);
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenInfo={() => setInfoOpen(true)}
      />

      <WaveformView
        onRestartPlayback={(sample)=>{
          if(!activeDoc||isRecording)return;
          const total=activeDoc.channels[0]?.length??0;if(!total)return;
          const start=Math.max(0,Math.min(total-1,Math.floor(sample)));
          updateActiveDoc(doc=>({...doc,selection:{startSample:start,endSample:start}}));
          delete (audioEngine as typeof audioEngine&{effectPreviewSession?:unknown}).effectPreviewSession;
          audioEngine.play(activeDoc.channels,activeDoc.sampleRate,start,total,{loop:false,volumeDb,balance,speedRatio,enabledChannels,onEnded:()=>{setIsPlaying(false);setIsPaused(false);setIsLooping(false);setPlayMode('idle');}});
          setIsPreviewPlaying(false);setIsPlaying(true);setIsPaused(false);setIsLooping(false);setPlayMode('play');
        }}
        isLooping={isPlaying&&isLooping&&playMode==='loop'}
        documents={documents}
        activeDocId={activeDocId}
        isPlaying={isPlaying}
        isRecording={isRecording}
        controlOpen={controlOpen}
        showKickDiagnostics={showKickDiagnostics}
        enabledChannels={enabledChannels}
        getPlayheadSample={() => audioEngine.getCurrentSample()}
        getRecordingPreview={() => audioEngine.getRecordedPreviewSamples()}
        onToggleChannel={(idx) =>
          setEnabledChannels((prev) => {
            const next: [boolean, boolean] = [...prev] as [boolean, boolean];
            next[idx] = !next[idx];
            // Ensure at least one channel stays enabled
            if (!next[0] && !next[1]) return prev;
            audioEngine.setEnabledChannels(
              next,
              activeDoc?.channels.length ?? 2
            );
            return next;
          })
        }
        onToggleSnapToBeats={handleToggleSnapToBeats}
        onSelectDocument={(id) => {
          audioEngine.stop(true);
          setIsPlaying(false);
          setIsPaused(false);
          setActiveDocId(id);
        }}
        onCloseDocument={handleCloseDoc}
        onSelectionChange={(sel, reason: SelectionChangeReason) => {
          updateActiveDoc((doc) => ({ ...doc, selection: sel }));
          if (reason === 'cursor-drag') return;
          if (isPaused) setIsPaused(false);
          if (reason === 'cursor') {
            if (isPlaying && activeDoc) {
              const total = activeDoc.channels[0]?.length ?? 0;
              const seek = resolveCursorSeekPlan({ totalSamples: total, cursorSample: sel.startSample, isLooping });
              setIsLooping(seek.loop);
              setPlayMode(seek.loop ? 'loop' : 'play');
              audioEngine.play(activeDoc.channels, activeDoc.sampleRate, seek.playStart, seek.playEnd, {
                loop: seek.loop, reverse: false, offsetSamples: seek.offsetSamples, volumeDb, balance, speedRatio, enabledChannels,
                onEnded: () => { setIsPlaying(false); setIsPaused(false); setIsLooping(false); setPlayMode('idle'); },
              });
            } else {
              setIsLooping(false);
              setPlayMode('idle');
            }
            return;
          }
          if (isPlaying && isLooping && sel.endSample > sel.startSample) {
            audioEngine.updateLoopRegion(sel.startSample, sel.endSample, false);
          }
        }}
        onSelectionCommit={(sel, reason) => {
          if (reason === 'cursor') {
            setIsPaused(false);
            if (isPlaying && activeDoc) {
              const total = activeDoc.channels[0]?.length ?? 0;
              const seek = resolveCursorSeekPlan({ totalSamples: total, cursorSample: sel.startSample, isLooping });
              setIsLooping(seek.loop);
              setPlayMode(seek.loop ? 'loop' : 'play');
              audioEngine.play(activeDoc.channels, activeDoc.sampleRate, seek.playStart, seek.playEnd, {
                loop: seek.loop, reverse: false, offsetSamples: seek.offsetSamples, volumeDb, balance, speedRatio, enabledChannels,
                onEnded: () => { setIsPlaying(false); setIsPaused(false); setIsLooping(false); setPlayMode('idle'); },
              });
            } else {
              setIsLooping(false);
              setPlayMode('idle');
            }
            return;
          }
          if (isPlaying && isLooping && sel.endSample > sel.startSample) {
            audioEngine.updateLoopRegion(sel.startSample, sel.endSample, false);
          }
        }}
        onViewRangeChange={(viewStartSample, viewEndSample) =>
          updateActiveDoc((doc) => ({
            ...doc,
            viewStartSample,
            viewEndSample,
          }))
        }
        onOpenFile={() => void handleOpenFile()}
        onNewEmpty={handleNewEmpty}
        onStartRecord={() => void handleToggleRecord()}
      />

      <ControlWindow
        visible={controlOpen}
        hasDocument={Boolean(activeDoc)}
        channels={activeDoc?.channels}
        sampleRate={activeDoc?.sampleRate ?? 48000}
        isPlaying={isPlaying}
        isPaused={isPaused}
        isLooping={isLooping}
        playMode={playMode}
        isRecording={isRecording}
        volumeDb={volumeDb}
        balance={balance}
        speedRatio={speedRatio}
        detectedBpm={activeDoc?.bpmInfo?.bpm ?? 0}
        playheadSeconds={playheadSec}
        getPlayheadSeconds={() =>
          activeDoc
            ? (isPlaying || isPaused ? audioEngine.getCurrentSample() : activeDoc.selection.startSample) / activeDoc.sampleRate
            : 0
        }
        onVolumeChange={(db) => {
          setVolumeDb(db);
          audioEngine.setVolumeDb(db);
        }}
        onBalanceChange={(pan) => {
          setBalance(pan);
          audioEngine.setBalance(pan);
        }}
        onSpeedChange={(r) => {
          setSpeedRatio(r);
          audioEngine.setSpeedRatio(
            playMode === 'fast' ? Math.min(4, Math.max(2, r * 2)) : r
          );
        }}
        onPlay={() => handlePlay(false)}
        onPlayLoop={() => handlePlay(true)}
        onPause={handlePause}
        onStop={handleStop}
        onPlayReverse={handlePlayReverse}
        onPlayFastForward={handlePlayFastForward}
        onToggleRecord={() => void handleToggleRecord()}
      />

      {(() => {
        // Session conservée sur le moteur, indépendamment des rendus React.
        type PreviewSession = {
          docId: string;
          start: number;
          end: number;
          originalLoop: boolean;
          previewLength: number;
          segmentLength: number;
          previewChannels: Float32Array[];
          originalChannels: Float32Array[];
        };

        const engine = audioEngine as typeof audioEngine & {
          effectPreviewSession?: PreviewSession;
        };

        const finishPlayback = () => {
          setIsPlaying(false);
          setIsPaused(false);
          setIsLooping(false);
          setPlayMode('idle');
        };

        const getDocumentPosition = () => {
          const position = Math.max(0, audioEngine.getCurrentSample());
          const session = engine.effectPreviewSession;

          if (!session || session.docId !== activeDoc?.id) return position;

          return fromPreview(
            position,
            session.start,
            session.end,
            session.segmentLength
          );
        };

        const resumeDocument = (
          channels: Float32Array[],
          sampleRate: number,
          position: number,
          loop: boolean,
          start: number,
          end: number
        ) => {
          const total = channels[0]?.length ?? 0;

          if (!total) {
            audioEngine.stop(true);
            finishPlayback();
            return;
          }

          const safeStart = Math.max(0, Math.min(total - 1, Math.floor(start)));
          const safeEnd = Math.max(
            safeStart + 1,
            Math.min(total, Math.floor(end))
          );

          const cursor = loop
            ? safeStart + (
                (Math.max(0, Math.floor(position) - safeStart)) %
                (safeEnd - safeStart)
              )
            : Math.max(0, Math.min(total - 1, Math.floor(position)));

          audioEngine.play(
            channels,
            sampleRate,
            cursor,
            loop ? safeEnd : total,
            {
              loop,
              volumeDb,
              balance,
              speedRatio,
              enabledChannels,
              onEnded: finishPlayback
            }
          );

          if (loop) {
            audioEngine.updateLoopRegion(safeStart, safeEnd, false);
          }

          setIsPlaying(audioEngine.isPlaying);
          setIsPaused(false);
          setIsLooping(loop);
          setPlayMode(
            audioEngine.isPlaying
              ? (loop ? 'loop' : 'play')
              : 'idle'
          );
        };

        return (
          <>
            <EffectModal
              effect={activeEffect}
              document={activeDoc}
              noiseProfile={noiseProfile}
              onCaptureNoiseProfile={(profile) => {
                setNoiseProfile(profile);
                showToast(t('toast.noiseCaptured'));
              }}
              isPreviewPlaying={isPreviewPlaying}
              onStartPreview={(previewChannels, sampleRate, liveGainDb) => {
                if (!activeDoc || isRecording || !previewChannels[0]?.length) return;

                const segment = liveGainDb === undefined
                  ? previewChannels
                  : previewChannels.map(ch =>
                      Float32Array.from(ch, x => x * 10 ** (liveGainDb / 20))
                    );

                const { start, end } = targetRange(
                  activeDoc.selection,
                  activeDoc.channels[0].length
                );

                const old = engine.effectPreviewSession;
                const loop = old?.docId === activeDoc.id
                  ? old.originalLoop
                  : isLooping;

                const full = splicePreview(
                  activeDoc.channels,
                  segment,
                  start,
                  end,
                  enabledChannels
                );

                const segmentLength = segment[0].length;
                const total = full[0].length;
                const position = getDocumentPosition();
                const cursor = Math.min(
                  total - 1,
                  Math.max(0, toPreview(position, start, end, segmentLength))
                );

                engine.effectPreviewSession = {
                  docId: activeDoc.id,
                  start,
                  end,
                  originalLoop: loop,
                  previewLength: total,
                  segmentLength,
                  previewChannels: full,
                  originalChannels: activeDoc.channels
                };

                if (!audioEngine.isPlaying) {
                  setIsPreviewPlaying(false);
                  return;
                }

                if (!audioEngine.replacePreviewAudio(full, sampleRate, {
                  position: cursor,
                  loop,
                  loopStart: start,
                  loopEnd: start + segmentLength,
                  volumeDb
                })) {
                  audioEngine.play(full, sampleRate, 0, total, {
                    loop,
                    offsetSamples: cursor,
                    volumeDb,
                    balance,
                    speedRatio,
                    enabledChannels,
                    onEnded: finishPlayback
                  });

                  if (loop) {
                    audioEngine.updateLoopRegion(start, start + segmentLength, false);
                  }
                }

                setIsPreviewPlaying(audioEngine.isPlaying);
                setIsPlaying(audioEngine.isPlaying);
                setIsPaused(false);
              }}
              onStopPreview={() => {
                // Appliquer / Annuler assurent la transition après lecture de la position.
              }}
              onApply={(nextChannels, label, nextSelection) => {
                if (!activeDoc) return;

                const playing = audioEngine.isPlaying;
                const position = getDocumentPosition();
                const session = engine.effectPreviewSession;
                const loop = session?.docId === activeDoc.id ? session.originalLoop : isLooping;

                const { start: oldStart, end: oldEnd } = targetRange(
                  activeDoc.selection,
                  activeDoc.channels[0].length
                );

                const selection = nextSelection ?? activeDoc.selection;

                const mappedPosition = nextSelection && oldEnd > oldStart &&
                  position >= oldStart && position < oldEnd
                  ? selection.startSample +
                    ((position - oldStart) / (oldEnd - oldStart)) *
                      (selection.endSample - selection.startSample)
                  : position;

                const channels = activeDoc.channels.length === 2 &&
                  nextChannels.length === 2 &&
                  activeDoc.channels[0].length === nextChannels[0].length
                  ? [
                      enabledChannels[0] ? nextChannels[0] : activeDoc.channels[0],
                      enabledChannels[1] ? nextChannels[1] : activeDoc.channels[1],
                    ]
                  : nextChannels;

                delete engine.effectPreviewSession;

                const keptPlaying = playing && audioEngine.replacePreviewAudio(
                  channels,
                  activeDoc.sampleRate,
                  {
                    position: mappedPosition,
                    loop: loop && selection.endSample > selection.startSample,
                    loopStart: selection.startSample,
                    loopEnd: selection.endSample,
                    volumeDb
                  }
                );

                commitAudioEdit(nextChannels, label, nextSelection, true, false, keptPlaying);
                setIsPreviewPlaying(false);
                setActiveEffect(null);

                if (playing && !keptPlaying) {
                  resumeDocument(
                    channels,
                    activeDoc.sampleRate,
                    mappedPosition,
                    loop && selection.endSample > selection.startSample,
                    selection.startSample,
                    selection.endSample
                  );
                } else if (!playing) {
                  finishPlayback();
                }

                showToast(t('toast.effectApplied', { label }));
              }}
              onClose={() => {
                const session = engine.effectPreviewSession;
                const wasPreviewing = session?.docId === activeDoc?.id && Boolean(session);
                const playing = audioEngine.isPlaying;
                const position = getDocumentPosition();

                delete engine.effectPreviewSession;
                setIsPreviewPlaying(false);
                setActiveEffect(null);

                if (!wasPreviewing || !activeDoc || !session) return;

                if (playing) {
                  if (!audioEngine.replacePreviewAudio(activeDoc.channels, activeDoc.sampleRate, {
                    position,
                    loop: session.originalLoop,
                    loopStart: session.start,
                    loopEnd: session.end,
                    volumeDb
                  })) {
                    resumeDocument(
                      activeDoc.channels,
                      activeDoc.sampleRate,
                      position,
                      session.originalLoop,
                      session.start,
                      session.end
                    );
                  }
                } else {
                  audioEngine.stop(true);
                  audioEngine.setVolumeDb(volumeDb);
                  finishPlayback();
                }
              }}
            />

            <ZMasteringModal
              open={masteringOpen}
              document={activeDoc}
              monitorDb={volumeDb}
              onOpenFile={() => void handleOpenFile()}
              onApply={(channels, label) => {
                if (!activeDoc) return;
                commitAudioEdit(channels, label, activeDoc.selection, true, false, false);
                setMasteringOpen(false);
                finishPlayback();
                showToast(t('toast.effectApplied', { label }));
              }}
              onClose={() => {
                setMasteringOpen(false);
                finishPlayback();
              }}
            />
          </>
        );
      })()}

      <ExportModal
        open={exportOpen}
        document={activeDoc}
        onClose={() => setExportOpen(false)}
        onExported={(fileName: string, fmt: AudioExportFormat) => {
          updateActiveDoc((doc) => ({ ...doc, dirty: false }));
          showToast(t('toast.exported', { fmt: fmt.toUpperCase(), name: fileName }));
        }}
      />

      <JoinFilesModal
        open={joinOpen}
        openDocuments={documents}
        onClose={() => setJoinOpen(false)}
        onJoinComplete={handleJoinComplete}
      />

      <BatchModal open={batchOpen} onClose={() => setBatchOpen(false)} />

      <ZRipperModal
        open={ripperOpen}
        onClose={() => setRipperOpen(false)}
        onOpenRippedAudio={(name, channels, sampleRate, cueText) => {
          const total = channels[0]?.length ?? 0;
          const parsedCue = cueText ? parseCueSheet(cueText, sampleRate, total) : undefined;
          const doc: AudioDocument = {
            id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name,
            sourceFormat: name.toLowerCase().endsWith('.flac') ? 'flac' : name.toLowerCase().endsWith('.mp3') ? 'mp3' : name.toLowerCase().endsWith('.ogg') ? 'ogg' : 'wav',
            sampleRate,
            channels,
            selection: { startSample: 0, endSample: 0 },
            viewStartSample: 0,
            viewEndSample: Math.max(1, total),
            dirty: false,
            undoStack: [],
            redoStack: [],
            cueTracks: parsedCue && parsedCue.tracks.length > 0 ? parsedCue.tracks : undefined,
          };
          setDocuments((prev) => [...prev, doc]);
          setActiveDocId(doc.id);
          showToast(`Z-Ripper : ${name}`);
        }}
      />

      <ZTagModal
        open={zTagOpen}
        onClose={() => setZTagOpen(false)}
        initialFilePath={activeDoc?.sourcePath ?? null}
      />

      <ZSplitterModal
        open={zSplitterOpen}
        onClose={() => setZSplitterOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        selectedInputDeviceId={selectedInputDeviceId}
        selectedOutputDeviceId={selectedOutputDeviceId}
        recordingSettings={recordingSettings}
        onSelectInputDevice={setSelectedInputDeviceId}
        onSelectOutputDevice={(devId) => {
          setSelectedOutputDeviceId(devId);
          void audioEngine.setOutputDevice(devId);
        }}
        onChangeRecordingSettings={(patch) =>
          setRecordingSettings((prev) => ({ ...prev, ...patch }))
        }
        onClose={() => {
          setSettingsOpen(false);
          setDeviceRefreshKey((k) => k + 1);
        }}
      />

      <InfoModal open={infoOpen} onClose={() => setInfoOpen(false)} />
      <ToastyEasterEgg hasDocument={Boolean(activeDoc)} disabled={masteringOpen} />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-4 z-50 px-3.5 py-2 rounded-lg border text-xs font-medium shadow-lg"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: toast.isError ? 'var(--record-color)' : 'var(--accent-primary)',
            color: 'var(--text-primary)',
          }}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
