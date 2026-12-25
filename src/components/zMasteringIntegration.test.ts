import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  exportMasteringPipeline,
  MASTERING_EXPORT_SCHEMA_VERSION,
  type SerializedMasteringExportConfig,
} from '../audio/masteringExportPipeline';
import {
  isRealtimeMasteringEffect,
  REALTIME_MASTERING_ADAPTERS,
} from '../audio/masteringRackController';
import {
  hydrateRackParams,
  syncRackManagedSlot,
  type RackManagedBinding,
} from '../audio/rackManagedBinding';
import { DEFAULT_MAXIMIZER_PARAMS } from '../audio/ozoneModulesDsp';

const MODAL_PATH = path.resolve(process.cwd(), 'src/components/ZMasteringModal.tsx');
const MODULES_PATH = path.resolve(process.cwd(), 'src/components/ZMasteringModules.tsx');
const modalSrc = fs.readFileSync(MODAL_PATH, 'utf8');
const modulesSrc = fs.readFileSync(MODULES_PATH, 'utf8');

test('ZMasteringModal raccorde MasteringRackController sans rendu synchrone renderMastering ni previewRelay', () => {
  assert.ok(modalSrc.includes('new MasteringRackController(audioEngine)'));
  assert.ok(modalSrc.includes('controller.mount()'));
  assert.ok(modalSrc.includes('controller.dispose()'));
  assert.ok(modalSrc.includes('controller.onLoudnessTelemetry('));
  assert.ok(modalSrc.includes('controller.reorderSlots('));
  assert.ok(modalSrc.includes('controller.setGlobalBypass('));
  assert.ok(modalSrc.includes('controller.setSoloSlot('));
  assert.ok(modalSrc.includes('controller.setDeltaSlot('));

  // Aucun rendu synchrone global renderMastering ni createPreviewRelay ne doit subsister
  assert.equal(modalSrc.includes('renderMastering('), false);
  assert.equal(modalSrc.includes('createPreviewRelay('), false);
});

test('ZMasteringModal transmet rackManaged aux éditeurs EffectModal et ZMasteringNativeModule', () => {
  assert.ok(modalSrc.includes('rackManaged={getRackManagedBinding(ed.uid)}'));
  const occurrences = modalSrc.match(/rackManaged=\{getRackManagedBinding\(ed\.uid\)\}/g) ?? [];
  assert.equal(occurrences.length, 2, 'Les deux éditeurs (Ozone natif et EffectModal) doivent recevoir rackManaged');
});

test('ZMasteringModal utilise masteringExport.worker.ts, annulation réelle et createVisualLoop', () => {
  assert.ok(modalSrc.includes("../audio/masteringExport.worker.ts"));
  assert.ok(modalSrc.includes("type: 'cancel'"));
  assert.ok(modalSrc.includes('cancelMasterWavExport'));
  assert.ok(modalSrc.includes('createVisualLoop('));
  assert.ok(modalSrc.includes('resolveVisualQualityBudget('));
  assert.ok(modalSrc.includes('VisualPerformanceMonitor'));
  assert.ok(modalSrc.includes('truePeakMaxDb'));
  assert.ok(modalSrc.includes('dBTP'));
});

test('ZMasteringModules hydrate rackManaged sans re-rendu global ni onPreview', () => {
  assert.ok(modulesSrc.includes('hydrateRackParams('));
  assert.ok(modulesSrc.includes('syncRackManagedSlot('));
  assert.ok(modulesSrc.includes('sliceVisualWindow('));
  assert.ok(modulesSrc.includes('if (rackManaged) return;'));
});

