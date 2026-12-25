import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createVisualLoop,
  resolveVisualQualityBudget,
  VisualPerformanceMonitor,
} from './visualQuality';

test('resolveVisualQualityBudget returns distinct low/medium/high/auto tiers and disables bloom without GPU', () => {
  const low = resolveVisualQualityBudget('low', { gpuCapable: true });
  const med = resolveVisualQualityBudget('medium', { gpuCapable: true });
  const high = resolveVisualQualityBudget('high', { gpuCapable: true });
  const noGpu = resolveVisualQualityBudget('high', { gpuCapable: false });
  const autoNoGpu = resolveVisualQualityBudget('auto', { gpuCapable: false });

  assert.equal(low.targetFps, 30);
  assert.equal(low.allowBloom, false);
  assert.equal(med.targetFps, 45);
  assert.equal(high.targetFps, 60);
  assert.equal(high.allowBloom, true);
  assert.equal(noGpu.allowBloom, false);
  assert.equal(autoNoGpu.tier, 'medium');
});

test('VisualPerformanceMonitor degrades auto tier on sustained slow frames and recovers when fast without calling getTelemetry per frame', () => {
  const monitor = new VisualPerformanceMonitor('high', 20);
  let telemetryCalls = 0;
  const origGetTelemetry = monitor.getTelemetry.bind(monitor);
  monitor.getTelemetry = () => {
    telemetryCalls++;
    return origGetTelemetry();
  };

  for (let i = 0; i < 20; i++) monitor.recordFrame(30, 16.67);
  assert.equal(telemetryCalls, 0, 'recordFrame must not allocate telemetry objects via getTelemetry()');
  assert.notEqual(monitor.getAutoTier(), 'high');

  const slowStats = monitor.getTelemetry();
  assert.equal(telemetryCalls, 1);
  assert.ok(slowStats.p95FrameMs >= 29);
  assert.ok(slowStats.droppedFrames > 0);

  for (let i = 0; i < 40; i++) monitor.recordFrame(4, 16.67);
  assert.equal(telemetryCalls, 1);
  assert.equal(monitor.getAutoTier(), 'high');
});

test('createVisualLoop pauses when hidden, respects targetFps cap, and skips after a slow frame', () => {
  const raf: { pending: ((ts: number) => void) | null } = { pending: null };
  let visible = true;
  let draws = 0;
  let fakeNow = 0;
  let drawDuration = 2;

  const loop = createVisualLoop({
    targetFps: 30, // 33.33 ms interval
    isVisible: () => visible,
    maxSlowFrameMs: 20,
    schedule: (cb) => {
      raf.pending = cb;
      return 1;
    },
    cancel: () => {
      raf.pending = null;
    },
    now: () => fakeNow,
    onDraw: () => {
      draws++;
      fakeNow += drawDuration;
    },
  });

  loop.start();
  assert.equal(loop.isRunning(), true);

  // Frame 1 at t=0 -> draws (fast: 2ms)
  raf.pending?.(0);
  assert.equal(draws, 1);

  // Frame at t=16ms (< 33.33ms cap) -> throttled, does not draw
  raf.pending?.(16);
  assert.equal(draws, 1);

  // Hidden -> does not draw even after 100ms
  visible = false;
  raf.pending?.(100);
  assert.equal(draws, 1);

  // Visible again + slow frame (35ms > 20ms threshold) -> draws, then schedules skip
  visible = true;
  drawDuration = 35;
  raf.pending?.(150);
  assert.equal(draws, 2);

  // Next frame is skipped due to slow frame
  drawDuration = 2;
  raf.pending?.(200);
  assert.equal(draws, 2);
  assert.equal(loop.getSkippedCount(), 1);

  // Subsequent frame draws normally
  raf.pending?.(250);
  assert.equal(draws, 3);

  loop.stop();
  assert.equal(loop.isRunning(), false);
});
