/**
 * Web Worker dédié à l'export Z-Mastering (Étape 2.2).
 *
 * Protocole de messages :
 *   Main -> Worker :
 *     - { type: 'start', jobId: number, channels: Float32Array[], sampleRate: number, config: SerializedMasteringExportConfig }
 *     - { type: 'cancel', jobId: number }
 *   Worker -> Main :
 *     - { type: 'progress', jobId: number, pct: number, stage: string, slotIndex?: number, totalSlots?: number }
 *     - { type: 'done', jobId: number, wavBuffer: ArrayBuffer, byteLength: number, durationMs: number }
 *     - { type: 'cancelled', jobId: number }
 *     - { type: 'error', jobId: number, message: string }
 *
 * L'annulation est réellement traitée pendant l'export grâce aux cessions coopératives
 * (`setTimeout(0)`) de `exportMasteringPipeline`.
 */

import {
  exportMasteringPipeline,
  type SerializedMasteringExportConfig,
} from './masteringExportPipeline';

export type MasteringExportWorkerRequest =
  | {
      type: 'start';
      jobId: number;
      channels: Float32Array[];
      sampleRate: number;
      config: SerializedMasteringExportConfig;
    }
  | {
      type: 'cancel';
      jobId: number;
    };

export type MasteringExportWorkerResponse =
  | {
      type: 'progress';
      jobId: number;
      pct: number;
      stage: string;
      slotIndex?: number;
      totalSlots?: number;
    }
  | {
      type: 'done';
      jobId: number;
      wavBuffer: ArrayBuffer;
      byteLength: number;
      durationMs: number;
      mimeType: string;
      extension: string;
    }
  | {
      type: 'cancelled';
      jobId: number;
    }
  | {
      type: 'error';
      jobId: number;
      message: string;
    };

const cancelledJobs = new Set<number>();

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<MasteringExportWorkerRequest>) => void) | null;
  postMessage: (msg: MasteringExportWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<MasteringExportWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    cancelledJobs.add(msg.jobId);
    return;
  }

  if (msg.type === 'start') {
    const { jobId, channels, sampleRate, config } = msg;
    const t0 = performance.now();

    void (async () => {
      try {
        const result = await exportMasteringPipeline(channels, sampleRate, config, {
          shouldCancel: () => cancelledJobs.has(jobId),
          onProgress: (ev) => {
            workerScope.postMessage({
              type: 'progress',
              jobId,
              pct: ev.pct,
              stage: ev.stage,
              slotIndex: ev.slotIndex,
              totalSlots: ev.totalSlots,
            });
          },
        });

        cancelledJobs.delete(jobId);

        if (result.cancelled || !result.wavBytes) {
          workerScope.postMessage({ type: 'cancelled', jobId });
          return;
        }

        const wavBuffer = result.wavBytes.buffer as ArrayBuffer;
        workerScope.postMessage(
          {
            type: 'done',
            jobId,
            wavBuffer,
            byteLength: result.wavBytes.byteLength,
            durationMs: performance.now() - t0,
            mimeType: result.mimeType ?? 'audio/wav',
            extension: result.extension ?? 'wav',
          },
          [wavBuffer]
        );
      } catch (err) {
        cancelledJobs.delete(jobId);
        workerScope.postMessage({
          type: 'error',
          jobId,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    })();
  }
};