test('Registre temps réel : 18 modules disponibles (echo, reverb et vox temps réel ; Z-Voice retiré)', () => {
  const realtimeIds = Object.keys(REALTIME_MASTERING_ADAPTERS);
  assert.equal(realtimeIds.length, 18);
  assert.equal(isRealtimeMasteringEffect('voice'), false);
  assert.equal(isRealtimeMasteringEffect('vox'), true);
  assert.equal(isRealtimeMasteringEffect('limiter'), true);
  assert.equal(isRealtimeMasteringEffect('softclip'), true);
  assert.equal(isRealtimeMasteringEffect('maximizer'), true);
  assert.equal(isRealtimeMasteringEffect('bass-control'), true);
  assert.equal(isRealtimeMasteringEffect('unlimiter'), true);
  assert.equal(isRealtimeMasteringEffect('eq'), true);
  assert.equal(isRealtimeMasteringEffect('reverb'), true);
  assert.equal(isRealtimeMasteringEffect('echo'), true);
  assert.equal(modalSrc.includes('PENDING_LOT3_EFFECTS'), false);
  assert.ok(modalSrc.includes('startTilePointerDrag'));
  assert.ok(modalSrc.includes('applyModulePreset'));
  assert.ok(modalSrc.includes('getModulePresets'));
  assert.ok(modalSrc.includes('zm-browser-dialog'));
  assert.ok(modalSrc.includes('zm-bottom-player'));
  assert.ok(modalSrc.includes('zm-tile-burger'));
  assert.ok(modalSrc.includes('sessionSnapshots'));
});

test('Session Z-Mastering : hydratation Maximizer + syncRackManagedSlot + export isolé des fonctions écoute', async () => {
  // 1. Hydratation sûre d'un slot Maximizer non neutre
  const hydrated = hydrateRackParams(
    DEFAULT_MAXIMIZER_PARAMS as unknown as Record<string, unknown>,
    { gainDb: 5.5, ceilingDb: -0.8, mode: 'IRC-Crisp' }
  );
  assert.equal(hydrated.gainDb, 5.5);
  assert.equal(hydrated.ceilingDb, -0.8);
  assert.equal(hydrated.mode, 'IRC-Crisp');
  assert.equal(hydrated.character, DEFAULT_MAXIMIZER_PARAMS.character);

  // 2. Synchronisation vers le contrôleur et le parent sans mutation parasite
  const pushed: Array<{ uid: string; params: Record<string, unknown> }> = [];
  let parentSnapshot: Record<string, unknown> | null = null;
  const fakeController = {
    isMounted: () => true,
    updateSlotParams: (uid: string, params: Record<string, unknown>) => {
      pushed.push({ uid, params });
      return true;
    },
    setSlotEnabled: () => true,
    setSlotMix: () => true,
  };
  const binding: RackManagedBinding = {
    controller: fakeController as unknown as RackManagedBinding['controller'],
    slotUid: 'slot-max-1',
    initialParams: hydrated,
    onParamsChange: (p) => {
      parentSnapshot = p;
    },
  };
  assert.equal(syncRackManagedSlot(binding, { ...hydrated, gainDb: 6.2 }), true);
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].uid, 'slot-max-1');
  assert.equal(pushed[0].params.gainDb, 6.2);
  assert.equal((parentSnapshot as Record<string, unknown> | null)?.gainDb, 6.2);

  // 3. Export pipeline versionné v2 (16-bit TPDF + 24-bit + 32-bit float)
  const sr = 48000;
  const len = 4096;
  const sig = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    sig[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  const config: SerializedMasteringExportConfig = {
    version: MASTERING_EXPORT_SCHEMA_VERSION,
    pre: { inputGainDb: 0, trimDb: [0, 0], pan: 0, mono: false, swapLR: false },
    slots: [
      {
        uid: 'slot-max-1',
        effect: 'maximizer',
        enabled: true,
        mix: 100,
        params: { ...hydrated, gainDb: 3.0 },
      },
    ],
    post: { outputGainDb: 0, outputTrimDb: [0, 0], ceilingEnabled: true },
    bitDepth: 24,
    dither: false,
  };
  const res24 = await exportMasteringPipeline([sig, sig.slice()], sr, config);
  assert.equal(res24.cancelled, false);
  assert.ok(res24.wavBytes && res24.wavBytes.byteLength > 44);

  const res32 = await exportMasteringPipeline([sig, sig.slice()], sr, { ...config, bitDepth: 32 });
  assert.equal(res32.cancelled, false);
  assert.ok(res32.wavBytes && res32.wavBytes.byteLength > 44);
  // Vérifier le format tag 3 (IEEE Float) dans l'en-tête WAV 32-bit
  const view32 = new DataView(res32.wavBytes.buffer, res32.wavBytes.byteOffset, res32.wavBytes.byteLength);
  assert.equal(view32.getUint16(20, true), 3);
  assert.equal(view32.getUint16(34, true), 32);
});

