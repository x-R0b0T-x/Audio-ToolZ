import { useEffectPower } from '../utils/effectPower';
import { useI18n } from '../i18n';

export function EffectPower() {
  const { on, toggle } = useEffectPower();
  const { lang } = useI18n();
  const label = lang === 'fr'
    ? (on ? 'Effet actif : cliquer pour le désactiver' : 'Effet désactivé : cliquer pour le réactiver')
    : (on ? 'Effect active: click to disable' : 'Effect disabled: click to re-enable');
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
