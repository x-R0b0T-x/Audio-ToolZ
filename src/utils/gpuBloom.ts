import { useSyncExternalStore } from 'react';
import {
  assessGpuCapability,
  assessWebGlRenderer,
  type GpuCapabilityInfo,
} from './gpuCapability.mjs';

const ENABLED_KEY = 'audiotoolz.gpuBloom';
const INFO_KEY = 'audiotoolz.gpuInfo';

const DEFAULT_INFO: GpuCapabilityInfo = {
  checked: false,
  capable: false,
  name: '',
  dedicatedGb: 0,
  sharedGb: 0,
};

interface GpuBloomSnapshot {
  enabled: boolean;
  active: boolean;
  info: GpuCapabilityInfo;
  detecting: boolean;
}

const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function readStoredInfo(): GpuCapabilityInfo {
  try {
    const raw = localStorage.getItem(INFO_KEY);
    if (!raw) return DEFAULT_INFO;
    const parsed = JSON.parse(raw) as Partial<GpuCapabilityInfo>;
    if (typeof parsed.capable !== 'boolean') return DEFAULT_INFO;
    return {
      checked: Boolean(parsed.checked),
      capable: parsed.capable,
      name: typeof parsed.name === 'string' ? parsed.name : '',
      dedicatedGb: typeof parsed.dedicatedGb === 'number' ? parsed.dedicatedGb : 0,
      sharedGb: typeof parsed.sharedGb === 'number' ? parsed.sharedGb : 0,
    };
  } catch {
    return DEFAULT_INFO;
  }
}

let enabled = readEnabled();
let info: GpuCapabilityInfo = readStoredInfo();
let detecting = false;
let snapshot: GpuBloomSnapshot = buildSnapshot();
let inflight: Promise<GpuCapabilityInfo> | null = null;

function buildSnapshot(): GpuBloomSnapshot {
  return {
    enabled,
    active: info.capable && enabled,
    info,
    detecting,
  };
}

function applyAttribute(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (info.capable && enabled) {
    root.setAttribute('data-gpu-bloom', 'on');
    root.setAttribute('data-gpu', 'on');
  } else {
    root.removeAttribute('data-gpu-bloom');
    root.setAttribute('data-gpu', 'off');
  }
}

function notify(): void {
  snapshot = buildSnapshot();
  applyAttribute();
  listeners.forEach((l) => l());
}

function persistInfo(next: GpuCapabilityInfo): void {
  info = next;
  try {
    localStorage.setItem(INFO_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

export function reportDetectedGpuData(raw: unknown): GpuCapabilityInfo {
  const next = assessGpuCapability(raw);
  persistInfo(next);
  notify();
  return next;
}

function probeWebGlGpu(): GpuCapabilityInfo {
  if (typeof document === 'undefined') {
    return { ...DEFAULT_INFO, checked: true };
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return { ...DEFAULT_INFO, checked: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    return assessWebGlRenderer(renderer);
  } catch {
    return { ...DEFAULT_INFO, checked: true };
  }
}

export async function detectGpuCapability(force = false): Promise<GpuCapabilityInfo> {
  if (!force && info.checked) return info;
  if (inflight) return inflight;
  detecting = true;
  notify();
  inflight = (async () => {
    try {
      const bridge = (
        window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      if (bridge) {
        const data = await bridge.invoke('scan_configuration_section', { section: 'gpu' });
        const assessed = assessGpuCapability(data);
        persistInfo(assessed);
        return assessed;
      }
      const webgl = probeWebGlGpu();
      persistInfo(webgl);
      return webgl;
    } catch {
      const fallback = probeWebGlGpu();
      persistInfo(fallback);
      return fallback;
    } finally {
      detecting = false;
      inflight = null;
      notify();
    }
  })();
  return inflight;
}

export function setGpuBloomEnabled(next: boolean): void {
  enabled = Boolean(next);
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  notify();
}

export function initGpuBloom(): void {
  applyAttribute();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot(): GpuBloomSnapshot {
  return snapshot;
}

function refreshGpuCapability(): Promise<GpuCapabilityInfo> {
  return detectGpuCapability(true);
}

export function useGpuBloom() {
  const state = useSyncExternalStore(subscribe, getSnapshot);
  return {
    ...state,
    setEnabled: setGpuBloomEnabled,
    refresh: refreshGpuCapability,
  };
}
