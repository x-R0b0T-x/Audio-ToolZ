/**
 * Contrat de liaison `rackManaged` entre un éditeur d'effet existant et
 * `MasteringRackController` (Étape 2.3).
 *
 * Règles absolues en mode `rackManaged` :
 * - L'éditeur hydrate son état initial depuis `rackManaged.initialParams` (fusion sûre).
 * - Le montage initial d'un éditeur ne pousse JAMAIS de paramètres neutres vers le rack.
 * - L'éditeur NE crée PAS de Worklet local et N'appelle JAMAIS `audioEngine.setLiveInsert(...)`.
 * - L'éditeur N'appelle JAMAIS `onStartPreview(...)` / `replacePreviewAudio(...)`.
 * - La fermeture d'un éditeur NE détruit JAMAIS le Worklet ni la chaîne du rack.
 * - La télémétrie utilise un dispatcher fan-out par `WeakMap` préservant les consommateurs
 *   existants sur `node.port.onmessage` et supportant les fermetures dans n'importe quel ordre.
 */

import type { MasteringRackController } from './masteringRackController';

export interface RackManagedBinding {
  /** Propriétaire unique du graphe audio Z-Mastering. */
  controller: MasteringRackController;
  /** Identifiant du slot piloté dans le rack. */
  slotUid: string;
  /** Paramètres réels du slot à restaurer lors de l'ouverture de l'éditeur. */
  initialParams?: Record<string, unknown>;
  /** Callback de synchronisation vers l'état sérialisé parent (sauvegarde/undo). */
  onParamsChange?: (params: Record<string, unknown>) => void;
  /** Callback de synchronisation du bypass du slot. */
  onBypassChange?: (bypassed: boolean) => void;
  /** Callback de synchronisation du Wet/Dry (0..100) du slot. */
  onMixChange?: (mix: number) => void;
}

export interface RackManagedSyncOptions {
  bypass?: boolean;
  mix?: number;
}

/**
 * Fusion sûre des paramètres initiaux du rack (`initialParams`) sur les valeurs par défaut
 * de l'éditeur :
 * - conserve chaque valeur par défaut si la clé est absente ou d'un type incompatible ;
 * - clone les tableaux pour éviter toute mutation partagée entre React et le contrôleur ;
 * - ne modifie ni `defaults` ni `initialParams`.
 */
export function hydrateRackParams<T extends Record<string, unknown>>(
  defaults: T,
  initialParams?: Record<string, unknown>
): T {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(defaults)) {
    const defVal = defaults[key];
    const incoming = initialParams ? initialParams[key] : undefined;
    if (incoming === undefined || incoming === null) {
      result[key] = Array.isArray(defVal) ? [...defVal] : defVal;
      continue;
    }
    if (Array.isArray(defVal)) {
      result[key] = Array.isArray(incoming) ? [...incoming] : [...defVal];
    } else if (typeof defVal === 'number') {
      result[key] = typeof incoming === 'number' && Number.isFinite(incoming) ? incoming : defVal;
    } else if (typeof defVal === 'boolean') {
      result[key] = typeof incoming === 'boolean' ? incoming : defVal;
    } else if (typeof defVal === 'string') {
      result[key] = typeof incoming === 'string' ? incoming : defVal;
    } else {
      result[key] = incoming;
    }
  }
  return result as T;
}

/**
 * Synchronise proprement les paramètres (et optionnellement le bypass / Wet-Dry)
 * d'un éditeur vers son slot dédié dans `MasteringRackController`.
 */
export function syncRackManagedSlot(
  binding: RackManagedBinding,
  params: Record<string, unknown>,
  options: RackManagedSyncOptions = {}
): boolean {
  if (!binding.controller.isMounted()) return false;
  const ok = binding.controller.updateSlotParams(binding.slotUid, params);
  if (ok) {
    binding.onParamsChange?.(params);
  }
  if (options.bypass !== undefined) {
    binding.controller.setSlotEnabled(binding.slotUid, !options.bypass);
    binding.onBypassChange?.(options.bypass);
  }
  if (options.mix !== undefined) {
    const clampedMix = Math.max(0, Math.min(100, options.mix));
    binding.controller.setSlotMix(binding.slotUid, clampedMix);
    binding.onMixChange?.(clampedMix);
  }
  return ok;
}

type TelemetryHandler = (event: MessageEvent) => void;

interface TelemetryHub {
  baseHandler: TelemetryHandler | null;
  listeners: Set<TelemetryHandler>;
  dispatcher: TelemetryHandler;
}

const telemetryHubs = new WeakMap<AudioWorkletNode, TelemetryHub>();

/**
 * Attache un écouteur de télémétrie en lecture seule sur le Worklet du rack via un
 * dispatcher fan-out unique par `AudioWorkletNode` :
 * - préserve tout consommateur préexistant sur `node.port.onmessage` (`baseHandler`) ;
 * - distribue les paquets à tous les éditeurs abonnés simultanément ;
 * - supporte les désabonnements dans n'importe quel ordre sans résurrection ni écrasement ;
 * - ne dispose et ne déconnecte jamais le Worklet.
 */
export function attachRackTelemetryListener(
  binding: RackManagedBinding,
  handler: TelemetryHandler
): () => void {
  let detached = false;
  let detachNode: (() => void) | null = null;
  let cancelWait: (() => void) | null = null;

  const attachToNode = (node: AudioWorkletNode): (() => void) => {
    let hub = telemetryHubs.get(node);
    if (!hub) {
      const baseHandler = (node.port.onmessage as TelemetryHandler | null) ?? null;
      const listeners = new Set<TelemetryHandler>();
      const dispatcher: TelemetryHandler = (event: MessageEvent) => {
        if (baseHandler) baseHandler(event);
        for (const fn of listeners) {
          fn(event);
        }
      };
      hub = { baseHandler, listeners, dispatcher };
      telemetryHubs.set(node, hub);
      node.port.onmessage = dispatcher;
    }
    hub.listeners.add(handler);
    let nodeDetached = false;
    return () => {
      if (nodeDetached) return;
      nodeDetached = true;
      const activeHub = telemetryHubs.get(node);
      if (!activeHub) return;
      activeHub.listeners.delete(handler);
      if (activeHub.listeners.size === 0) {
        if (node.port.onmessage === activeHub.dispatcher) {
          node.port.onmessage = activeHub.baseHandler;
        }
        telemetryHubs.delete(node);
      }
    };
  };

  const immediateNode = binding.controller.getSlotNode(binding.slotUid);
  if (immediateNode) {
    detachNode = attachToNode(immediateNode);
  } else if (typeof binding.controller.onSlotNodeReady === 'function') {
    cancelWait = binding.controller.onSlotNodeReady(binding.slotUid, (readyNode) => {
      if (detached) return;
      detachNode = attachToNode(readyNode);
    });
  }

  return () => {
    if (detached) return;
    detached = true;
    cancelWait?.();
    cancelWait = null;
    detachNode?.();
    detachNode = null;
  };
}
