import { useEffect } from 'react';
import { useI18n } from '../i18n';
import { gpuText } from '../i18n/gpu';
import { useGpuBloom } from '../utils/gpuBloom';
import { IconGpu } from './StudioIcons';

export function GpuBloomPanel() {
  const { lang } = useI18n();
  const T = gpuText[lang];
  const { enabled, active, info, detecting, setEnabled, refresh } = useGpuBloom();

  useEffect(() => {
    if (!info.checked && !detecting) {
      void refresh();
    }
  }, [info.checked, detecting, refresh]);

  const vramParts: string[] = [];
  if (info.dedicatedGb > 0) vramParts.push(T.vramDedicated(info.dedicatedGb));
  if (info.sharedGb > 0) vramParts.push(T.vramShared(info.sharedGb));

  return (
    <div className="zonyx-gpu-panel" data-gpu-capable={info.capable ? 'true' : 'false'}>
      <div className="zonyx-gpu-panel-head">
        <span className="zonyx-gpu-panel-icon" aria-hidden="true">
          <IconGpu />
        </span>
        <div className="zonyx-gpu-panel-meta">
          <strong>{T.detected}</strong>
          <p className="zonyx-gpu-panel-name">
            {detecting && !info.checked
              ? T.checking
              : info.name || T.unknownGpu}
          </p>
          {vramParts.length > 0 && (
            <small className="zonyx-gpu-panel-vram">{vramParts.join(' · ')}</small>
          )}
        </div>
      </div>

      <p
        className={`zonyx-gpu-panel-status ${
          info.capable ? 'is-capable' : 'is-incompatible'
        }`}
        role="status"
      >
        {detecting && !info.checked
          ? T.checking
          : info.capable
            ? T.compatible
            : T.incompatible}
      </p>

      <div className="zonyx-gpu-panel-actions">
        <button
          type="button"
          className={`zonyx-gpu-toggle-btn${active ? ' is-active' : ''}`}
          disabled={!info.capable || detecting}
          aria-pressed={active}
          onClick={() => setEnabled(!enabled)}
        >
          <IconGpu />
          <span>
            {!info.capable
              ? T.disabledBtn
              : active
                ? T.enabledBtn
                : T.enableBtn}
          </span>
        </button>

        <button
          type="button"
          className="zonyx-gpu-recheck-btn"
          disabled={detecting}
          onClick={() => void refresh()}
        >
          {T.recheck}
        </button>
      </div>

      {info.capable && (
        <p className="zonyx-gpu-panel-hint">
          {active ? T.activeHint : T.inactiveHint}
        </p>
      )}
    </div>
  );
}