let cssStubHookRegistered = false;

async function ensureAssetStubHook() {
  if (cssStubHookRegistered) return;
  const mod = await import('node:module');
  if (typeof mod.registerHooks === 'function') {
    mod.registerHooks({
      load(url, context, nextLoad) {
        if (url.endsWith('.css')) {
          return { format: 'module', source: 'export default {};', shortCircuit: true };
        }
        if (/\.(webp|png|jpe?g|svg|gif)(\?.*)?$/i.test(url)) {
          return { format: 'module', source: 'export default "";', shortCircuit: true };
        }
        return nextLoad(url, context);
      },
    });
  } else {
    mod.register(
      'data:text/javascript,' +
        encodeURIComponent(
          'export async function load(url, ctx, next) { if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true }; if (/\\.(webp|png|jpe?g|svg|gif)(\\?.*)?$/i.test(url)) return { format: "module", source: "export default \\"\\";", shortCircuit: true }; return next(url, ctx); }'
        )
    );
  }
  cssStubHookRegistered = true;
}

async function loadEffectParameterModule() {
  await ensureAssetStubHook();
  return import('./EffectParameter');
}

async function loadReviverModalModule() {
  await ensureAssetStubHook();
  return import('./ReviverModal');
}

test('P3B — EffectParameter rendu réel activé vs désactivé (FR/EN, accessibilité, suppression saisie numérique)', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { EffectParameter } = await loadEffectParameterModule();

  const baseProps = {
    label: 'Mix',
    value: 42,
    initial: 100,
    spec: { min: 0, max: 100, step: 1, fine: 0.5, digits: 0 },
    unit: '%',
    onChange: () => {},
  };

  // 1. Mode activé (défaut / autonome / autres potentiomètres)
  const enabledHtml = renderToStaticMarkup(React.createElement(EffectParameter, baseProps));
  assert.equal(enabledHtml.includes('is-disabled'), false);
  assert.equal(enabledHtml.includes('aria-disabled="true"'), false);
  assert.equal(enabledHtml.includes('disabled=""'), false);
  assert.ok(enabledHtml.includes('zonyx-value-entry'), 'La saisie numérique doit rester active en mode autonome');
  assert.ok(enabledHtml.includes('<output tabindex="0"'));
  assert.equal(enabledHtml.includes('Contrôlé par Mix du slot'), false);
  assert.equal(enabledHtml.includes('Controlled by Slot Mix'), false);

  // 2. Mode désactivé FR
  const disabledFrHtml = renderToStaticMarkup(
    React.createElement(EffectParameter, {
      ...baseProps,
      disabled: true,
      disabledNote: 'Contrôlé par Mix du slot',
    })
  );
  assert.ok(disabledFrHtml.includes('is-disabled'));
  assert.ok(disabledFrHtml.includes('aria-disabled="true"'));
  assert.ok(disabledFrHtml.includes('disabled=""'));
  assert.ok(disabledFrHtml.includes('tabindex="-1"'));
  assert.ok(disabledFrHtml.includes('Contrôlé par Mix du slot'));
  assert.ok(disabledFrHtml.includes('role="note"'));
  assert.equal(disabledFrHtml.includes('zonyx-value-entry'), false, 'La saisie numérique doit être supprimée en mode désactivé');
  assert.equal(disabledFrHtml.includes('<output'), false);

  // 3. Mode désactivé EN
  const disabledEnHtml = renderToStaticMarkup(
    React.createElement(EffectParameter, {
      ...baseProps,
      disabled: true,
      disabledNote: 'Controlled by Slot Mix',
    })
  );
  assert.ok(disabledEnHtml.includes('Controlled by Slot Mix'));
  assert.ok(disabledEnHtml.includes('aria-disabled="true"'));
  assert.equal(disabledEnHtml.includes('zonyx-value-entry'), false);
});

