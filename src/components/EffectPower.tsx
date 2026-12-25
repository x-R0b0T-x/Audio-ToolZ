import { useEffectPower } from '../utils/effectPower';
import { useI18n } from '../i18n';
import { tx } from '../i18n/uiStrings';

export function EffectPower() {
  const { on, toggle } = useEffectPower();
  const { lang } = useI18n();
  const label = on
    ? tx('Effet actif : cliquer pour le désactiver', 'Effect active: click to disable', lang)
    : tx('Effet désactivé : cliquer pour le réactiver', 'Effect disabled: click to re-enable', lang);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={label}
      className={`zonyx-power ${on ? 'is-on' : 'is-off'}`}
      onClick={toggle}
    >
      <span className="zonyx-power-thumb" aria-hidden="true" />
    </button>
  );
}