test('P3B — EffectParameter bloque toutes les interactions en mode désactivé et fonctionne normalement en mode activé', async () => {
  const { createEffectParameterHandlers } = await loadEffectParameterModule();
  const spec = { min: 0, max: 100, step: 1, fine: 0.5, digits: 0 };

  // --- Cas 1 : désactivé (souris, tactile, molette, double-clic, clavier, saisie numérique) ---
  let disabledCalls = 0;
  let disabledCommitCalls = 0;
  let disabledActivityCalls = 0;
  const disabledDrag = { current: null as { x: number; y: number; fraction: number } | null };
  const hOff = createEffectParameterHandlers({
    value: 35,
    initial: 100,
    spec,
    disabled: true,
    onChange: () => { disabledCalls++; },
    onDisplayCommit: () => { disabledCommitCalls++; },
    beginActivity: () => { disabledActivityCalls++; },
    endActivity: () => { disabledActivityCalls++; },
    pulseActivity: () => { disabledActivityCalls++; },
    dragRef: disabledDrag,
  });

  let captured = 0;
  let touchPrevented = false;
  const target = { focus() {}, setPointerCapture() { captured++; } };

  // Souris drag
  hOff.onPointerDown({ button: 0, clientX: 50, clientY: 50, pointerId: 1, preventDefault() {}, currentTarget: target });
  hOff.onPointerMove({ clientX: 50, clientY: 10, shiftKey: false });
  hOff.onPointerUp();
  // Tactile
  hOff.onTouchStart({ preventDefault() { touchPrevented = true; }, stopPropagation() {} });
  hOff.onPointerDown({ button: 0, clientX: 20, clientY: 80, pointerId: 2, preventDefault() {}, currentTarget: target });
  hOff.onPointerMove({ clientX: 20, clientY: 20 });
  // Molette
  hOff.onWheel(1, false);
  hOff.onWheel(-1, true);
  // Double-clic
  hOff.onDoubleClick();
  // Clavier
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    hOff.onKeyDown({ key, preventDefault() {} });
  }
  // Saisie numérique
  hOff.onCommit(88);

  assert.equal(disabledCalls, 0, 'Aucune interaction désactivée ne doit appeler onChange');
  assert.equal(disabledCommitCalls, 0, 'Aucune saisie désactivée ne doit appeler onDisplayCommit');
  assert.equal(disabledActivityCalls, 0, 'Aucune activité ne doit être déclenchée si désactivé');
  assert.equal(captured, 0, 'Aucune capture pointeur si désactivé');
  assert.equal(disabledDrag.current, null);
  assert.equal(touchPrevented, true, 'onTouchStart doit neutraliser le geste tactile si désactivé');

  // --- Cas 2 : activé (mode autonome & autres potentiomètres strictement intacts) ---
  const emitted: number[] = [];
  let activityCount = 0;
  const enabledDrag = { current: null as { x: number; y: number; fraction: number } | null };
  const hOn = createEffectParameterHandlers({
    value: 50,
    initial: 100,
    spec,
    disabled: false,
    onChange: (v) => emitted.push(v),
    beginActivity: () => { activityCount++; },
    endActivity: () => { activityCount++; },
    pulseActivity: () => { activityCount++; },
    dragRef: enabledDrag,
  });

  hOn.onDoubleClick();
  assert.equal(emitted.at(-1), 100, 'Double-clic activé doit réinitialiser vers initial');

  hOn.onWheel(1, false);
  assert.equal(emitted.at(-1), 51, 'Molette vers le haut doit incrémenter de step');

  hOn.onKeyDown({ key: 'ArrowDown', preventDefault() {} });
  assert.equal(emitted.at(-1), 49, 'Flèche bas doit décrémenter de step');

  hOn.onKeyDown({ key: 'Home', preventDefault() {} });
  assert.equal(emitted.at(-1), 100, 'Home doit revenir à initial');

  hOn.onKeyDown({ key: 'End', preventDefault() {} });
  assert.equal(emitted.at(-1), 100, 'End doit aller à max');

  hOn.onPointerDown({ button: 0, clientX: 50, clientY: 50, pointerId: 3, preventDefault() {}, currentTarget: target });
  hOn.onPointerMove({ clientX: 50, clientY: 10, shiftKey: false });
  hOn.onPointerUp();
  assert.equal(emitted.at(-1), 75, 'Glisser-déposer +40 px sur 160 px doit passer 50 % -> 75 %');

  hOn.onCommit(23);
  assert.equal(emitted.at(-1), 23, 'Saisie numérique activée doit valider la valeur');
  assert.ok(activityCount >= 6);
});

test('P3B — Câblage complet et cohérence des aperçus sur les 5 modales (6 effets)', () => {
  const modalSpecs = [
    { file: 'ModulationModal.tsx', previewHint: 'p.rackManaged ? { ...settings, mix: 1 } : settings' },
    { file: 'ReviverModal.tsx', previewHint: 'const effectiveMix = callbacks.current.rackManaged ? 100 : s.mix;' },
    { file: 'DeesserModal.tsx', previewHint: 'const effectiveSettings = callbacks.current.rackManaged ? { ...s, mix: 100 } : s;' },
    { file: 'TransientModal.tsx', previewHint: 'const effectiveMix = callbacks.current.rackManaged ? 100 : s.mix;' },
    { file: 'SoftClipModal.tsx', previewHint: 'const curveSettings = callbacks.current.rackManaged ? { ...s, mix: 100 } : s;' },
  ];

  for (const spec of modalSpecs) {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src/components', spec.file), 'utf8');
    assert.ok(src.includes('Contrôlé par Mix du slot'), `${spec.file} doit afficher la mention FR exacte`);
    assert.ok(src.includes('Controlled by Slot Mix'), `${spec.file} doit afficher la mention EN exacte`);
    assert.ok(src.includes('disabledNote='), `${spec.file} doit transmettre disabledNote`);
    assert.ok(
      src.includes('if (isRackMix) return;') || src.includes('if (p.rackManaged) return;'),
      `${spec.file} doit protéger le onChange du Mix en mode rackManaged`
    );
    assert.ok(src.includes(spec.previewHint), `${spec.file} doit aligner son aperçu/indicateur sur le Mix effectif en rackManaged`);
  }

  // Vérification que l'infobulle P2 de Z-Clipper reste intacte
  const scSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/SoftClipModal.tsx'), 'utf8');
  assert.ok(scSrc.includes('latence : 12 échantillons'));
});

test('Z-Reviver rackManaged — préserve strictement mix (0, 37, 100 %), filtre patch.mix et synchronise slot.params', async () => {
  const { applyReviverSettingsPatch } = await loadReviverModalModule();

  const steps: Array<{ patch: Record<string, number | boolean>; key: string; expected: number | boolean }> = [
    { patch: { input: 45 }, key: 'input', expected: 45 },
    { patch: { shape: 60 }, key: 'shape', expected: 60 },
    { patch: { life: 55 }, key: 'life', expected: 55 },
    { patch: { output: 1.5 }, key: 'output', expected: 1.5 },
    { patch: { oversample: true }, key: 'oversample', expected: true },
  ];

  for (const initialMix of [0, 37, 100]) {
    const pushed: Array<{ uid: string; params: Record<string, unknown> }> = [];
    let parentSnapshot: Record<string, unknown> | null = null;
    const fakeController = {
      isMounted: () => true,
      updateSlotParams: (uid: string, params: Record<string, unknown>) => {
        pushed.push({ uid, params });
        return true;
      },
      setSlotEnabled: () => true,
      setSlotMix: () => true,
    };
    const binding: RackManagedBinding = {
      controller: fakeController as unknown as RackManagedBinding['controller'],
      slotUid: `slot-reviver-${initialMix}`,
      initialParams: { input: 0, shape: 0, life: 0, mix: initialMix, output: 0, oversample: false },
      onParamsChange: (params) => {
        parentSnapshot = params;
      },
    };

    let state = { input: 0, shape: 0, life: 0, mix: initialMix, output: 0, oversample: false };
    let mixTouched = false;

    for (const step of steps) {
      const res = applyReviverSettingsPatch(state, step.patch, {
        rackManaged: true,
        mixTouched,
      });
      state = res.next;
      mixTouched = res.mixTouched;

      assert.equal(state.mix, initialMix, `rackManaged mix=${initialMix} doit rester intact après ${step.key}`);
      assert.equal((state as Record<string, unknown>)[step.key], step.expected, `${step.key} doit être mis à jour`);
      assert.equal(mixTouched, false, 'mixTouched ne doit pas changer en rackManaged');

      assert.equal(syncRackManagedSlot(binding, { ...state }), true);
      assert.equal(pushed.at(-1)?.params.mix, initialMix, `slot.params.mix doit rester à ${initialMix}`);
      assert.equal((parentSnapshot as Record<string, unknown> | null)?.mix, initialMix);
    }

    // Filtrage défensif d'un patch.mix accidentel en rackManaged
    const guarded = applyReviverSettingsPatch(
      { input: 0, shape: 0, life: 0, mix: initialMix, output: 0, oversample: false },
      { mix: 80, life: 45 },
      { rackManaged: true, mixTouched: false }
    );
    assert.equal(guarded.next.life, 45);
    assert.equal(guarded.next.mix, initialMix, `patch.mix doit être ignoré en rackManaged (mix initial=${initialMix})`);
    assert.equal(guarded.mixTouched, false);

    assert.equal(syncRackManagedSlot(binding, { ...guarded.next }), true);
    assert.equal(pushed.at(-1)?.params.mix, initialMix);
    assert.equal(pushed.at(-1)?.params.life, 45);
  }
});

test('Z-Reviver autonome — conserve exactement l’auto-promotion de mix à 100 % et les cas limites', async () => {
  const { applyReviverSettingsPatch } = await loadReviverModalModule();
  const base = { input: 0, shape: 0, life: 0, mix: 0, output: 0, oversample: false };

  // Auto-promotion depuis mix=0, mixTouched=false sur input, shape ou life > 0
  for (const patch of [{ input: 10 }, { shape: 20 }, { life: 30 }]) {
    const res = applyReviverSettingsPatch(base, patch, { rackManaged: false, mixTouched: false });
    assert.equal(res.next.mix, 100, `Autonome doit promouvoir mix à 100 sur ${JSON.stringify(patch)}`);
    assert.equal(res.mixTouched, false);
  }

  // Output et oversample seuls ne promeuvent pas mix
  const outOnly = applyReviverSettingsPatch(base, { output: 2 }, { rackManaged: false, mixTouched: false });
  assert.equal(outOnly.next.mix, 0);
  const osOnly = applyReviverSettingsPatch(base, { oversample: true }, { rackManaged: false, mixTouched: false });
  assert.equal(osOnly.next.mix, 0);

  // Mix explicitement réglé à 0 -> mixTouched=true, pas de ré-auto-promotion ensuite
  const explicitZero = applyReviverSettingsPatch({ ...base, mix: 50 }, { mix: 0 }, { rackManaged: false, mixTouched: false });
  assert.equal(explicitZero.next.mix, 0);
  assert.equal(explicitZero.mixTouched, true);
  const afterExplicitZero = applyReviverSettingsPatch(
    explicitZero.next,
    { input: 50, shape: 50, life: 50 },
    { rackManaged: false, mixTouched: explicitZero.mixTouched }
  );
  assert.equal(afterExplicitZero.next.mix, 0);

  // Mix intermédiaire (37 %) et 100 % inchangés
  for (const initialMix of [37, 100]) {
    const res = applyReviverSettingsPatch(
      { ...base, mix: initialMix },
      { input: 40, shape: 30, life: 20, output: 1.5, oversample: true },
      { rackManaged: false, mixTouched: false }
    );
    assert.equal(res.next.mix, initialMix);
  }
});

test('Z-Reviver — câblage réel de update() vers applyReviverSettingsPatch', () => {
  const revSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ReviverModal.tsx'), 'utf8');
  const updateBlock = revSrc.match(/const update = \(patch: Partial<ReviverSettings>\) => \{[\s\S]*?\n  \};/);
  assert.ok(updateBlock, 'Le bloc update() doit être présent dans ReviverModal.tsx');
  assert.ok(updateBlock[0].includes('applyReviverSettingsPatch(prev, patch, {'));
  assert.ok(updateBlock[0].includes('rackManaged: Boolean(callbacks.current.rackManaged)'));
  assert.ok(updateBlock[0].includes('mixTouched: mixTouchedRef.current'));
  assert.equal(updateBlock[0].includes('next.mix = 100'), false, 'L’ancien bloc next.mix = 100 ne doit plus être dans update()');
});
